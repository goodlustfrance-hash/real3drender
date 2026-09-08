// Statut RÉEL des capacités IA (étape "PASSE FONCTIONNELLE UX", sidebar/homepage) — jamais un
// statut codé en dur ("Bientôt" partout par défaut) : chaque capacité est considérée disponible
// UNIQUEMENT si son provider est explicitement configuré en production (même variable que celle lue
// par providerFactory dans chaque route, voir plan-analysis-provider.ts/design-suggestion-provider.ts/
// image-render-provider.ts/photo-redesign-provider.ts/video-generation-provider.ts) — un statut
// affiché "Disponible" doit toujours correspondre à une route qui répond réellement, jamais à une
// promesse. Module pur (aucune dépendance next/*), utilisable aussi bien depuis un Server Component
// (sidebar, homepage) que depuis les tests.
//
// Ticket « FINITION PRODUIT » : le drapeau `materials` a été retiré. Il valait toujours `false` et
// portait le commentaire « aucun sélecteur de matériaux réel n'existe dans le produit » — devenu
// faux (sélecteur de matériaux dans la scène, catalogue de matières, bibliothèque) et consommé par
// rien. Un statut qui ment, même inutilisé, finit par être réutilisé tel quel.
export interface FeatureStatus {
  /** Analyse de plan : le cœur du produit, déjà actif en production depuis le tout début (voir
   *  l'historique des appels réels journalisés) — jamais conditionné à une variable optionnelle,
   *  contrairement aux capacités ajoutées ensuite ci-dessous. */
  planStudio: boolean;
  imagine: boolean;
  renders: boolean;
  photoStudio: boolean;
  videoStudio: boolean;
}

export function getFeatureStatus(env: Record<string, string | undefined> = process.env): FeatureStatus {
  return {
    planStudio: true,
    imagine: Boolean(env.DESIGN_SUGGESTION_PROVIDER),
    renders: Boolean(env.IMAGE_RENDER_PROVIDER),
    photoStudio: Boolean(env.PHOTO_REDESIGN_PROVIDER),
    videoStudio: Boolean(env.VIDEO_GENERATION_PROVIDER),
  };
}
