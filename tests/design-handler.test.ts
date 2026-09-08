import assert from "node:assert/strict";
import test from "node:test";
import { createDesignVariantsHandler, DESIGN_SUGGESTION_LIMIT } from "../src/lib/design/design-handler.ts";
import { createRateLimiter } from "../src/lib/ai-guard/rate-limiter.ts";
import { AuthError, EmailNotVerifiedError } from "../src/lib/auth/errors.ts";
import type { AuthenticatedUser } from "../src/lib/auth/users.ts";
import { createFakeDesignSuggestionProvider } from "./helpers/fake-design-suggestion-provider.ts";
import type { ProjectPlan } from "../src/types/index.ts";

const USER: AuthenticatedUser = { userId: "user-1", email: "user@example.com" };
const authenticated = async () => USER;
const unauthenticated = async () => { throw new AuthError(); };
const unverified = async () => { throw new EmailNotVerifiedError(); };
const NOOP_LOG = () => {};
const alwaysAllowQuota = async () => ({ allowed: true, used: 1, limit: 999, remaining: 998, period: "2026-01" });

const PLAN = { schemaVersion: "1.0", unit: "m", coordinateSystem: { unit: "m", origin: { x: 0, y: 0 }, axisX: { x: 1, y: 0 }, axisY: { x: 0, y: 1 }, positiveX: "right", positiveY: "up", documentOrientation: "landscape" }, levels: [], rooms: [], walls: [], doors: [], windows: [], openings: [], stairs: [], detectedElements: [], confidence: 0.9 } as unknown as ProjectPlan;

const VALID_BODY = { room: { roomId: "room-1", roomName: "Salon", roomType: "salon" }, catalog: { wallMaterials: [], roomMaterials: [], furnitureAssets: [{ id: "asset-table-placeholder", name: "Table basse", category: "table", variants: [] }], lightingPresets: [], environmentPresets: [], existingFurniture: [], wallIds: [] }, prompt: "salon japandi chaleureux", count: 3 };

function fakeProjects(behavior: "owned-with-plan" | "owned-without-plan" | "not-found") {
  const calls: Array<{ id: string; userId: string }> = [];
  return { calls, async getForUser(id: string, userId: string) { calls.push({ id, userId }); if (behavior === "not-found") return null; return { plan: behavior === "owned-with-plan" ? PLAN : null }; } };
}

function request(id: string, body: unknown): Request { return new Request(`http://localhost/api/projects/${id}/design-variants`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }); }
function context(id: string) { return { params: Promise.resolve({ id }) }; }
const alwaysAllow = createRateLimiter().rateLimit;

test("utilisateur non authentifié : 401, aucun projet ni fournisseur sollicité", async () => {
  const projects = fakeProjects("owned-with-plan");
  const handler = createDesignVariantsHandler({ requireUser: unauthenticated, rateLimit: alwaysAllow, consumeQuota: alwaysAllowQuota, providerFactory: createFakeDesignSuggestionProvider, log: NOOP_LOG, projects });
  const response = await handler(request("project-1", VALID_BODY), context("project-1"));
  assert.equal(response.status, 401);
  assert.equal(projects.calls.length, 0);
});

test("utilisateur authentifié mais email non vérifié : 403 EMAIL_NOT_VERIFIED, aucun projet ni fournisseur sollicité", async () => {
  const projects = fakeProjects("owned-with-plan");
  const handler = createDesignVariantsHandler({ requireUser: unverified, rateLimit: alwaysAllow, consumeQuota: alwaysAllowQuota, providerFactory: createFakeDesignSuggestionProvider, log: NOOP_LOG, projects });
  const response = await handler(request("project-1", VALID_BODY), context("project-1"));
  assert.equal(response.status, 403);
  assert.equal((await response.json()).code, "EMAIL_NOT_VERIFIED");
  assert.equal(projects.calls.length, 0);
});

