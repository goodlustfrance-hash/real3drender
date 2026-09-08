import assert from "node:assert/strict";
import test from "node:test";
import { createRateLimiter } from "../src/lib/ai-guard/rate-limiter.ts";
import { rateLimitHeaders, rateLimitResponse } from "../src/lib/ai-guard/http.ts";

function clockAt(startMs: number) { let now = startMs; return { now: () => now, advance: (ms: number) => { now += ms; } }; }

test("première requête autorisée", () => {
  const limiter = createRateLimiter();
  const decision = limiter.rateLimit({ userId: "u1", key: "plan-analysis", limit: 3, window: 1000 });
  assert.equal(decision.allowed, true);
  if (decision.allowed) assert.equal(decision.remaining, 2);
});

test("requêtes successives jusqu'à la limite restent autorisées", () => {
  const limiter = createRateLimiter();
  const params = { userId: "u1", key: "plan-analysis", limit: 3, window: 1000 };
  const remainders = [0, 1, 2].map(() => { const decision = limiter.rateLimit(params); assert.equal(decision.allowed, true); return decision.allowed ? decision.remaining : -1; });
  assert.deepEqual(remainders, [2, 1, 0]);
});

test("la requête suivant le dépassement est refusée avec RATE_LIMITED", () => {
  const limiter = createRateLimiter();
  const params = { userId: "u1", key: "plan-analysis", limit: 2, window: 1000 };
  limiter.rateLimit(params);
  limiter.rateLimit(params);
  const decision = limiter.rateLimit(params);
  if (decision.allowed) return assert.fail("la décision aurait dû être refusée");
  if (decision.reason !== "RATE_LIMITED") return assert.fail(`raison inattendue : ${decision.reason}`);
  assert.equal(decision.remaining, 0);
  assert.ok(decision.retryAfterMs > 0);
});

test("une nouvelle fenêtre temporelle redonne du quota", () => {
  const clock = clockAt(0);
  const limiter = createRateLimiter(clock.now);
  const params = { userId: "u1", key: "plan-analysis", limit: 1, window: 1000 };
  assert.equal(limiter.rateLimit(params).allowed, true);
  assert.equal(limiter.rateLimit(params).allowed, false);
  clock.advance(1000);
  const decision = limiter.rateLimit(params);
  assert.equal(decision.allowed, true);
  if (decision.allowed) assert.equal(decision.remaining, 0);
});

test("des utilisateurs distincts sont isolés l'un de l'autre", () => {
  const limiter = createRateLimiter();
  const forUser = (userId: string) => limiter.rateLimit({ userId, key: "plan-analysis", limit: 1, window: 1000 });
  assert.equal(forUser("u1").allowed, true);
  assert.equal(forUser("u1").allowed, false);
  assert.equal(forUser("u2").allowed, true);
});

test("des clés (capacités) distinctes pour un même utilisateur sont isolées l'une de l'autre", () => {
  const limiter = createRateLimiter();
  const forKey = (key: string) => limiter.rateLimit({ userId: "u1", key, limit: 1, window: 1000 });
  assert.equal(forKey("plan-analysis").allowed, true);
  assert.equal(forKey("plan-analysis").allowed, false);
  assert.equal(forKey("decoration").allowed, true);
});

test("un appel concurrent au-delà de maxConcurrent est refusé tant qu'aucun slot n'est libéré", () => {
  const limiter = createRateLimiter();
  const params = { userId: "u1", key: "plan-analysis", limit: 10, window: 1000, maxConcurrent: 2 };
  const first = limiter.rateLimit(params);
  const second = limiter.rateLimit(params);
  assert.equal(first.allowed, true);
  assert.equal(second.allowed, true);
  const third = limiter.rateLimit(params);
  assert.equal(third.allowed, false);
  if (!third.allowed) assert.equal(third.reason, "CONCURRENCY_LIMITED");
  if (first.allowed) first.release();
  const fourth = limiter.rateLimit(params);
  assert.equal(fourth.allowed, true);
});

test("release() est idempotent : l'appeler plusieurs fois ne libère pas plus d'un slot", () => {
  const limiter = createRateLimiter();
  const params = { userId: "u1", key: "plan-analysis", limit: 10, window: 1000, maxConcurrent: 1 };
  const decision = limiter.rateLimit(params);
  assert.equal(decision.allowed, true);
  if (decision.allowed) { decision.release(); decision.release(); decision.release(); }
  const next = limiter.rateLimit(params);
  assert.equal(next.allowed, true);
});

