// Crédits ATOMIQUES (ticket « CRÉDITS ATOMIQUES / CONCURRENCE UNIQUEMENT »).
//
// Ces tests ne vérifient pas la logique du ledger (elle l'est dans credit-ledger.test.ts) : ils
// vérifient qu'elle tient sous CONCURRENCE RÉELLE. Toutes les opérations sont lancées ensemble,
// jamais l'une après l'autre — un test séquentiel passerait même avec la race condition d'origine.
// Aucun appel IA : ce fichier ne touche que le ledger et le système de fichiers.
import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, mkdir, readFile, stat, utimes, writeFile, rm } from "node:fs/promises";
import { spawn } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createFileCreditStore, AccountLockTimeoutError, RESERVATION_TTL_MS } from "../src/lib/credits/credit-store.ts";

const STORE_PATH = join(import.meta.dirname, "..", "src", "lib", "credits", "credit-store.ts");
const freshDir = () => mkdtemp(join(tmpdir(), "r3d-credits-concurrency-"));

/** Le fichier réellement écrit sur disque — pour vérifier qu'aucune ligne n'a été perdue par une
 *  écriture qui en écraserait une autre, sans passer par le store qui pourrait masquer le problème. */
async function onDisk(dir: string, userId: string): Promise<{ balance: number; entries: unknown[]; reservations: unknown[] }> {
  return JSON.parse(await readFile(join(dir, `${userId}.json`), "utf8"));
}

test("10 réservations de 30 lancées EN PARALLÈLE sur un solde de 100 : 3 acceptées, solde 10, jamais négatif", async () => {
  const dir = await freshDir();
  const store = createFileCreditStore(dir);
  await store.grant("user-1", 100, { actor: "admin-1" });

  // Dix clics simultanés, dix clés différentes : c'est le scénario exact du ticket.
  const outcomes = await Promise.all(
    Array.from({ length: 10 }, (_, index) => store.reserve({ userId: "user-1", capability: "image-render", credits: 30, reference: `clic-${index}` })),
  );

  const accepted = outcomes.filter((outcome) => outcome.status === "reserved");
  const refused = outcomes.filter((outcome) => outcome.status === "insufficient");
  assert.equal(accepted.length, 3, `3 réservations attendues, ${accepted.length} obtenues`);
  assert.equal(refused.length, 7);
  assert.equal(new Set(accepted.map((outcome) => outcome.status === "reserved" && outcome.reservationId)).size, 3, "chaque réservation acceptée est distincte");

  const account = await store.get("user-1");
  assert.equal(account.balance, 10, "100 − 3 × 30");
  assert.equal(account.held, 90);
  assert.ok(account.balance >= 0, "le solde ne peut jamais devenir négatif");
  assert.equal(account.reservations.length, 3);

  // Aucune ligne perdue : l'attribution initiale est toujours là, et aucun refus n'a écrit quoi que
  // ce soit. Lu directement sur le fichier, pas via le cache d'un objet.
  const raw = await onDisk(dir, "user-1");
  assert.equal(raw.entries.length, 1);
  assert.equal(raw.reservations.length, 3);
  assert.equal(raw.balance, 10);
});

test("20 appels simultanés avec le MÊME requestId : une seule réservation, une seule écriture financière", async () => {
  const dir = await freshDir();
  const store = createFileCreditStore(dir);
  await store.grant("user-1", 100, { actor: "admin-1" });

  const outcomes = await Promise.all(
    Array.from({ length: 20 }, () => store.reserve({ userId: "user-1", capability: "video", credits: 45, reference: "meme-clic" })),
  );
  const reserved = outcomes.filter((outcome) => outcome.status === "reserved");
  const reused = outcomes.filter((outcome) => outcome.status === "reused");
  assert.equal(reserved.length, 1, "une seule retenue pour un seul clic");
  assert.equal(reused.length, 19);
  const ids = new Set(outcomes.map((outcome) => (outcome.status === "reserved" || outcome.status === "reused") ? outcome.reservationId : ""));
  assert.equal(ids.size, 1, "les vingt appels désignent la MÊME réservation");

  const held = await store.get("user-1");
  assert.equal(held.balance, 55, "45 retenus une seule fois");
  assert.equal(held.reservations.length, 1);

  // Le débit qui suit ne s'écrit qu'une fois, même si le rejeu continue après.
  const reservationId = reserved[0].status === "reserved" ? reserved[0].reservationId : "";
  await store.commit({ userId: "user-1", reservationId, credits: 45, provider: "openrouter" });
  const after = await Promise.all(Array.from({ length: 5 }, () => store.reserve({ userId: "user-1", capability: "video", credits: 45, reference: "meme-clic" })));
  assert.ok(after.every((outcome) => outcome.status === "already-committed"), "un rejeu après débit ne retient plus rien");
  const raw = await onDisk(dir, "user-1");
  assert.equal((raw.entries as Array<{ kind: string }>).filter((entry) => entry.kind === "debit").length, 1, "une seule écriture financière");
  assert.equal(raw.balance, 55);
});

