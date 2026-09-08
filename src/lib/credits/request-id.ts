// Clé d'IDEMPOTENCE d'un clic, partagée par les trois générations facturables (rendu, Photo Studio,
// vidéo) — ticket « CRÉDITS » et ticket « BUG VIDÉO EN DOUBLE », même besoin exactement : deux
// requêtes portant la même clé désignent LA MÊME génération, donc un seul job, un seul appel
// fournisseur, un seul débit.
//
// Elle est produite au moment du clic, dans le navigateur, et renvoyée à l'identique si la requête
// doit être rejouée. `crypto.randomUUID` n'existe que sur une origine sécurisée ; le repli reste
// unique par tirage + horodatage — jamais une valeur constante, qui ferait passer deux clics
// DIFFÉRENTS pour un seul.
export function newRequestId(): string {
  const uuid = globalThis.crypto?.randomUUID?.();
  return uuid ?? `r3d-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}
