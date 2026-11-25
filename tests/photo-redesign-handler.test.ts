import assert from "node:assert/strict";
import test from "node:test";
import { createPhotoRedesignHandler, PHOTO_REDESIGN_LIMIT } from "../src/lib/photo-redesign/photo-redesign-handler.ts";
import { createRateLimiter } from "../src/lib/ai-guard/rate-limiter.ts";
import { AuthError, EmailNotVerifiedError } from "../src/lib/auth/errors.ts";
import type { AuthenticatedUser } from "../src/lib/auth/users.ts";
import type { PhotoRedesignProvider, PhotoRedesignResult } from "../src/lib/photo-redesign/types.ts";
import type { PhotoRedesignProposal } from "../src/lib/projects/project-types.ts";

const USER: AuthenticatedUser = { userId: "user-1", email: "user@example.com" };
const authenticated = async () => USER;
const unauthenticated = async () => { throw new AuthError(); };
const unverified = async () => { throw new EmailNotVerifiedError(); };
const NOOP_LOG = () => {};
const alwaysAllowQuota = async () => ({ allowed: true, used: 1, limit: 999, remaining: 998, period: "2026-01" });
const zeroStorage = async () => 0;

const PHOTO = "data:image/jpeg;base64,/9j/aaaa-vraie-photo-secrete";
const VALID_BODY = { photo: PHOTO, prompt: "Transforme cette pièce en salon contemporain chaleureux, bois naturel, travertin, canapé beige et lumière indirecte" };

function fakeProjects(behavior: "owned-photo" | "owned-plan" | "not-found") {
  const getForUserCalls: Array<{ id: string; userId: string }> = [];
  const appendCalls: Array<{ id: string; userId: string; photo: string; proposal: PhotoRedesignProposal }> = [];
  return {
    getForUserCalls,
    appendCalls,
    async getForUser(id: string, userId: string) {
      getForUserCalls.push({ id, userId });
      if (behavior === "not-found") return null;
      return { sourceType: behavior === "owned-photo" ? "photo" : "plan-analysis" };
    },
    async appendPhotoProposal(id: string, userId: string, params: { photo: string; proposal: PhotoRedesignProposal }) {
      appendCalls.push({ id, userId, ...params });
      return { photo: params.photo, photoProposals: [params.proposal] };
    },
  };
}

function fakeProjectsFailingToSave() {
  const base = fakeProjects("owned-photo");
  return { ...base, appendPhotoProposal: async () => { throw new Error("disque indisponible"); } };
}

function providerReturning(result: PhotoRedesignResult, model = "test-model"): () => PhotoRedesignProvider { return () => ({ providerName: "openrouter", model, async redesign() { return result; } }); }
function providerThrowing(error: Error): () => PhotoRedesignProvider { return () => ({ async redesign() { throw error; } }); }

function request(id: string, body: unknown): Request { return new Request(`http://localhost/api/projects/${id}/photo-redesign`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }); }
function context(id: string) { return { params: Promise.resolve({ id }) }; }
const alwaysAllow = createRateLimiter().rateLimit;

test("utilisateur non authentifié : 401, aucun projet ni fournisseur sollicité", async () => {
  const projects = fakeProjects("owned-photo");
  const handler = createPhotoRedesignHandler({ requireUser: unauthenticated, rateLimit: alwaysAllow, consumeQuota: alwaysAllowQuota, getStorageBytes: zeroStorage, providerFactory: providerReturning({ image: "data:image/png;base64,x" }), log: NOOP_LOG, projects });
  const response = await handler(request("project-1", VALID_BODY), context("project-1"));
  assert.equal(response.status, 401);
  assert.equal(projects.getForUserCalls.length, 0);
});

test("utilisateur authentifié mais email non vérifié : 403 EMAIL_NOT_VERIFIED, aucun projet ni fournisseur sollicité", async () => {
  const projects = fakeProjects("owned-photo");
  const handler = createPhotoRedesignHandler({ requireUser: unverified, rateLimit: alwaysAllow, consumeQuota: alwaysAllowQuota, getStorageBytes: zeroStorage, providerFactory: providerReturning({ image: "data:image/png;base64,x" }), log: NOOP_LOG, projects });
  const response = await handler(request("project-1", VALID_BODY), context("project-1"));
  assert.equal(response.status, 403);
  assert.equal((await response.json()).code, "EMAIL_NOT_VERIFIED");
  assert.equal(projects.getForUserCalls.length, 0);
});

test("projet inexistant ou appartenant à un autre utilisateur : 404 identique dans les deux cas", async () => {
  const projects = fakeProjects("not-found");
  const handler = createPhotoRedesignHandler({ requireUser: authenticated, rateLimit: alwaysAllow, consumeQuota: alwaysAllowQuota, getStorageBytes: zeroStorage, providerFactory: providerReturning({ image: "data:image/png;base64,x" }), log: NOOP_LOG, projects });
  const response = await handler(request("project-x", VALID_BODY), context("project-x"));
  assert.equal(response.status, 404);
  assert.equal((await response.json()).code, "PROJECT_NOT_FOUND");
});

