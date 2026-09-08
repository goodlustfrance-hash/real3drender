// Ticket « PAIEMENT RÉEL + ACHAT DE CRÉDITS » — 6 tests ciblés, en mode TEST uniquement.
// Aucun appel réseau : le fournisseur est remplacé par un double, et les événements de webhook sont
// signés localement avec le même algorithme que Stripe. Aucun paiement réel n'est effectué.
import test from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { createFileBillingStore } from "../src/lib/billing/billing-store.ts";
import { createFileCreditStore } from "../src/lib/credits/credit-store.ts";
import { createCheckoutHandler, createStripeWebhookHandler, createAdminBillingListHandler, createBillingOverviewHandler, toPurchaseView } from "../src/lib/billing/billing-handler.ts";
import { applyStripeEvent, settlePurchase, PURCHASE_ACTOR } from "../src/lib/billing/purchase-service.ts";
import { verifyStripeSignature, stripeMode, stripeStatus } from "../src/lib/billing/stripe.ts";
import type { StripeClient, StripeConfig } from "../src/lib/billing/stripe.ts";
import type { CreditPack } from "../src/lib/billing/credit-packs.ts";

const USER = { userId: "buyer-1", email: "buyer@real3drender.test" };
const CONFIG: StripeConfig = { secretKey: "sk_test_deadbeef", webhookSecret: "whsec_test_secret", mode: "test" };
const SESSION_ID = "cs_test_session_001";

async function harness() {
  const dir = await mkdtemp(join(tmpdir(), "r3d-billing-"));
  const billing = createFileBillingStore(join(dir, "billing"));
  const credits = createFileCreditStore(join(dir, "credits"));
  const created: { amountCents: number; currency: string; metadata: Record<string, string> }[] = [];
  const client: StripeClient = {
    async createCheckoutSession(input) {
      created.push({ amountCents: input.amountCents, currency: input.currency, metadata: input.metadata });
      return { id: SESSION_ID, url: "https://checkout.stripe.test/pay/cs_test_session_001", amountTotal: input.amountCents, currency: input.currency, status: "open", paymentStatus: "unpaid" };
    },
    async getCheckoutSession() { return { id: SESSION_ID, url: "", amountTotal: null, currency: null, status: "complete", paymentStatus: "paid" }; },
  };
  const stripe = () => ({ client, config: CONFIG });
  const deps = { billing, credits, stripe, appUrl: () => "https://real3drender.test", requireUser: async () => USER, emailFor: async () => USER.email };
  const pack = await billing.savePack({ id: "pack_std", name: "Pack Standard", credits: 500, priceCents: 4900, currency: "EUR", active: true, order: 1 } as Omit<CreditPack, "createdAt" | "updatedAt">);
  return { dir, billing, credits, deps, created, pack, client };
}

/** Signe une charge utile exactement comme Stripe : HMAC-SHA256 de `<t>.<corps brut>`. */
function sign(rawBody: string, secret = CONFIG.webhookSecret, at = Math.floor(Date.now() / 1000)): string {
  return `t=${at},v1=${createHmac("sha256", secret).update(`${at}.${rawBody}`, "utf8").digest("hex")}`;
}
function eventBody(type: string, overrides: Record<string, unknown> = {}, id = "evt_test_1"): string {
  return JSON.stringify({ id, type, livemode: false, data: { object: { id: SESSION_ID, client_reference_id: USER.userId, payment_status: "paid", amount_total: 4900, currency: "eur", payment_intent: "pi_test_001", metadata: { userId: USER.userId, packId: "pack_std", credits: "500" }, ...overrides } } });
}
const post = (rawBody: string, signature: string | null) =>
  new Request("https://real3drender.test/api/billing/webhook", { method: "POST", body: rawBody, headers: signature ? { "stripe-signature": signature } : {} });

