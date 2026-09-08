import type { RateLimitDecision } from "./rate-limiter.ts";

// Traduction d'une décision de rate-limit en en-têtes HTTP standards, pour qu'un futur appelant
// (une route IA, à l'étape 10c) puisse informer le client de sa situation de quota sans avoir à
// connaître le détail de l'implémentation du limiteur.
export function rateLimitHeaders(decision: RateLimitDecision): HeadersInit {
  if (decision.allowed) return { "X-RateLimit-Limit": String(decision.limit), "X-RateLimit-Remaining": String(decision.remaining), "X-RateLimit-Reset": String(Math.ceil(decision.resetAt / 1000)) };
  const headers: Record<string, string> = { "X-RateLimit-Limit": String(decision.limit), "Retry-After": String(Math.ceil(decision.retryAfterMs / 1000)) };
  if (decision.reason === "RATE_LIMITED") { headers["X-RateLimit-Remaining"] = "0"; headers["X-RateLimit-Reset"] = String(Math.ceil(decision.resetAt / 1000)); }
  return headers;
}

const MESSAGES = { RATE_LIMITED: "Trop de requêtes IA pour cette fenêtre de temps. Réessayez plus tard.", CONCURRENCY_LIMITED: "Trop d'appels IA simultanés. Réessayez dans un instant." } as const;

// Réponse HTTP prête à l'emploi pour une décision refusée : 429, message générique (aucune
// donnée utilisateur ni détail d'implémentation), en-têtes de quota inclus.
export function rateLimitResponse(decision: Extract<RateLimitDecision, { allowed: false }>): Response {
  return Response.json({ error: MESSAGES[decision.reason], code: decision.reason }, { status: 429, headers: rateLimitHeaders(decision) });
}
