import assert from "node:assert/strict";
import test from "node:test";
import { createRenderHandler, IMAGE_RENDER_LIMIT, type RenderProviderResolution } from "../src/lib/render/render-handler.ts";
import { createRateLimiter } from "../src/lib/ai-guard/rate-limiter.ts";
import { RenderError } from "../src/lib/render/image-render-service.ts";
import { AuthError, EmailNotVerifiedError } from "../src/lib/auth/errors.ts";
import type { AuthenticatedUser } from "../src/lib/auth/users.ts";
import type { ImageRenderProvider, ImageRenderResult } from "../src/lib/render/types.ts";
import type { RenderSnapshot } from "../src/lib/3d/types.ts";
import type { ProjectPlan } from "../src/types/index.ts";

const USER: AuthenticatedUser = { userId: "user-1", email: "user@example.com" };
const authenticated = async () => USER;
const unauthenticated = async () => { throw new AuthError(); };
const unverified = async () => { throw new EmailNotVerifiedError(); };
const NOOP_LOG = () => {};
const alwaysAllowQuota = async () => ({ allowed: true, used: 1, limit: 999, remaining: 998, period: "2026-01" });
const zeroStorage = async () => 0;

const PLAN = { schemaVersion: "1.0", unit: "m", coordinateSystem: { unit: "m", origin: { x: 0, y: 0 }, axisX: { x: 1, y: 0 }, axisY: { x: 0, y: 1 }, positiveX: "right", positiveY: "up", documentOrientation: "landscape" }, levels: [], rooms: [], walls: [], doors: [], windows: [], openings: [], stairs: [], detectedElements: [], confidence: 0.9 } as unknown as ProjectPlan;

const SNAPSHOT: RenderSnapshot = { projectId: "project-1", camera: { id: "current", name: "Vue actuelle", position: { x: 8, y: 7, z: 9 }, target: { x: 0, y: 0, z: 0 }, fov: 45 }, environment: null, lighting: null, season: null, visibleWalls: [], materials: {}, roomMaterials: {}, furnitureAssets: [], roof: null, exterior: [], levels: [] };
const VALID_BODY = { referenceImage: "data:image/jpeg;base64,/9j/aaaa", snapshot: SNAPSHOT, quality: "preview", width: 1024, height: 683 };

function fakeProjects(behavior: "owned-with-plan" | "owned-without-plan" | "not-found") {
  const calls: Array<{ id: string; userId: string }> = [];
  return {
    calls,
    async getForUser(id: string, userId: string) {
      calls.push({ id, userId });
      if (behavior === "not-found") return null;
      return { plan: behavior === "owned-with-plan" ? PLAN : null };
    },
  };
}

function fakeRenders(behavior: "succeed" | "fail" = "succeed") {
  const calls: Array<{ userId: string; projectId: string; image: string }> = [];
  return {
    calls,
    async save(params: { userId: string; projectId: string; image: string; quality: "preview" | "high"; providerName?: string; model?: string }) {
      calls.push({ userId: params.userId, projectId: params.projectId, image: params.image });
      if (behavior === "fail") throw new Error("disque indisponible");
      return { id: "render-1", projectId: params.projectId, userId: params.userId, createdAt: "2026-01-01T00:00:00.000Z", quality: params.quality, mimeType: "image/jpeg" };
    },
  };
}

// `providerFactory` renvoie désormais une RÉSOLUTION (provider + origine de la clé) ou un échec
// nommé (étape "FINITION RENDU + CLÉS API UTILISATEURS", point 2) : ces deux fabriques simulent le
// mode « Crédits Real3DRender ».
function providerReturning(result: ImageRenderResult): () => RenderProviderResolution { return () => ({ provider: { providerName: "openrouter", model: "test-model", async render() { return result; } } satisfies ImageRenderProvider, source: "platform" }); }
function providerThrowing(error: Error): () => RenderProviderResolution { return () => ({ provider: { async render(): Promise<ImageRenderResult> { throw error; } }, source: "platform" }); }