// --- 1 ---------------------------------------------------------------------------------------
test("checkout : le montant vient du SERVEUR, jamais du navigateur", async () => {
  const { dir, deps, created, billing } = await harness();
  const handler = createCheckoutHandler(deps);

  // Le client tente d'imposer son prix, ses crédits et son montant : tout est ignoré.
  const response = await handler(new Request("https://real3drender.test/api/billing/checkout", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ packId: "pack_std", priceCents: 1, credits: 999999, amountCents: 1, currency: "USD" }),
  }));
  assert.equal(response.status, 200);
  assert.equal(created.length, 1);
  assert.equal(created[0].amountCents, 4900, "le montant facturé est celui de la grille serveur");
  assert.equal(created[0].currency, "EUR");
  assert.equal(created[0].metadata.credits, "500");

  // La transaction est enregistrée EN ATTENTE : rien n'est crédité à la création de la session.
  const purchase = await billing.getPurchase(SESSION_ID);
  assert.equal(purchase?.status, "pending");
  assert.equal(purchase?.amountCents, 4900);
  assert.equal(purchase?.credits, 500);
  assert.equal(purchase?.mode, "test");
  assert.equal((await deps.credits.get(USER.userId)).balance, 0, "aucun crédit avant paiement");

  // Un pack inconnu ou désactivé n'ouvre aucune session.
  assert.equal((await handler(new Request("https://x/", { method: "POST", body: JSON.stringify({ packId: "pack_absent" }) }))).status, 404);
  await billing.savePack({ id: "pack_std", name: "Pack Standard", credits: 500, priceCents: 4900, currency: "EUR", active: false, order: 1 } as Omit<CreditPack, "createdAt" | "updatedAt">);
  assert.equal((await handler(new Request("https://x/", { method: "POST", body: JSON.stringify({ packId: "pack_std" }) }))).status, 404);
  assert.equal(created.length, 1, "aucune session supplémentaire n'a été créée");
  await rm(dir, { recursive: true, force: true });
});

// --- 2 ---------------------------------------------------------------------------------------
test("webhook signé : paiement réussi → crédits ajoutés une fois, ligne « Achat de crédits » au ledger", async () => {
  const { dir, deps, billing, credits } = await harness();
  await createCheckoutHandler(deps)(new Request("https://x/", { method: "POST", body: JSON.stringify({ packId: "pack_std" }) }));
  const webhook = createStripeWebhookHandler(deps);

  // Signature absente ou fausse : refus, et surtout AUCUN crédit.
  const body = eventBody("checkout.session.completed");
  assert.equal((await webhook(post(body, null))).status, 400);
  assert.equal((await webhook(post(body, "t=1,v1=deadbeef"))).status, 400);
  assert.equal((await webhook(post(body, sign(body, "whsec_mauvais_secret")))).status, 400);
  assert.equal((await credits.get(USER.userId)).balance, 0, "une signature invalide ne crédite jamais");

  const ok = await webhook(post(body, sign(body)));
  assert.equal(ok.status, 200);
  assert.equal((await ok.json()).outcome, "credited");

  const account = await credits.get(USER.userId);
  assert.equal(account.balance, 500);
  const entry = account.entries[0];
  assert.equal(entry.kind, "grant");
  assert.equal(entry.credits, 500);
  assert.equal(entry.balanceAfter, 500);
  assert.match(entry.note ?? "", /Achat de crédits/);
  assert.equal(entry.reference, SESSION_ID, "la ligne porte la référence du paiement");
  assert.equal(entry.actor, PURCHASE_ACTOR, "l'acteur est le système, pas un administrateur");

  const purchase = await billing.getPurchase(SESSION_ID);
  assert.equal(purchase?.status, "paid");
  assert.ok(purchase?.creditedAt);
  assert.equal(purchase?.paymentReference, "pi_test_001");
  await rm(dir, { recursive: true, force: true });
});

// --- 3 ---------------------------------------------------------------------------------------
test("webhook rejoué 10 fois, et en parallèle : aucun crédit supplémentaire, une seule ligne", async () => {
  const { dir, deps, credits } = await harness();
  await createCheckoutHandler(deps)(new Request("https://x/", { method: "POST", body: JSON.stringify({ packId: "pack_std" }) }));
  const webhook = createStripeWebhookHandler(deps);
  const body = eventBody("checkout.session.completed");

  assert.equal((await (await webhook(post(body, sign(body)))).json()).outcome, "credited");
  // Rejeux séquentiels, puis rejeux SIMULTANÉS (Stripe peut livrer en parallèle), et enfin un
  // second identifiant d'événement portant la même session — c'est la transaction qui fait foi,
  // pas l'identifiant d'événement.
  //
  // On vérifie le VERDICT, pas seulement le solde : un rejeu doit être reconnu comme « déjà
  // crédité » par l'état de la transaction. Sans cette assertion, retirer cette première barrière
  // passerait inaperçu — l'idempotence du ledger rattraperait le solde en silence, et le produit
  // n'aurait plus qu'une seule protection là où il en faut deux (voir purchase-service.ts).
  for (let index = 0; index < 5; index += 1) {
    const replay = await webhook(post(body, sign(body)));
    assert.equal((await replay.json()).outcome, "already-credited", "un rejeu doit être arrêté par l'état de la transaction");
  }
  await Promise.all(Array.from({ length: 5 }, () => webhook(post(body, sign(body)))));
  const other = eventBody("checkout.session.completed", {}, "evt_test_autre");
  assert.equal((await (await webhook(post(other, sign(other)))).json()).outcome, "already-credited");

  const account = await credits.get(USER.userId);
  assert.equal(account.balance, 500, `solde ${account.balance} au lieu de 500`);
  assert.equal(account.entries.filter((entry) => entry.kind === "grant").length, 1, "une seule attribution doit exister");
  await rm(dir, { recursive: true, force: true });
});

