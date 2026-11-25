// Visite virtuelle 360° (ticket « VISITE VIRTUELLE 360° INTERACTIVE ») — modèle PUR : aucun import
// Three.js, aucune dépendance React, entièrement testable en Node nu.
//
// Ce module ne décrit QUE des points de vue. Il ne décrit PAS le bâtiment : la visite affiche la
// scène réelle du projet (ProjectPlanScene, exactement celle du Studio), jamais une seconde
// géométrie. Un point de visite est donc une caméra posée dans ce bâtiment, rien de plus — c'est ce
// qui garantit qu'une modification du projet (mur, matériau, mobilier, piscine, étage ajouté) est
// visible dans la visite sans aucune resynchronisation.
//
// Coordonnées : `position` est en MÈTRES dans le repère monde de la scène, comme la caméra
// Three.js elle-même — pas en unités de plan. Les géométries, elles, sont converties depuis les
// unités du plan par toMeters() à l'intérieur de chaque niveau (voir LevelGroup) ; stocker un point
// de vue dans la même unité que le plan obligerait à reconvertir à chaque lecture et rendrait la
// donnée dépendante de l'unité du document. `eyeHeight` est RELATIVE au niveau, comme les élévations
// de murs et de mobilier (même convention que baseElevationZ, voir levels.ts).
import type { ResolvedLevel } from "./types.ts";

export interface TourPoint {
  id: string;
  /** Nom lu par le visiteur sur le hotspot : « Salon », « Cuisine », « Terrasse toiture »… */
  name: string;
  /** Niveau auquel le point appartient — c'est lui qui fixe son altitude de base. */
  levelId: string;
  /** Position au sol, en mètres, repère monde. */
  position: { x: number; z: number };
  /** Hauteur d'œil au-dessus du plancher de SON niveau, en mètres. */
  eyeHeight: number;
  /** Orientation initiale, en degrés (0 = vers -Z, sens horaire vu de dessus). */
  yaw: number;
  /** Inclinaison initiale, en degrés (0 = horizon). Bornée pour ne jamais démarrer tête en bas. */
  pitch: number;
  /** Ordre de parcours, tel que l'auteur l'a rangé. */
  order: number;
  /** Panorama équirectangulaire 2:1 capturé depuis la scène réelle, stocké sur une route privée.
   * Sans image enregistrée, la visite utilise la scène 3D en direct. */
  panoramaUrl?: string;
}

export const TOUR_LIMITS = {
  /** Un parcours au-delà d'une vingtaine d'étapes n'est plus une visite : c'est une liste. */
  points: { max: 24 },
  name: { max: 60 },
  /** Hauteur d'œil : de l'enfant assis au plafond haut. Au-delà, la caméra sort du volume. */
  eyeHeight: { min: 0.4, max: 6 },
  pitch: { min: -85, max: 85 },
} as const;

export const DEFAULT_EYE_HEIGHT_M = 1.6;

export const TOUR_FOV = { min: 35, max: 100, default: 72 } as const;
export function clampTourFov(value: number): number {
  return Number.isFinite(value) ? Math.min(TOUR_FOV.max, Math.max(TOUR_FOV.min, value)) : TOUR_FOV.default;
}
/** Trackpads report pixels; older mice report lines. Preserve gesture magnitude. */
export function tourWheelDelta(delta: number, mode: number, viewportHeight: number): number {
  const pixels = delta * (mode === 1 ? 16 : mode === 2 ? viewportHeight : 1);
  return Math.max(-24, Math.min(24, pixels * .06));
}

/** Ramène un angle en degrés dans [0, 360). */
export function normalizeYaw(degrees: number): number {
  if (!Number.isFinite(degrees)) return 0;
  return ((degrees % 360) + 360) % 360;
}

export function clampPitch(degrees: number): number {
  if (!Number.isFinite(degrees)) return 0;
  return Math.min(TOUR_LIMITS.pitch.max, Math.max(TOUR_LIMITS.pitch.min, degrees));
}

/** `null` = point valide. Sinon, la raison EXACTE, affichable telle quelle à l'utilisateur — même
 *  contrat que describeLevelProblem (levels.ts). */