function request(id: string, body: unknown): Request { return new Request(`http://localhost/api/projects/${id}/renders`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }); }
function context(id: string) { return { params: Promise.resolve({ id }) }; }
const alwaysAllow = createRateLimiter().rateLimit;

test("utilisateur non authentifié : 401, aucun projet ni provider sollicité", async () => {
  const projects = fakeProjects("owned-with-plan");
  const handler = createRenderHandler({ requireUser: unauthenticated, rateLimit: alwaysAllow, consumeQuota: alwaysAllowQuota, getStorageBytes: zeroStorage, providerFactory: providerReturning({ image: "data:image/png;base64,x" }), log: NOOP_LOG, projects, renders: fakeRenders() });
  const response = await handler(request("project-1", VALID_BODY), context("project-1"));
  assert.equal(response.status, 401);
  assert.equal(projects.calls.length, 0);
});

test("utilisateur authentifié mais email non vérifié : 403 EMAIL_NOT_VERIFIED, aucun projet ni provider sollicité", async () => {
  const projects = fakeProjects("owned-with-plan");
  const handler = createRenderHandler({ requireUser: unverified, rateLimit: alwaysAllow, consumeQuota: alwaysAllowQuota, getStorageBytes: zeroStorage, providerFactory: providerReturning({ image: "data:image/png;base64,x" }), log: NOOP_LOG, projects, renders: fakeRenders() });
  const response = await handler(request("project-1", VALID_BODY), context("project-1"));
  assert.equal(response.status, 403);
  assert.equal((await response.json()).code, "EMAIL_NOT_VERIFIED");
  assert.equal(projects.calls.length, 0);
});

test("projet inexistant ou appartenant à un autre utilisateur : 404 identique dans les deux cas (isolation utilisateur, jamais de révélation d'existence)", async () => {
  const projects = fakeProjects("not-found");
  const handler = createRenderHandler({ requireUser: authenticated, rateLimit: alwaysAllow, consumeQuota: alwaysAllowQuota, getStorageBytes: zeroStorage, providerFactory: providerReturning({ image: "data:image/png;base64,x" }), log: NOOP_LOG, projects, renders: fakeRenders() });
  const response = await handler(request("project-of-someone-else", VALID_BODY), context("project-of-someone-else"));
  assert.equal(response.status, 404);
  assert.equal((await response.json()).code, "PROJECT_NOT_FOUND");
  assert.deepEqual(projects.calls, [{ id: "project-of-someone-else", userId: "user-1" }]);
});

test("projet possédé mais sans plan analysé : 400 PROJECT_HAS_NO_PLAN, aucun appel provider", async () => {
  let providerCalled = false;
  const handler = createRenderHandler({ requireUser: authenticated, rateLimit: alwaysAllow, consumeQuota: alwaysAllowQuota, getStorageBytes: zeroStorage, providerFactory: () => { providerCalled = true; return providerReturning({ image: "x" })(); }, log: NOOP_LOG, projects: fakeProjects("owned-without-plan"), renders: fakeRenders() });
  const response = await handler(request("project-1", VALID_BODY), context("project-1"));
  assert.equal(response.status, 400);
  assert.equal((await response.json()).code, "PROJECT_HAS_NO_PLAN");
  assert.equal(providerCalled, false);
});

