import assert from "node:assert/strict";
import test from "node:test";
import { createAnalyzeHandler } from "../src/lib/plan-analyze-handler.ts";
import type { AuthenticatedUser } from "../src/lib/auth/users.ts";
import { AuthError, EmailNotVerifiedError } from "../src/lib/auth/errors.ts";
import { createRateLimiter } from "../src/lib/ai-guard/rate-limiter.ts";
import type { PlanAnalysisProvider } from "../src/lib/plan-analysis-provider.ts";
import type { AiCallLogEntry as AiCallEntry } from "../src/lib/ai-guard/ai-call-log.ts";
import { ProjectNotFoundError } from "../src/lib/projects/project-store.ts";

const USER: AuthenticatedUser = { userId: "user-1", email: "user@example.com" };
const authenticated = async () => USER;
const unauthenticated = async () => { throw new AuthError(); };
const unverified = async () => { throw new EmailNotVerifiedError(); };
const alwaysAllow = createRateLimiter().rateLimit;
const NOOP_LOG = () => {};
const alwaysAllowQuota = async () => ({ allowed: true, used: 1, limit: 999, remaining: 998, period: "2026-01" });

const PNG_BYTES = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 1, 2, 3]);
function pngFile(name = "plan.png"): File { return new File([PNG_BYTES], name, { type: "image/png" }); }
function requestWithFile(file?: File, projectId?: string): Request { const form = new FormData(); if (file) form.append("file", file); if (projectId) form.append("projectId", projectId); return new Request("http://localhost/api/plans/analyze", { method: "POST", body: form }); }

function fakeProjectSaver(behavior: "succeed" | "fail") {
  const calls: Array<{ id: string; userId: string }> = [];
  return {
    calls,
    savePlanIfOwned: async (id: string, userId: string) => {
      calls.push({ id, userId });
      if (behavior === "fail") throw new ProjectNotFoundError();
      return {} as never;
    },
  };
}

const VALID_RAW_PLAN = { unit: "m", rooms: [], walls: [], doors: [], windows: [], openings: [], stairs: [], detectedElements: [], confidence: 0.9 };

function providerReturning(plan: unknown): () => PlanAnalysisProvider { return () => ({ providerName: "openai", model: "gpt-4.1-mini", analyze: async () => plan as never }); }
function providerThrowing(error: Error): () => PlanAnalysisProvider { return () => ({ providerName: "openai", model: "gpt-4.1-mini", analyze: async () => { throw error; } }); }

test("utilisateur non authentifié : 401, ni rate limiter, ni quota, ni provider ne sont sollicités", async () => {
  let rateLimitCalls = 0;
  let quotaCalls = 0;
  let providerCalls = 0;
  const handler = createAnalyzeHandler({
    requireUser: unauthenticated,
    rateLimit: (params) => { rateLimitCalls += 1; return alwaysAllow(params); },
    consumeQuota: async () => { quotaCalls += 1; return alwaysAllowQuota(); },
    providerFactory: () => ({ analyze: async () => { providerCalls += 1; return VALID_RAW_PLAN as never; } }),
    log: NOOP_LOG,
  });
  const response = await handler(requestWithFile(pngFile()));
  assert.equal(response.status, 401);
  const body = await response.json();
  assert.equal(body.code, "UNAUTHENTICATED");
  assert.equal(rateLimitCalls, 0);
  assert.equal(quotaCalls, 0);
  assert.equal(providerCalls, 0);
});

test("utilisateur authentifié mais email non vérifié : 403 EMAIL_NOT_VERIFIED, ni rate limiter, ni quota, ni provider ne sont sollicités", async () => {
  let rateLimitCalls = 0;
  let quotaCalls = 0;
  const handler = createAnalyzeHandler({
    requireUser: unverified,
    rateLimit: (params) => { rateLimitCalls += 1; return alwaysAllow(params); },
    consumeQuota: async () => { quotaCalls += 1; return alwaysAllowQuota(); },
    providerFactory: providerReturning(VALID_RAW_PLAN),
    log: NOOP_LOG,
  });
  const response = await handler(requestWithFile(pngFile()));
  assert.equal(response.status, 403);
  const body = await response.json();
  assert.equal(body.code, "EMAIL_NOT_VERIFIED");
  assert.equal(rateLimitCalls, 0);
  assert.equal(quotaCalls, 0);
});

