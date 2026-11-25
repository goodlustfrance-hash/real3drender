// Traduit une réponse HTTP de /api/projects/[id]/renders en message utilisateur, jamais un code
// technique, un statut HTTP ou un détail de fournisseur (même principe que
// messageForAnalysisResponse, use-plan-analysis.ts) — un particulier ne doit jamais voir "Gemini",
// "OpenRouter", "502" ou un fragment de JSON.
const GENERIC_RENDER_FAILURE_MESSAGE = "Nous n'avons pas réussi à créer ce rendu. Réessayez dans quelques instants.";

export function messageForRenderResponse(status: number, code: string | undefined, billing?: { platformCredits?: string; source?: string }): string {
  if (code === "RENDER_FRAMING_TOO_WIDE") return "Le bâtiment est trop petit dans la vue. Rapprochez-le, puis choisissez « Mon cadrage actuel ». Aucun appel IA lancé, aucun crédit consommé.";
  if (billing?.platformCredits === "not-charged" && ["RENDER_GEOMETRY_REJECTED", "RENDER_GEOMETRY_UNVERIFIED"].includes(code ?? "")) return "Illustration créée : vous pouvez l’ouvrir et la télécharger. Le contrôle architectural signale une fidélité à vérifier. Aucun crédit Real3DRender débité ; la réservation éventuelle est libérée. L’appel au fournisseur peut toutefois être facturé sur la clé utilisée.";
  if (code === "RENDER_GEOMETRY_REJECTED") return "Architecture modifiée — résultat rejeté";
  if (code === "RENDER_GEOMETRY_UNVERIFIED") return "Rendu non validé — fidélité architecturale non démontrée";
  if (status === 401) return "Vous devez être connecté pour générer un rendu.";
  if (status === 429) return "Trop de rendus demandés pour le moment. Réessayez dans quelques minutes.";
  // 402, distinct du 429 : le compte n'est pas freiné, il manque des crédits (ticket « CRÉDITS »).
  if (status === 402) return "Crédits Real3DRender insuffisants pour cette génération. Consultez votre solde dans Paramètres → Crédits.";
  if (code === "CREDITS_BUSY") return "Une autre opération est en cours sur votre compte. Réessayez dans un instant.";
  if (code === "PROJECT_NOT_FOUND") return "Projet introuvable.";
  if (code === "PROJECT_HAS_NO_PLAN") return "Ce projet n'a pas encore de plan analysé à mettre en scène.";
  // RENDER_PROVIDER_NOT_CONFIGURED, RENDER_INVALID_INPUT, RENDER_INVALID_RESULT,
  // RENDER_PROVIDER_FAILED, RENDER_PROVIDER_TIMEOUT et tout statut serveur inattendu (>=500) :
  // toujours le même message générique, jamais le code, jamais le fournisseur.
  return GENERIC_RENDER_FAILURE_MESSAGE;
}
