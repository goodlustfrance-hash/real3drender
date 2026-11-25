// Actions du Photo Studio (étape "CONSOLIDATION PRODUIT", point 9 : "Le textarea ne doit plus être
// l'interface principale"). Chaque action est SÉLECTIONNABLE : la ou les actions choisies composent
// elles-mêmes la demande envoyée au fournisseur (voir composePhotoPrompt), et le champ libre ne
// sert plus qu'à préciser — il redevient facultatif, exactement comme une sélection de produit.
// Il n'existe toujours AUCUN pipeline de segmentation/masquage par objet : un seul appel
// image+prompt→image sur la photo ACTIVE (voir photo-redesign-provider.ts), éventuellement borné
// par une zone tracée à la main. Données pures, importables depuis un composant client.
import type { AiTaskType } from "../ai-guard/model-capabilities.ts";
import type { PhotoZoneAction } from "./photo-zone.ts";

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


// --- TÂCHE IA CORRESPONDANTE (ticket « SIMPLIFIER REAL3DRENDER + CHOIX DE L'IA », points 9 et 10) --
//
// C'est cette tâche qui décide QUELS modèles sont proposés, et laquelle est journalisée. Elle est
// déduite de ce que l'utilisateur a réellement demandé — l'action de zone, et la présence ou non
// d'un produit joint — jamais d'un nom de modèle ni d'un réglage caché.
//
// Le cas qui compte : « Changer » AVEC un produit exige de lire une image de plus (le produit) en
// plus de la photo et du masque. Un modèle mono-référence ne verrait jamais le produit — il
// inventerait un canapé. Sans produit, la même action ne demande rien de tel : imposer le
// multi-références écarterait des modèles capables, pour rien.
export function photoTaskFor(input: { zone: boolean; zoneAction: PhotoZoneAction; hasProduct: boolean }): AiTaskType {
  if (!input.zone) return "photo-edit";
  switch (input.zoneAction) {
    case "material": return "photo-material";
    case "remove": return "photo-remove";
    case "add": return "photo-add";
    default: return input.hasProduct ? "photo-replace" : "photo-edit";
  }
}

// --- RACCOURCIS D'ENTRÉE (point 5 du ticket) ----------------------------------------------------
//
// « Ne pas avoir 8 outils différents qui redirigent tous vers la même page. Les anciens raccourcis
// peuvent continuer d'exister dans le catalogue, mais ils doivent ouvrir Photo Studio avec l'action
// déjà présélectionnée. »
//
// Un raccourci n'ouvre donc plus une page vide : il pré-sélectionne l'ACTION DE ZONE réelle, et
// coche l'action rapide correspondante. Tout reste modifiable ensuite — c'est un point de départ,
// jamais un mode verrouillé.
export interface PhotoEntryPoint { designWorkflow?: import("./photo-design-brief.ts").PhotoDesignWorkflow; action: PhotoZoneAction; actionId?: string; label: string }

export const PHOTO_ENTRY_POINTS: Record<string, PhotoEntryPoint> = {
  interior: { action: "change", designWorkflow: "interior", label: "Réinventer l’intérieur" },
  staging: { action: "add", designWorkflow: "staging", label: "Meubler une pièce vide" },
  exterior: { action: "material", designWorkflow: "exterior", label: "Rénover une façade" },
  landscape: { action: "add", designWorkflow: "landscape", label: "Imaginer un jardin" },
  enhance: { action: "change", designWorkflow: "enhance", label: "Sublimer une photo" },
  change: { action: "change", actionId: "replace-furniture", label: "Remplacer un meuble" },
  add: { action: "add", actionId: "add-furniture", label: "Ajouter du mobilier" },
  remove: { action: "remove", actionId: "remove-element", label: "Supprimer un objet" },
  material: { action: "material", actionId: "floor", label: "Changer le sol" },
  walls: { action: "material", actionId: "walls", label: "Changer les murs" },
  decor: { action: "add", actionId: "add-decor", label: "Ajouter de la décoration" },
  lighting: { action: "add", actionId: "add-lighting", label: "Ajouter des luminaires" },
  product: { action: "change", actionId: "replace-furniture", label: "Mettre un produit en situation" },
};

/** Lit le paramètre `?action=` d'une URL. Une valeur inconnue ne pré-sélectionne RIEN plutôt que de
 *  choisir à la place de l'utilisateur. Pure. */
export function readPhotoEntryPoint(raw: string | null | undefined): PhotoEntryPoint | null {
  return typeof raw === "string" && raw in PHOTO_ENTRY_POINTS ? PHOTO_ENTRY_POINTS[raw] : null;
}
