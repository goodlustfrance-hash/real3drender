// Crédits Real3DRender : grille de prix + ledger transactionnel (ticket « CRÉDITS + ESTIMATION DU
// COÛT IA »). Le scénario testé est EXACTEMENT celui écrit dans le ticket, et aucun appel IA n'est
// effectué : le ledger est un module pur + un store fichier, testables en Node nu.
import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createFileCreditStore } from "../src/lib/credits/credit-store.ts";
import { CREDIT_PRICE_BOUNDS, committedCredits, creditCtaLabel, estimateCredits, formatCreditEstimate, sanitizeCreditPrices } from "../src/lib/credits/credit-pricing.ts";
import { QUOTA_CAPABILITIES } from "../src/lib/quota/quota-types.ts";

const freshStore = async () => createFileCreditStore(await mkdtemp(join(tmpdir(), "r3d-credits-")));

/** Identifiant d'une réservation qu'on ATTEND réussie : la vérification fait partie du test, elle
 *  n'est pas contournée par un `!`. */
function reservationId(outcome: Awaited<ReturnType<ReturnType<typeof createFileCreditStore>["reserve"]>>): string {
  assert.equal(outcome.status, "reserved");
  return outcome.status === "reserved" ? outcome.reservationId : "";
}

// --- grille de prix : aucun tarif inventé ---------------------------------------------------------

test("sans grille configurée, le coût est INDISPONIBLE — jamais un prix inventé", () => {
  assert.deepEqual(estimateCredits({}, "image-render"), { kind: "unavailable" });
  assert.equal(formatCreditEstimate({ kind: "unavailable" }), "Coût non disponible");
  // Et le bouton ne promet alors aucun montant.
  assert.equal(creditCtaLabel("Générer", { kind: "unavailable" }, false), "Générer");
});

test("prix du modèle utilisé d'abord, prix de la capacité ensuite, fourchette quand plusieurs modèles diffèrent", () => {
  const prices = sanitizeCreditPrices({ "image-render": { credits: 18, models: { "google/nano-banana": 24 } }, video: { models: { "a/x": 45, "b/y": 60 } } }, QUOTA_CAPABILITIES);
  assert.deepEqual(estimateCredits(prices, "image-render", { model: "google/nano-banana" }), { kind: "exact", credits: 24, reserve: 24 });
  assert.deepEqual(estimateCredits(prices, "image-render", { model: "modele-inconnu" }), { kind: "exact", credits: 18, reserve: 18 });
  // Modèle inconnu à l'avance et prix différents : fourchette affichée, plafond réservé.
  assert.deepEqual(estimateCredits(prices, "video"), { kind: "range", min: 45, max: 60, reserve: 60 });
  assert.equal(formatCreditEstimate(estimateCredits(prices, "video")), "Estimation : 45–60 crédits");
  assert.equal(formatCreditEstimate(estimateCredits(prices, "image-render")), "≈ 18 crédits");
  assert.equal(creditCtaLabel("Créer la vidéo", estimateCredits(prices, "video", { model: "a/x" }), false), "Créer la vidéo — 45 crédits");
  // Le débit final suit le modèle qui a RÉPONDU, sans jamais dépasser ce qui avait été réservé.
  assert.equal(committedCredits(prices, "video", 60, "a/x"), 45);
  assert.equal(committedCredits(prices, "video", 60, "modele-inconnu"), 60);
});

test("une grille venue du disque ou du réseau est normalisée : ni capacité inconnue, ni prix hors bornes", () => {
  const prices = sanitizeCreditPrices({ "image-render": { credits: 12.4 }, inconnue: { credits: 5 }, video: { credits: CREDIT_PRICE_BOUNDS.max + 1 }, imagine: { credits: 0 } }, QUOTA_CAPABILITIES);
  assert.deepEqual(prices, { "image-render": { credits: 12 }, imagine: { credits: 0 } });
  // 0 est un prix volontaire, pas une absence de prix.
  assert.deepEqual(estimateCredits(prices, "imagine"), { kind: "exact", credits: 0, reserve: 0 });
});

// --- le scénario EXACT du ticket -------------------------------------------------------------------