test("projet 'plan-analysis' (pas un projet photo) : 400 PROJECT_NOT_PHOTO, aucun appel fournisseur — jamais de redesign sur le mauvais parcours", async () => {
  let providerCalled = false;
  const handler = createPhotoRedesignHandler({ requireUser: authenticated, rateLimit: alwaysAllow, consumeQuota: alwaysAllowQuota, getStorageBytes: zeroStorage, providerFactory: () => { providerCalled = true; return providerReturning({ image: "x" })(); }, log: NOOP_LOG, projects: fakeProjects("owned-plan") });
  const response = await handler(request("project-1", VALID_BODY), context("project-1"));
  assert.equal(response.status, 400);
  assert.equal((await response.json()).code, "PROJECT_NOT_PHOTO");
  assert.equal(providerCalled, false);
});

test("provider non configuré : 503 PHOTO_REDESIGN_PROVIDER_NOT_CONFIGURED, jamais un redesign simulé", async () => {
  const handler = createPhotoRedesignHandler({ requireUser: authenticated, rateLimit: alwaysAllow, consumeQuota: alwaysAllowQuota, getStorageBytes: zeroStorage, providerFactory: () => null, log: NOOP_LOG, projects: fakeProjects("owned-photo") });
  const response = await handler(request("project-1", VALID_BODY), context("project-1"));
  assert.equal(response.status, 503);
  assert.equal((await response.json()).code, "PHOTO_REDESIGN_PROVIDER_NOT_CONFIGURED");
});

test("photo trop volumineuse : 400 PHOTO_REDESIGN_INVALID_INPUT, aucun appel provider", async () => {
  let providerCalled = false;
  const oversized = `data:image/jpeg;base64,${"A".repeat(12 * 1024 * 1024)}`;
  const handler = createPhotoRedesignHandler({ requireUser: authenticated, rateLimit: alwaysAllow, consumeQuota: alwaysAllowQuota, getStorageBytes: zeroStorage, providerFactory: () => { providerCalled = true; return providerReturning({ image: "x" })(); }, log: NOOP_LOG, projects: fakeProjects("owned-photo") });
  const response = await handler(request("project-1", { ...VALID_BODY, photo: oversized }), context("project-1"));
  assert.equal(response.status, 400);
  assert.equal((await response.json()).code, "PHOTO_REDESIGN_INVALID_INPUT");
  assert.equal(providerCalled, false);
});

test("succès : proposition renvoyée et persistée via appendPhotoProposal avec le bon userId/projectId/photo", async () => {
  const result: PhotoRedesignResult = { image: "data:image/png;base64,generated", providerName: "openrouter", model: "google/gemini-3.1-flash-image" };
  const projects = fakeProjects("owned-photo");
  const handler = createPhotoRedesignHandler({ requireUser: authenticated, rateLimit: alwaysAllow, consumeQuota: alwaysAllowQuota, getStorageBytes: zeroStorage, providerFactory: providerReturning(result), log: NOOP_LOG, projects });
  const response = await handler(request("project-1", VALID_BODY), context("project-1"));
  assert.equal(response.status, 200);
  const payload = await response.json();
  assert.equal(payload.proposal.image, result.image);
  assert.equal(payload.proposal.prompt, VALID_BODY.prompt);
  assert.equal(payload.saved, true);
  assert.equal(projects.appendCalls.length, 1);
  assert.equal(projects.appendCalls[0].id, "project-1");
  assert.equal(projects.appendCalls[0].userId, "user-1");
  assert.equal(projects.appendCalls[0].photo, PHOTO);
});

test("basedOnVersionId (étape 'Photo Studio V1') est reporté tel quel dans la proposition persistée, comme lignage d'affichage", async () => {
  // Limiteur DÉDIÉ, jamais le compteur partagé `alwaysAllow` (voir "quota dépassé" plus bas) : ce
  // test ne doit jamais consommer le budget d'un autre test de ce fichier.
  const projects = fakeProjects("owned-photo");
  const handler = createPhotoRedesignHandler({ requireUser: authenticated, rateLimit: createRateLimiter().rateLimit, consumeQuota: alwaysAllowQuota, getStorageBytes: zeroStorage, providerFactory: providerReturning({ image: "data:image/png;base64,x" }), log: NOOP_LOG, projects });
  await handler(request("project-1", { ...VALID_BODY, basedOnVersionId: "version-1" }), context("project-1"));
  assert.equal(projects.appendCalls[0].proposal.basedOn, "version-1");
});

test("basedOnVersionId absent (génération depuis l'originale) : basedOn vaut null, jamais undefined ou une valeur forgée", async () => {
  const projects = fakeProjects("owned-photo");
  const handler = createPhotoRedesignHandler({ requireUser: authenticated, rateLimit: createRateLimiter().rateLimit, consumeQuota: alwaysAllowQuota, getStorageBytes: zeroStorage, providerFactory: providerReturning({ image: "data:image/png;base64,x" }), log: NOOP_LOG, projects });
  await handler(request("project-1", VALID_BODY), context("project-1"));
  assert.equal(projects.appendCalls[0].proposal.basedOn, null);
});