export function describeTourPointProblem(point: TourPoint): string | null {
  if (typeof point.id !== "string" || point.id.length === 0) return "Identifiant de point manquant.";
  const name = typeof point.name === "string" ? point.name.trim() : "";
  if (name.length === 0) return "Donnez un nom à ce point de visite.";
  if (name.length > TOUR_LIMITS.name.max) return `Le nom ne peut pas dépasser ${TOUR_LIMITS.name.max} caractères.`;
  if (typeof point.levelId !== "string" || point.levelId.length === 0) return "Ce point n'est rattaché à aucun niveau.";
  if (!point.position || !Number.isFinite(point.position.x) || !Number.isFinite(point.position.z)) return "Position du point invalide.";
  if (!Number.isFinite(point.eyeHeight) || point.eyeHeight < TOUR_LIMITS.eyeHeight.min || point.eyeHeight > TOUR_LIMITS.eyeHeight.max) {
    return `La hauteur de caméra doit être comprise entre ${TOUR_LIMITS.eyeHeight.min} et ${TOUR_LIMITS.eyeHeight.max} m.`;
  }
  if (!Number.isFinite(point.yaw)) return "Orientation invalide.";
  if (!Number.isFinite(point.order)) return "Ordre invalide.";
  return null;
}

/** Les points dans l'ordre voulu par l'auteur. `order` fait foi ; l'identifiant ne départage que
 *  deux points d'ordre identique, pour que l'affichage reste stable d'un rendu à l'autre. */
export function sortedTourPoints(points: ReadonlyArray<TourPoint>): TourPoint[] {
  return [...points].sort((a, b) => (a.order - b.order) || a.id.localeCompare(b.id));
}

/** Prochain `order` libre : un point ajouté se range TOUJOURS à la fin, jamais au milieu. */
export function nextTourOrder(points: ReadonlyArray<TourPoint>): number {
  return points.reduce((max, point) => Math.max(max, point.order), -1) + 1;
}

/** Renumérote 0..n-1 d'après l'ordre du TABLEAU reçu, sans le retrier. Utilisé après un
 *  déplacement, où les positions dans le tableau sont déjà celles voulues et où `order` porte
 *  encore les anciennes valeurs — un tri préalable y annulerait précisément l'échange qu'on vient
 *  de faire. */
function renumberInPlace(points: ReadonlyArray<TourPoint>): TourPoint[] {
  return points.map((point, index) => ({ ...point, order: index }));
}

/** Renumérote 0..n-1 en respectant l'ordre logique courant (`order`) — appelé après une
 *  suppression, pour que la numérotation reste dense et lisible. */
export function renumberTourPoints(points: ReadonlyArray<TourPoint>): TourPoint[] {
  return renumberInPlace(sortedTourPoints(points));
}

/** Déplace un point d'un cran. Renvoie la liste inchangée si le mouvement est impossible (premier
 *  vers le haut, dernier vers le bas) plutôt qu'un tableau réordonné silencieusement. */
export function moveTourPoint(points: ReadonlyArray<TourPoint>, id: string, direction: -1 | 1): TourPoint[] {
  const ordered = renumberTourPoints(points);
  const index = ordered.findIndex((point) => point.id === id);
  const target = index + direction;
  if (index === -1 || target < 0 || target >= ordered.length) return ordered;
  const swapped = [...ordered];
  [swapped[index], swapped[target]] = [swapped[target], swapped[index]];
  return renumberInPlace(swapped);
}

export interface TourLevelElevation { id: string; elevationMeters: number; name: string }

/** Altitude du plancher de chaque niveau, en mètres — la seule information dont la visite a besoin
 *  des niveaux. `elevationZ` est exprimée dans l'unité du plan, d'où la conversion fournie par
 *  l'appelant (toMeters), que ce module pur ne peut pas faire lui-même. */
export function tourLevelElevations(levels: ReadonlyArray<ResolvedLevel>, toMeters: (value: number, unit: ResolvedLevel["unit"]) => number): TourLevelElevation[] {
  return levels.map((level) => ({ id: level.id, name: level.name, elevationMeters: toMeters(level.elevationZ, level.unit) }));
}