// --- 4 ---------------------------------------------------------------------------------------
test("annulation et échec : 0 crédit, et un achat déjà honoré n'est jamais défait", async () => {
  const { dir, deps, billing, credits } = await harness();
  await createCheckoutHandler(deps)(new Request("https://x/", { method: "POST", body: JSON.stringify({ packId: "pack_std" }) }));
  const webhook = createStripeWebhookHandler(deps);

  const expired = eventBody("checkout.session.expired", { payment_status: "unpaid" }, "evt_expired");
  assert.equal((await webhook(post(expired, sign(expired)))).status, 200);
  assert.equal((await credits.get(USER.userId)).balance, 0);
  assert.equal((await billing.getPurchase(SESSION_ID))?.status, "cancelled");

  // Un paiement « complété » mais non encaissé ne crédite rien non plus.
  const unpaid = eventBody("checkout.session.completed", { payment_status: "unpaid" }, "evt_unpaid");
  await webhook(post(unpaid, sign(unpaid)));
  assert.equal((await credits.get(USER.userId)).balance, 0, "payment_status ≠ paid ne crédite jamais");

  // Puis le paiement aboutit réellement : la transaction annulée peut encore être honorée.
  const paid = eventBody("checkout.session.completed", {}, "evt_paid_later");
  await webhook(post(paid, sign(paid)));
  assert.equal((await credits.get(USER.userId)).balance, 500);

  // Une expiration livrée APRÈS le paiement ne doit pas retirer les crédits ni changer le statut.
  await webhook(post(expired, sign(expired)));
  assert.equal((await billing.getPurchase(SESSION_ID))?.status, "paid");
  assert.equal((await credits.get(USER.userId)).balance, 500);
  await rm(dir, { recursive: true, force: true });
});

// --- 5 ---------------------------------------------------------------------------------------
test("historique : achats séparés des crédits, côté utilisateur et côté admin, sans donnée Stripe inutile", async () => {
  const { dir, deps, billing, credits } = await harness();
  await createCheckoutHandler(deps)(new Request("https://x/", { method: "POST", body: JSON.stringify({ packId: "pack_std" }) }));
  const body = eventBody("checkout.session.completed");
  await createStripeWebhookHandler(deps)(post(body, sign(body)));

  const overview = await (await createBillingOverviewHandler(deps)()).json() as { packs: CreditPack[]; purchases: ReturnType<typeof toPurchaseView>[]; payment: { available: boolean; mode: string } };
  assert.equal(overview.purchases.length, 1);
  const view = overview.purchases[0];
  assert.deepEqual(
    [view.packName, view.credits, view.amountCents, view.currency, view.status, view.mode],
    ["Pack Standard", 500, 4900, "EUR", "paid", "test"],
  );
  assert.equal(view.reference, "pi_test_001");
  assert.equal(overview.payment.available, true);
  assert.equal(overview.payment.mode, "test");
  // Aucune clé, aucun objet interne du fournisseur ne transite vers l'interface.
  const serialized = JSON.stringify(overview);
  assert.ok(!serialized.includes("sk_test"), "aucune clé secrète ne doit sortir");
  assert.ok(!serialized.includes("whsec"), "aucun secret de webhook ne doit sortir");
  assert.ok(!/"customer"|"payment_method"|"charges"/.test(serialized));

  // Côté admin : la même transaction, plus l'utilisateur — et un statut Stripe en booléens.
  const admin = await (await createAdminBillingListHandler({ requireAdmin: async () => USER, billing, emailFor: async () => USER.email, env: { STRIPE_SECRET_KEY: "sk_test_x", STRIPE_WEBHOOK_SECRET: "whsec_x" } as unknown as NodeJS.ProcessEnv })()).json() as { transactions: { user: string; status: string; credits: number }[]; stripe: { configured: boolean; mode: string } };
  assert.equal(admin.transactions.length, 1);
  assert.equal(admin.transactions[0].user, USER.email);
  assert.equal(admin.transactions[0].status, "paid");
  assert.equal(admin.stripe.configured, true);
  assert.equal(admin.stripe.mode, "test");
  assert.ok(!JSON.stringify(admin.stripe).includes("sk_test_x"), "le statut ne contient jamais la clé");

  // L'historique des CRÉDITS et celui des ACHATS restent deux listes distinctes.
  const ledger = await credits.get(USER.userId);
  assert.equal(ledger.entries.length, 1);
  assert.equal((await billing.listPurchases(USER.userId)).length, 1);
  assert.equal((await billing.listPurchases("quelqu-un-d-autre")).length, 0, "les achats d'un compte ne fuient jamais vers un autre");
  await rm(dir, { recursive: true, force: true });
});

