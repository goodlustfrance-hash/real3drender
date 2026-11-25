import { findStagingPreset } from "./staging-catalog.ts";
/** Raster guides come from the same Three.js scene/camera as the RGB capture. */
export const GUIDE_CLASSES = { building: 1, upper: 2, opening: 3, pool: 4, fence: 5, terrace: 6, vegetation: 7, stairs: 8, roof: 9 } as const;
export interface GeometryGuides {
  version: 1;
  width: number;
  height: number;
  depth: string;
  normal: string;
  segmentation: string;
  camera: { projection: number[]; world: number[]; near: number; far: number };
}
// DEUX VERROUS, ET UN SEUL EST NÉGOCIABLE.
//
// Jusqu'ici un seul texte mélangeait deux interdits de nature différente : « ne change pas le
// bâtiment » et « n'ajoute aucun paysage ». Le second rendait la mise en situation impossible —
// l'utilisateur choisissait « Jardin méditerranéen » et le prompt lui répondait, dans la même
// requête, « never add or remove landscape elements ». Les deux contraintes se contredisaient et
// c'est le modèle qui tranchait.
//
// ARCHITECTURE_LOCK_SYSTEM est INCONDITIONNEL : volumes, murs, ouvertures, toiture, piscine,
// terrasses, escaliers, clôture, positions de végétation DOCUMENTÉE, cadrage. Il ne s'ouvre jamais,
// quel que soit le décor demandé.
//
// DECOR_LOCK_SYSTEM ne s'applique qu'en l'ABSENCE de mise en situation : sans décor choisi, le
// rendu reste une amélioration photographique de ce qui est déjà là, exactement comme avant.
// Choisir un décor (staging-catalog.ts) le remplace par DECOR_STAGING_SYSTEM, qui autorise
// explicitement à composer l'environnement AUTOUR du bâtiment — jamais à sa place.
export const ARCHITECTURE_LOCK_SYSTEM = `STRICT ARCHITECTURAL PRESERVATION. ARCHITECTURE LOCKED. Preserve exactly ground-floor footprint, upper-floor footprint, visible major openings, pool shape, position and proportions, terraces, boundary wall, roof terraces, documented vegetation positions, camera framing and perspective. Forbidden: changing massing; adding/removing floors; altering roof terraces; moving existing trees; inventing architecture; raw concrete unless explicitly requested. The result must look like a FINISHED premium villa, not a construction-site or concept model. The first RGB image is the sole geometric authority, captured from the user's actual 3D camera. Never redesign or infer hidden geometry. Structured inventories can include off-camera objects: never bring those objects into view. Preserve the exact building silhouette, ground/upper storey masses, walls, opening count/size/positions, stairs, roof, terrace outline, pool shape, fence, documented tree positions, camera framing and perspective. Never add a pergola, and never move, add or remove ARCHITECTURAL elements. Any user style instruction is subordinate to these architectural constraints. Depth, normal and segmentation images are geometric guides, not appearance references; never paint them into the result.`;

export const DECOR_LOCK_SYSTEM = `No staging was requested. Do not invent surroundings: keep the ground boundaries and planting positions exactly as captured. The selected season may change grass and deciduous foliage colours, sky and light, while evergreen palms keep their green foliage. Never add or remove landscape elements. Only improve materials, textures, light, sky, shadows, reflections, water and the surface quality of existing vegetation. Desert or bare ground unless it is already what the capture shows. Do not invent anything outside the visible view.`;

export const DECOR_STAGING_SYSTEM = `A staging context was explicitly requested by the user and IS allowed. You MAY compose the surroundings of the building: ground cover, planting, trees and shrubs, garden furnishing, paving, sky and weather, as described in the staging brief below. This surrounding context is added AROUND the existing building and never replaces it: every architectural constraint above still applies without exception, and no added element may cover, cross, shorten or reshape the building, its openings, its roof, its terraces or its pool. Added planting stands on the ground, never on the building. The camera framing does not change.`;

/** Verrou historique complet, conservé pour les appelants qui n'ont pas de mise en situation à
 *  transmettre (et pour l'affichage « instruction système permanente » du Studio). */
export const LOCK_SYSTEM = `${ARCHITECTURE_LOCK_SYSTEM} ${DECOR_LOCK_SYSTEM}`;

/** Le verrou RÉELLEMENT envoyé pour un rendu : l'architecture toujours, puis l'un des deux volets
 *  de décor. Le volet « mise en situation » ne s'ouvre que sur un preset RÉELLEMENT trouvé dans le
 *  catalogue : un identifiant inconnu ne doit pas déverrouiller le décor sur la foi d'une chaîne
 *  quelconque — il ne décrit alors aucun décor, et ouvrir le verrou laisserait le modèle en
 *  inventer un que personne n'a demandé. */
export function lockSystemFor(stagingId?: string): string {
  return `${ARCHITECTURE_LOCK_SYSTEM} ${findStagingPreset(stagingId) ? DECOR_STAGING_SYSTEM : DECOR_LOCK_SYSTEM}`;
}
export function validGeometryGuides(value: unknown): value is GeometryGuides {
  if (!value || typeof value !== "object") return false;
  const g = value as GeometryGuides;
  return g.version === 1 && Number.isInteger(g.width) && Number.isInteger(g.height) && g.width > 0 && g.height > 0 && g.width <= 1536 && g.height <= 1536
    && [g.depth, g.normal, g.segmentation].every(s => typeof s === "string" && /^data:image\/png;base64,/.test(s) && s.length <= 8 * 1024 * 1024)
    && !!g.camera && [g.camera.projection, g.camera.world].every(a => Array.isArray(a) && a.length === 16 && a.every(Number.isFinite))
    && Number.isFinite(g.camera.near) && Number.isFinite(g.camera.far) && g.camera.near > 0 && g.camera.far > g.camera.near;
}