/** Position MONDE de la caméra pour ce point : plancher de son niveau + hauteur d'œil. Un niveau
 *  inconnu (supprimé depuis) place le point au sol plutôt que de le faire disparaître — le visiteur
 *  garde une vue exploitable, et le panneau du Studio signale le problème. */
export function tourPointWorldPosition(point: TourPoint, levels: ReadonlyArray<TourLevelElevation>): { x: number; y: number; z: number } {
  const level = levels.find((entry) => entry.id === point.levelId);
  return { x: point.position.x, y: (level?.elevationMeters ?? 0) + point.eyeHeight, z: point.position.z };
}

/** Points réellement visitables : ceux dont le niveau existe encore ET n'est pas masqué. Un point
 *  posé sur un niveau supprimé n'est pas effacé (l'auteur peut le rattacher ailleurs), il est
 *  simplement absent de la visite — jamais un hotspot qui mène dans le vide. */
export function visitableTourPoints(points: ReadonlyArray<TourPoint>, levels: ReadonlyArray<TourLevelElevation>): TourPoint[] {
  const known = new Set(levels.map((level) => level.id));
  return sortedTourPoints(points).filter((point) => known.has(point.levelId) && describeTourPointProblem(point) === null);
}

export interface TourHotspot { point: TourPoint; world: { x: number; y: number; z: number }; distanceMeters: number; levelName: string; isOtherLevel: boolean }

/** DEUX POINTS DE VUE AU MÊME ENDROIT SONT LE MÊME ENDROIT. En dessous de cette distance, il n'y a
 *  ni direction dans laquelle regarder, ni chemin à parcourir : un demi-mètre, c'est l'emprise du
 *  visiteur lui-même. */
export const TOUR_HOTSPOT_MIN_DISTANCE_M = 0.5;

/** Hotspots visibles DEPUIS un point : tous les autres points visitables, à leur position réelle
 *  dans la scène. Aucun hotspot décoratif — chacun correspond à un point enregistré, et sa
 *  direction est celle du vrai point, pas une décoration posée sur le pourtour.
 *
 *  UN POINT CONFONDU AVEC CELUI OÙ L'ON SE TIENT N'EST PAS UNE DESTINATION. Sa direction est
 *  indéfinie : la projection à l'écran dégénère et le marqueur se pose sur l'origine de la caméra,
 *  c'est-à-dire HORS du cadre — mesuré à -47, -23 px, un bouton cliquable invisible, et portant
 *  « 0,0 m » comme distance à parcourir. Ces points restent atteignables par la liste du bas, qui
 *  est la navigation fiable ; ce qui disparaît est seulement un marqueur qui ne montrait rien. */
export function tourHotspotsFrom(current: TourPoint, points: ReadonlyArray<TourPoint>, levels: ReadonlyArray<TourLevelElevation>): TourHotspot[] {
  const origin = tourPointWorldPosition(current, levels);
  return visitableTourPoints(points, levels)
    .filter((point) => point.id !== current.id)
    .map((point) => {
      const world = tourPointWorldPosition(point, levels);
      const distanceMeters = Math.hypot(world.x - origin.x, world.y - origin.y, world.z - origin.z);
      return { point, world, distanceMeters, levelName: levels.find((level) => level.id === point.levelId)?.name ?? "", isOtherLevel: point.levelId !== current.levelId };
    })
    .filter((hotspot) => hotspot.distanceMeters >= TOUR_HOTSPOT_MIN_DISTANCE_M)
    .sort((a, b) => a.distanceMeters - b.distanceMeters);
}

/** Noms suggérés dans le panneau du Studio — de simples raccourcis de saisie, jamais des points
 *  créés d'office : une visite ne doit contenir que des pièces qui existent vraiment. */
export const TOUR_POINT_SUGGESTIONS = ["Salon", "Cuisine", "Salle à manger", "Chambre", "Salle de bains", "Bureau", "Couloir", "Entrée", "Terrasse", "Terrasse toiture", "Jardin", "Piscine", "Façade"];
