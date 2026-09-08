// Réconciliation d'un débit après une génération RÉUSSIE (ticket « RÉCONCILIATION CRÉDITS APRÈS
// GÉNÉRATION RÉUSSIE »).
//
// Le défaut corrigé : quand le fournisseur avait répondu mais que le débit ne pouvait pas être
// écrit à cet instant (compte verrouillé), la retenue finissait remboursée par l'expiration — le
// service était rendu, et gratuit. Ces tests vérifient qu'une génération réussie est TOUJOURS
// débitée, une fois et une seule. Aucun appel IA : uniquement le ledger et le disque.
import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, mkdir, readdir, utimes } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createFileCreditStore, AccountLockTimeoutError, RESERVATION_TTL_MS } from "../src/lib/credits/credit-store.ts";

const freshDir = () => mkdtemp(join(tmpdir(), "r3d-credits-settlement-"));
const settlementFiles = async (dir: string) => readdir(join(dir, "settlements")).catch(() => [] as string[]);

/** Reproduit EXACTEMENT la situation du ticket : le compte est tenu par une autre opération, donc
 *  le débit ne peut pas s'écrire. Un verrou frais posé à la main est indiscernable, pour le store,
 *  d'une opération concurrente réelle. */
async function holdAccount(dir: string, userId: string): Promise<() => Promise<void>> {
  const lockPath = join(dir, `${userId}.lock`);
  await mkdir(lockPath);
  const keepFresh = setInterval(() => { void utimes(lockPath, new Date(), new Date()).catch(() => undefined); }, 200);
  return async () => {
    clearInterval(keepFresh);
    const { rm } = await import("node:fs/promises");
    await rm(lockPath, { recursive: true, force: true });
  };
}

test("génération réussie + débit temporairement impossible : règlement mis en attente, jamais remboursé, puis régularisé", async () => {
  const dir = await freshDir();
  // `timeoutMs` court : on veut constater l'échec de verrou, pas attendre dix secondes.
  const store = createFileCreditStore(dir, Date.now, { timeoutMs: 120 });
  await store.grant("user-1", 100, { actor: "admin-1" });
  const reserved = await store.reserve({ userId: "user-1", capability: "image-render", credits: 30, reference: "clic-1" });
  const reservationId = reserved.status === "reserved" ? reserved.reservationId : "";
  assert.equal((await store.get("user-1")).balance, 70);

  // Le fournisseur a répondu — mais le compte est occupé : le débit ne passe pas.
  const releaseHold = await holdAccount(dir, "user-1");
  await assert.rejects(() => store.commit({ userId: "user-1", reservationId, credits: 30, provider: "openrouter" }), AccountLockTimeoutError);

  // On note le règlement en attente : ce fichier ne demande aucun verrou de compte, c'est tout
  // l'intérêt — le compte est justement inaccessible.
  await store.recordPendingSettlement({ userId: "user-1", reservationId, reference: "clic-1", capability: "image-render", credits: 30, provider: "openrouter", lastError: "compte verrouillé" });
  const pending = await store.listPendingSettlements();
  assert.equal(pending.length, 1);
  assert.equal(pending[0].reservationId, reservationId);
  assert.equal(pending[0].reference, "clic-1");
  assert.equal(pending[0].credits, 30);

  // Rien n'a bougé côté compte : la retenue tient, aucun remboursement parasite.
  const held = await store.get("user-1");
  assert.equal(held.balance, 70);
  assert.equal(held.held, 30);
  assert.equal(held.entries.filter((entry) => entry.kind === "refund").length, 0);

  // Le compte se libère : la réconciliation régularise.
  await releaseHold();
  const tally = await store.reconcileSettlements();
  assert.deepEqual(tally, { settled: 1, alreadySettled: 0, dropped: 0, pending: 0 });

  const final = await store.get("user-1");
  assert.equal(final.balance, 70, "solde final attendu par le ticket");
  assert.equal(final.held, 0);
  assert.equal(final.reservations.length, 0);
  const financial = final.entries.filter((entry) => entry.kind === "debit" || entry.kind === "refund");
  assert.equal(financial.length, 1, "une seule écriture financière");
  assert.equal(financial[0].kind, "debit");
  assert.equal(financial[0].credits, 30);
  assert.equal(financial[0].reference, "clic-1");
  assert.deepEqual(await settlementFiles(dir), [], "le journal est vidé une fois le débit passé");
});