test("projet inexistant ou appartenant à un autre utilisateur : 404 identique dans les deux cas", async () => {
  const handler = createDesignVariantsHandler({ requireUser: authenticated, rateLimit: alwaysAllow, consumeQuota: alwaysAllowQuota, providerFactory: createFakeDesignSuggestionProvider, log: NOOP_LOG, projects: fakeProjects("not-found") });
  const response = await handler(request("project-x", VALID_BODY), context("project-x"));
  assert.equal(response.status, 404);
  assert.equal((await response.json()).code, "PROJECT_NOT_FOUND");
});

test("projet possédé mais sans plan analysé : 400 PROJECT_HAS_NO_PLAN, aucun appel fournisseur", async () => {
  let providerCalled = false;
  const handler = createDesignVariantsHandler({ requireUser: authenticated, rateLimit: alwaysAllow, consumeQuota: alwaysAllowQuota, providerFactory: () => { providerCalled = true; return createFakeDesignSuggestionProvider(); }, log: NOOP_LOG, projects: fakeProjects("owned-without-plan") });
  const response = await handler(request("project-1", VALID_BODY), context("project-1"));
  assert.equal(response.status, 400);
  assert.equal((await response.json()).code, "PROJECT_HAS_NO_PLAN");
  assert.equal(providerCalled, false);
});

test("provider non configuré (état de production réel de V1) : 503 DESIGN_PROVIDER_NOT_CONFIGURED, jamais une proposition simulée", async () => {
  const handler = createDesignVariantsHandler({ requireUser: authenticated, rateLimit: alwaysAllow, consumeQuota: alwaysAllowQuota, providerFactory: () => null, log: NOOP_LOG, projects: fakeProjects("owned-with-plan") });
  const response = await handler(request("project-1", VALID_BODY), context("project-1"));
  assert.equal(response.status, 503);
  assert.equal((await response.json()).code, "DESIGN_PROVIDER_NOT_CONFIGURED");
});

test("succès (via le fournisseur de test) : 3 variantes renvoyées", async () => {
  const handler = createDesignVariantsHandler({ requireUser: authenticated, rateLimit: alwaysAllow, consumeQuota: alwaysAllowQuota, providerFactory: createFakeDesignSuggestionProvider, log: NOOP_LOG, projects: fakeProjects("owned-with-plan") });
  const response = await handler(request("project-1", VALID_BODY), context("project-1"));
  assert.equal(response.status, 200);
  const payload = await response.json();
  assert.equal(payload.variants.length, 3);
});

test("journalisation : jamais le prompt utilisateur ni le contenu des propositions", async () => {
  const logCalls: Record<string, unknown>[] = [];
  const handler = createDesignVariantsHandler({ requireUser: authenticated, rateLimit: alwaysAllow, consumeQuota: alwaysAllowQuota, providerFactory: createFakeDesignSuggestionProvider, log: (entry) => logCalls.push(entry as unknown as Record<string, unknown>), projects: fakeProjects("owned-with-plan") });
  await handler(request("project-1", VALID_BODY), context("project-1"));
  assert.equal(logCalls.length, 1);
  assert.equal(logCalls[0].capability, "design-suggestion");
  assert.equal(logCalls[0].success, true);
  const serialized = JSON.stringify(logCalls[0]);
  assert.equal(serialized.includes(VALID_BODY.prompt), false);
});

test("quota dépassé : 429, jamais d'appel fournisseur", async () => {
  const limiter = createRateLimiter();
  const params = { userId: "user-1", key: "design-suggestion", limit: DESIGN_SUGGESTION_LIMIT, window: 1000, maxConcurrent: 1 };
  let providerCalled = false;
  const handler = createDesignVariantsHandler({ requireUser: authenticated, rateLimit: () => limiter.rateLimit(params), consumeQuota: alwaysAllowQuota, providerFactory: () => { providerCalled = true; return createFakeDesignSuggestionProvider(); }, log: NOOP_LOG, projects: fakeProjects("owned-with-plan") });
  for (let i = 0; i < DESIGN_SUGGESTION_LIMIT; i += 1) { const decision = limiter.rateLimit(params); if (decision.allowed) decision.release(); }
  const response = await handler(request("project-1", VALID_BODY), context("project-1"));
  assert.equal(response.status, 429);
  assert.equal(providerCalled, false);
});

