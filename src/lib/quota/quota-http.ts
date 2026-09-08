import type { QuotaConsumeResult } from "./quota-store.ts";

// Même principe que ai-guard/http.ts (rateLimitHeaders/rateLimitResponse) pour les quotas mensuels
// persistants — réponse prête à l'emploi, jamais de détail d'implémentation exposé au client.
export function quotaHeaders(decision: QuotaConsumeResult): HeadersInit {
  return { "X-Quota-Limit": String(decision.limit), "X-Quota-Remaining": String(decision.remaining), "X-Quota-Period": decision.period };
}

export function quotaExceededResponse(decision: QuotaConsumeResult): Response {
  return Response.json({ error: "Quota mensuel atteint pour cette fonctionnalité. Il sera réinitialisé au prochain mois.", code: "QUOTA_EXCEEDED" }, { status: 429, headers: quotaHeaders(decision) });
}

export function storageQuotaExceededResponse(): Response {
  return Response.json({ error: "Espace de stockage atteint. Supprimez d'anciens rendus/vidéos ou contactez-nous.", code: "STORAGE_QUOTA_EXCEEDED" }, { status: 429 });
}