test("zone (étape 'édition ciblée par zone') est reportée telle quelle dans la proposition persistée, zoneAction retombe sur 'change' si absente", async () => {
  const projects = fakeProjects("owned-photo");
  const handler = createPhotoRedesignHandler({ requireUser: authenticated, rateLimit: createRateLimiter().rateLimit, consumeQuota: alwaysAllowQuota, getStorageBytes: zeroStorage, providerFactory: providerReturning({ image: "data:image/png;base64,x" }), log: NOOP_LOG, projects });
  const zone = { x: 0.1, y: 0.2, width: 0.3, height: 0.3 };
  await handler(request("project-1", { ...VALID_BODY, zone }), context("project-1"));
  assert.deepEqual(projects.appendCalls[0].proposal.zone, zone);
  assert.equal(projects.appendCalls[0].proposal.zoneAction, "change");
});

test("zoneAction explicite ('remove') est reportée telle quelle avec la zone", async () => {
  const projects = fakeProjects("owned-photo");
  const handler = createPhotoRedesignHandler({ requireUser: authenticated, rateLimit: createRateLimiter().rateLimit, consumeQuota: alwaysAllowQuota, getStorageBytes: zeroStorage, providerFactory: providerReturning({ image: "data:image/png;base64,x" }, "google/gemini-2.5-flash-image"), log: NOOP_LOG, projects });
  const zone = { x: 0.1, y: 0.2, width: 0.3, height: 0.3 };
  const response = await handler(request("project-1", { ...VALID_BODY, zone, zoneAction: "remove" }), context("project-1"));
  assert.equal(response.status, 200);
  assert.equal(projects.appendCalls[0].proposal.zoneAction, "remove");
});

test("aucune zone transmise : la proposition n'a ni `zone` ni `zoneAction` (comportement historique inchangé)", async () => {
  const projects = fakeProjects("owned-photo");
  const handler = createPhotoRedesignHandler({ requireUser: authenticated, rateLimit: createRateLimiter().rateLimit, consumeQuota: alwaysAllowQuota, getStorageBytes: zeroStorage, providerFactory: providerReturning({ image: "data:image/png;base64,x" }), log: NOOP_LOG, projects });
  await handler(request("project-1", VALID_BODY), context("project-1"));
  assert.equal("zone" in projects.appendCalls[0].proposal, false);
  assert.equal("zoneAction" in projects.appendCalls[0].proposal, false);
});

test("une zone hors cadre (déborde de l'image) : 400 PHOTO_REDESIGN_INVALID_INPUT, aucune génération réelle, aucune persistance", async () => {
  // La validation de la zone a lieu DANS le service (isValidPhotoRedesignInput), après que le
  // provider a déjà été résolu par le handler (voir photo-redesign-handler.ts) — c'est bien l'appel
  // RÉEL de redesign() (celui qui appellerait le fournisseur) qui ne doit jamais avoir lieu, pas la
  // simple résolution du provider.
  let redesignCalled = false;
  const projects = fakeProjects("owned-photo");
  const handler = createPhotoRedesignHandler({ requireUser: authenticated, rateLimit: createRateLimiter().rateLimit, consumeQuota: alwaysAllowQuota, getStorageBytes: zeroStorage, providerFactory: () => ({ providerName: "openrouter", model: "test-model", async redesign() { redesignCalled = true; return { image: "x" }; } }), log: NOOP_LOG, projects });
  const response = await handler(request("project-1", { ...VALID_BODY, zone: { x: 0.8, y: 0, width: 0.5, height: 0.5 } }), context("project-1"));
  assert.equal(response.status, 400);
  assert.equal((await response.json()).code, "PHOTO_REDESIGN_INVALID_INPUT");
  assert.equal(redesignCalled, false);
  assert.equal(projects.appendCalls.length, 0);
});

test("une zone mal formée (pas un objet exploitable) est ignorée silencieusement : traitée comme 'aucune zone', même principe déjà appliqué à `prompt`/`photo`", async () => {
  const projects = fakeProjects("owned-photo");
  const handler = createPhotoRedesignHandler({ requireUser: authenticated, rateLimit: createRateLimiter().rateLimit, consumeQuota: alwaysAllowQuota, getStorageBytes: zeroStorage, providerFactory: providerReturning({ image: "data:image/png;base64,x" }), log: NOOP_LOG, projects });
  const response = await handler(request("project-1", { ...VALID_BODY, zone: "pas-une-zone" }), context("project-1"));
  assert.equal(response.status, 200);
  assert.equal("zone" in projects.appendCalls[0].proposal, false);
});

// --- product (étape "Produit → Pièce") ---

const PRODUCT_IMAGE = "data:image/jpeg;base64,/9j/aaaa-vraie-photo-du-canape-secrete";