test("une réservation en attente de règlement n'est JAMAIS traitée comme abandonnée par l'expiration", async () => {
  const dir = await freshDir();
  let now = Date.parse("2026-09-04T12:00:00.000Z");
  const store = createFileCreditStore(dir, () => now);
  await store.grant("user-1", 100, { actor: "admin-1" });
  const settled = await store.reserve({ userId: "user-1", capability: "video", credits: 45, reference: "clic-reussi" });
  const abandoned = await store.reserve({ userId: "user-1", capability: "image-render", credits: 20, reference: "clic-perdu" });
  const settledId = settled.status === "reserved" ? settled.reservationId : "";

  // La première a réussi et attend son débit ; la seconde a été perdue par un process tué.
  await store.recordPendingSettlement({ userId: "user-1", reservationId: settledId, reference: "clic-reussi", capability: "video", credits: 45, provider: "openrouter" });

  now += RESERVATION_TTL_MS + 1000;
  const released = await store.sweepExpiredReservations();

  assert.equal(released, 1, "seule la réservation réellement abandonnée est restituée");
  const account = await store.get("user-1");
  assert.equal(account.reservations.length, 1);
  assert.equal(account.reservations[0].id, settledId, "la génération réussie garde sa retenue");
  assert.equal(account.balance, 55, "100 − 45 encore retenus, les 20 perdus sont revenus");
  assert.equal(account.entries.filter((entry) => entry.kind === "refund").length, 1);
  assert.equal(account.entries[0].reference, "clic-perdu");

  // Et elle finit bien débitée, malgré son âge.
  assert.equal((await store.reconcileSettlements()).settled, 1);
  const final = await store.get("user-1");
  assert.equal(final.balance, 55);
  assert.equal(final.entries.filter((entry) => entry.kind === "debit").length, 1);
  assert.equal(abandoned.status, "reserved");
});

test("réconciliation idempotente : rejouée en boucle et en parallèle, un seul débit — et rien du tout si la génération avait échoué", async () => {
  const dir = await freshDir();
  const store = createFileCreditStore(dir);
  await store.grant("user-1", 100, { actor: "admin-1" });
  const reserved = await store.reserve({ userId: "user-1", capability: "image-render", credits: 30, reference: "clic-1" });
  const reservationId = reserved.status === "reserved" ? reserved.reservationId : "";
  const record = { userId: "user-1", reservationId, reference: "clic-1", capability: "image-render" as const, credits: 30, provider: "openrouter" };
  await store.recordPendingSettlement(record);

  // Cinq réconciliations lancées ENSEMBLE, puis cinq rejeux du même règlement déjà réglé.
  await Promise.all(Array.from({ length: 5 }, () => store.reconcileSettlements()));
  const replays = await Promise.all(Array.from({ length: 5 }, () => store.settlePending({ ...record, markedAt: new Date().toISOString(), attempts: 1 })));
  assert.ok(replays.every((outcome) => outcome === "already-settled"), `rejeux : ${replays.join(", ")}`);

  const account = await store.get("user-1");
  assert.equal(account.balance, 70);
  assert.equal(account.entries.filter((entry) => entry.kind === "debit").length, 1, "jamais un second débit");
  assert.equal(account.entries.filter((entry) => entry.kind === "refund").length, 0, "aucun remboursement parasite");

  // Génération réellement ÉCHOUÉE : restitution normale, et un règlement enregistré par erreur ne
  // débite rien — il n'y a plus ni retenue, ni débit portant cette clé.
  const failed = await store.reserve({ userId: "user-1", capability: "video", credits: 45, reference: "clic-echoue" });
  const failedId = failed.status === "reserved" ? failed.reservationId : "";
  await store.release({ userId: "user-1", reservationId: failedId, note: "Génération échouée" });
  await store.recordPendingSettlement({ userId: "user-1", reservationId: failedId, reference: "clic-echoue", capability: "video", credits: 45 });
  assert.deepEqual(await store.reconcileSettlements(), { settled: 0, alreadySettled: 0, dropped: 1, pending: 0 });
  const after = await store.get("user-1");
  assert.equal(after.balance, 70, "un échec reste un échec : ni débit, ni double remboursement");
  assert.equal(after.entries.filter((entry) => entry.kind === "debit").length, 1);
});

test("reprise après redémarrage : un nouveau process régularise ce que le précédent avait laissé", async () => {
  const dir = await freshDir();
  const before = createFileCreditStore(dir, Date.now, { timeoutMs: 120 });
  await before.grant("user-1", 100, { actor: "admin-1" });
  const reserved = await before.reserve({ userId: "user-1", capability: "image-render", credits: 30, reference: "clic-1" });
  const reservationId = reserved.status === "reserved" ? reserved.reservationId : "";

  // Débit impossible, règlement noté… puis le process disparaît, verrou compris.
  const releaseHold = await holdAccount(dir, "user-1");
  await assert.rejects(() => before.commit({ userId: "user-1", reservationId, credits: 30, provider: "openrouter", model: "google/nano-banana" }), AccountLockTimeoutError);
  await before.recordPendingSettlement({ userId: "user-1", reservationId, reference: "clic-1", capability: "image-render", credits: 30, provider: "openrouter", model: "google/nano-banana" });
  await releaseHold();

  // Nouveau process : un store neuf sur le même répertoire, sans aucun état en mémoire.
  const after = createFileCreditStore(dir);
  assert.equal((await after.listPendingSettlements()).length, 1, "le règlement en attente a survécu au redémarrage");
  const tally = await after.reconcileSettlements();
  assert.equal(tally.settled, 1);

  const account = await after.get("user-1");
  assert.equal(account.balance, 70);
  assert.equal(account.reservations.length, 0);
  const debits = account.entries.filter((entry) => entry.kind === "debit");
  assert.equal(debits.length, 1);
  assert.equal(debits[0].model, "google/nano-banana", "le débit régularisé porte le modèle qui avait réellement répondu");
  assert.equal(debits[0].reference, "clic-1", "même clé de clic : aucun second débit possible");
  assert.deepEqual(await settlementFiles(dir), []);
});
