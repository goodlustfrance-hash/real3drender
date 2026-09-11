// Traduit une réponse HTTP de /api/projects/[id]/photo-redesign en message utilisateur, jamais un
// code technique, un statut HTTP ou un détail de fournisseur (même principe que
// messageForRenderResponse/messageForDesignResponse).
const GENERIC_PHOTO_REDESIGN_FAILURE_MESSAGE = "Nous n'avons pas réussi à générer cette proposition. Réessayez dans quelques instants.";

export function messageForPhotoRedesignResponse(status: number, code: string | undefined): string {
  if (status === 401) return "Vous devez être connecté pour utiliser le redesign photo.";
  if (status === 429) return "Trop de propositions demandées pour le moment. Réessayez dans quelques minutes.";
  // 402, distinct du 429 : le compte n'est pas freiné, il manque des crédits (ticket « CRÉDITS »).
  if (status === 402) return "Crédits Real3DRender insuffisants pour cette génération. Consultez votre solde dans Paramètres → Crédits.";
  if (code === "CREDITS_BUSY") return "Une autre opération est en cours sur votre compte. Réessayez dans un instant.";
  if (code === "PROJECT_NOT_FOUND") return "Projet introuvable.";
  if (code === "PROJECT_NOT_PHOTO") return "Ce projet n'est pas un projet photo.";
  if (code === "PHOTO_REDESIGN_PROVIDER_NOT_CONFIGURED") return "Le redesign photo n'est pas encore disponible sur cet environnement.";
  if (code === "PHOTO_REDESIGN_PROVIDER_TIMEOUT") return "Cette IA a dépassé le délai autorisé. Réessayez pour lancer un nouvel appel.";
  if (code === "PHOTO_REDESIGN_MODEL_INCAPABLE") return "Cette IA ne possède pas les capacités nécessaires. Choisissez un modèle compatible.";
  if (code === "PHOTO_REDESIGN_PROVIDER_FAILED") return "Cette IA a échoué. Aucun autre modèle n’a été appelé. Vous pouvez réessayer.";
  // PHOTO_REDESIGN_INVALID_INPUT, PHOTO_REDESIGN_INVALID_RESULT, PHOTO_REDESIGN_PROVIDER_FAILED,
  // PHOTO_REDESIGN_PROVIDER_TIMEOUT et tout statut serveur inattendu (>=500) : toujours le même
  // message générique, jamais le code, jamais le fournisseur.
  return GENERIC_PHOTO_REDESIGN_FAILURE_MESSAGE;
}