test("un produit fourni SANS consigne (prompt vide) : 200, 'consigne facultative' honorée par le handler comme par le service", async () => {
  const projects = fakeProjects("owned-photo");
  const handler = createPhotoRedesignHandler({ requireUser: authenticated, rateLimit: createRateLimiter().rateLimit, consumeQuota: alwaysAllowQuota, getStorageBytes: zeroStorage, providerFactory: providerReturning({ image: "data:image/png;base64,x" }), log: NOOP_LOG, projects });
  const response = await handler(request("project-1", { photo: PHOTO, prompt: "", product: { image: PRODUCT_IMAGE } }), context("project-1"));
  assert.equal(response.status, 200);
  assert.equal(projects.appendCalls.length, 1);
});

test("un produit SANS image : 400 PHOTO_REDESIGN_INVALID_INPUT ('image produit obligatoire'), aucune génération réelle", async () => {
  let redesignCalled = false;
  const handler = createPhotoRedesignHandler({ requireUser: authenticated, rateLimit: createRateLimiter().rateLimit, consumeQuota: alwaysAllowQuota, getStorageBytes: zeroStorage, providerFactory: () => ({ providerName: "openrouter", model: "test-model", async redesign() { redesignCalled = true; return { image: "x" }; } }), log: NOOP_LOG, projects: fakeProjects("owned-photo") });
  const response = await handler(request("project-1", { photo: PHOTO, prompt: "", product: {} }), context("project-1"));
  assert.equal(response.status, 400);
  assert.equal((await response.json()).code, "PHOTO_REDESIGN_INVALID_INPUT");
  assert.equal(redesignCalled, false);
});

test("un produit avec un type MIME invalide : 400 PHOTO_REDESIGN_INVALID_INPUT", async () => {
  const handler = createPhotoRedesignHandler({ requireUser: authenticated, rateLimit: createRateLimiter().rateLimit, consumeQuota: alwaysAllowQuota, getStorageBytes: zeroStorage, providerFactory: providerReturning({ image: "x" }), log: NOOP_LOG, projects: fakeProjects("owned-photo") });
  const response = await handler(request("project-1", { photo: PHOTO, prompt: "", product: { image: "data:image/gif;base64,x" } }), context("project-1"));
  assert.equal(response.status, 400);
  assert.equal((await response.json()).code, "PHOTO_REDESIGN_INVALID_INPUT");
});

test("un produit trop volumineux : 400 PHOTO_REDESIGN_INVALID_INPUT, même plafond que la photo de la pièce", async () => {
  const oversized = `data:image/jpeg;base64,${"A".repeat(12 * 1024 * 1024)}`;
  const handler = createPhotoRedesignHandler({ requireUser: authenticated, rateLimit: createRateLimiter().rateLimit, consumeQuota: alwaysAllowQuota, getStorageBytes: zeroStorage, providerFactory: providerReturning({ image: "x" }), log: NOOP_LOG, projects: fakeProjects("owned-photo") });
  const response = await handler(request("project-1", { photo: PHOTO, prompt: "", product: { image: oversized } }), context("project-1"));
  assert.equal(response.status, 400);
  assert.equal((await response.json()).code, "PHOTO_REDESIGN_INVALID_INPUT");
});

test("produit + identifiants catalogue (brandId/productId/variantId/sku) : reportés tels quels sur la proposition persistée, jamais l'image du produit", async () => {
  const projects = fakeProjects("owned-photo");
  const handler = createPhotoRedesignHandler({ requireUser: authenticated, rateLimit: createRateLimiter().rateLimit, consumeQuota: alwaysAllowQuota, getStorageBytes: zeroStorage, providerFactory: providerReturning({ image: "data:image/png;base64,x" }), log: NOOP_LOG, projects });
  await handler(request("project-1", { photo: PHOTO, prompt: "", product: { image: PRODUCT_IMAGE, brandId: "ikea", productId: "kivik", variantId: "beige", sku: "SKU-123" } }), context("project-1"));
  assert.deepEqual(projects.appendCalls[0].proposal.product, { brandId: "ikea", productId: "kivik", variantId: "beige", sku: "SKU-123" });
  assert.equal(JSON.stringify(projects.appendCalls[0].proposal).includes(PRODUCT_IMAGE), false);
});

test("produit SANS identifiant catalogue : la proposition porte quand même `product` (badge d'historique), vide", async () => {
  const projects = fakeProjects("owned-photo");
  const handler = createPhotoRedesignHandler({ requireUser: authenticated, rateLimit: createRateLimiter().rateLimit, consumeQuota: alwaysAllowQuota, getStorageBytes: zeroStorage, providerFactory: providerReturning({ image: "data:image/png;base64,x" }), log: NOOP_LOG, projects });
  await handler(request("project-1", { photo: PHOTO, prompt: "", product: { image: PRODUCT_IMAGE } }), context("project-1"));
  assert.deepEqual(projects.appendCalls[0].proposal.product, {});
});