test("utilisateur authentifié + résultat IA valide : 200 avec le ProjectPlan et les en-têtes de quota", async () => {
  const handler = createAnalyzeHandler({ requireUser: authenticated, rateLimit: createRateLimiter().rateLimit, consumeQuota: alwaysAllowQuota, providerFactory: providerReturning(VALID_RAW_PLAN), log: NOOP_LOG });
  const response = await handler(requestWithFile(pngFile()));
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.plan.schemaVersion, "1.0");
  assert.equal(response.headers.get("X-RateLimit-Limit"), "5");
  assert.equal(response.headers.get("X-RateLimit-Remaining"), "4");
});

test("rate limit dépassé : 429 avant tout appel au provider", async () => {
  let providerCalls = 0;
  const limiter = createRateLimiter();
  const params = { userId: USER.userId, key: "plan-analysis", limit: 1, window: 60_000 };
  limiter.rateLimit(params); // consomme le seul jeton disponible
  const handler = createAnalyzeHandler({
    requireUser: authenticated,
    rateLimit: () => limiter.rateLimit(params), consumeQuota: alwaysAllowQuota,
    providerFactory: () => ({ analyze: async () => { providerCalls += 1; return VALID_RAW_PLAN as never; } }),
    log: NOOP_LOG,
  });
  const response = await handler(requestWithFile(pngFile()));
  assert.equal(response.status, 429);
  const body = await response.json();
  assert.equal(body.code, "RATE_LIMITED");
  assert.ok(response.headers.get("Retry-After"));
  assert.equal(providerCalls, 0);
});

test("fichier absent : 400 MISSING_FILE", async () => {
  const handler = createAnalyzeHandler({ requireUser: authenticated, rateLimit: createRateLimiter().rateLimit, consumeQuota: alwaysAllowQuota, providerFactory: providerReturning(VALID_RAW_PLAN), log: NOOP_LOG });
  const response = await handler(requestWithFile());
  assert.equal(response.status, 400);
  assert.equal((await response.json()).code, "MISSING_FILE");
});

test("type de fichier invalide : 415 UNSUPPORTED_TYPE", async () => {
  const handler = createAnalyzeHandler({ requireUser: authenticated, rateLimit: createRateLimiter().rateLimit, consumeQuota: alwaysAllowQuota, providerFactory: providerReturning(VALID_RAW_PLAN), log: NOOP_LOG });
  const response = await handler(requestWithFile(new File(["texte"], "plan.txt", { type: "text/plain" })));
  assert.equal(response.status, 415);
  assert.equal((await response.json()).code, "UNSUPPORTED_TYPE");
});

test("fichier trop volumineux : 413 FILE_TOO_LARGE", async () => {
  const handler = createAnalyzeHandler({ requireUser: authenticated, rateLimit: createRateLimiter().rateLimit, consumeQuota: alwaysAllowQuota, providerFactory: providerReturning(VALID_RAW_PLAN), log: NOOP_LOG });
  const oversized = new File([new Uint8Array(20 * 1024 * 1024 + 1)], "plan.png", { type: "image/png" });
  const response = await handler(requestWithFile(oversized));
  assert.equal(response.status, 413);
  assert.equal((await response.json()).code, "FILE_TOO_LARGE");
});

test("signature de fichier invalide : 415 INVALID_SIGNATURE", async () => {
  const handler = createAnalyzeHandler({ requireUser: authenticated, rateLimit: createRateLimiter().rateLimit, consumeQuota: alwaysAllowQuota, providerFactory: providerReturning(VALID_RAW_PLAN), log: NOOP_LOG });
  const fakePng = new File([new Uint8Array([1, 2, 3, 4])], "plan.png", { type: "image/png" });
  const response = await handler(requestWithFile(fakePng));
  assert.equal(response.status, 415);
  assert.equal((await response.json()).code, "INVALID_SIGNATURE");
});

// Étape "LAST FUNCTIONAL GAP", point 4 : WEBP réellement activé (le fournisseur vision accepte ce
// mimeType nativement, voir plan-analysis-service.ts) — signature RIFF....WEBP vérifiée comme pour
// les autres formats, jamais une déclaration de type prise sur parole.
const WEBP_BYTES = new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50, 1, 2, 3]);
test("WEBP valide est accepté et analysé comme les autres formats image", async () => {
  const handler = createAnalyzeHandler({ requireUser: authenticated, rateLimit: createRateLimiter().rateLimit, consumeQuota: alwaysAllowQuota, providerFactory: providerReturning(VALID_RAW_PLAN), log: NOOP_LOG });
  const webpFile = new File([WEBP_BYTES], "plan.webp", { type: "image/webp" });
  const response = await handler(requestWithFile(webpFile));
  assert.equal(response.status, 200);
});

