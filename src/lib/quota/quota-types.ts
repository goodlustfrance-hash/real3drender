// Types et limites PAR DÉFAUT des quotas — extraits de quota-store.ts (ticket « SUPER ADMIN
// CONFIGURATION ÉDITABLE ») pour la même raison que provider-capabilities.ts : platform-settings.ts
// a besoin de la liste des capacités et des valeurs par défaut, tandis que quota-store.ts a besoin
// des réglages plateforme pour résoudre la limite effective. Sans cette extraction, les deux
// modules s'importeraient mutuellement.
export type QuotaCapability = "plan-analysis" | "imagine" | "image-render" | "photo-redesign" | "video";
export const QUOTA_CAPABILITIES: QuotaCapability[] = ["plan-analysis", "imagine", "image-render", "photo-redesign", "video"];

// Limites mensuelles par défaut, volontairement prudentes tant qu'aucun palier d'abonnement
// n'existe. Depuis ce ticket elles sont SURCHARGEABLES depuis /admin/systeme (voir
// platform-settings.ts, resolveQuotaLimit) : ces constantes restent la valeur appliquée tant
// qu'aucune surcharge n'a été enregistrée.
export const QUOTA_LIMIT_DEFAULTS: Record<QuotaCapability, number> = {
  "plan-analysis": 30,
  imagine: 60,
  "image-render": 40,
  "photo-redesign": 40,
  video: 15,
};

export const QUOTA_CAPABILITY_LABELS: Record<QuotaCapability, string> = {
  "plan-analysis": "Analyse de plan",
  imagine: "Imagine",
  "image-render": "Rendu photoréaliste",
  "photo-redesign": "Photo Studio",
  video: "Vidéo",
};