test("aucun produit transmis : la proposition n'a pas de clé `product` (comportement historique inchangé)", async () => {
  const projects = fakeProjects("owned-photo");
  const handler = createPhotoRedesignHandler({ requireUser: authenticated, rateLimit: createRateLimiter().rateLimit, consumeQuota: alwaysAllowQuota, getStorageBytes: zeroStorage, providerFactory: providerReturning({ image: "data:image/png;base64,x" }), log: NOOP_LOG, projects });
  await handler(request("project-1", VALID_BODY), context("project-1"));
  assert.equal("product" in projects.appendCalls[0].proposal, false);
});

test("produit + basedOnVersionId combinés : la génération reste basée sur la version ACTIVE transmise par le client, basedOn et product coexistent intacts sur la proposition", async () => {
  const projects = fakeProjects("owned-photo");
  const handler = createPhotoRedesignHandler({ requireUser: authenticated, rateLimit: createRateLimiter().rateLimit, consumeQuota: alwaysAllowQuota, getStorageBytes: zeroStorage, providerFactory: providerReturning({ image: "data:image/png;base64,x" }), log: NOOP_LOG, projects });
  const activeVersionImage = "data:image/png;base64,version-active-de-la-piece";
  await handler(request("project-1", { photo: activeVersionImage, prompt: "", basedOnVersionId: "version-1", product: { image: PRODUCT_IMAGE } }), context("project-1"));
  assert.equal(projects.appendCalls[0].photo, activeVersionImage);
  assert.equal(projects.appendCalls[0].proposal.basedOn, "version-1");
  assert.deepEqual(projects.appendCalls[0].proposal.product, {});
});

test("un produit mal formé (pas un objet exploitable) est ignoré silencieusement : traité comme 'aucun produit', prompt redevient alors obligatoire", async () => {
  const handler = createPhotoRedesignHandler({ requireUser: authenticated, rateLimit: createRateLimiter().rateLimit, consumeQuota: alwaysAllowQuota, getStorageBytes: zeroStorage, providerFactory: providerReturning({ image: "data:image/png;base64,x" }), log: NOOP_LOG, projects: fakeProjects("owned-photo") });
  const response = await handler(request("project-1", { photo: PHOTO, prompt: "", product: "pas-un-produit" }), context("project-1"));
  assert.equal(response.status, 400);
  assert.equal((await response.json()).code, "PHOTO_REDESIGN_INVALID_INPUT");
});

test("un résultat provider invalide avec un produit fourni : géré proprement, 502 PHOTO_REDESIGN_INVALID_RESULT, aucune persistance", async () => {
  const projects = fakeProjects("owned-photo");
  const handler = createPhotoRedesignHandler({ requireUser: authenticated, rateLimit: createRateLimiter().rateLimit, consumeQuota: alwaysAllowQuota, getStorageBytes: zeroStorage, providerFactory: providerThrowing(new Error("PHOTO_REDESIGN_INVALID_RESULT")), log: NOOP_LOG, projects });
  const response = await handler(request("project-1", { photo: PHOTO, prompt: "", product: { image: PRODUCT_IMAGE } }), context("project-1"));
  assert.equal(response.status, 502);
  assert.equal((await response.json()).code, "PHOTO_REDESIGN_INVALID_RESULT");
  assert.equal(projects.appendCalls.length, 0);
});

test("un échec de PERSISTANCE de la proposition n'empêche pas de renvoyer la proposition générée (saved=false, jamais un échec affiché)", async () => {
  const result: PhotoRedesignResult = { image: "data:image/png;base64,generated" };
  const handler = createPhotoRedesignHandler({ requireUser: authenticated, rateLimit: alwaysAllow, consumeQuota: alwaysAllowQuota, getStorageBytes: zeroStorage, providerFactory: providerReturning(result), log: NOOP_LOG, projects: fakeProjectsFailingToSave() });
  const response = await handler(request("project-1", VALID_BODY), context("project-1"));
  assert.equal(response.status, 200);
  const payload = await response.json();
  assert.equal(payload.proposal.image, result.image);
  assert.equal(payload.saved, false);
});

test("le fournisseur échoue : 502 PHOTO_REDESIGN_PROVIDER_FAILED, aucun détail interne exposé", async () => {
  const handler = createPhotoRedesignHandler({ requireUser: authenticated, rateLimit: alwaysAllow, consumeQuota: alwaysAllowQuota, getStorageBytes: zeroStorage, providerFactory: providerThrowing(new Error("upstream exploded with an internal host name")), log: NOOP_LOG, projects: fakeProjects("owned-photo") });
  const response = await handler(request("project-1", VALID_BODY), context("project-1"));
  assert.equal(response.status, 502);
  const payload = await response.json();
  assert.equal(payload.code, "PHOTO_REDESIGN_PROVIDER_FAILED");
  assert.equal(payload.error.includes("upstream exploded"), false);
});

test("timeout provider : 504 PHOTO_REDESIGN_PROVIDER_TIMEOUT", async () => {
  const timeoutError = new Error("timed out"); timeoutError.name = "TimeoutError";
  const handler = createPhotoRedesignHandler({ requireUser: authenticated, rateLimit: alwaysAllow, consumeQuota: alwaysAllowQuota, getStorageBytes: zeroStorage, providerFactory: providerThrowing(timeoutError), log: NOOP_LOG, projects: fakeProjects("owned-photo") });
  const response = await handler(request("project-1", VALID_BODY), context("project-1"));
  assert.equal(response.status, 504);
});