test("journalisation d'un rendu réussi : provider/modèle/durée/résolution/succès/coût, jamais l'image, le snapshot, le prompt ou une clé", async () => {
  const logCalls: Record<string, unknown>[] = [];
  const result: ImageRenderResult = { image: "data:image/png;base64,generated", providerName: "openrouter", model: "google/gemini-3.1-flash-image", costUsd: 0.000123 };
  const handler = createRenderHandler({ requireUser: authenticated, rateLimit: alwaysAllow, consumeQuota: alwaysAllowQuota, getStorageBytes: zeroStorage, providerFactory: providerReturning(result), log: (entry) => logCalls.push(entry as unknown as Record<string, unknown>), projects: fakeProjects("owned-with-plan"), renders: fakeRenders() });
  await handler(request("project-1", VALID_BODY), context("project-1"));
  assert.equal(logCalls.length, 1);
  const entry = logCalls[0];
  assert.equal(entry.capability, "image-render");
  assert.equal(entry.provider, "openrouter");
  assert.equal(entry.model, "google/gemini-3.1-flash-image");
  assert.equal(entry.success, true);
  assert.equal(entry.resolution, "1024x683");
  assert.equal(entry.costUsd, 0.000123);
  // `keySource` ("platform"/"personal") fait partie de la liste blanche depuis l'étape "FINITION
  // RENDU + CLÉS API UTILISATEURS" : il dit QUELLE clé a servi, jamais la clé ni un fragment.
  assert.equal(entry.keySource, "platform");
  // `architectureValidation` : la validation « shadow » est attachée à CHAQUE rendu par
  // image-render-service.ts (observation seule, sans effet sur le résultat ni sur les crédits). Elle
  // fait partie de la liste blanche d'AiCallLogEntry et ne contient que des verdicts et des
  // compteurs — jamais une image, un prompt ni une clé, ce que vérifie l'assertion ci-dessous.
  // `taskType` n'apparaît que si le client a déclaré une tâche ; VALID_BODY n'en déclare pas.
  // `requestId` : ajouté au titre du point 1 du ticket « TERMINER LE PARCOURS RENDU »
  // (« Journaliser : request/job id »). Sans lui, une ligne de journal ne se rattache à aucune
  // génération précise — Photo Studio le portait déjà, le rendu non. C'est l'identifiant du CLIC,
  // jamais un contenu : l'assertion ci-dessous vérifie qu'aucune donnée interdite n'a suivi.
  assert.deepEqual(Object.keys(entry).sort(), ["architectureValidation", "capability", "costUsd", "durationMs", "keySource", "model", "provider", "requestId", "resolution", "success", "timings"]);
  // Ce corps n'envoie pas de requestId : le handler en génère un. Ce qui compte est qu'une ligne de
  // journal ne soit JAMAIS écrite sans identifiant — sinon elle ne se rattache à rien.
  assert.equal(typeof entry.requestId, "string");
  assert.ok((entry.requestId as string).length > 0);
  assert.equal("taskType" in entry, false, "aucune clé vide : une tâche non déclarée n'est pas journalisée");
  const serialized = JSON.stringify(entry);
  for (const forbidden of [VALID_BODY.referenceImage, "base64", "OPENROUTER_API_KEY", "sk-or-", result.image]) assert.equal(serialized.includes(forbidden), false, `le log contient une donnée interdite : ${forbidden}`);
});

test("journalisation d'un échec : jamais de coût inventé, jamais de détail interne", async () => {
  const logCalls: Record<string, unknown>[] = [];
  const handler = createRenderHandler({ requireUser: authenticated, rateLimit: alwaysAllow, consumeQuota: alwaysAllowQuota, getStorageBytes: zeroStorage, providerFactory: providerThrowing(new Error("upstream host 10.0.0.5 refused connection")), log: (entry) => logCalls.push(entry as unknown as Record<string, unknown>), projects: fakeProjects("owned-with-plan"), renders: fakeRenders() });
  await handler(request("project-1", VALID_BODY), context("project-1"));
  const entry = logCalls[0];
  assert.equal(entry.success, false);
  assert.equal(entry.errorCode, "RENDER_PROVIDER_FAILED");
  assert.equal("costUsd" in entry, false);
  assert.equal(JSON.stringify(entry).includes("10.0.0.5"), false);
});