test("solde 100, estimation 20 : réservation, réussite -> 80 ; l'historique dit tout", async () => {
  const store = await freshStore();
  await store.grant("user-1", 100, { actor: "admin-1", note: "Attribution initiale" });
  assert.equal((await store.get("user-1")).balance, 100);

  const reserved = await store.reserve({ userId: "user-1", capability: "image-render", credits: 20, reference: "clic-1" });
  assert.equal(reserved.status, "reserved");
  const held = await store.get("user-1");
  assert.equal(held.balance, 80, "les crédits réservés quittent le solde disponible immédiatement");
  assert.equal(held.held, 20);

  await store.commit({ userId: "user-1", reservationId: reservationId(reserved), credits: 20, provider: "openrouter", model: "google/nano-banana" });
  const after = await store.get("user-1");
  assert.equal(after.balance, 80);
  assert.equal(after.held, 0);
  const [debit, grant] = after.entries;
  assert.equal(debit.kind, "debit");
  assert.equal(debit.credits, 20);
  assert.equal(debit.capability, "image-render");
  assert.equal(debit.provider, "openrouter");
  assert.equal(debit.model, "google/nano-banana");
  assert.equal(debit.balanceAfter, 80);
  assert.equal(grant.kind, "grant");
  assert.equal(grant.actor, "admin-1");
});

test("échec simulé : les crédits sont RESTITUÉS, et l'historique le montre", async () => {
  const store = await freshStore();
  await store.grant("user-1", 100, { actor: "admin-1" });
  const reserved = await store.reserve({ userId: "user-1", capability: "video", credits: 45, reference: "clic-2" });
  assert.equal((await store.get("user-1")).balance, 55);
  await store.release({ userId: "user-1", reservationId: reservationId(reserved), note: "Génération échouée" });
  const after = await store.get("user-1");
  assert.equal(after.balance, 100, "un échec ne coûte rien");
  assert.equal(after.held, 0);
  assert.equal(after.entries[0].kind, "refund");
  assert.equal(after.entries[0].credits, 45);
});

test("même job rejoué : AUCUN double débit, ni pendant la génération ni après", async () => {
  const store = await freshStore();
  await store.grant("user-1", 100, { actor: "admin-1" });
  const first = await store.reserve({ userId: "user-1", capability: "video", credits: 45, reference: "clic-3" });
  // Rejeu pendant que la génération tourne : la MÊME réservation, pas une seconde retenue.
  const replay = await store.reserve({ userId: "user-1", capability: "video", credits: 45, reference: "clic-3" });
  assert.equal(replay.status, "reused");
  assert.equal(replay.status === "reused" ? replay.reservationId : "", reservationId(first));
  assert.equal((await store.get("user-1")).balance, 55);

  await store.commit({ userId: "user-1", reservationId: reservationId(first), credits: 45, provider: "openrouter" });
  // Rejeu APRÈS le débit : la génération est déjà payée, rien de plus n'est retenu.
  const late = await store.reserve({ userId: "user-1", capability: "video", credits: 45, reference: "clic-3" });
  assert.equal(late.status, "already-committed");
  const after = await store.get("user-1");
  assert.equal(after.balance, 55);
  assert.equal(after.entries.filter((entry) => entry.kind === "debit").length, 1, "un seul débit pour un seul clic");
});

test("solde insuffisant : aucune retenue, aucune ligne d'historique — et le solde ne devient jamais négatif", async () => {
  const store = await freshStore();
  await store.grant("user-1", 10, { actor: "admin-1" });
  const outcome = await store.reserve({ userId: "user-1", capability: "video", credits: 45, reference: "clic-4" });
  assert.deepEqual(outcome, { status: "insufficient", required: 45, balance: 10 });
  const account = await store.get("user-1");
  assert.equal(account.balance, 10);
  assert.equal(account.entries.length, 1);
  // Retrait administratif supérieur au solde : on retire ce qui existe, et l'historique dit ce qui
  // a réellement été retiré.
  await store.adjust("user-1", -999, { actor: "admin-1", note: "Correction" });
  const adjusted = await store.get("user-1");
  assert.equal(adjusted.balance, 0);
  assert.equal(adjusted.entries[0].kind, "adjustment");
  assert.equal(adjusted.entries[0].credits, 10);
});