test("résultat invalide du provider : 502 PHOTO_REDESIGN_INVALID_RESULT", async () => {
  const handler = createPhotoRedesignHandler({ requireUser: authenticated, rateLimit: alwaysAllow, consumeQuota: alwaysAllowQuota, getStorageBytes: zeroStorage, providerFactory: providerThrowing(new Error("PHOTO_REDESIGN_INVALID_RESULT")), log: NOOP_LOG, projects: fakeProjects("owned-photo") });
  const response = await handler(request("project-1", VALID_BODY), context("project-1"));
  assert.equal(response.status, 502);
  assert.equal((await response.json()).code, "PHOTO_REDESIGN_INVALID_RESULT");
});

test("quota dépassé : 429, jamais d'appel provider", async () => {
  const limiter = createRateLimiter();
  const params = { userId: "user-1", key: "photo-redesign", limit: PHOTO_REDESIGN_LIMIT, window: 1000, maxConcurrent: 1 };
  let providerCalled = false;
  const rateLimit = () => limiter.rateLimit(params);
  const handler = createPhotoRedesignHandler({ requireUser: authenticated, rateLimit, consumeQuota: alwaysAllowQuota, getStorageBytes: zeroStorage, providerFactory: () => { providerCalled = true; return providerReturning({ image: "x" })(); }, log: NOOP_LOG, projects: fakeProjects("owned-photo") });
  for (let i = 0; i < PHOTO_REDESIGN_LIMIT; i += 1) { const decision = limiter.rateLimit(params); if (decision.allowed) decision.release(); }
  const response = await handler(request("project-1", VALID_BODY), context("project-1"));
  assert.equal(response.status, 429);
  assert.equal(providerCalled, false);
});

test("journalisation d'un succès : provider/modèle/durée/succès/coût, JAMAIS la photo, le prompt de l'utilisateur ou l'image générée", async () => {
  const logCalls: Record<string, unknown>[] = [];
  const result: PhotoRedesignResult = { image: "data:image/png;base64,generated", providerName: "openrouter", model: "google/gemini-3.1-flash-image", costUsd: 0.000789 };
  const handler = createPhotoRedesignHandler({ requireUser: authenticated, rateLimit: alwaysAllow, consumeQuota: alwaysAllowQuota, getStorageBytes: zeroStorage, providerFactory: providerReturning(result), log: (entry) => logCalls.push(entry as unknown as Record<string, unknown>), projects: fakeProjects("owned-photo") });
  await handler(request("project-1", VALID_BODY), context("project-1"));
  assert.equal(logCalls.length, 1);
  const entry = logCalls[0];
  assert.equal(entry.capability, "photo-redesign");
  assert.equal(entry.success, true);
  assert.equal(entry.costUsd, 0.000789);
  assert.deepEqual(Object.keys(entry).sort(), ["capability", "costUsd", "durationMs", "model", "provider", "requestId", "success", "taskType", "timings"]);
  const serialized = JSON.stringify(entry);
  for (const forbidden of [PHOTO, VALID_BODY.prompt, result.image, "base64"]) assert.equal(serialized.includes(forbidden), false, `le log contient une donnée interdite : ${forbidden}`);
});

test("journalisation d'un succès AVEC un produit (étape 'Produit → Pièce') : jamais l'image du produit non plus", async () => {
  const logCalls: Record<string, unknown>[] = [];
  const result: PhotoRedesignResult = { image: "data:image/png;base64,generated", providerName: "openrouter", model: "google/gemini-3.1-flash-image" };
  const handler = createPhotoRedesignHandler({ requireUser: authenticated, rateLimit: createRateLimiter().rateLimit, consumeQuota: alwaysAllowQuota, getStorageBytes: zeroStorage, providerFactory: providerReturning(result), log: (entry) => logCalls.push(entry as unknown as Record<string, unknown>), projects: fakeProjects("owned-photo") });
  await handler(request("project-1", { photo: PHOTO, prompt: "", product: { image: PRODUCT_IMAGE, sku: "SKU-123" } }), context("project-1"));
  const entry = logCalls[0];
  assert.deepEqual(Object.keys(entry).sort(), ["capability", "durationMs", "model", "provider", "requestId", "success", "taskType", "timings"]);
  const serialized = JSON.stringify(entry);
  for (const forbidden of [PHOTO, PRODUCT_IMAGE, result.image, "base64", "SKU-123"]) assert.equal(serialized.includes(forbidden), false, `le log contient une donnée interdite : ${forbidden}`);
});

