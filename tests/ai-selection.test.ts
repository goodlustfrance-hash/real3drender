import assert from "node:assert/strict";
import test from "node:test";
import { createPhotoRedesignHandler, type PhotoProviderResolution } from "../src/lib/photo-redesign/photo-redesign-handler.ts";
import { createRateLimiter } from "../src/lib/ai-guard/rate-limiter.ts";
import { parseAiKeySelection, isRenderSelectionError, type RenderKeySelection } from "../src/lib/render/render-key-selection.ts";
import type { AuthenticatedUser } from "../src/lib/auth/users.ts";
import type { PhotoRedesignProvider, PhotoRedesignResult } from "../src/lib/photo-redesign/types.ts";
import type { PhotoRedesignProposal } from "../src/lib/projects/project-types.ts";

// CHOIX DE L'IA — points 7, 9, 11 et 13 du ticket « SIMPLIFIER REAL3DRENDER + CHOIX DE L'IA ».
//
// La promesse à tenir tient en une phrase : « Si l'utilisateur choisit Provider X / Model Y, le
// backend doit RÉELLEMENT utiliser Provider X / Model Y », et un échec est un échec — jamais une
// bascule silencieuse vers un autre modèle ou une autre clé.

const USER: AuthenticatedUser = { userId: "user-1", email: "user@example.com" };
const authenticated = async () => USER;
const NOOP_LOG = () => {};
const alwaysAllowQuota = async () => ({ allowed: true, used: 1, limit: 999, remaining: 998, period: "2026-01" });
const zeroStorage = async () => 0;
const alwaysAllow = createRateLimiter().rateLimit;
const PHOTO = "data:image/jpeg;base64,/9j/photo";
const BODY = { photo: PHOTO, prompt: "remplace le canapé" };

function fakeProjects() {
  return {
    async getForUser() { return { sourceType: "photo" }; },
    async appendPhotoProposal(_id: string, _userId: string, params: { photo: string; proposal: PhotoRedesignProposal }) { return { photo: params.photo, photoProposals: [params.proposal] }; },
  };
}
function request(body: unknown): Request { return new Request("http://localhost/api/projects/p1/photo-redesign", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }); }
function context() { return { params: Promise.resolve({ id: "p1" }) }; }

/** Fournisseur espion : retient le modèle avec lequel il a été FABRIQUÉ, pour prouver que c'est bien
 *  celui-là qui a servi — et pas celui que la configuration plateforme aurait imposé. */
function spyFactory(calls: RenderKeySelection[]): (selection: RenderKeySelection, userId: string) => PhotoProviderResolution {
  return (selection) => {
    calls.push(selection);
    const provider: PhotoRedesignProvider = { providerName: selection.provider, model: selection.model, async redesign(): Promise<PhotoRedesignResult> { return { image: "data:image/png;base64,ok", providerName: selection.provider, model: selection.model }; } };
    return { provider, source: selection.source === "personal" ? "personal" : "platform" };
  };
}

test("le fournisseur ET le modèle choisis sont ceux réellement appelés, et ceux journalisés", async () => {
  const calls: RenderKeySelection[] = [];
  const logs: Array<Record<string, unknown>> = [];
  const handler = createPhotoRedesignHandler({ requireUser: authenticated, rateLimit: alwaysAllow, consumeQuota: alwaysAllowQuota, getStorageBytes: zeroStorage, providerFactory: () => null, providerFactoryFor: spyFactory(calls), log: (entry) => logs.push(entry as unknown as Record<string, unknown>), projects: fakeProjects() });
  const response = await handler(request({ ...BODY, source: "credits", provider: "fal", model: "fal-ai/nano-banana/edit" }), context());
  assert.equal(response.status, 200);
  assert.deepEqual(calls, [{ source: "credits", provider: "fal", model: "fal-ai/nano-banana/edit", taskType: "photo-edit" }]);
  assert.equal(logs[0].provider, "fal");
  assert.equal(logs[0].model, "fal-ai/nano-banana/edit");
  assert.equal(logs[0].keySource, "platform");
  // Et l'utilisateur peut LIRE avec quoi sa version a été produite (point 13).
  const payload = await response.json() as { proposal: { providerName?: string; model?: string } };
  assert.equal(payload.proposal.providerName, "fal");
  assert.equal(payload.proposal.model, "fal-ai/nano-banana/edit");
});

