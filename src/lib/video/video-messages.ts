// Traduit une réponse HTTP de /api/projects/[id]/videos en message utilisateur, jamais un code
// technique, un statut HTTP ou un détail de fournisseur (même principe que
// messageForPhotoRedesignResponse/messageForRenderResponse).
const GENERIC_VIDEO_FAILURE_MESSAGE = "Nous n'avons pas réussi à générer cette vidéo. Réessayez dans quelques instants.";

export function messageForVideoResponse(status: number, code: string | undefined): string {
  if (status === 401) return "Vous devez être connecté pour utiliser Video Studio.";
  if (status === 429) return "Trop de vidéos demandées pour le moment. Réessayez dans quelques minutes.";
  // 402, distinct du 429 : le compte n'est pas freiné, il manque des crédits (ticket « CRÉDITS »).
  if (status === 402) return "Crédits Real3DRender insuffisants pour cette génération. Consultez votre solde dans Paramètres → Crédits.";
  if (code === "CREDITS_BUSY") return "Une autre opération est en cours sur votre compte. Réessayez dans un instant.";
  if (code === "PROJECT_NOT_FOUND") return "Projet introuvable.";
  if (code === "VIDEO_SOURCE_NOT_FOUND") return "La source choisie est introuvable pour ce projet.";
  if (code === "VIDEO_PROVIDER_NOT_CONFIGURED") return "Video Studio n'est pas encore disponible sur cet environnement.";
  // VIDEO_INVALID_INPUT, VIDEO_INVALID_RESULT, VIDEO_PROVIDER_FAILED, VIDEO_PROVIDER_TIMEOUT et
  // tout statut serveur inattendu (>=500) : toujours le même message générique, jamais le code,
  // jamais le fournisseur.
  return GENERIC_VIDEO_FAILURE_MESSAGE;
}