test("journalisation d'un échec : jamais de coût inventé, jamais de détail interne, jamais la photo ni le prompt", async () => {
  const logCalls: Record<string, unknown>[] = [];
  const handler = createPhotoRedesignHandler({ requireUser: authenticated, rateLimit: alwaysAllow, consumeQuota: alwaysAllowQuota, getStorageBytes: zeroStorage, providerFactory: providerThrowing(new Error("upstream host 10.0.0.5 refused connection")), log: (entry) => logCalls.push(entry as unknown as Record<string, unknown>), projects: fakeProjects("owned-photo") });
  await handler(request("project-1", VALID_BODY), context("project-1"));
  const entry = logCalls[0];
  assert.equal(entry.success, false);
  assert.equal(entry.errorCode, "PHOTO_REDESIGN_PROVIDER_FAILED");
  assert.equal("costUsd" in entry, false);
  const serialized = JSON.stringify(entry);
  for (const forbidden of ["10.0.0.5", PHOTO, VALID_BODY.prompt]) assert.equal(serialized.includes(forbidden), false);
});

test("une exception non catégorisée renvoie 500 générique, jamais de détail interne", async () => {
  const projects = { async getForUser() { throw new Error("panne disque inattendue avec des détails internes"); }, async appendPhotoProposal() { throw new Error("jamais atteint"); } };
  const handler = createPhotoRedesignHandler({ requireUser: authenticated, rateLimit: alwaysAllow, consumeQuota: alwaysAllowQuota, getStorageBytes: zeroStorage, providerFactory: providerReturning({ image: "x" }), log: NOOP_LOG, projects });
  const response = await handler(request("project-1", VALID_BODY), context("project-1"));
  assert.equal(response.status, 500);
  const payload = await response.json();
  assert.equal(payload.error.includes("panne disque"), false);
});

// --- Quota mensuel persistant (étape "FINAL LAUNCH BLOCKERS") : distinct du rate-limiter horaire ---

test("quota mensuel atteint : 429 QUOTA_EXCEEDED, jamais d'appel provider", async () => {
  let providerCalled = false;
  const exhaustedQuota = async () => ({ allowed: false, used: 40, limit: 40, remaining: 0, period: "2026-01" });
  const handler = createPhotoRedesignHandler({ requireUser: authenticated, rateLimit: createRateLimiter().rateLimit, consumeQuota: exhaustedQuota, getStorageBytes: zeroStorage, providerFactory: () => ({ redesign: async () => { providerCalled = true; return { image: "x" }; } }), log: NOOP_LOG, projects: fakeProjects("owned-photo") });
  const response = await handler(request("project-1", VALID_BODY), context("project-1"));
  assert.equal(response.status, 429);
  assert.equal((await response.json()).code, "QUOTA_EXCEEDED");
  assert.equal(providerCalled, false);
});

test("quota de stockage atteint : 429 STORAGE_QUOTA_EXCEEDED, ni quota d'appel ni provider ne sont sollicités", async () => {
  let providerCalled = false;
  let quotaCalled = false;
  const STORAGE_QUOTA_BYTES = 2 * 1024 * 1024 * 1024;
  const handler = createPhotoRedesignHandler({ requireUser: authenticated, rateLimit: createRateLimiter().rateLimit, consumeQuota: async () => { quotaCalled = true; return alwaysAllowQuota(); }, getStorageBytes: async () => STORAGE_QUOTA_BYTES, providerFactory: () => { providerCalled = true; return providerReturning({ image: "x" })(); }, log: NOOP_LOG, projects: fakeProjects("owned-photo") });
  const response = await handler(request("project-1", VALID_BODY), context("project-1"));
  assert.equal(response.status, 429);
  assert.equal((await response.json()).code, "STORAGE_QUOTA_EXCEEDED");
  assert.equal(providerCalled, false);
  assert.equal(quotaCalled, false);
});

test("quota consommé une seule fois, seulement quand le redesign est réellement déclenché (jamais pour un projet introuvable/non-photo)", async () => {
  let quotaCalls = 0;
  const countingQuota = async (...args: Parameters<typeof alwaysAllowQuota>) => { quotaCalls += 1; return alwaysAllowQuota(...args); };
  const notFoundHandler = createPhotoRedesignHandler({ requireUser: authenticated, rateLimit: createRateLimiter().rateLimit, consumeQuota: countingQuota, getStorageBytes: zeroStorage, providerFactory: providerReturning({ image: "x" }), log: NOOP_LOG, projects: fakeProjects("not-found") });
  await notFoundHandler(request("project-1", VALID_BODY), context("project-1"));
  assert.equal(quotaCalls, 0);

  const notPhotoHandler = createPhotoRedesignHandler({ requireUser: authenticated, rateLimit: createRateLimiter().rateLimit, consumeQuota: countingQuota, getStorageBytes: zeroStorage, providerFactory: providerReturning({ image: "x" }), log: NOOP_LOG, projects: fakeProjects("owned-plan") });
  await notPhotoHandler(request("project-1", VALID_BODY), context("project-1"));
  assert.equal(quotaCalls, 0);

  const realHandler = createPhotoRedesignHandler({ requireUser: authenticated, rateLimit: createRateLimiter().rateLimit, consumeQuota: countingQuota, getStorageBytes: zeroStorage, providerFactory: providerReturning({ image: "data:image/png;base64,x" }), log: NOOP_LOG, projects: fakeProjects("owned-photo") });
  const response = await realHandler(request("project-1", VALID_BODY), context("project-1"));
  assert.equal(response.status, 200);
  assert.equal(quotaCalls, 1);
});