test("WEBP à la signature invalide (déclaré webp, pas un vrai conteneur RIFF/WEBP) : 415 INVALID_SIGNATURE", async () => {
  const handler = createAnalyzeHandler({ requireUser: authenticated, rateLimit: createRateLimiter().rateLimit, consumeQuota: alwaysAllowQuota, providerFactory: providerReturning(VALID_RAW_PLAN), log: NOOP_LOG });
  const fakeWebp = new File([new Uint8Array([1, 2, 3, 4])], "plan.webp", { type: "image/webp" });
  const response = await handler(requestWithFile(fakeWebp));
  assert.equal(response.status, 415);
  assert.equal((await response.json()).code, "INVALID_SIGNATURE");
});

test("provider non configuré : 503 PROVIDER_NOT_CONFIGURED", async () => {
  const handler = createAnalyzeHandler({ requireUser: authenticated, rateLimit: createRateLimiter().rateLimit, consumeQuota: alwaysAllowQuota, providerFactory: () => null, log: NOOP_LOG });
  const response = await handler(requestWithFile(pngFile()));
  assert.equal(response.status, 503);
  assert.equal((await response.json()).code, "PROVIDER_NOT_CONFIGURED");
});

test("résultat IA invalide : 502 INVALID_RESULT", async () => {
  const handler = createAnalyzeHandler({ requireUser: authenticated, rateLimit: createRateLimiter().rateLimit, consumeQuota: alwaysAllowQuota, providerFactory: providerReturning({ nonsense: true }), log: NOOP_LOG });
  const response = await handler(requestWithFile(pngFile()));
  assert.equal(response.status, 502);
  assert.equal((await response.json()).code, "INVALID_RESULT");
});

test("erreur provider : 502 PROVIDER_FAILED, aucune fuite de détail interne", async () => {
  const handler = createAnalyzeHandler({ requireUser: authenticated, rateLimit: createRateLimiter().rateLimit, consumeQuota: alwaysAllowQuota, providerFactory: providerThrowing(new Error("upstream exploded with a stack trace and internal host names")), log: NOOP_LOG });
  const response = await handler(requestWithFile(pngFile()));
  assert.equal(response.status, 502);
  const body = await response.json();
  assert.equal(body.code, "PROVIDER_FAILED");
  assert.equal(body.error.includes("upstream exploded"), false);
  assert.equal(body.error.includes("stack"), false);
});

test("une erreur provider libère malgré tout le slot de concurrence (finally)", async () => {
  const limiter = createRateLimiter();
  const params = { userId: USER.userId, key: "plan-analysis", limit: 10, window: 60_000, maxConcurrent: 1 };
  const failingHandler = createAnalyzeHandler({ requireUser: authenticated, rateLimit: () => limiter.rateLimit(params), consumeQuota: alwaysAllowQuota, providerFactory: providerThrowing(new Error("boom")), log: NOOP_LOG });
  const first = await failingHandler(requestWithFile(pngFile()));
  assert.equal(first.status, 502);
  const succeedingHandler = createAnalyzeHandler({ requireUser: authenticated, rateLimit: () => limiter.rateLimit(params), consumeQuota: alwaysAllowQuota, providerFactory: providerReturning(VALID_RAW_PLAN), log: NOOP_LOG });
  const second = await succeedingHandler(requestWithFile(pngFile()));
  assert.equal(second.status, 200);
});

test("aucune donnée sensible (clé API, prompt) n'apparaît dans une réponse d'erreur", async () => {
  const handler = createAnalyzeHandler({ requireUser: authenticated, rateLimit: createRateLimiter().rateLimit, consumeQuota: alwaysAllowQuota, providerFactory: () => null, log: NOOP_LOG });
  const response = await handler(requestWithFile(pngFile()));
  const text = await response.text();
  assert.equal(/sk-[a-zA-Z0-9]/.test(text), false);
  assert.equal(text.toLowerCase().includes("openai"), false);
  assert.equal(text.toLowerCase().includes("prompt"), false);
});