test("mouvements administratifs simultanés : aucune mise à jour perdue, aucune ligne écrasée", async () => {
  const dir = await freshDir();
  const store = createFileCreditStore(dir);
  // 50 attributions de 1 crédit lancées ensemble : sans verrou, la plupart s'écrasaient entre elles.
  await Promise.all(Array.from({ length: 50 }, (_, index) => store.grant("user-1", 1, { actor: "admin-1", note: `lot ${index}` })));
  const raw = await onDisk(dir, "user-1");
  assert.equal(raw.balance, 50);
  assert.equal(raw.entries.length, 50, "chaque mouvement laisse sa ligne");
  // Les soldes successifs forment bien 50, 49, 48 … 1 : aucune ligne n'a été calculée sur un état
  // périmé.
  const balances = (raw.entries as Array<{ balanceAfter: number }>).map((entry) => entry.balanceAfter);
  assert.deepEqual(balances, Array.from({ length: 50 }, (_, index) => 50 - index));

  // Attributions et retraits mêlés, tous simultanés : le solde reste exact et jamais négatif.
  await Promise.all([
    ...Array.from({ length: 10 }, () => store.grant("user-1", 5, { actor: "admin-1" })),
    ...Array.from({ length: 10 }, () => store.adjust("user-1", -5, { actor: "admin-1" })),
  ]);
  const mixed = await store.get("user-1");
  assert.equal(mixed.balance, 50);
  assert.ok(mixed.balance >= 0);
  assert.equal(mixed.entries.length, 70);
});

test("débit et restitution simultanés sur DEUX réservations : les deux effets s'appliquent, aucun n'est écrasé", async () => {
  const dir = await freshDir();
  const store = createFileCreditStore(dir);
  await store.grant("user-1", 100, { actor: "admin-1" });
  // Deux générations du même compte qui se terminent en même temps — le cas le plus banal, et celui
  // où une écriture non verrouillée en efface silencieusement une autre.
  const first = await store.reserve({ userId: "user-1", capability: "image-render", credits: 30, reference: "clic-a" });
  const second = await store.reserve({ userId: "user-1", capability: "video", credits: 40, reference: "clic-b" });
  const firstId = first.status === "reserved" ? first.reservationId : "";
  const secondId = second.status === "reserved" ? second.reservationId : "";
  assert.equal((await store.get("user-1")).balance, 30);

  await Promise.all([
    store.commit({ userId: "user-1", reservationId: firstId, credits: 30, provider: "openrouter" }),
    store.release({ userId: "user-1", reservationId: secondId, note: "génération échouée" }),
    // Rejeu du même débit au même instant : il ne doit rien ajouter.
    store.commit({ userId: "user-1", reservationId: firstId, credits: 30, provider: "openrouter" }),
  ]);

  const raw = await onDisk(dir, "user-1");
  const kinds = (raw.entries as Array<{ kind: string }>).map((entry) => entry.kind).sort();
  assert.deepEqual(kinds, ["debit", "grant", "refund"], "les deux effets sont inscrits, et une seule fois chacun");
  assert.equal(raw.balance, 70, "30 restants + 40 restitués : le débit de 30 est bien passé");
  assert.equal(raw.reservations.length, 0, "les deux retenues sont consommées");
  assert.ok(raw.balance >= 0);
});