test("clé personnelle manquante : échec explicite, JAMAIS un repli sur la clé plateforme", async () => {
  let generated = false;
  const handler = createPhotoRedesignHandler({ requireUser: authenticated, rateLimit: alwaysAllow, consumeQuota: alwaysAllowQuota, getStorageBytes: zeroStorage, providerFactory: () => { generated = true; return { providerName: "openrouter", async redesign(): Promise<PhotoRedesignResult> { return { image: "data:image/png;base64,x" }; } }; }, providerFactoryFor: () => ({ error: "PERSONAL_KEY_MISSING" }), log: NOOP_LOG, projects: fakeProjects() });
  const response = await handler(request({ ...BODY, source: "personal", provider: "openrouter" }), context());
  assert.equal(response.status, 400);
  const payload = await response.json() as { code: string; error: string };
  assert.equal(payload.code, "PHOTO_REDESIGN_PERSONAL_KEY_MISSING");
  assert.match(payload.error, /Paramètres → IA/);
  assert.equal(generated, false, "aucune génération n'a été tentée avec une autre clé");
});

test("une IA qui échoue échoue : aucun second appel avec un autre modèle", async () => {
  const attempts: string[] = [];
  const handler = createPhotoRedesignHandler({
    requireUser: authenticated, rateLimit: alwaysAllow, consumeQuota: alwaysAllowQuota, getStorageBytes: zeroStorage,
    providerFactory: () => null,
    providerFactoryFor: (selection) => ({ source: "platform", provider: { providerName: selection.provider, model: selection.model, async redesign(): Promise<PhotoRedesignResult> { attempts.push(selection.model ?? "défaut"); throw new Error("PHOTO_REDESIGN_PROVIDER_FAILED"); } } }),
    log: NOOP_LOG, projects: fakeProjects(),
  });
  const response = await handler(request({ ...BODY, provider: "openrouter", model: "google/gemini-3-pro-image" }), context());
  assert.equal(response.status, 502);
  assert.deepEqual(attempts, ["google/gemini-3-pro-image"], "un seul essai, avec le modèle demandé");
});

test("un fournisseur qui ne sait pas exécuter la capacité est refusé à la lecture de la requête", async () => {
  const handler = createPhotoRedesignHandler({ requireUser: authenticated, rateLimit: alwaysAllow, consumeQuota: alwaysAllowQuota, getStorageBytes: zeroStorage, providerFactory: () => null, providerFactoryFor: spyFactory([]), log: NOOP_LOG, projects: fakeProjects() });
  // "mistral" existe dans le produit, mais seulement pour l'analyse de plan : aucun client
  // d'édition d'image n'existe pour lui.
  const response = await handler(request({ ...BODY, provider: "mistral" }), context());
  assert.equal(response.status, 400);
  assert.equal((await response.json() as { code: string }).code, "PHOTO_REDESIGN_PROVIDER_NOT_ALLOWED");
});

test("un modèle incapable de la TÂCHE demandée est refusé, pas remplacé", () => {
  // Kontext ne lit qu'une image : il ne peut pas voir un produit en plus de la photo.
  const refused = parseAiKeySelection({ provider: "replicate", model: "black-forest-labs/flux-kontext-pro", taskType: "photo-replace" }, "photo-redesign", "PHOTO_REDESIGN");
  assert.ok(isRenderSelectionError(refused));
  assert.equal(refused.code, "PHOTO_REDESIGN_MODEL_INCAPABLE");
  assert.match(refused.message, /aucun modèle n'est substitué automatiquement/);
  // Le même modèle, pour une tâche qu'il sait faire, passe sans discussion.
  const accepted = parseAiKeySelection({ provider: "replicate", model: "black-forest-labs/flux-kontext-pro", taskType: "photo-remove" }, "photo-redesign", "PHOTO_REDESIGN");
  assert.equal(isRenderSelectionError(accepted), false);
});

test("un client qui n'envoie aucun choix garde EXACTEMENT le comportement historique", () => {
  const parsed = parseAiKeySelection({}, "photo-redesign", "PHOTO_REDESIGN");
  assert.deepEqual(parsed, { source: "credits", provider: "openrouter" });
  // Aucune clé vide : une tâche non déclarée n'est pas inventée.
  assert.equal("taskType" in parsed, false);
  assert.equal("model" in parsed, false);
});