// --- Journalisation des appels IA (étape 10e) ---

function collectingLog(): { entries: AiCallEntry[]; log: (entry: AiCallEntry) => void } {
  const entries: AiCallEntry[] = [];
  return { entries, log: (entry) => entries.push(entry) };
}

test("succès : un appel réussi est journalisé avec capability/provider/model/durée, sans code d'erreur", async () => {
  const { entries, log } = collectingLog();
  const handler = createAnalyzeHandler({ requireUser: authenticated, rateLimit: createRateLimiter().rateLimit, consumeQuota: alwaysAllowQuota, providerFactory: providerReturning(VALID_RAW_PLAN), log });
  const response = await handler(requestWithFile(pngFile()));
  assert.equal(response.status, 200);
  assert.equal(entries.length, 1);
  assert.equal(entries[0].capability, "plan-analysis");
  assert.equal(entries[0].provider, "openai");
  assert.equal(entries[0].model, "gpt-4.1-mini");
  assert.equal(entries[0].success, true);
  assert.equal("errorCode" in entries[0], false);
  assert.equal(typeof entries[0].durationMs, "number");
  assert.ok(entries[0].durationMs >= 0);
});

test("erreur provider : journalisée avec success=false et le code métier PROVIDER_FAILED", async () => {
  const { entries, log } = collectingLog();
  const handler = createAnalyzeHandler({ requireUser: authenticated, rateLimit: createRateLimiter().rateLimit, consumeQuota: alwaysAllowQuota, providerFactory: providerThrowing(new Error("boom")), log });
  await handler(requestWithFile(pngFile()));
  assert.equal(entries.length, 1);
  assert.equal(entries[0].success, false);
  assert.equal(entries[0].errorCode, "PROVIDER_FAILED");
  assert.equal(entries[0].provider, "openai");
});

test("timeout : journalisé avec success=false et le code métier PROVIDER_TIMEOUT", async () => {
  const { entries, log } = collectingLog();
  const timeoutError = new DOMException("aborted", "TimeoutError");
  const handler = createAnalyzeHandler({ requireUser: authenticated, rateLimit: createRateLimiter().rateLimit, consumeQuota: alwaysAllowQuota, providerFactory: providerThrowing(timeoutError), log });
  await handler(requestWithFile(pngFile()));
  assert.equal(entries.length, 1);
  assert.equal(entries[0].success, false);
  assert.equal(entries[0].errorCode, "PROVIDER_TIMEOUT");
});

test("la durée mesurée reflète effectivement le temps passé dans l'appel", async () => {
  const { entries, log } = collectingLog();
  const slowProvider = (): PlanAnalysisProvider => ({ providerName: "openai", model: "gpt-4.1-mini", analyze: async () => { await new Promise((resolve) => setTimeout(resolve, 30)); return VALID_RAW_PLAN as never; } });
  const handler = createAnalyzeHandler({ requireUser: authenticated, rateLimit: createRateLimiter().rateLimit, consumeQuota: alwaysAllowQuota, providerFactory: slowProvider, log });
  await handler(requestWithFile(pngFile()));
  assert.equal(entries.length, 1);
  assert.ok(entries[0].durationMs >= 25, `attendu >= 25ms, obtenu ${entries[0].durationMs}`);
});

test("provider non configuré : journalisé avec provider/model absents et le code PROVIDER_NOT_CONFIGURED", async () => {
  const { entries, log } = collectingLog();
  const handler = createAnalyzeHandler({ requireUser: authenticated, rateLimit: createRateLimiter().rateLimit, consumeQuota: alwaysAllowQuota, providerFactory: () => null, log });
  await handler(requestWithFile(pngFile()));
  assert.equal(entries.length, 1);
  assert.equal(entries[0].success, false);
  assert.equal(entries[0].errorCode, "PROVIDER_NOT_CONFIGURED");
  assert.equal(entries[0].provider, undefined);
  assert.equal(entries[0].model, undefined);
});

test("échec de validation (fichier invalide) : aucune entrée journalisée, le provider n'a jamais été sollicité", async () => {
  const { entries, log } = collectingLog();
  const handler = createAnalyzeHandler({ requireUser: authenticated, rateLimit: createRateLimiter().rateLimit, consumeQuota: alwaysAllowQuota, providerFactory: providerReturning(VALID_RAW_PLAN), log });
  await handler(requestWithFile());
  assert.equal(entries.length, 0);
});

