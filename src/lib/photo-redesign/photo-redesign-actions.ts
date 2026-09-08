// Actions du Photo Studio (étape "CONSOLIDATION PRODUIT", point 9 : "Le textarea ne doit plus être
// l'interface principale"). Chaque action est SÉLECTIONNABLE : la ou les actions choisies composent
// elles-mêmes la demande envoyée au fournisseur (voir composePhotoPrompt), et le champ libre ne
// sert plus qu'à préciser — il redevient facultatif, exactement comme une sélection de produit.
// Il n'existe toujours AUCUN pipeline de segmentation/masquage par objet : un seul appel
// image+prompt→image sur la photo ACTIVE (voir photo-redesign-provider.ts), éventuellement borné
// par une zone tracée à la main. Données pures, importables depuis un composant client.
export interface PhotoQuickAction { id: string; label: string; icon: string; promptFragment: string; hint: string; }

/** Les 9 actions visuelles de l'étape (la 10e, "Utiliser mes produits", n'est pas une consigne
 *  texte mais l'ouverture du sélecteur catalogue — voir CatalogPickerPanel.tsx). Ordre = ordre
 *  d'affichage. `promptFragment` est la phrase RÉELLEMENT envoyée : jamais un libellé décoratif
 *  qui ne changerait rien à la génération. */
export const PHOTO_STUDIO_ACTIONS: PhotoQuickAction[] = [
  { id: "add-furniture", label: "Ajouter du mobilier", icon: "▤", promptFragment: "ajoute du mobilier adapté à cet espace", hint: "Meubles cohérents avec la pièce" },
  { id: "replace-furniture", label: "Remplacer un meuble", icon: "⇄", promptFragment: "remplace un meuble existant par un autre mieux adapté", hint: "Le reste de la pièce est conservé" },
  { id: "remove-element", label: "Supprimer un objet", icon: "⊘", promptFragment: "supprime un élément superflu de la pièce et comble l'espace de façon cohérente", hint: "Idéal avec une zone tracée" },
  { id: "floor", label: "Changer le sol", icon: "▦", promptFragment: "change le revêtement de sol", hint: "Parquet, béton ciré, carrelage…" },
  { id: "walls", label: "Changer les murs", icon: "▥", promptFragment: "change la couleur et le matériau visible des murs", hint: "Couleur et matière" },
  { id: "add-lighting", label: "Ajouter des luminaires", icon: "✦", promptFragment: "ajoute des luminaires adaptés à cet espace", hint: "Suspension, lampadaire, appliques" },
  { id: "add-decor", label: "Ajouter de la décoration", icon: "◈", promptFragment: "ajoute des éléments de décoration", hint: "Objets, textiles, cadres" },
  { id: "add-plants", label: "Ajouter des plantes", icon: "❋", promptFragment: "ajoute des plantes d'intérieur", hint: "Verdure et végétal" },
  { id: "full-redesign", label: "Redesign complet", icon: "✧", promptFragment: "redessine entièrement l'aménagement et la décoration de cette pièce, en conservant son architecture", hint: "Mobilier, matériaux et ambiance" },
];

// « Moderne chaleureux » et « Extérieur paysagé » ajoutés au ticket « PARCOURS DESIGNER » : deux
// directions que les décorateurs demandent constamment et qui manquaient à la liste. Ce sont des
// entrées de STYLE au même titre que les six autres — aucune mécanique nouvelle, le style est
// simplement joint à la demande envoyée (voir composePhotoPrompt).
export const PHOTO_INSPIRATIONS = ["Contemporain", "Japandi", "Minimaliste", "Méditerranéen", "Scandinave", "Luxe", "Moderne chaleureux", "Extérieur paysagé"];

export function findPhotoStudioAction(id: string): PhotoQuickAction | undefined {
  return PHOTO_STUDIO_ACTIONS.find((action) => action.id === id);
}

/** Demande FINALE envoyée au fournisseur : les actions sélectionnées (dans l'ordre du catalogue,
 *  jamais dans l'ordre des clics — deux utilisateurs qui cochent la même chose obtiennent la même
 *  consigne), un style d'inspiration éventuel, puis la précision libre. Chaque partie est
 *  facultative : la fonction renvoie une chaîne vide quand rien n'a été demandé, et c'est alors la
 *  seule sélection de produits qui exprime l'intention (voir isValidPhotoRedesignInput). Pure. */
export function composePhotoPrompt(actionIds: string[], inspiration: string | null, freeText: string): string {
  const fragments = PHOTO_STUDIO_ACTIONS.filter((action) => actionIds.includes(action.id)).map((action) => action.promptFragment);
  if (inspiration) fragments.push(`dans un style ${inspiration.toLowerCase()}`);
  const trimmed = freeText.trim();
  if (trimmed.length > 0) fragments.push(trimmed);
  return fragments.join(", ");
}

/** Ajoute une phrase au champ libre existant sans écraser ce que l'utilisateur a déjà écrit, ni la
 *  dupliquer si elle y figure déjà (insensible à la casse) — fonction pure, conservée pour les
 *  points d'entrée qui complètent encore le champ libre plutôt que de cocher une action. */
export function appendPromptFragment(current: string, fragment: string): string {
  const trimmed = current.trim();
  if (trimmed.length === 0) return fragment;
  if (trimmed.toLowerCase().includes(fragment.toLowerCase())) return trimmed;
  return `${trimmed}, ${fragment}`;
}