test("crash simulé : verrou orphelin repris, réservation abandonnée restituée, aucun blocage permanent", async () => {
  const dir = await freshDir();
  let now = Date.parse("2026-09-04T10:00:00.000Z");
  const store = createFileCreditStore(dir, () => now);
  await store.grant("user-1", 100, { actor: "admin-1" });
  const reserved = await store.reserve({ userId: "user-1", capability: "video", credits: 45, reference: "clic-crash" });
  assert.equal(reserved.status, "reserved");
  assert.equal((await store.get("user-1")).balance, 55);

  // Le process est tué ICI : ni débit, ni restitution, et son répertoire de verrou reste sur disque.
  const lockPath = join(dir, "user-1.lock");
  await mkdir(lockPath);
  const stale = new Date(Date.now() - 60_000);
  await utimes(lockPath, stale, stale);

  // Un verrou FRAIS, lui, n'est pas volé : l'opération échoue proprement plutôt que d'écrire par
  // dessus quelqu'un d'autre — et le compte reste intact.
  await utimes(lockPath, new Date(), new Date());
  const impatient = createFileCreditStore(dir, () => now, { timeoutMs: 80, staleMs: 30_000 });
  await assert.rejects(() => impatient.grant("user-1", 10, { actor: "admin-1" }), AccountLockTimeoutError);
  assert.equal((await store.get("user-1")).balance, 55, "un verrou tenu ne laisse passer aucune écriture");

  // Redémarrage : le verrou est maintenant périmé, la réservation aussi.
  await utimes(lockPath, stale, stale);
  now += RESERVATION_TTL_MS + 1000;
  const released = await store.sweepExpiredReservations();

  assert.equal(released, 1);
  const recovered = await store.get("user-1");
  assert.equal(recovered.balance, 100, "les crédits d'une génération jamais aboutie reviennent");
  assert.equal(recovered.held, 0);
  assert.equal(recovered.reservations.length, 0);
  assert.equal(recovered.entries[0].kind, "refund");
  assert.equal(recovered.entries[0].note, "Réservation abandonnée — crédits restitués");
  // Le verrou orphelin n'est plus là : le compte n'est pas bloqué pour autant.
  assert.equal(await stat(lockPath).then(() => true, () => false), false);
  await store.grant("user-1", 1, { actor: "admin-1" });
  assert.equal((await store.get("user-1")).balance, 101);
});

test("deux PROCESS réellement séparés : le verrou fichier tient, 3 réservations au total", async () => {
  const dir = await freshDir();
  const store = createFileCreditStore(dir);
  await store.grant("user-1", 100, { actor: "admin-1" });

  // La file d'attente en mémoire ne peut rien ici : chaque process a la sienne. Seul le verrou
  // `mkdir` sur disque empêche les deux de dépenser les mêmes crédits.
  const script = join(dir, "worker.mjs");
  await writeFile(script, `
const [, , storePath, dataDir, userId, count] = process.argv;
const { createFileCreditStore } = await import(storePath);
const store = createFileCreditStore(dataDir);
const outcomes = await Promise.all(Array.from({ length: Number(count) }, (_, index) =>
  store.reserve({ userId, capability: "image-render", credits: 30, reference: \`p\${process.pid}-\${index}\` })));
process.stdout.write(JSON.stringify(outcomes.map((outcome) => outcome.status)));
`);

  const run = (count: number) => new Promise<string[]>((resolve, reject) => {
    const child = spawn(process.execPath, ["--experimental-strip-types", "--no-warnings", script, STORE_PATH, dir, "user-1", String(count)], { stdio: ["ignore", "pipe", "pipe"] });
    let out = "";
    let err = "";
    child.stdout.on("data", (chunk) => { out += chunk; });
    child.stderr.on("data", (chunk) => { err += chunk; });
    child.on("close", (code) => (code === 0 ? resolve(JSON.parse(out) as string[]) : reject(new Error(`worker ${code} : ${err}`))));
  });

  const [first, second] = await Promise.all([run(5), run(5)]);
  const accepted = [...first, ...second].filter((status) => status === "reserved");
  assert.equal(accepted.length, 3, `3 réservations attendues sur les deux process, ${accepted.length} obtenues`);

  const raw = await onDisk(dir, "user-1");
  assert.equal(raw.balance, 10);
  assert.equal(raw.reservations.length, 3);
  assert.equal(raw.entries.length, 1, "aucune ligne perdue entre les deux process");
  await rm(script, { force: true });
});