test("aucune fuite : ni clé API, ni contenu de fichier, ni prompt/résultat complet dans l'entrée journalisée", async () => {
  const { entries, log } = collectingLog();
  process.env.OPENAI_API_KEY = "sk-should-never-appear-in-any-log-entry";
  try {
    const sensitivePlan = { ...VALID_RAW_PLAN, rooms: [{ id: "r1", name: "SENSITIVE_ROOM_NAME", type: "salon", position: { x: 0, y: 0 }, confidence: 0.9 }] };
    const handler = createAnalyzeHandler({ requireUser: authenticated, rateLimit: createRateLimiter().rateLimit, consumeQuota: alwaysAllowQuota, providerFactory: providerReturning(sensitivePlan), log });
    const sensitiveBytes = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, ...Buffer.from("SENSITIVE_FILE_BYTES")]);
    await handler(requestWithFile(new File([sensitiveBytes], "plan.png", { type: "image/png" })));
  } finally {
    delete process.env.OPENAI_API_KEY;
  }
  assert.equal(entries.length, 1);
  const serialized = JSON.stringify(entries[0]);
  assert.deepEqual(Object.keys(entries[0]).sort(), ["capability", "durationMs", "model", "provider", "success"].sort());
  assert.equal(serialized.includes("sk-should-never-appear"), false);
  assert.equal(serialized.includes("SENSITIVE_ROOM_NAME"), false);
  assert.equal(serialized.includes("SENSITIVE_FILE_BYTES"), false);
  assert.equal(serialized.toLowerCase().includes("base64"), false);
  assert.equal(serialized.toLowerCase().includes("prompt"), false);
});

// --- Persistance des projets après analyse (étape "persistance minimale") ---

test("analyse réussie + projectId + dépendance projects fournie : le plan est sauvegardé pour l'utilisateur courant, saved=true dans la réponse", async () => {
  const saver = fakeProjectSaver("succeed");
  const handler = createAnalyzeHandler({ requireUser: authenticated, rateLimit: createRateLimiter().rateLimit, consumeQuota: alwaysAllowQuota, providerFactory: providerReturning(VALID_RAW_PLAN), log: NOOP_LOG, projects: saver });
  const response = await handler(requestWithFile(pngFile(), "project-123"));
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.saved, true);
  assert.equal(saver.calls.length, 1);
  assert.equal(saver.calls[0].id, "project-123");
  assert.equal(saver.calls[0].userId, USER.userId);
});

test("analyse réussie sans projectId : aucune tentative de sauvegarde, saved=false", async () => {
  const saver = fakeProjectSaver("succeed");
  const handler = createAnalyzeHandler({ requireUser: authenticated, rateLimit: createRateLimiter().rateLimit, consumeQuota: alwaysAllowQuota, providerFactory: providerReturning(VALID_RAW_PLAN), log: NOOP_LOG, projects: saver });
  const response = await handler(requestWithFile(pngFile()));
  assert.equal(response.status, 200);
  assert.equal((await response.json()).saved, false);
  assert.equal(saver.calls.length, 0);
});

test("analyse réussie + projectId, mais aucune dépendance projects fournie : la réponse reste 200 avec le plan, saved=false", async () => {
  const handler = createAnalyzeHandler({ requireUser: authenticated, rateLimit: createRateLimiter().rateLimit, consumeQuota: alwaysAllowQuota, providerFactory: providerReturning(VALID_RAW_PLAN), log: NOOP_LOG });
  const response = await handler(requestWithFile(pngFile(), "project-123"));
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.plan.schemaVersion, "1.0");
  assert.equal(body.saved, false);
});

test("échec de la sauvegarde (projet introuvable/plus le vôtre) : l'analyse reste 200 avec le plan, saved=false — jamais une erreur d'analyse", async () => {
  const saver = fakeProjectSaver("fail");
  const handler = createAnalyzeHandler({ requireUser: authenticated, rateLimit: createRateLimiter().rateLimit, consumeQuota: alwaysAllowQuota, providerFactory: providerReturning(VALID_RAW_PLAN), log: NOOP_LOG, projects: saver });
  const response = await handler(requestWithFile(pngFile(), "not-mine"));
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.plan.schemaVersion, "1.0");
  assert.equal(body.saved, false);
});