// --- 6 ---------------------------------------------------------------------------------------
test("reprise idempotente : panne du ledger, puis panne entre l'écriture du ledger et celle du statut", async () => {
  const { dir, billing, credits, deps } = await harness();
  await createCheckoutHandler(deps)(new Request("https://x/", { method: "POST", body: JSON.stringify({ packId: "pack_std" }) }));

  // (a) Le ledger est momentanément indisponible : rien n'est marqué payé, et Stripe doit rejouer.
  const failing = { grant: async () => { throw new Error("compte verrouillé"); } };
  const retry = await settlePurchase({ billing, credits: failing as never }, { purchaseId: SESSION_ID, paymentStatus: "paid", eventId: "evt_1" });
  assert.equal(retry.status, "retry");
  assert.equal((await billing.getPurchase(SESSION_ID))?.status, "pending", "un paiement encaissé ne se perd pas : la transaction reste reprenable");
  assert.equal((await credits.get(USER.userId)).balance, 0);
  const body = eventBody("checkout.session.completed");
  assert.equal((await createStripeWebhookHandler({ ...deps, credits: failing as never })(post(body, sign(body)))).status, 500, "le webhook demande explicitement un rejeu");

  // (b) Reprise normale : le rejeu suivant crédite, une fois.
  assert.equal((await settlePurchase({ billing, credits }, { purchaseId: SESSION_ID, paymentStatus: "paid", eventId: "evt_1" })).status, "credited");
  assert.equal((await credits.get(USER.userId)).balance, 500);

  // (c) Panne SIMULÉE entre l'inscription au ledger et l'écriture du statut : on remet la
  // transaction en attente alors que les crédits sont déjà là. Le rejeu ne doit pas recréditer —
  // c'est l'idempotence par référence, côté ledger, qui l'arrête.
  await billing.mutatePurchase(SESSION_ID, async (purchase) => {
    const reverted = { ...purchase, status: "pending" as const };
    delete reverted.creditedAt;
    return { purchase: reverted, result: null };
  });
  assert.equal((await settlePurchase({ billing, credits }, { purchaseId: SESSION_ID, paymentStatus: "paid", eventId: "evt_1" })).status, "credited");
  const account = await credits.get(USER.userId);
  assert.equal(account.balance, 500, `solde ${account.balance} : le rejeu après panne a crédité deux fois`);
  assert.equal(account.entries.filter((entry) => entry.kind === "grant").length, 1);

  // Garde-fous du fournisseur : fenêtre temporelle, mode, et détection test/production.
  const old = sign(body, CONFIG.webhookSecret, Math.floor(Date.now() / 1000) - 3600);
  assert.deepEqual(verifyStripeSignature(body, old, CONFIG.webhookSecret), { ok: false, reason: "TIMESTAMP" });
  const live = JSON.stringify({ ...JSON.parse(body), livemode: true });
  const liveResponse = await createStripeWebhookHandler(deps)(post(live, sign(live)));
  assert.equal((await liveResponse.json()).ignored, "mode-mismatch", "un événement de production n'est pas traité par un serveur en mode test");
  assert.equal(stripeMode("sk_live_x"), "live");
  assert.equal(stripeMode("pk_test_x"), null, "une clé publiable n'est pas une clé serveur");
  assert.equal(stripeStatus({} as unknown as NodeJS.ProcessEnv).configured, false);
  await applyStripeEvent({ billing, credits }, { id: "evt", type: "customer.created", sessionId: null, clientReferenceId: null, metadata: {}, amountTotal: null, currency: null, paymentStatus: null, paymentIntentId: null, livemode: false });
  assert.equal((await credits.get(USER.userId)).balance, 500, "un événement hors sujet ne touche à rien");
  await rm(dir, { recursive: true, force: true });
});