test("rendu réussi : image renvoyée, sauvegardée via le render store avec le bon userId/projectId", async () => {
  const result: ImageRenderResult = { image: "data:image/png;base64,generated", providerName: "openrouter", model: "google/gemini-3.1-flash-image" };
  const renders = fakeRenders();
  const handler = createRenderHandler({ requireUser: authenticated, rateLimit: alwaysAllow, consumeQuota: alwaysAllowQuota, getStorageBytes: zeroStorage, providerFactory: providerReturning(result), log: NOOP_LOG, projects: fakeProjects("owned-with-plan"), renders });
  const response = await handler(request("project-1", VALID_BODY), context("project-1"));
  assert.equal(response.status, 200);
  const payload = await response.json();
  assert.equal(payload.render.image, result.image);
  assert.equal(payload.render.saved, true);
  assert.deepEqual(renders.calls, [{ userId: "user-1", projectId: "project-1", image: result.image }]);
});

test("un échec de PERSISTANCE du rendu n'empêche pas de renvoyer l'image générée (saved=false, jamais un échec affiché)", async () => {
  const result: ImageRenderResult = { image: "data:image/png;base64,generated" };
  const handler = createRenderHandler({ requireUser: authenticated, rateLimit: alwaysAllow, consumeQuota: alwaysAllowQuota, getStorageBytes: zeroStorage, providerFactory: providerReturning(result), log: NOOP_LOG, projects: fakeProjects("owned-with-plan"), renders: fakeRenders("fail") });
  const response = await handler(request("project-1", VALID_BODY), context("project-1"));
  assert.equal(response.status, 200);
  const payload = await response.json();
  assert.equal(payload.render.image, result.image);
  assert.equal(payload.render.saved, false);
});

test("provider non configuré : 503 RENDER_PROVIDER_NOT_CONFIGURED, jamais un rendu simulé", async () => {
  const handler = createRenderHandler({ requireUser: authenticated, rateLimit: alwaysAllow, consumeQuota: alwaysAllowQuota, getStorageBytes: zeroStorage, providerFactory: () => ({ error: "NOT_CONFIGURED" as const }), log: NOOP_LOG, projects: fakeProjects("owned-with-plan"), renders: fakeRenders() });
  const response = await handler(request("project-1", VALID_BODY), context("project-1"));
  assert.equal(response.status, 503);
  assert.equal((await response.json()).code, "RENDER_PROVIDER_NOT_CONFIGURED");
});

test("le provider échoue : 502 RENDER_PROVIDER_FAILED, aucun détail interne exposé", async () => {
  const handler = createRenderHandler({ requireUser: authenticated, rateLimit: alwaysAllow, consumeQuota: alwaysAllowQuota, getStorageBytes: zeroStorage, providerFactory: providerThrowing(new Error("upstream exploded with an internal host name")), log: NOOP_LOG, projects: fakeProjects("owned-with-plan"), renders: fakeRenders() });
  const response = await handler(request("project-1", VALID_BODY), context("project-1"));
  assert.equal(response.status, 502);
  const payload = await response.json();
  assert.equal(payload.code, "RENDER_PROVIDER_FAILED");
  assert.equal(payload.error.includes("upstream exploded"), false);
});

test("timeout provider : 504 RENDER_PROVIDER_TIMEOUT", async () => {
  const timeoutError = new Error("timed out"); timeoutError.name = "TimeoutError";
  const handler = createRenderHandler({ requireUser: authenticated, rateLimit: alwaysAllow, consumeQuota: alwaysAllowQuota, getStorageBytes: zeroStorage, providerFactory: providerThrowing(timeoutError), log: NOOP_LOG, projects: fakeProjects("owned-with-plan"), renders: fakeRenders() });
  const response = await handler(request("project-1", VALID_BODY), context("project-1"));
  assert.equal(response.status, 504);
});

test("résultat invalide du provider : 502 RENDER_INVALID_RESULT", async () => {
  const handler = createRenderHandler({ requireUser: authenticated, rateLimit: alwaysAllow, consumeQuota: alwaysAllowQuota, getStorageBytes: zeroStorage, providerFactory: providerThrowing(new Error("RENDER_INVALID_RESULT")), log: NOOP_LOG, projects: fakeProjects("owned-with-plan"), renders: fakeRenders() });
  const response = await handler(request("project-1", VALID_BODY), context("project-1"));
  assert.equal(response.status, 502);
  assert.equal((await response.json()).code, "RENDER_INVALID_RESULT");
});