test("analyse échouée (résultat invalide) avec un projectId : aucune tentative de sauvegarde — ne remplace jamais silencieusement un projet valide", async () => {
  const saver = fakeProjectSaver("succeed");
  const handler = createAnalyzeHandler({ requireUser: authenticated, rateLimit: createRateLimiter().rateLimit, consumeQuota: alwaysAllowQuota, providerFactory: providerReturning({ nonsense: true }), log: NOOP_LOG, projects: saver });
  const response = await handler(requestWithFile(pngFile(), "project-123"));
  assert.equal(response.status, 502);
  assert.equal((await response.json()).code, "INVALID_RESULT");
  assert.equal(saver.calls.length, 0);
});

test("erreur provider avec un projectId : aucune tentative de sauvegarde", async () => {
  const saver = fakeProjectSaver("succeed");
  const handler = createAnalyzeHandler({ requireUser: authenticated, rateLimit: createRateLimiter().rateLimit, consumeQuota: alwaysAllowQuota, providerFactory: providerThrowing(new Error("boom")), log: NOOP_LOG, projects: saver });
  await handler(requestWithFile(pngFile(), "project-123"));
  assert.equal(saver.calls.length, 0);
});

// --- Quota mensuel persistant (étape "FINAL LAUNCH BLOCKERS") : distinct du rate-limiter horaire ---

test("quota mensuel atteint : 429 QUOTA_EXCEEDED, jamais d'appel provider", async () => {
  let providerCalled = false;
  const exhaustedQuota = async () => ({ allowed: false, used: 30, limit: 30, remaining: 0, period: "2026-01" });
  const handler = createAnalyzeHandler({ requireUser: authenticated, rateLimit: createRateLimiter().rateLimit, consumeQuota: exhaustedQuota, providerFactory: () => { providerCalled = true; return providerReturning(VALID_RAW_PLAN)(); }, log: NOOP_LOG });
  const response = await handler(requestWithFile(pngFile()));
  assert.equal(response.status, 429);
  assert.equal((await response.json()).code, "QUOTA_EXCEEDED");
  assert.equal(providerCalled, false);
});

test("quota jamais consommé pour une requête rejetée par le rate-limit (avant tout déclenchement réel)", async () => {
  let quotaCalls = 0;
  const limiter = createRateLimiter();
  const exhaustedRateLimit = () => { limiter.rateLimit({ userId: USER.userId, key: "plan-analysis", limit: 1, window: 60_000 }); return limiter.rateLimit({ userId: USER.userId, key: "plan-analysis", limit: 1, window: 60_000 }); };
  const handler = createAnalyzeHandler({ requireUser: authenticated, rateLimit: exhaustedRateLimit, consumeQuota: async () => { quotaCalls += 1; return alwaysAllowQuota(); }, providerFactory: providerReturning(VALID_RAW_PLAN), log: NOOP_LOG });
  const response = await handler(requestWithFile(pngFile()));
  assert.equal(response.status, 429);
  assert.equal(quotaCalls, 0);
});

test("quota consommé pour une opération réellement déclenchée, y compris si le fichier s'avère invalide (la tentative a bien eu lieu)", async () => {
  let quotaCalls = 0;
  const countingQuota = async (...args: Parameters<typeof alwaysAllowQuota>) => { quotaCalls += 1; return alwaysAllowQuota(...args); };
  const handler = createAnalyzeHandler({ requireUser: authenticated, rateLimit: createRateLimiter().rateLimit, consumeQuota: countingQuota, providerFactory: providerReturning(VALID_RAW_PLAN), log: NOOP_LOG });
  const badFile = new File([new Uint8Array([1, 2, 3])], "not-an-image.txt", { type: "text/plain" });
  const response = await handler(requestWithFile(badFile));
  assert.equal(response.status, 415);
  assert.equal(quotaCalls, 1);
});

test("quota consommé une seule fois pour une analyse réussie", async () => {
  let quotaCalls = 0;
  const countingQuota = async (...args: Parameters<typeof alwaysAllowQuota>) => { quotaCalls += 1; return alwaysAllowQuota(...args); };
  const handler = createAnalyzeHandler({ requireUser: authenticated, rateLimit: createRateLimiter().rateLimit, consumeQuota: countingQuota, providerFactory: providerReturning(VALID_RAW_PLAN), log: NOOP_LOG });
  const response = await handler(requestWithFile(pngFile()));
  assert.equal(response.status, 200);
  assert.equal(quotaCalls, 1);
});
