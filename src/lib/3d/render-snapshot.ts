import type { ProjectPlan } from "../../types";
import type { CameraPreset, FurniturePlacement, LevelVisibility, RenderSnapshot, SceneEdits, SceneFraming } from "./types";
import { applyFurnitureEdits, applyWallEdits } from "./scene-edits.ts";
import { isLevelVisible } from "./level-visibility.ts";
import { hiddenLevelIds, isLevelShown, resolveLevels } from "./levels.ts";
import { toMeters } from "./coordinates.ts";
import { resolveActiveCameraPreset } from "./camera-catalog.ts";
import { findEnvironmentPreset } from "./environment-catalog.ts";
import { findLightingPreset } from "./lighting-catalog.ts";
import { findSeasonPreset } from "./season-catalog.ts";

/** Un RenderSnapshot décrit toujours une caméra concrète (jamais `null`) : à défaut de vue
 *  sélectionnée ou de cadrage disponible, on retombe sur le cadrage automatique actuel du plan,
 *  ou sur une vue nulle par défaut si le plan n'a même pas de mur (aucun cadrage possible). */
function fallbackCamera(framing: SceneFraming | null, defaultFov: number): CameraPreset {
  if (framing) return { id: "current", name: "Vue actuelle", position: framing.position, target: framing.target, fov: defaultFov };
  return { id: "current", name: "Vue actuelle", position: { x: 0, y: 0, z: 0 }, target: { x: 0, y: 0, z: 0 }, fov: defaultFov };
}

/** Construit l'objet sérialisable préparant un futur ImageRenderProvider (étape "Lighting /
 *  Environment / Camera", point 8). Décrit l'état visuel de la scène par des identifiants stables
 *  (materialId, assetId, environmentId, lightingId...) plutôt que par une image sans structure —
 *  jamais un objet Three.js. Fonction pure : ne modifie ni `plan` ni `edits`. */
export function buildRenderSnapshot(params: { projectId: string; plan: ProjectPlan; edits: SceneEdits; furniture: FurniturePlacement[]; framing: SceneFraming | null; activeLevelId: LevelVisibility; defaultFov: number }): RenderSnapshot {
  const { projectId, plan, edits, furniture, framing, activeLevelId, defaultFov } = params;
  // `toMeters` : les vues "piscine"/"jardin" visent des objets extérieurs dont la position est
  // exprimée dans l'unité du plan (cm/mm possibles), alors que la caméra vit en mètres.
  const camera = resolveActiveCameraPreset(edits, framing, defaultFov, (value) => toMeters(value, plan.unit)) ?? fallbackCamera(framing, defaultFov);
  const environment = edits.environmentId ? findEnvironmentPreset(edits.environmentId) ?? null : null;
  const lighting = edits.lightingId ? findLightingPreset(edits.lightingId) ?? null : null;
  // Saison (étape "PASSE CIBLÉE STUDIO 3D", point 3) : transmise au rendu comme l'ambiance, parce
  // que c'est elle qui décide de la couleur réelle de la végétation dans l'image de référence — le
  // fournisseur doit savoir qu'il regarde un automne, pas un été mal éclairé.
  const season = edits.seasonId ? findSeasonPreset(edits.seasonId) ?? null : null;
  // Deux filtres distincts et cumulés : `activeLevelId` est le niveau sur lequel l'utilisateur
  // travaille (un filtre de VUE, non persisté), `hidden` sont les niveaux qu'il a explicitement
  // masqués (une décision persistée dans SceneEdits). Un niveau masqué ne doit jamais réapparaître
  // dans l'image générée sous prétexte que la vue est réglée sur « Tous ».
  const levels = resolveLevels(plan.levels, edits);
  const hidden = hiddenLevelIds(levels);
  const visibleWalls = applyWallEdits(plan.walls, edits).filter((wall) => isLevelVisible(wall.levelId, activeLevelId) && isLevelShown(wall.levelId, hidden)).map((wall) => wall.id);
  // variantId : l'override utilisateur (edits.furnitureVariants) prime sur la variante d'origine du
  // placement (voir types.ts, SceneEdits.furnitureVariants) ; omis si aucune des deux n'existe,
  // jamais une chaîne vide.
  const furnitureAssets = applyFurnitureEdits(furniture, edits).filter((placement) => isLevelVisible(placement.levelId, activeLevelId) && isLevelShown(placement.levelId, hidden)).map((placement) => {
    const variantId = edits.furnitureVariants[placement.entityId] ?? placement.variant;
    return variantId ? { entityId: placement.entityId, assetId: placement.assetId, variantId } : { entityId: placement.entityId, assetId: placement.assetId };
  });
  // Toit et extérieur (étape "AUTHORING 3D") : transmis tels quels au rendu. Contrairement aux murs
  // (réduits à une liste d'identifiants, la géométrie étant relue du plan), ces deux-là n'existent
  // QUE dans SceneEdits — le rendu n'a aucune autre source où les retrouver, ils voyagent donc
  // complets. Le toit n'est inclus que s'il appartient au niveau visible, comme tout le reste.
  const roof = edits.roof && isLevelVisible(edits.roof.levelId, activeLevelId) && isLevelShown(edits.roof.levelId, hidden) ? edits.roof : null;
  return { projectId, camera, environment, lighting, season, visibleWalls, ...(edits.furnitureFinishes ? {furnitureFinishes:Object.fromEntries(furnitureAssets.filter(item=>edits.furnitureFinishes?.[item.entityId]).map(item=>[item.entityId,{...edits.furnitureFinishes![item.entityId]}]))} : {}), ...(edits.materialOverrides ? {materialOverrides:structuredClone(edits.materialOverrides)} : {}), ...(edits.surfaceMaterials ? {surfaceMaterials:{...edits.surfaceMaterials}} : {}), materials: { ...edits.wallMaterials }, roomMaterials: { ...edits.roomMaterials }, furnitureAssets, roof, exterior: [...edits.exterior], levels: levels.filter((level) => !level.hidden && isLevelVisible(level.id, activeLevelId)).map((level) => ({ id: level.id, name: level.name, elevationZ: level.elevationZ, height: level.height, kind: level.kind })) };
}