test("image de référence trop volumineuse : 400 RENDER_INVALID_INPUT, aucun appel provider", async () => {
  let providerCalled = false;
  const oversized = `data:image/jpeg;base64,${"A".repeat(12 * 1024 * 1024)}`;
  const handler = createRenderHandler({ requireUser: authenticated, rateLimit: alwaysAllow, consumeQuota: alwaysAllowQuota, getStorageBytes: zeroStorage, providerFactory: () => { providerCalled = true; return providerReturning({ image: "x" })(); }, log: NOOP_LOG, projects: fakeProjects("owned-with-plan"), renders: fakeRenders() });
  const response = await handler(request("project-1", { ...VALID_BODY, referenceImage: oversized }), context("project-1"));
  assert.equal(response.status, 400);
  assert.equal((await response.json()).code, "RENDER_INVALID_INPUT");
  assert.equal(providerCalled, false);
});

test("quota dépassé : 429, jamais d'appel provider", async () => {
  const limiter = createRateLimiter();
  const params = { userId: "user-1", key: "image-render", limit: IMAGE_RENDER_LIMIT, window: 1000, maxConcurrent: 1 };
  let providerCalled = false;
  const rateLimit = () => limiter.rateLimit(params);
  const handler = createRenderHandler({ requireUser: authenticated, rateLimit, consumeQuota: alwaysAllowQuota, getStorageBytes: zeroStorage, providerFactory: () => { providerCalled = true; return providerReturning({ image: "x" })(); }, log: NOOP_LOG, projects: fakeProjects("owned-with-plan"), renders: fakeRenders() });
  for (let i = 0; i < IMAGE_RENDER_LIMIT; i += 1) { const decision = limiter.rateLimit(params); if (decision.allowed) decision.release(); }
  const response = await handler(request("project-1", VALID_BODY), context("project-1"));
  assert.equal(response.status, 429);
  assert.equal(providerCalled, false);
});

test("un rendu réussi ou échoué ne modifie jamais le ProjectPlan lu (identité et contenu préservés)", async () => {
  const projects = fakeProjects("owned-with-plan");
  const planSnapshot = structuredClone(PLAN);
  const handler = createRenderHandler({ requireUser: authenticated, rateLimit: alwaysAllow, consumeQuota: alwaysAllowQuota, getStorageBytes: zeroStorage, providerFactory: providerReturning({ image: "data:image/png;base64,x" }), log: NOOP_LOG, projects, renders: fakeRenders() });
  await handler(request("project-1", VALID_BODY), context("project-1"));
  const failingHandler = createRenderHandler({ requireUser: authenticated, rateLimit: alwaysAllow, consumeQuota: alwaysAllowQuota, getStorageBytes: zeroStorage, providerFactory: providerThrowing(new Error("boom")), log: NOOP_LOG, projects, renders: fakeRenders() });
  await failingHandler(request("project-1", VALID_BODY), context("project-1"));
  assert.deepEqual(PLAN, planSnapshot);
});

test("un rendu réussi ou échoué ne modifie jamais le RenderSnapshot transmis (donc jamais les SceneEdits dont il est dérivé côté client) : le handler ne fait que le lire", async () => {
  const snapshotBefore = structuredClone(SNAPSHOT);
  const body = { ...VALID_BODY, snapshot: SNAPSHOT };
  const handler = createRenderHandler({ requireUser: authenticated, rateLimit: alwaysAllow, consumeQuota: alwaysAllowQuota, getStorageBytes: zeroStorage, providerFactory: providerReturning({ image: "data:image/png;base64,x" }), log: NOOP_LOG, projects: fakeProjects("owned-with-plan"), renders: fakeRenders() });
  await handler(request("project-1", body), context("project-1"));
  const failingHandler = createRenderHandler({ requireUser: authenticated, rateLimit: alwaysAllow, consumeQuota: alwaysAllowQuota, getStorageBytes: zeroStorage, providerFactory: providerThrowing(new Error("boom")), log: NOOP_LOG, projects: fakeProjects("owned-with-plan"), renders: fakeRenders() });
  await failingHandler(request("project-1", body), context("project-1"));
  assert.deepEqual(SNAPSHOT, snapshotBefore);
});