test("résultat payé mais intégration rejetée : coût journalisé, aucun historique valide ni second appel", async () => {
  const projects = fakeProjects("owned-photo");
  const logs: Array<Record<string, unknown>> = [];
  let calls = 0, commits = 0, releases = 0;
  const handler = createPhotoRedesignHandler({
    requireUser: authenticated, projects, rateLimit: alwaysAllow, consumeQuota: alwaysAllowQuota, getStorageBytes: zeroStorage,
    providerFactory: () => ({ providerName: "openrouter", model: "google/gemini-2.5-flash-image", async redesign() {
      calls++;
      return { image: "data:image/png;base64,paid", costUsd: 0.04, validationFailure: "Le cadrage a changé. Résultat rejeté.", timings: { provider: 1100, integration: 20 } };
    } }), log: entry => logs.push({ ...entry }),
    credits: { reserve: async () => ({ status: "reserved", reservationId: "one", credits: 1 }), commit: async () => { commits++; }, release: async () => { releases++; } },
  });
  const response = await handler(request("project-1", VALID_BODY), context("project-1"));
  assert.equal(response.status, 502);
  assert.match((await response.json()).error, /Résultat rejeté/);
  assert.equal(projects.appendCalls.length, 0);
  assert.equal(calls, 1); assert.equal(commits, 0); assert.equal(releases, 1);
  assert.equal(logs.length, 1); assert.equal(logs[0].success, false); assert.equal(logs[0].costUsd, 0.04);
  assert.equal((logs[0].timings as Record<string, number>).provider, 1100);
  assert.equal((logs[0].timings as Record<string, number>).integration, 20);
});

for (const source of ["platform", "personal"] as const) test(`Photo réserve le modèle réellement résolu et la source ${source}`, async () => {
  const reservations: Array<{ personalKey?: boolean; model?: string }> = [];
  const model = "google/gemini-3.1-flash-image";
  const provider = providerReturning({ image: "data:image/png;base64,x", providerName: "openrouter", model }, model)();
  const handler = createPhotoRedesignHandler({
    requireUser: authenticated, rateLimit: createRateLimiter().rateLimit, consumeQuota: alwaysAllowQuota,
    getStorageBytes: zeroStorage, providerFactory: () => provider, providerFactoryFor: () => ({ provider, source }), log: NOOP_LOG, projects: fakeProjects("owned-photo"),
    credits: { reserve: async params => { reservations.push(params); return { status: "skipped", reason: "no-price", credits: 0 }; }, commit: async () => {}, release: async () => {} },
  });
  const response = await handler(request("project-1", { ...VALID_BODY, provider: "openrouter", model, source: source === "personal" ? "personal" : "credits" }), context("project-1"));
  assert.equal(response.status, 200);
  assert.equal(reservations.length, 1);
  assert.equal(reservations[0].model, model);
  assert.equal(reservations[0].personalKey, source === "personal");
});

test("invalid paid output releases held credits, is not committed and is not saved", async () => {
  const events: string[] = [];
  const projects = fakeProjects("owned-photo");
  const handler = createPhotoRedesignHandler({ requireUser: authenticated, rateLimit: createRateLimiter().rateLimit, consumeQuota: alwaysAllowQuota, getStorageBytes: zeroStorage, providerFactory: providerReturning({ image: "data:image/png;base64,x", costUsd: .04, validationFailure: "Cadrage incompatible." }), log: NOOP_LOG, projects,
    credits: {
      reserve: async () => ({ status: "reserved" as const, reservationId: "hold-photo", credits: 5 }),
      commit: async () => { events.push("commit"); },
      release: async () => { events.push("release"); },
    },
  });
  const response = await handler(request("project-1", VALID_BODY), context("project-1"));
  assert.equal(response.status, 502);
  assert.equal((await response.json()).code, "PHOTO_REDESIGN_INVALID_RESULT");
  assert.deepEqual(events, ["release"]);
  assert.equal(projects.appendCalls.length, 0);
});

test("a descendant of a reframed photo is rejected before any quota, credit or provider call", async () => {
  let calls = 0;
  const base=fakeProjects("owned-photo");
  const projects={...base,getForUser:async()=>({sourceType:"photo",photoProposals:[{id:"bad",framingChanged:{source:"1000x667",result:"864x1184"}},{id:"child",basedOn:"bad"}] as PhotoRedesignProposal[]})};
  const handler=createPhotoRedesignHandler({requireUser:authenticated,projects,rateLimit:createRateLimiter().rateLimit,consumeQuota:async()=>{calls++;return alwaysAllowQuota();},getStorageBytes:zeroStorage,providerFactory:()=>{calls++;return null;},log:NOOP_LOG});
  const response=await handler(request("project-1",{...VALID_BODY,basedOnVersionId:"child"}),context("project-1"));
  assert.equal(response.status,400);assert.match((await response.json()).error,/originale/);assert.equal(calls,0);
});
