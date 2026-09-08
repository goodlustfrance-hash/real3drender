// Traduit une réponse HTTP de /api/projects/[id]/design-variants en message utilisateur, jamais un
// code technique, un statut HTTP ou un détail de fournisseur (même principe que
// messageForRenderResponse, render-messages.ts) — un particulier ne doit jamais voir "OpenRouter",
// "502" ou un fragment de JSON.
const GENERIC_DESIGN_FAILURE_MESSAGE = "Nous n'avons pas réussi à générer de propositions. Réessayez dans quelques instants.";

export function messageForDesignResponse(status: number, code: string | undefined): string {
  if (status === 401) return "Vous devez être connecté pour utiliser Imagine.";
  if (status === 429) return "Trop de propositions demandées pour le moment. Réessayez dans quelques minutes.";
  if (code === "PROJECT_NOT_FOUND") return "Projet introuvable.";
  if (code === "PROJECT_HAS_NO_PLAN") return "Ce projet n'a pas encore de plan analysé à imaginer.";
  if (code === "DESIGN_PROVIDER_NOT_CONFIGURED") return "Imagine n'est pas encore disponible sur ce projet.";
  // DESIGN_INVALID_INPUT, DESIGN_INVALID_RESULT, DESIGN_PROVIDER_FAILED, DESIGN_PROVIDER_TIMEOUT
  // et tout statut serveur inattendu (>=500) : toujours le même message générique, jamais le code,
  // jamais le fournisseur.
  return GENERIC_DESIGN_FAILURE_MESSAGE;
}