test("une exception non catégorisée (erreur inattendue en dehors de RenderError/AuthError) renvoie 500 générique, jamais de détail interne", async () => {
  const projects = { async getForUser() { throw new Error("panne disque inattendue avec des détails internes"); } };
  const handler = createRenderHandler({ requireUser: authenticated, rateLimit: alwaysAllow, consumeQuota: alwaysAllowQuota, getStorageBytes: zeroStorage, providerFactory: providerReturning({ image: "x" }), log: NOOP_LOG, projects, renders: fakeRenders() });
  const response = await handler(request("project-1", VALID_BODY), context("project-1"));
  assert.equal(response.status, 500);
  const payload = await response.json();
  assert.equal(payload.error.includes("panne disque"), false);
});

// --- Quota mensuel persistant (étape "FINAL LAUNCH BLOCKERS") : distinct du rate-limiter horaire ---

test("quota mensuel atteint : 429 QUOTA_EXCEEDED, jamais d'appel provider", async () => {
  // Ce qui compte est qu'aucun appel PAYANT ne parte : on mesure donc render(), pas la fabrique.
  // Depuis l'étape "FINITION RENDU + CLÉS API UTILISATEURS" (point 2) la fabrique est appelée AVANT
  // le quota — elle ne fait que résoudre une clé en mémoire, et il faut connaître la source
  // ("personal"/"platform") pour savoir si un crédit plateforme doit être décompté.
  let renderCalled = false;
  const exhaustedQuota = async () => ({ allowed: false, used: 40, limit: 40, remaining: 0, period: "2026-01" });
  const handler = createRenderHandler({ requireUser: authenticated, rateLimit: createRateLimiter().rateLimit, consumeQuota: exhaustedQuota, getStorageBytes: zeroStorage, providerFactory: () => ({ provider: { async render(): Promise<ImageRenderResult> { renderCalled = true; return { image: "x" }; } }, source: "platform" }), log: NOOP_LOG, projects: fakeProjects("owned-with-plan"), renders: fakeRenders() });
  const response = await handler(request("project-1", VALID_BODY), context("project-1"));
  assert.equal(response.status, 429);
  const body = await response.json();
  assert.equal(body.code, "QUOTA_EXCEEDED");
  assert.equal(renderCalled, false);
});

test("quota de stockage atteint : 429 STORAGE_QUOTA_EXCEEDED, ni quota d'appel ni provider ne sont sollicités", async () => {
  let providerCalled = false;
  let quotaCalled = false;
  const STORAGE_QUOTA_BYTES = 2 * 1024 * 1024 * 1024;
  const handler = createRenderHandler({ requireUser: authenticated, rateLimit: createRateLimiter().rateLimit, consumeQuota: async () => { quotaCalled = true; return alwaysAllowQuota(); }, getStorageBytes: async () => STORAGE_QUOTA_BYTES, providerFactory: () => { providerCalled = true; return providerReturning({ image: "x" })(); }, log: NOOP_LOG, projects: fakeProjects("owned-with-plan"), renders: fakeRenders() });
  const response = await handler(request("project-1", VALID_BODY), context("project-1"));
  assert.equal(response.status, 429);
  const body = await response.json();
  assert.equal(body.code, "STORAGE_QUOTA_EXCEEDED");
  assert.equal(providerCalled, false);
  assert.equal(quotaCalled, false);
});