test("la concurrence n'est pas affectée par le renouvellement de la fenêtre de comptage", () => {
  const clock = clockAt(0);
  const limiter = createRateLimiter(clock.now);
  const params = { userId: "u1", key: "plan-analysis", limit: 10, window: 1000, maxConcurrent: 1 };
  const first = limiter.rateLimit(params);
  assert.equal(first.allowed, true);
  clock.advance(1000);
  // La fenêtre de comptage est renouvelée ici, mais l'appel précédent n'a pas encore été libéré :
  // le slot de concurrence doit rester occupé.
  const second = limiter.rateLimit(params);
  assert.equal(second.allowed, false);
  if (first.allowed) first.release();
  const third = limiter.rateLimit(params);
  assert.equal(third.allowed, true);
});

test("le rejet ne consomme pas le quota de fenêtre au-delà de la limite", () => {
  const limiter = createRateLimiter();
  const params = { userId: "u1", key: "plan-analysis", limit: 1, window: 1000 };
  limiter.rateLimit(params);
  limiter.rateLimit(params);
  limiter.rateLimit(params);
  const decision = limiter.rateLimit(params);
  if (decision.allowed) return assert.fail("la décision aurait dû être refusée");
  if (decision.reason !== "RATE_LIMITED") return assert.fail(`raison inattendue : ${decision.reason}`);
  assert.equal(decision.remaining, 0);
});

test("rateLimit valide ses paramètres et refuse une limite ou une fenêtre incohérente", () => {
  const limiter = createRateLimiter();
  assert.throws(() => limiter.rateLimit({ userId: "u1", key: "k", limit: 0, window: 1000 }), RangeError);
  assert.throws(() => limiter.rateLimit({ userId: "u1", key: "k", limit: 1, window: 0 }), RangeError);
  assert.throws(() => limiter.rateLimit({ userId: "u1", key: "k", limit: 1.5, window: 1000 }), RangeError);
});

test("une décision refusée ne contient aucune donnée sensible : uniquement des compteurs et un code", async () => {
  const limiter = createRateLimiter();
  const params = { userId: "u1", key: "plan-analysis", limit: 1, window: 1000 };
  limiter.rateLimit(params);
  const decision = limiter.rateLimit(params);
  assert.equal(decision.allowed, false);
  assert.deepEqual(Object.keys(decision).sort(), ["allowed", "limit", "reason", "remaining", "resetAt", "retryAfterMs"].sort());
  const response = decision.allowed ? null : rateLimitResponse(decision);
  assert.ok(response);
  const body = await (response as Response).json();
  assert.deepEqual(Object.keys(body).sort(), ["code", "error"]);
  assert.equal(body.error.includes("u1"), false);
});

test("rateLimitHeaders expose le quota restant pour une décision autorisée", () => {
  const limiter = createRateLimiter();
  const decision = limiter.rateLimit({ userId: "u1", key: "plan-analysis", limit: 5, window: 1000 });
  assert.equal(decision.allowed, true);
  const headers = decision.allowed ? rateLimitHeaders(decision) as Record<string, string> : {};
  assert.equal(headers["X-RateLimit-Limit"], "5");
  assert.equal(headers["X-RateLimit-Remaining"], "4");
  assert.ok("X-RateLimit-Reset" in headers);
});

test("rateLimitResponse renvoie un statut 429 avec Retry-After", async () => {
  const limiter = createRateLimiter();
  const params = { userId: "u1", key: "plan-analysis", limit: 1, window: 1000 };
  limiter.rateLimit(params);
  const decision = limiter.rateLimit(params);
  assert.equal(decision.allowed, false);
  if (decision.allowed) return;
  const response = rateLimitResponse(decision);
  assert.equal(response.status, 429);
  assert.ok(response.headers.get("Retry-After"));
});

test("clear() réinitialise entièrement l'état du limiteur", () => {
  const limiter = createRateLimiter();
  const params = { userId: "u1", key: "plan-analysis", limit: 1, window: 1000 };
  limiter.rateLimit(params);
  assert.equal(limiter.size(), 1);
  limiter.clear();
  assert.equal(limiter.size(), 0);
  assert.equal(limiter.rateLimit(params).allowed, true);
});