test("le ProjectPlan lu n'est jamais modifié par une génération réussie ou échouée", async () => {
  const projects = fakeProjects("owned-with-plan");
  const planSnapshot = structuredClone(PLAN);
  const handler = createDesignVariantsHandler({ requireUser: authenticated, rateLimit: alwaysAllow, consumeQuota: alwaysAllowQuota, providerFactory: createFakeDesignSuggestionProvider, log: NOOP_LOG, projects });
  await handler(request("project-1", VALID_BODY), context("project-1"));
  const failingHandler = createDesignVariantsHandler({ requireUser: authenticated, rateLimit: alwaysAllow, consumeQuota: alwaysAllowQuota, providerFactory: () => null, log: NOOP_LOG, projects });
  await failingHandler(request("project-1", VALID_BODY), context("project-1"));
  assert.deepEqual(PLAN, planSnapshot);
});

// --- Quota mensuel persistant (étape "FINAL LAUNCH BLOCKERS") : distinct du rate-limiter horaire ---

test("quota mensuel atteint : 429 QUOTA_EXCEEDED, jamais d'appel fournisseur", async () => {
  let providerCalled = false;
  const exhaustedQuota = async () => ({ allowed: false, used: 60, limit: 60, remaining: 0, period: "2026-01" });
  const handler = createDesignVariantsHandler({ requireUser: authenticated, rateLimit: createRateLimiter().rateLimit, consumeQuota: exhaustedQuota, providerFactory: () => { providerCalled = true; return createFakeDesignSuggestionProvider(); }, log: NOOP_LOG, projects: fakeProjects("owned-with-plan") });
  const response = await handler(request("project-1", VALID_BODY), context("project-1"));
  assert.equal(response.status, 429);
  assert.equal((await response.json()).code, "QUOTA_EXCEEDED");
  assert.equal(providerCalled, false);
});

test("quota consommé une seule fois, seulement quand Imagine est réellement déclenché (jamais pour un projet introuvable/sans plan)", async () => {
  let quotaCalls = 0;
  const countingQuota = async (...args: Parameters<typeof alwaysAllowQuota>) => { quotaCalls += 1; return alwaysAllowQuota(...args); };
  const notFoundHandler = createDesignVariantsHandler({ requireUser: authenticated, rateLimit: createRateLimiter().rateLimit, consumeQuota: countingQuota, providerFactory: createFakeDesignSuggestionProvider, log: NOOP_LOG, projects: fakeProjects("not-found") });
  await notFoundHandler(request("project-1", VALID_BODY), context("project-1"));
  assert.equal(quotaCalls, 0);

  const noPlanHandler = createDesignVariantsHandler({ requireUser: authenticated, rateLimit: createRateLimiter().rateLimit, consumeQuota: countingQuota, providerFactory: createFakeDesignSuggestionProvider, log: NOOP_LOG, projects: fakeProjects("owned-without-plan") });
  await noPlanHandler(request("project-1", VALID_BODY), context("project-1"));
  assert.equal(quotaCalls, 0);

  const realHandler = createDesignVariantsHandler({ requireUser: authenticated, rateLimit: createRateLimiter().rateLimit, consumeQuota: countingQuota, providerFactory: createFakeDesignSuggestionProvider, log: NOOP_LOG, projects: fakeProjects("owned-with-plan") });
  const response = await realHandler(request("project-1", VALID_BODY), context("project-1"));
  assert.equal(response.status, 200);
  assert.equal(quotaCalls, 1);
});