test("quota consommé une seule fois, seulement quand le rendu est réellement déclenché (jamais pour un projet introuvable/sans plan)", async () => {
  let quotaCalls = 0;
  const countingQuota = async (...args: Parameters<typeof alwaysAllowQuota>) => { quotaCalls += 1; return alwaysAllowQuota(...args); };
  const notFoundHandler = createRenderHandler({ requireUser: authenticated, rateLimit: createRateLimiter().rateLimit, consumeQuota: countingQuota, getStorageBytes: zeroStorage, providerFactory: providerReturning({ image: "x" }), log: NOOP_LOG, projects: fakeProjects("not-found"), renders: fakeRenders() });
  await notFoundHandler(request("project-1", VALID_BODY), context("project-1"));
  assert.equal(quotaCalls, 0);

  const noPlanHandler = createRenderHandler({ requireUser: authenticated, rateLimit: createRateLimiter().rateLimit, consumeQuota: countingQuota, getStorageBytes: zeroStorage, providerFactory: providerReturning({ image: "x" }), log: NOOP_LOG, projects: fakeProjects("owned-without-plan"), renders: fakeRenders() });
  await noPlanHandler(request("project-1", VALID_BODY), context("project-1"));
  assert.equal(quotaCalls, 0);

  const realHandler = createRenderHandler({ requireUser: authenticated, rateLimit: createRateLimiter().rateLimit, consumeQuota: countingQuota, getStorageBytes: zeroStorage, providerFactory: providerReturning({ image: "x" }), log: NOOP_LOG, projects: fakeProjects("owned-with-plan"), renders: fakeRenders() });
  const response = await realHandler(request("project-1", VALID_BODY), context("project-1"));
  assert.equal(response.status, 200);
  assert.equal(quotaCalls, 1);
});

// --- crédits : estimate -> reserve -> generate -> commit (ticket « CRÉDITS + ESTIMATION DU COÛT IA »)

/** Limiteur NEUF pour chaque test de cette section : `alwaysAllow` ci-dessus est partagé par tout le
 *  fichier et porte le vrai plafond horaire (IMAGE_RENDER_LIMIT) — déjà consommé par les tests
 *  précédents. Ici on teste les crédits, pas le frein anti-abus. */
const freshLimiter = () => createRateLimiter().rateLimit;

/** Portail de crédits factice : capture les mouvements SANS toucher au disque. Le comportement réel
 *  du ledger est testé séparément (credit-ledger.test.ts) ; ici on vérifie uniquement que la route
 *  réserve avant l'appel, débite au succès, restitue à l'échec, et transmet la clé du clic. */
function fakeCredits(behaviour: "ok" | "insufficient" | "personal" = "ok") {
  const calls: Array<Record<string, unknown>> = [];
  return {
    calls,
    gate: {
      async reserve(params: { userId: string; capability: string; reference: string; personalKey?: boolean }) {
        calls.push({ op: "reserve", ...params });
        if (behaviour === "insufficient") return { status: "insufficient" as const, required: 18, balance: 4 };
        if (behaviour === "personal" || params.personalKey) return { status: "skipped" as const, reason: "personal-key" as const, credits: 0 };
        return { status: "reserved" as const, reservationId: "hold-1", credits: 18 };
      },
      async commit(params: Record<string, unknown>) { calls.push({ op: "commit", ...params }); },
      async release(params: Record<string, unknown>) { calls.push({ op: "release", ...params }); },
    },
  };
}

test("rendu réussi : les crédits sont réservés AVANT l'appel puis débités, avec le modèle qui a répondu", async () => {
  const credits = fakeCredits();
  const result: ImageRenderResult = { image: "data:image/png;base64,generated", providerName: "openrouter", model: "google/nano-banana" };
  const handler = createRenderHandler({ requireUser: authenticated, rateLimit: freshLimiter(), consumeQuota: alwaysAllowQuota, credits: credits.gate, getStorageBytes: zeroStorage, providerFactory: providerReturning(result), log: NOOP_LOG, projects: fakeProjects("owned-with-plan"), renders: fakeRenders() });
  const response = await handler(request("project-1", { ...VALID_BODY, requestId: "clic-1" }), context("project-1"));
  assert.equal(response.status, 200);
  assert.deepEqual(credits.calls.map((call) => call.op), ["reserve", "commit"]);
  // La clé du CLIC est transmise telle quelle : c'est elle qui rend un rejeu inoffensif.
  assert.equal(credits.calls[0].reference, "clic-1");
  assert.equal(credits.calls[0].capability, "image-render");
  assert.equal(credits.calls[1].model, "google/nano-banana");
});