test("une fourchette réservée au plafond ne débite que le prix réel : le reliquat revient au solde", async () => {
  const store = await freshStore();
  await store.grant("user-1", 100, { actor: "admin-1" });
  const reserved = await store.reserve({ userId: "user-1", capability: "video", credits: 60, reference: "clic-5" });
  assert.equal((await store.get("user-1")).balance, 40);
  await store.commit({ userId: "user-1", reservationId: reservationId(reserved), credits: 45, model: "a/x" });
  const after = await store.get("user-1");
  assert.equal(after.balance, 55, "40 restants + 15 rendus");
  assert.equal(after.entries[0].credits, 45);
  // Un commit ne peut jamais débiter PLUS que ce qui a été annoncé et réservé.
  const second = await store.reserve({ userId: "user-1", capability: "video", credits: 10, reference: "clic-6" });
  await store.commit({ userId: "user-1", reservationId: reservationId(second), credits: 9999 });
  assert.equal((await store.get("user-1")).entries[0].credits, 10);
});

// --- routes : Super Admin (attribuer / retirer / lire) et compte (solde + estimation) --------------

test("Super Admin : attribuer, retirer, refuser — et jamais un mouvement sans trace", async () => {
  const { createAdminCreditsListHandler, createAdminCreditsSetHandler, MAX_CREDIT_MOVEMENT } = await import("../src/lib/credits/credit-handler.ts");
  const { ForbiddenError } = await import("../src/lib/auth/errors.ts");
  const store = await freshStore();
  const admin = { userId: "admin-1", email: "admin@real3drender.com" };
  const deps = { requireAdmin: async () => admin, credits: store, emailFor: async (id: string) => (id === "user-1" ? "user@exemple.fr" : null) };
  const post = createAdminCreditsSetHandler(deps);
  const get = createAdminCreditsListHandler(deps);
  const body = (payload: unknown) => new Request("http://localhost/api/admin/credits", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });

  assert.equal((await post(body({ userId: "user-1", credits: 1240, note: "Offre de lancement" }))).status, 200);
  assert.equal((await store.get("user-1")).balance, 1240);
  assert.equal((await post(body({ userId: "user-1", credits: -40 }))).status, 200);
  assert.equal((await store.get("user-1")).balance, 1200);

  // Refus : compte inconnu, mouvement nul, mouvement démesuré.
  assert.equal((await post(body({ userId: "inconnu", credits: 10 }))).status, 404);
  assert.equal((await post(body({ userId: "user-1", credits: 0 }))).status, 400);
  assert.equal((await post(body({ userId: "user-1", credits: MAX_CREDIT_MOVEMENT + 1 }))).status, 400);

  // Chaque mouvement porte l'administrateur qui l'a fait.
  const account = await store.get("user-1");
  assert.deepEqual(account.entries.map((entry) => entry.actor), ["admin-1", "admin-1"]);
  assert.equal(account.entries[1].note, "Offre de lancement");

  // Lecture du ledger d'un compte, et liste des comptes crédités.
  const detail = await (await get(new Request("http://localhost/api/admin/credits?userId=user-1"))).json();
  assert.equal(detail.balance, 1200);
  assert.equal(detail.email, "user@exemple.fr");
  const list = await (await get(new Request("http://localhost/api/admin/credits"))).json();
  assert.equal(list.accounts.length, 1);

  // Un non-administrateur ne voit rien et ne peut rien changer.
  const forbidden = { ...deps, requireAdmin: async () => { throw new ForbiddenError(); } };
  assert.equal((await createAdminCreditsSetHandler(forbidden)(body({ userId: "user-1", credits: 10 }))).status, 403);
  assert.equal((await createAdminCreditsListHandler(forbidden)(new Request("http://localhost/api/admin/credits"))).status, 403);
  assert.equal((await store.get("user-1")).balance, 1200);
});

test("compte : le solde renvoyé est TOUJOURS celui de la session, jamais d'un identifiant reçu", async () => {
  const { createAccountCreditsHandler } = await import("../src/lib/credits/credit-handler.ts");
  const { AuthError } = await import("../src/lib/auth/errors.ts");
  const asked: string[] = [];
  const handler = createAccountCreditsHandler({
    requireUser: async () => ({ userId: "user-1", email: "user@exemple.fr" }),
    snapshot: async (userId) => { asked.push(userId); return { balance: 80, held: 0, entries: [], capabilities: [], period: "2026-09" }; },
  });
  const payload = await (await handler(new Request("https://local/test"))).json();
  assert.equal(payload.balance, 80);
  assert.deepEqual(asked, ["user-1"]);

  const anonymous = createAccountCreditsHandler({ requireUser: async () => { throw new AuthError(); }, snapshot: async () => { throw new Error("jamais appelé"); } });
  assert.equal((await anonymous(new Request("https://local/test"))).status, 401);
});
