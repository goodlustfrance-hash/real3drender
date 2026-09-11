// Sélection de zone du Photo Studio (étape "Photo Studio : édition ciblée par zone") : une simple
// zone RECTANGULAIRE, en coordonnées NORMALISÉES [0, 1] relatives à l'image entière (origine en
// haut à gauche) — jamais des pixels bruts, pour rester correcte quelle que soit la taille
// d'affichage réelle (aperçu mobile, tablette, plein écran, voir zoneFromPointerDrag). Aucune
// segmentation IA : "Ne cherche pas à faire une segmentation IA complexe pour la V1" (voir l'étape)
// — le fournisseur d'image ne reçoit PAS de masque pixel réel (audit : l'API OpenRouter/Gemini
// utilisée ici, modalities:["image","text"], n'expose aucun paramètre de masque explicite), mais une
// description textuelle de cette zone (voir photo-redesign-instruction.ts) : une APPROXIMATION
// documentée, jamais présentée comme une précision garantie (voir PhotoRedesignForm.tsx et le
// rapport d'étape pour cette limite explicite).
export interface PhotoZone { x: number; y: number; width: number; height: number; }

// Changer/Ajouter/Supprimer (toolbar Photo Studio, étape "édition ciblée par zone") : combiné à la
// zone pour construire le verbe d'instruction envoyé au fournisseur (voir zoneActionInstruction,
// photo-redesign-instruction.ts).
// Ticket « SIMPLIFIER REAL3DRENDER », point 5 : Photo Studio se pilote par QUATRE actions, et
// « Modifier » manquait. Changer un parquet ou repeindre un mur n'est pas « Changer » (qui remplace
// l'objet et reconstruit ce qu'il y avait derrière) : la forme, la position et la fonction de la
// surface doivent rester intactes, seule sa matière change. Sans cette distinction, « Changer le
// sol » demandait au modèle d'effacer le sol — et il effaçait ce qui se trouvait dessus.
export type PhotoZoneAction = "change" | "add" | "remove" | "material";

export const PHOTO_ZONE_ACTION_LABELS: Record<PhotoZoneAction, string> = { change: "Changer", add: "Ajouter", remove: "Supprimer", material: "Modifier" };

export const PHOTO_ZONE_ACTION_HINTS: Record<PhotoZoneAction, string> = {
  change: "Retire ce qui occupe la zone, reconstruit le fond, puis pose le nouvel élément.",
  add: "Ajoute un élément dans la zone sans rien retirer de ce qui existe.",
  remove: "Retire l'élément et comble l'espace dans la continuité du sol et des murs.",
  material: "Change la matière ou la couleur, sans toucher à la forme ni à la position.",
};

/** Les actions qui EFFACENT réellement ce qui occupe la zone. Autorité unique : le masque pixel
 *  (photo-mask.ts) et l'instruction (photo-redesign-instruction.ts) lisent tous deux cette liste,
 *  ils ne peuvent donc pas diverger. « Modifier » n'en fait PAS partie — repeindre un mur ne
 *  supprime pas le mur. */
export const PHOTO_ZONE_ERASING_ACTIONS: PhotoZoneAction[] = ["change", "remove"];

// Sélection quasi nulle (clic accidentel plutôt qu'un vrai tracé) : ignorée, jamais transmise comme
// une zone valide.
const MIN_ZONE_FRACTION = 0.02;
const RANGE_EPSILON = 0.001;

function clamp01(value: number): number { return Math.min(1, Math.max(0, value)); }

/** Construit une zone normalisée à partir de deux points de pointeur (début/fin d'un tracé) et des
 *  dimensions RÉELLES affichées de l'image au moment du tracé (voir PhotoRedesignForm.tsx,
 *  getBoundingClientRect() de l'image active) — jamais les dimensions naturelles du fichier, pour
 *  que la zone reste correcte sur un aperçu responsive. Renvoie `null` pour des bornes invalides ou
 *  un tracé trop petit (clic accidentel), jamais une zone de taille nulle. Fonction pure. */
export function zoneFromPointerDrag(start: { x: number; y: number }, end: { x: number; y: number }, bounds: { width: number; height: number }): PhotoZone | null {
  if (!(bounds.width > 0) || !(bounds.height > 0)) return null;
  const x1 = clamp01(start.x / bounds.width);
  const x2 = clamp01(end.x / bounds.width);
  const y1 = clamp01(start.y / bounds.height);
  const y2 = clamp01(end.y / bounds.height);
  const x = Math.min(x1, x2);
  const y = Math.min(y1, y2);
  const width = Math.abs(x2 - x1);
  const height = Math.abs(y2 - y1);
  if (width < MIN_ZONE_FRACTION || height < MIN_ZONE_FRACTION) return null;
  return { x, y, width, height };
}

/** Garde-fou avant tout envoi au serveur (voir photo-redesign-service.ts, isValidPhotoRedesignInput)
 *  : une zone réellement contenue dans l'image, jamais négative ni débordante. Tolère un léger
 *  dépassement d'arrondi flottant (RANGE_EPSILON), jamais une zone réellement hors cadre. */
export function isValidPhotoZone(value: unknown): value is PhotoZone {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Record<string, unknown>;
  const { x, y, width, height } = candidate;
  if (![x, y, width, height].every((entry) => typeof entry === "number" && Number.isFinite(entry))) return false;
  const nx = x as number, ny = y as number, nw = width as number, nh = height as number;
  if (nx < 0 || ny < 0 || nw <= 0 || nh <= 0) return false;
  if (nx + nw > 1 + RANGE_EPSILON || ny + nh > 1 + RANGE_EPSILON) return false;
  return true;
}

/** Description textuelle courte de la position d'une zone dans l'image (grille 3x3), utilisée à la
 *  fois dans l'instruction envoyée au fournisseur (voir buildPhotoRedesignInstruction) et dans
 *  l'interface (badge de la sélection). Fonction pure. */
export function describePhotoZonePosition(zone: PhotoZone): string {
  const centerX = zone.x + zone.width / 2;
  const centerY = zone.y + zone.height / 2;
  const horizontal = centerX < 1 / 3 ? "gauche" : centerX > 2 / 3 ? "droite" : null;
  const vertical = centerY < 1 / 3 ? "haut" : centerY > 2 / 3 ? "bas" : null;
  if (!horizontal && !vertical) return "au centre de l'image";
  if (horizontal && vertical) return `en ${vertical} à ${horizontal} de l'image`;
  return `${vertical ? `en ${vertical}` : `à ${horizontal}`} de l'image`;
}