test("rendu échoué : les crédits retenus sont RESTITUÉS, jamais débités", async () => {
  const credits = fakeCredits();
  const failing = () => ({ provider: { providerName: "openrouter", model: "m", async render(): Promise<ImageRenderResult> { throw new RenderError("RENDER_PROVIDER_FAILED", "boum"); } } satisfies ImageRenderProvider, source: "platform" as const });
  const handler = createRenderHandler({ requireUser: authenticated, rateLimit: freshLimiter(), consumeQuota: alwaysAllowQuota, credits: credits.gate, getStorageBytes: zeroStorage, providerFactory: failing, log: NOOP_LOG, projects: fakeProjects("owned-with-plan"), renders: fakeRenders() });
  const response = await handler(request("project-1", VALID_BODY), context("project-1"));
  assert.equal(response.status, 502);
  assert.deepEqual(credits.calls.map((call) => call.op), ["reserve", "release"]);
});

test("clé personnelle : aucune retenue, aucun débit — et la génération part quand même", async () => {
  const credits = fakeCredits();
  const personalProvider = () => ({ provider: { providerName: "openrouter", model: "m", async render(): Promise<ImageRenderResult> { return { image: "data:image/png;base64,x" }; } } satisfies ImageRenderProvider, source: "personal" as const });
  const handler = createRenderHandler({ requireUser: authenticated, rateLimit: freshLimiter(), consumeQuota: alwaysAllowQuota, credits: credits.gate, getStorageBytes: zeroStorage, providerFactory: personalProvider, log: NOOP_LOG, projects: fakeProjects("owned-with-plan"), renders: fakeRenders() });
  const response = await handler(request("project-1", { ...VALID_BODY, source: "personal" }), context("project-1"));
  assert.equal(response.status, 200);
  assert.deepEqual(credits.calls.map((call) => call.op), ["reserve"]);
  assert.equal(credits.calls[0].personalKey, true, "la source choisie fait foi, jamais la simple existence d'une clé");
});

test("solde insuffisant : 402, et AUCUNE génération lancée — distinct d'un quota dépassé (429)", async () => {
  const credits = fakeCredits("insufficient");
  // C'est l'APPEL au fournisseur qui coûte de l'argent, pas la résolution de ses identifiants
  // (laquelle doit rester avant, pour pouvoir répondre 503 quand rien n'est configuré).
  let rendered = false;
  const watchedProvider = () => ({ provider: { providerName: "openrouter", model: "m", async render(): Promise<ImageRenderResult> { rendered = true; return { image: "x" }; } } satisfies ImageRenderProvider, source: "platform" as const });
  const handler = createRenderHandler({ requireUser: authenticated, rateLimit: freshLimiter(), consumeQuota: alwaysAllowQuota, credits: credits.gate, getStorageBytes: zeroStorage, providerFactory: watchedProvider, log: NOOP_LOG, projects: fakeProjects("owned-with-plan"), renders: fakeRenders() });
  const response = await handler(request("project-1", VALID_BODY), context("project-1"));
  assert.equal(response.status, 402);
  assert.equal((await response.json()).code, "CREDITS_INSUFFICIENT");
  assert.equal(rendered, false, "aucune génération ne doit partir sans crédits");
});

test("sans portail de crédits, la route se comporte exactement comme avant ce ticket", async () => {
  const handler = createRenderHandler({ requireUser: authenticated, rateLimit: freshLimiter(), consumeQuota: alwaysAllowQuota, getStorageBytes: zeroStorage, providerFactory: providerReturning({ image: "data:image/png;base64,x" }), log: NOOP_LOG, projects: fakeProjects("owned-with-plan"), renders: fakeRenders() });
  const response = await handler(request("project-1", VALID_BODY), context("project-1"));
  assert.equal(response.status, 200);
});
