import { canResizeRoof, validRoofDimensions } from "./roof-dimensions.ts";
import { isFurnitureFinish, isFurnitureFinishMap } from "./furniture-finish.ts";
import { applyFinishPalette } from "./finish-palettes.ts";
import { definitionRoom, isRoomDefinition, isRoomFunction } from "./room-definitions.ts";
import { workshopRefFor } from "./workshop-room.ts";
import { validFurnitureGroup, fixedSizeProblem } from "./kitchen-composition.ts";
import { validFurnishingZone } from "./furnishing-zones.ts";
import { resolveLevels } from "./levels.ts";
import { validDrawingCalibration } from "./drawing-calibration.ts";
import { reviewOpening, reviewWall, isBuildingReviewDecision } from "./building-review.ts";
import type { Coordinate, Level, Opening, Wall } from "../../types";
import type { TourPoint, CameraPreset, DesignVariant, LevelOverride, ExteriorEditValidation, ExteriorObject, ExteriorTransformOverride, FurniturePlacement, FurnitureEditValidation, FurnitureTransform, FurnitureTransformOverride, OpeningCreationValidation, OpeningEditValidation, OpeningTransformOverride, RoofDefinition, SceneEditContext, SceneEditOperation, SceneEditResult, SceneEdits, SceneEditsVersion, WallCreationValidation, WallEditValidation, WallTransformOverride } from "./types";
import { describeTourPointProblem, moveTourPoint, nextTourOrder, renumberTourPoints, TOUR_LIMITS, clampPitch, normalizeYaw } from "./tour.ts";
import { findFurnitureAsset, isFurnitureTransformValid, resolveFurnitureAsset } from "./furniture.ts";
import { segmentWallWithOpenings } from "./geometry.ts";
import { findMaterialDefinition } from "./material-catalog.ts";
import { findLightingPreset } from "./lighting-catalog.ts";
import { findEnvironmentPreset } from "./environment-catalog.ts";
import { findSeasonPreset } from "./season-catalog.ts";
import { describeRoofProblem } from "./roof.ts";
import { describeLevelOverrideProblem, describeLevelProblem } from "./levels.ts";
import { describeExteriorProblem } from "./exterior-catalog.ts";
import { toMeters } from "./coordinates.ts";
import { resolveFurniturePlacement } from "./furniture-placement.ts";
import { resolveWorkshopRoom } from "./workshop-room.ts";

// Décalage entre deux meubles suggérés par la même DesignVariant (Imagine), dans la même unité
// brute que DUPLICATE_OFFSET (simple-edit-actions.ts) — même principe : juste assez pour que
// chaque suggestion reste un objet distinct et visible, jamais une valeur convertie d'unité.
const DESIGN_SUGGESTION_OFFSET = 0.4;

export const SCENE_EDITS_VERSION: SceneEditsVersion = "9";

/** Longueur minimale d'un mur créé (m) : en dessous, la segmentation ne produit plus de géométrie
 *  exploitable et le mur devient impossible à sélectionner à la souris. */
export const MIN_WALL_LENGTH = 0.2;

export function createSceneEdits(): SceneEdits { return { version: SCENE_EDITS_VERSION, furniture: {}, walls: {}, openings: {}, addedFurniture: [], deletedFurniture: [], addedWalls: [], deletedWalls: [], addedOpenings: [], deletedOpenings: [], roof: null, exterior: [], wallMaterials: {}, roomMaterials: {}, furnitureVariants: {}, furnitureAssets: {}, environmentId: null, lightingId: null, seasonId: null, cameraViews: [], activeCameraViewId: null, levels: {}, addedLevels: [], deletedLevels: [], tour: [] }; }

export function hasOpeningEdits(edits: SceneEdits): boolean { return Object.keys(edits.openings).length > 0 || Object.values(edits.buildingReview ?? {}).some(d => d.kind === "opening"); }

export function hasWallEdits(edits: SceneEdits): boolean { return Object.keys(edits.walls).length > 0 || Object.values(edits.buildingReview ?? {}).some(d => d.kind === "wall"); }

// wallMaterials/roomMaterials sont volontairement à part de hasWallEdits : ils ne passent jamais par
// applyWallEdits/mergeWallTransform (ni Wall ni Room n'ont de champ matériau) et ne doivent donc pas
// faire perdre la stabilité de référence qu'applyWallEdits garantit pour les murs non touchés.
export function hasSceneEdits(edits: SceneEdits): boolean { return Object.keys(edits.cadRoofDimensions ?? {}).length > 0 || Object.keys(edits.furnitureFinishes ?? {}).length > 0 || Object.keys(edits.roomDefinitions ?? {}).length > 0 || !!edits.workshop || !!edits.furnitureGroups?.length || !!edits.furnishingZones?.length || !!edits.drawingCalibration || Object.keys(edits.buildingReview ?? {}).length > 0 || Object.keys(edits.furniture).length > 0 || hasOpeningEdits(edits) || hasWallEdits(edits) || edits.addedFurniture.length > 0 || edits.deletedFurniture.length > 0 || edits.addedWalls.length > 0 || edits.deletedWalls.length > 0 || edits.addedOpenings.length > 0 || edits.deletedOpenings.length > 0 || edits.roof !== null || edits.exterior.length > 0 || Object.keys(edits.wallMaterials).length > 0 || Object.keys(edits.roomMaterials).length > 0 || Object.keys(edits.surfaceMaterials ?? {}).length > 0 || Object.keys(edits.furnitureVariants).length > 0 || Object.keys(edits.furnitureAssets).length > 0 || edits.environmentId !== null || edits.lightingId !== null || edits.cameraViews.length > 0 || edits.activeCameraViewId !== null || Object.keys(edits.levels).length > 0 || edits.addedLevels.length > 0 || edits.deletedLevels.length > 0; }

export function editedEntityIds(edits: SceneEdits): string[] {
  const ids = new Set<string>([...Object.keys(edits.cadRoofDimensions ?? {}), ...Object.keys(edits.furnitureFinishes ?? {}), ...Object.keys(edits.roomDefinitions ?? {}), ...Object.keys(edits.furniture), ...Object.keys(edits.openings), ...Object.keys(edits.walls), ...edits.addedFurniture.map((item) => item.entityId), ...edits.deletedFurniture, ...edits.addedWalls.map((wall) => wall.id), ...edits.deletedWalls, ...edits.addedOpenings.map((opening) => opening.id), ...edits.deletedOpenings, ...edits.exterior.map((object) => object.entityId), ...Object.keys(edits.wallMaterials), ...Object.keys(edits.roomMaterials), ...Object.keys(edits.surfaceMaterials ?? {}), ...Object.keys(edits.furnitureVariants), ...Object.keys(edits.furnitureAssets), ...edits.cameraViews.map((view) => view.id), ...Object.keys(edits.levels), ...edits.addedLevels.map((level) => level.id), ...edits.deletedLevels]);
  if (edits.environmentId !== null) ids.add("environment");
  if (edits.lightingId !== null) ids.add("lighting");
  if (edits.activeCameraViewId !== null) ids.add(edits.activeCameraViewId);
  if (edits.roof !== null) ids.add("roof");
  return [...ids].sort();
}

const defined = <T extends object>(value: T): T => Object.fromEntries(Object.entries(value).filter(([, item]) => item !== undefined)) as T;

export function mergeFurnitureTransform(base: FurnitureTransform, override: FurnitureTransformOverride | undefined): FurnitureTransform {
  if (!override) return base;
  return { position: override.position ? { ...base.position, x: override.position.x, y: override.position.y } : base.position, elevationZ: override.elevationZ ?? base.elevationZ, rotationZ: override.rotationZ ?? base.rotationZ, scale: override.scale ?? base.scale };
}

/** Combine la prop `furniture` externe (issue du ProjectPlan/du catalogue vendeur, jamais modifiée
 *  ici) avec les meubles ajoutés par l'utilisateur (addedFurniture), retire ceux supprimés
 *  (deletedFurniture, qu'ils viennent de l'une ou l'autre origine), puis applique les overrides de
 *  transformation. Conserve la référence de chaque placement non édité : leur composant mémoïsé
 *  ne se re-rend pas. */
export function applyFurnitureEdits(furniture: FurniturePlacement[], edits: SceneEdits): FurniturePlacement[] {
  const combined = edits.addedFurniture.length > 0 ? [...furniture, ...edits.addedFurniture] : furniture;
  const visible = edits.deletedFurniture.length > 0 ? combined.filter((placement) => !edits.deletedFurniture.includes(placement.entityId)) : combined;
  return visible.map((placement) => {
    const override = edits.furniture[placement.entityId];
    const assetOverride = edits.furnitureAssets[placement.entityId];
    if (!override && !assetOverride) return placement;
    return { ...placement, assetId: assetOverride ?? placement.assetId, transform: override ? mergeFurnitureTransform(placement.transform, override) : placement.transform };
  });
}

export function mergeOpeningTransform(opening: Opening, override: OpeningTransformOverride | undefined): Opening { if (!override) return opening; return { ...opening, hostWallId: override.hostWallId ?? opening.hostWallId, type: override.type ?? opening.type, positionOnWall: override.positionOnWall ?? opening.positionOnWall, width: override.width ?? opening.width, height: override.height ?? opening.height, elevationZ: override.elevationZ ?? opening.elevationZ }; }

/** Combine les ouvertures d'origine avec celles ajoutées par l'utilisateur, retire celles supprimées
 *  (quelle que soit leur origine) ainsi que celles dont le mur hôte a été supprimé — une porte sans
 *  mur n'a aucune géométrie possible — puis applique les overrides. Conserve la référence du tableau
 *  quand rien ne change : WallMesh, mémoïsé dessus, ne se re-rend alors pas. */
export function applyOpeningEdits(openings: Opening[], edits: SceneEdits): Opening[] {
  const combined = edits.addedOpenings.length > 0 ? [...openings, ...edits.addedOpenings] : openings;
  const orphaned = edits.deletedWalls.length > 0;
  const visible = edits.deletedOpenings.length > 0 || orphaned
    ? combined.filter((opening) => !edits.deletedOpenings.includes(opening.id) && !(opening.hostWallId !== undefined && edits.deletedWalls.includes(opening.hostWallId)))
    : combined;
  if (!hasOpeningEdits(edits)) return visible;
  let changed = false;
  const next = visible.map((opening) => { const override = edits.openings[opening.id]; if (!override && !edits.buildingReview?.[opening.id]) return opening; changed = true; return reviewOpening(mergeOpeningTransform(opening, override), edits.buildingReview?.[opening.id]); });
  return changed ? next : visible;
}

/** `start`/`end` sont ouverts depuis l'étape "AUTHORING 3D" (déplacer une extrémité, modifier la
 *  longueur) ; `levelId`/`connectedWallIds` restent hors contrat. Fournir `thickness` fait passer
 *  `thicknessStatus` à "known" : une épaisseur explicite n'est plus inconnue. Même logique pour
 *  `heightStatus` : une hauteur saisie par l'utilisateur n'est plus une valeur dérivée du niveau ni
 *  une valeur d'aperçu, elle doit cesser de s'afficher comme « à confirmer ». */
export function mergeWallTransform(wall: Wall, override: WallTransformOverride | undefined): Wall {
  if (!override) return wall;
  return {
    ...wall,
    start: override.start ? { ...wall.start, x: override.start.x, y: override.start.y } : wall.start,
    end: override.end ? { ...wall.end, x: override.end.x, y: override.end.y } : wall.end,
    baseElevationZ: override.baseElevationZ ?? wall.baseElevationZ,
    thickness: override.thickness ?? wall.thickness,
    height: override.height ?? wall.height,
    thicknessStatus: override.thickness !== undefined ? "known" : wall.thicknessStatus,
    heightStatus: override.height !== undefined ? "known" : wall.heightStatus,
  };
}

/** Combine les murs d'origine avec ceux ajoutés par l'utilisateur, retire les supprimés (même
 *  mécanique unique que applyFurnitureEdits, quelle que soit l'origine du mur), puis applique les
 *  overrides. Conserve la référence du tableau quand rien ne change. */
export function applyWallEdits(walls: Wall[], edits: SceneEdits): Wall[] {
  const combined = edits.addedWalls.length > 0 ? [...walls, ...edits.addedWalls] : walls;
  const visible = edits.deletedWalls.length > 0 ? combined.filter((wall) => !edits.deletedWalls.includes(wall.id)) : combined;
  if (!hasWallEdits(edits)) return visible;
  let changed = false;
  const next = visible.map((wall) => { const override = edits.walls[wall.id]; if (!override && !edits.buildingReview?.[wall.id]) return wall; changed = true; return reviewWall(mergeWallTransform(wall, override), edits.buildingReview?.[wall.id]); });
  return changed ? next : visible;
}

/** Longueur au sol d'un mur, dans l'unité du plan (jamais convertie ici). */
export function wallLength(wall: Pick<Wall, "start" | "end">): number { return Math.hypot(wall.end.x - wall.start.x, wall.end.y - wall.start.y); }

export function describeTransformProblem(transform: FurnitureTransform): string | null {
  if (!Number.isFinite(transform.position?.x) || !Number.isFinite(transform.position?.y)) return "position non finie";
  if (!Number.isFinite(transform.elevationZ)) return "élévation non finie";
  if (!Number.isFinite(transform.rotationZ)) return "rotation non finie";
  const scale = transform.scale;
  if (!scale) return "échelle manquante";
  if (![scale.x, scale.y, scale.z].every((value) => Number.isFinite(value))) return "échelle non finie";
  if (![scale.x, scale.y, scale.z].every((value) => value > 0)) return "échelle strictement positive attendue";
  return null;
}

export function validateFurnitureEdit(context: SceneEditContext, entityId: string, override: FurnitureTransformOverride, assetId?: string, room?: { name: string; polygon: Coordinate[]; levelId?: string } | null): FurnitureEditValidation {
  const placement = context.placements.find((candidate) => candidate.entityId === entityId);
  if (!placement) return { ok: false, reason: "meuble inconnu" };
  if (placement.levelId !== undefined && !context.levelIds.includes(placement.levelId)) return { ok: false, reason: "niveau inconnu" };
  const asset = resolveFurnitureAsset(context.catalog, assetId ? { ...placement, assetId } : placement);
  if (!asset.asset) return { ok: false, reason: asset.reason ?? "asset invalide" };
  const merged = defined(override);
  const transform = mergeFurnitureTransform(placement.transform, merged);
  const problem = describeTransformProblem(transform);
  if (problem) return { ok: false, reason: problem };
  if (!isFurnitureTransformValid(transform)) return { ok: false, reason: "transformation invalide" };
  // LE CONTRAT DE PLACEMENT (furniture-placement.ts), en mode STRICT : une valeur qui ferait entrer
  // l'objet dans un mur, le sortirait du bâtiment ou le passerait sous le sol est refusée avec sa
  // raison — jamais appliquée en silence. Le geste libre, lui, a déjà été ramené contre la face
  // avant d'arriver ici (voir FurnitureGizmo.tsx).
  const placed = resolveFurniturePlacement({ transform, asset: asset.asset, walls: context.walls, levelId: placement.levelId, levels: context.levels, unit: context.unit, correct: false, room: room && (!room.levelId || room.levelId === placement.levelId) ? room : null });
  if (!placed.ok) return { ok: false, reason: placed.reason };
  return { ok: true, transform, override: merged };
}

const EDITABLE_OPENING_TYPES = new Set<Opening["type"]>(["door", "window", "opening"]);

/** La segmentation reste l'unique source de vérité géométrique : on lui soumet le mur avec
 *  l'ouverture candidate substituée parmi ses ouvertures, et on lit son verdict (bornes,
 *  chevauchement, hauteur utile) au lieu de dupliquer ces règles.
 *  Le départage d'un chevauchement par segmentWallWithOpenings trie les ouvertures par
 *  position et rejette la seconde de l'intervalle : ce peut être la voisine non éditée plutôt
 *  que l'ouverture qu'on édite. On compare donc l'ensemble des rejets avant/après l'édition
 *  sur ce mur pour bloquer toute édition qui introduirait un nouveau rejet, où qu'il tombe. */
export function validateOpeningEdit(context: SceneEditContext, entityId: string, override: OpeningTransformOverride): OpeningEditValidation {
  const opening = context.openings.find((candidate) => candidate.id === entityId);
  if (!opening) return { ok: false, reason: "ouverture inconnue" };
  if (!EDITABLE_OPENING_TYPES.has(opening.type)) return { ok: false, reason: "seules les portes et fenêtres sont éditables" };
  const wall = context.walls.find((candidate) => candidate.id === (override.hostWallId ?? opening.hostWallId));
  if (!wall) return { ok: false, reason: "mur hôte introuvable" };
  const merged = defined(override);
  const candidate = mergeOpeningTransform(opening, merged);
  const openingsForWall = context.openings.map((item) => item.id === entityId ? candidate : item);
  const before = segmentWallWithOpenings(wall, context.openings, context.unit).rejectedOpenings;
  const after = segmentWallWithOpenings(wall, openingsForWall, context.unit).rejectedOpenings;
  const ownRejection = after.find((item) => item.id === entityId);
  if (ownRejection) return { ok: false, reason: ownRejection.reason };
  const newRejection = after.find((item) => !before.some((existing) => existing.id === item.id));
  if (newRejection) return { ok: false, reason: newRejection.reason };
  return { ok: true, opening: candidate, override: merged };
}

/** `wallExtrusionDimensions`/`segmentWallWithOpenings` lèvent une RangeError sur une hauteur
 *  invalide au lieu de rejeter proprement : `height`/`thickness` sont donc validés ici avant tout
 *  appel à la géométrie, pour toujours renvoyer un rejet exploitable plutôt qu'une exception.
 *  La segmentation reste ensuite l'unique source de vérité pour les ouvertures hébergées :
 *  on compare ses rejets avant/après sur le mur édité, même technique que validateOpeningEdit. */
export function validateWallEdit(context: SceneEditContext, entityId: string, override: WallTransformOverride): WallEditValidation {
  const wall = context.walls.find((candidate) => candidate.id === entityId);
  if (!wall) return { ok: false, reason: "mur inconnu" };
  if (wall.levelId !== undefined && !context.levelIds.includes(wall.levelId)) return { ok: false, reason: "niveau inconnu" };
  const merged = defined(override);
  if (merged.baseElevationZ !== undefined && !Number.isFinite(merged.baseElevationZ)) return { ok: false, reason: "position non finie" };
  if (merged.thickness !== undefined && (!Number.isFinite(merged.thickness) || merged.thickness <= 0)) return { ok: false, reason: "épaisseur strictement positive attendue" };
  if (merged.height !== undefined && (!Number.isFinite(merged.height) || merged.height <= 0)) return { ok: false, reason: "hauteur strictement positive attendue" };
  for (const key of ["start", "end"] as const) {
    const point = merged[key];
    if (point !== undefined && (!Number.isFinite(point.x) || !Number.isFinite(point.y))) return { ok: false, reason: "extrémité non finie" };
  }
  const candidate = mergeWallTransform(wall, merged);
  // Une extrémité déplacée peut rendre le mur trop court pour exister : on le refuse ici, avant tout
  // appel à la segmentation (qui n'a pas de verdict exploitable pour un mur de longueur nulle).
  if (merged.start !== undefined || merged.end !== undefined) {
    if (toMeters(wallLength(candidate), context.unit) < MIN_WALL_LENGTH) return { ok: false, reason: `longueur minimale de ${MIN_WALL_LENGTH} m attendue` };
  }
  const hostedOpenings = context.openings.filter((opening) => opening.hostWallId === wall.id);
  const before = segmentWallWithOpenings(wall, hostedOpenings, context.unit).rejectedOpenings;
  const after = segmentWallWithOpenings(candidate, hostedOpenings, context.unit).rejectedOpenings;
  const newRejection = after.find((item) => !before.some((existing) => existing.id === item.id));
  if (newRejection) return { ok: false, reason: newRejection.reason };
  return { ok: true, wall: candidate, override: merged };
}

/** Validation d'un mur CRÉÉ (étape "AUTHORING 3D", point 1). Contrairement à validateWallEdit, il
 *  n'y a pas de mur de référence : chaque champ obligatoire est donc vérifié explicitement, et la
 *  segmentation est exercée sur le mur seul (sans ouverture) pour garantir qu'il produit bien une
 *  géométrie exploitable avant d'entrer dans la scène. */
export function validateWallCreation(context: SceneEditContext, wall: Wall): WallCreationValidation {
  if (typeof wall.id !== "string" || wall.id.length === 0) return { ok: false, reason: "identifiant de mur invalide" };
  if (context.walls.some((candidate) => candidate.id === wall.id)) return { ok: false, reason: "identifiant déjà utilisé" };
  if (!wall.start || !wall.end || ![wall.start.x, wall.start.y, wall.end.x, wall.end.y].every((value) => Number.isFinite(value))) return { ok: false, reason: "extrémité non finie" };
  if (toMeters(wallLength(wall), context.unit) < MIN_WALL_LENGTH) return { ok: false, reason: `longueur minimale de ${MIN_WALL_LENGTH} m attendue` };
  if (!Number.isFinite(wall.height) || wall.height <= 0) return { ok: false, reason: "hauteur strictement positive attendue" };
  if (!Number.isFinite(wall.baseElevationZ)) return { ok: false, reason: "position non finie" };
  if (wall.thickness !== undefined && (!Number.isFinite(wall.thickness) || wall.thickness <= 0)) return { ok: false, reason: "épaisseur strictement positive attendue" };
  if (wall.levelId !== undefined && !context.levelIds.includes(wall.levelId)) return { ok: false, reason: "niveau inconnu" };
  return { ok: true, wall };
}

/** Validation d'une ouverture CRÉÉE : le mur hôte doit exister, et la segmentation réelle du mur
 *  avec cette nouvelle ouverture ne doit produire AUCUN rejet supplémentaire — c'est elle qui décide
 *  si la porte tient dans le mur, jamais une règle dupliquée ici. */
export function validateOpeningCreation(context: SceneEditContext, opening: Opening): OpeningCreationValidation {
  if (typeof opening.id !== "string" || opening.id.length === 0) return { ok: false, reason: "identifiant d'ouverture invalide" };
  if (context.openings.some((candidate) => candidate.id === opening.id)) return { ok: false, reason: "identifiant déjà utilisé" };
  if (!EDITABLE_OPENING_TYPES.has(opening.type)) return { ok: false, reason: "seules les portes et fenêtres peuvent être ajoutées" };
  const wall = context.walls.find((candidate) => candidate.id === opening.hostWallId);
  if (!wall) return { ok: false, reason: "mur hôte introuvable" };
  // Ces quatre champs sont facultatifs sur Opening (un plan analysé peut ne pas les connaître) mais
  // OBLIGATOIRES sur une ouverture créée à la main : l'utilisateur les a forcément saisis.
  const { positionOnWall, width, height, elevationZ } = opening;
  if (positionOnWall === undefined || !Number.isFinite(positionOnWall) || positionOnWall < 0 || positionOnWall > 1) return { ok: false, reason: "position sur le mur attendue entre 0 et 1" };
  if (width === undefined || !Number.isFinite(width) || width <= 0) return { ok: false, reason: "largeur strictement positive attendue" };
  if (height === undefined || !Number.isFinite(height) || height <= 0) return { ok: false, reason: "hauteur strictement positive attendue" };
  if (elevationZ === undefined || !Number.isFinite(elevationZ)) return { ok: false, reason: "élévation non finie" };
  const hosted = context.openings.filter((candidate) => candidate.hostWallId === wall.id);
  const before = segmentWallWithOpenings(wall, hosted, context.unit).rejectedOpenings;
  const after = segmentWallWithOpenings(wall, [...hosted, opening], context.unit).rejectedOpenings;
  const ownRejection = after.find((item) => item.id === opening.id);
  if (ownRejection) return { ok: false, reason: ownRejection.reason };
  const newRejection = after.find((item) => !before.some((existing) => existing.id === item.id));
  if (newRejection) return { ok: false, reason: newRejection.reason };
  return { ok: true, opening };
}

/** Validation d'un objet extérieur (créé OU modifié) : toutes les bornes réelles par nature vivent
 *  dans exterior-catalog.ts, jamais dupliquées ici. */
export function validateExteriorObject(object: ExteriorObject): ExteriorEditValidation {
  const problem = describeExteriorProblem(object);
  return problem ? { ok: false, reason: problem } : { ok: true, object };
}

export function mergeExteriorObject(object: ExteriorObject, override: ExteriorTransformOverride | undefined): ExteriorObject {
  if (!override) return object;
  return {
    ...object,
    position: override.position ? { ...object.position, x: override.position.x, y: override.position.y } : object.position,
    elevationZ: override.elevationZ ?? object.elevationZ,
    rotationZ: override.rotationZ ?? object.rotationZ,
    dimensions: override.dimensions ?? object.dimensions,
    materialId: override.materialId !== undefined ? override.materialId : object.materialId,
    ...(override.outline ? { outline: override.outline.map((point) => ({ x: point.x, y: point.y })) } : {}),
    ...(override.holes ? { holes: override.holes.length ? override.holes.map((hole) => hole.map((point) => ({ x: point.x, y: point.y }))) : undefined } : {}),
  };
}

/** Revalide CHAQUE référence d'une DesignVariant (Imagine V1) contre le catalogue RÉEL au moment
 *  de l'application — jamais seulement au moment de la génération (voir src/lib/design/
 *  design-variant.ts, qui fait la même chose côté service juste après l'appel au fournisseur) : le
 *  catalogue a pu changer entre les deux. Renvoie la raison du refus, ou `null` si la variante est
 *  exploitable telle quelle. Exportée séparément de applySceneEditOperation pour rester testable
 *  sans construire une opération complète. */
export function validateDesignVariantApplication(context: SceneEditContext, variant: DesignVariant): string | null {
  if (!context.rooms.some((room) => room.id === variant.roomId)) return "pièce inconnue";
  for (const [wallId, materialId] of Object.entries(variant.wallMaterials)) {
    if (!context.walls.some((wall) => wall.id === wallId)) return "mur inconnu dans la variante";
    if (!findMaterialDefinition(materialId)) return "matériau de mur inconnu dans la variante";
  }
  if (variant.roomMaterial !== null && !findMaterialDefinition(variant.roomMaterial)) return "matériau de sol inconnu dans la variante";
  for (const suggestion of variant.furnitureSuggestions) {
    const asset = findFurnitureAsset(context.catalog, suggestion.assetId);
    if (!asset) return "meuble suggéré inconnu dans la variante";
    if (suggestion.variantId !== undefined && !asset.variants?.some((candidate) => candidate.id === suggestion.variantId)) return "variante de meuble suggéré inconnue dans la variante";
  }
  for (const [entityId, variantId] of Object.entries(variant.furnitureVariants)) {
    const placement = context.placements.find((candidate) => candidate.entityId === entityId);
    if (!placement) return "meuble inconnu dans la variante";
    const asset = resolveFurnitureAsset(context.catalog, placement).asset;
    if (!asset?.variants?.some((candidate) => candidate.id === variantId)) return "variante inconnue pour ce meuble dans la variante";
  }
  if (variant.lightingPresetId !== null && !findLightingPreset(variant.lightingPresetId)) return "preset de lumière inconnu dans la variante";
  if (variant.environmentId !== null && !findEnvironmentPreset(variant.environmentId)) return "preset d'environnement inconnu dans la variante";
  return null;
}

/** Placements des meubles SUGGÉRÉS par une DesignVariant : la position réelle n'est décidée qu'ici
 *  (jamais transmise par le fournisseur IA, voir DesignFurnitureSuggestion), à partir du point
 *  d'ancrage de la pièce ciblée — exactement le même point de départ par défaut qu'un ajout par clic
 *  (voir addFurniture, Real3DScene.tsx), avec un léger décalage entre suggestions successives
 *  (DESIGN_SUGGESTION_OFFSET) pour qu'elles restent visuellement distinctes. Des identifiants
 *  déterministes (dérivés de l'id de la variante, jamais aléatoires) : appliquer deux fois la MÊME
 *  variante produit donc les mêmes identifiants, détecté et refusé par applySceneEditOperation
 *  ci-dessous plutôt que de dupliquer silencieusement le mobilier suggéré. */
function suggestedFurniturePlacements(variant: DesignVariant, context: SceneEditContext): FurniturePlacement[] {
  const room = context.rooms.find((candidate) => candidate.id === variant.roomId);
  const anchor = room?.position ?? { x: 0, y: 0 };
  return variant.furnitureSuggestions.map((suggestion, index) => ({
    entityId: `${variant.id}::suggestion::${index}`,
    entityType: "furniture",
    levelId: room?.levelId,
    assetId: suggestion.assetId,
    variant: suggestion.variantId,
    transform: { position: { x: anchor.x + index * DESIGN_SUGGESTION_OFFSET, y: anchor.y + index * DESIGN_SUGGESTION_OFFSET }, elevationZ: 0, rotationZ: 0, scale: { x: 1, y: 1, z: 1 } },
    provenance: { source: "ai" },
  }));
}

export function applySceneEditOperation(edits: SceneEdits, operation: SceneEditOperation, context: SceneEditContext): SceneEditResult {
  if (operation.kind === "cad-roof-dimensions") {
    const roof = context.editableRoofs?.find(r => r.id === operation.entityId);
    if (!roof || !canResizeRoof(roof)) return { ok: false, reason: "Sélectionnez un toit plat ou une terrasse." };
    if (operation.dimensions !== null && !validRoofDimensions(operation.dimensions)) return { ok: false, reason: "Dimensions du toit invalides." };
    const dimensions = { ...edits.cadRoofDimensions };
    if (operation.dimensions === null) delete dimensions[operation.entityId];
    else dimensions[operation.entityId] = { ...operation.dimensions };
    return { ok: true, edits: { ...edits, cadRoofDimensions: dimensions } };
  }

  if (operation.kind === "room-define" || operation.kind === "room-delete" || operation.kind === "room-restore") {
    if (operation.kind === "room-restore") {
      const definition = edits.roomDefinitions?.[operation.entityId];
      if (!definition) return { ok: false, reason: "pièce inconnue" };
      return { ok: true, edits: { ...edits, roomDefinitions: { ...edits.roomDefinitions, [operation.entityId]: { ...definition, deleted: false } } } };
    }
    const room = context.rooms.find(r => r.id === operation.entityId);
    if (!room) return { ok: false, reason: "pièce inconnue" };
    if (operation.kind === "room-define" && (typeof operation.name !== 'string' || !operation.name.trim() || operation.name.length > 100 || !isRoomFunction(operation.roomType)))
      return { ok: false, reason: "Nom ou fonction de pièce invalide" };
    const definitions = { ...edits.roomDefinitions };
    let previous: import('./room-definitions').RoomDefinition | undefined;
    for (const [id, definition] of Object.entries(definitions)) if (definitionRoom(context.rooms, definition.reference)?.id === room.id) {
      previous = definition; delete definitions[id];
    }
    definitions[room.id] = { ...previous, reference: workshopRefFor(room), ...(operation.kind === 'room-delete'
      ? { deleted: true } : { name: operation.name.trim(), type: operation.roomType, deleted: false }) };
    return { ok: true, edits: { ...edits, roomDefinitions: definitions } };
  }

  if (operation.kind === "furniture-group-set") {
    if(operation.group && (!validFurnitureGroup(operation.group) || operation.entityId!==operation.group.id || operation.group.entityIds.some(id=>!context.placements.some(p=>p.entityId===id)||edits.deletedFurniture.includes(id)))) return {ok:false,reason:"Groupe invalide : sélectionnez des objets existants"};
    return {ok:true,edits:{...edits,furnitureGroups:[...(edits.furnitureGroups??[]).filter(g=>g.id!==operation.entityId),...(operation.group?[operation.group]:[])]}};
  }
  if (operation.kind === "zone-set") {
    if (operation.zone && (!validFurnishingZone(operation.zone) || operation.zone.id !== operation.entityId || !context.levelIds.includes(operation.zone.levelId))) return {ok:false,reason:"Zone invalide : choisissez un niveau et un contour fermé sans croisement"};
    return {ok:true,edits:{...edits,furnishingZones:[...(edits.furnishingZones ?? []).filter(z=>z.id!==operation.entityId),...(operation.zone?[operation.zone]:[])]}};
  }
  if (operation.kind === "finish-palette") {
    if (typeof operation.replace !== "boolean") return { ok: false, reason: "Choix de finitions invalide" };
    const next = applyFinishPalette(edits, context, operation.paletteId, operation.levelId, operation.replace);
    return next ? { ok: true, edits: next } : { ok: false, reason: "Palette ou niveau inconnu" };
  }
  if (operation.kind === "review-batch") {
    if (!operation.operations.length || operation.operations.length > 100 || operation.operations.some(op => op.kind === "review-batch")) return {ok:false,reason:"Groupe de corrections invalide"};
    let next = edits;
    let current = context;
    for (const child of operation.operations) {
      const result = applySceneEditOperation(next, child, current);
      if (!result.ok) return result;
      next = result.edits;
      // Refresh only from the original context, avoiding double application of transforms.
      current = {...context, placements:[...context.placements,...next.addedFurniture.filter(p=>!context.placements.some(existing=>existing.entityId===p.entityId))], walls:applyWallEdits(context.walls, next), openings:applyOpeningEdits(context.openings, next), levels:context.levels ? resolveLevels(context.levels, next) : undefined};
    }
    return {ok:true,edits:next};
  }
  if (operation.kind === "drawing-calibrate") {
    if(!validDrawingCalibration(operation.calibration))return {ok:false,reason:"Unité de calibration invalide"};
    if(edits.addedFurniture.length||Object.keys(edits.furniture).length||edits.addedOpenings.length||edits.deletedOpenings.length||edits.roof||edits.roofDismissed||edits.exterior.length||edits.addedWalls.length||edits.deletedWalls.length||Object.keys(edits.walls).length||Object.keys(edits.openings).length||Object.keys(edits.buildingReview??{}).length) return {ok:false,reason:"Calibrez avant les corrections et l’aménagement ; annulez ces modifications pour changer l’unité"};
    return {ok:true,edits:{...edits,drawingCalibration:operation.calibration}};
  }
  if (operation.kind === "building-review") {
    if (!operation.changes.length) return { ok: false, reason: "Aucun élément sélectionné" };
    let next = edits;
    let current = context;
    for (const change of operation.changes) {
      const { id, decision } = change;
      if (!isBuildingReviewDecision(decision)) return { ok: false, reason: "Décision incomplète" };
      const opening = current.openings.find(o => o.id === id);
      const wall = current.walls.find(w => w.id === id);
      if ((decision.kind === "opening" && !opening) || (decision.kind === "wall" && !wall) || ((decision.kind === "element" || decision.kind === "room") && !context.reviewIds?.includes(id))) return { ok: false, reason: "Élément inconnu" };
      if (decision.action === "confirm") {
        if (decision.kind === "element" && change.createdWalls?.length) {
          for (const created of change.createdWalls) {
            const validation=validateWallCreation(current,created);
            if(!validation.ok) return validation;
            current={...current,walls:[...current.walls,created]};
          }
          next={...next,addedWalls:[...next.addedWalls,...change.createdWalls]};
        } else if (decision.kind === "element" || decision.kind === "room") return { ok: false, reason: "Tracez ou corrigez la limite avant de classer cet élément" };
        if (opening) {
          const patch = { ...next.openings[id], ...change.opening };
          const candidate = reviewOpening(mergeOpeningTransform(opening, patch), decision);
          const validation = validateOpeningEdit({ ...current, openings: current.openings.map(o => o.id === id ? candidate : o) }, id, patch);
          if (!validation.ok) return validation;
          next = { ...next, openings: { ...next.openings, [id]: patch } };
          current = { ...current, openings: current.openings.map(o => o.id === id ? candidate : o) };
        } else if (wall) {
          const patch = { ...next.walls[id], ...change.wall };
          const validation = validateWallEdit(current, id, patch);
          if (!validation.ok) return validation;
          next = { ...next, walls: { ...next.walls, [id]: patch } };
          current = { ...current, walls: current.walls.map(w => w.id === id ? reviewWall(validation.wall, decision) : w) };
        }
      } else {
        if (opening) next = { ...next, deletedOpenings: [...new Set([...next.deletedOpenings, id])] };
        if (wall) next = { ...next, deletedWalls: [...new Set([...next.deletedWalls, id])] };
      }
      next = { ...next, buildingReview: { ...next.buildingReview, [id]: decision } };
    }
    return { ok: true, edits: next };
  }
  // Aucune validation catalogue ici (environnement/lumière/vue), volontairement : même principe
  // que "wall-material" ci-dessous — un id inconnu est accepté au commit et retombe sur le rendu
  // par défaut au moment de l'affichage (voir environment-catalog.ts/lighting-catalog.ts,
  // findEnvironmentPreset/findLightingPreset), jamais un plantage.
  if (operation.kind === "ambiance-set") {
    if (operation.environmentId !== null && (typeof operation.environmentId !== "string" || operation.environmentId.length === 0)) return { ok: false, reason: "identifiant d'environnement invalide" };
    if (operation.lightingId !== null && (typeof operation.lightingId !== "string" || operation.lightingId.length === 0)) return { ok: false, reason: "identifiant de lumière invalide" };
    return { ok: true, edits: { ...edits, environmentId: operation.environmentId, lightingId: operation.lightingId } };
  }
  // Saison (étape "PASSE CIBLÉE STUDIO 3D", point 3) : validée contre le catalogue réel — un
  // identifiant inconnu est REFUSÉ ici (contrairement à environmentId/lightingId, tolérants) parce
  // qu'une saison inconnue laisserait la végétation dans une palette introuvable, sans repli
  // évident : mieux vaut refuser l'opération que rendre une scène dont personne ne sait la saison.
  if (operation.kind === "season-set") {
    if (operation.seasonId === null) return { ok: true, edits: { ...edits, seasonId: null } };
    const season = findSeasonPreset(operation.seasonId);
    if (!season) return { ok: false, reason: "saison inconnue" };
    // La saison ET l'ambiance qu'elle propose sont appliquées par UNE SEULE opération, exactement
    // comme "ambiance-set" applique environnement + lumière ensemble. Deux opérations enchaînées
    // depuis le même gestionnaire d'événement seraient toutes deux calculées à partir du MÊME
    // historique (celui capturé par la closure du composant) : la seconde écraserait la première et
    // la saison serait silencieusement perdue — bug réel observé en navigateur avant ce correctif.
    // Un seul clic reste donc aussi un seul « annuler ».
    // Retirer la saison ne touche PAS à l'ambiance : l'utilisateur qui revient à une végétation
    // neutre n'a aucune raison de perdre l'éclairage qu'il a choisi entre-temps.
    return { ok: true, edits: { ...edits, seasonId: season.id, environmentId: season.defaultEnvironmentId, lightingId: season.defaultLightingId } };
  }
  // ATELIER : la pièce ouverte est une décision de l'utilisateur, enregistrée avec le projet comme
  // l'est déjà la vue caméra active — c'est ce qui permet de rouvrir le projet DANS la pièce qu'on
  // était en train d'aménager. Annulable comme toute autre opération. `null` = retour au bâtiment.
  if (operation.kind === "workshop-room") {
    if (operation.room !== null) {
      const room = operation.room;
      if (!room || typeof room !== "object") return { ok: false, reason: "pièce d'atelier invalide" };
      if (typeof room.roomId !== "string" || room.roomId.length === 0) return { ok: false, reason: "pièce d'atelier invalide" };
      if (room.levelId !== undefined && (typeof room.levelId !== "string" || room.levelId.length === 0)) return { ok: false, reason: "niveau de la pièce invalide" };
      if (!room.anchor || !Number.isFinite(room.anchor.x) || !Number.isFinite(room.anchor.y)) return { ok: false, reason: "repère de la pièce invalide" };
    }
    return { ok: true, edits: { ...edits, workshop: operation.room } };
  }
  if (operation.kind === "camera-select") {
    if (operation.presetId !== null && (typeof operation.presetId !== "string" || operation.presetId.length === 0)) return { ok: false, reason: "identifiant de vue invalide" };
    return { ok: true, edits: { ...edits, activeCameraViewId: operation.presetId } };
  }
  if (operation.kind === "camera-save") {
    if (!isCameraPreset(operation.preset)) return { ok: false, reason: "vue invalide" };
    if (edits.cameraViews.some((view) => view.id === operation.preset.id)) return { ok: false, reason: "identifiant déjà utilisé" };
    // Sauvegarder une vue la sélectionne aussitôt : l'utilisateur vient de la capturer, il n'y a
    // aucune raison de revenir silencieusement à l'ambiance de caméra précédente.
    return { ok: true, edits: { ...edits, cameraViews: [...edits.cameraViews, operation.preset], activeCameraViewId: operation.preset.id } };
  }
  // IMPORT DEPUIS L'APPAREIL (ticket « IMPORT LOCAL »). L'objet rejoint les éditions du projet, donc
  // l'historique annulable et la sauvegarde — au même titre qu'un mur ajouté. Un import sans
  // encombrement plausible est REFUSÉ : il entrerait dans la scène à une échelle arbitraire, et
  // personne ne comprendrait pourquoi le fauteuil fait trois mètres.
  if (operation.kind === "asset-import") {
    const { id, modelRef, defaultDimensions } = operation.asset;
    if (!id || !modelRef) return { ok: false, reason: "import incomplet" };
    const sides = [defaultDimensions?.width, defaultDimensions?.depth, defaultDimensions?.height];
    if (sides.some((side) => typeof side !== "number" || !Number.isFinite(side) || side <= 0)) return { ok: false, reason: "encombrement invalide" };
    const already = (edits.importedAssets ?? []).some((candidate) => candidate.id === id);
    const withAsset: SceneEdits = already ? edits : { ...edits, importedAssets: [...(edits.importedAssets ?? []), operation.asset] };
    // DÉCLARER puis POSER en UNE SEULE édition, et c'est délibéré. Deux commits successifs partent
    // tous deux de l'état du rendu courant : le second écrasait le premier, et l'objet importé
    // disparaissait de la scène au premier enregistrement. Défaut constaté au navigateur — invisible
    // en lecture de code, puisque chaque opération prise isolément était correcte.
    if (!operation.placement) return { ok: true, edits: withAsset };
    if (context.placements.some((candidate) => candidate.entityId === operation.placement!.entityId)) return { ok: false, reason: "identifiant déjà utilisé" };
    if (operation.placement.assetId !== id) return { ok: false, reason: "le placement ne désigne pas l'objet importé" };
    // Le catalogue n'a pas besoin d'être consulté : l'objet vient d'être déclaré ci-dessus, sa
    // géométrie et son encombrement sont donc connus par construction.
    const problem = describeTransformProblem(operation.placement.transform);
    if (problem) return { ok: false, reason: problem };
    if (!isFurnitureTransformValid(operation.placement.transform)) return { ok: false, reason: "transformation invalide" };
    return { ok: true, edits: { ...withAsset, addedFurniture: [...withAsset.addedFurniture, operation.placement] } };
  }
  if (operation.kind === "furniture-add") {
    if (context.placements.some((candidate) => candidate.entityId === operation.placement.entityId)) return { ok: false, reason: "identifiant déjà utilisé" };
    const asset = resolveFurnitureAsset(context.catalog, operation.placement);
    if (!asset.asset) return { ok: false, reason: asset.reason ?? "asset invalide" };
    const fixedProblem = fixedSizeProblem(asset.asset, operation.placement.transform.scale);
    if(fixedProblem) return {ok:false,reason:fixedProblem};
    const problem = describeTransformProblem(operation.placement.transform);
    if (problem) return { ok: false, reason: problem };
    if (!isFurnitureTransformValid(operation.placement.transform)) return { ok: false, reason: "transformation invalide" };
    return { ok: true, edits: { ...edits, addedFurniture: [...edits.addedFurniture, operation.placement] } };
  }
  if (operation.kind === "furniture-delete") {
    if (!context.placements.some((candidate) => candidate.entityId === operation.entityId)) return { ok: false, reason: "meuble inconnu" };
    if (edits.deletedFurniture.includes(operation.entityId)) return { ok: true, edits };
    return { ok: true, edits: { ...edits, deletedFurniture: [...edits.deletedFurniture, operation.entityId] } };
  }
  // Structure (étape "AUTHORING 3D", point 1) : mêmes règles d'ajout/suppression que le mobilier —
  // `context.walls`/`context.openings` reçoivent déjà l'état COMBINÉ (plan + ajouts - suppressions,
  // voir applyWallEdits/applyOpeningEdits appelés par l'appelant), un identifiant en double est donc
  // détecté quelle que soit l'origine du mur.
  if (operation.kind === "wall-add") {
    const validation = validateWallCreation(context, operation.wall);
    if (!validation.ok) return { ok: false, reason: validation.reason };
    return { ok: true, edits: { ...edits, addedWalls: [...edits.addedWalls, validation.wall] } };
  }
  if (operation.kind === "wall-delete") {
    if (!context.walls.some((candidate) => candidate.id === operation.entityId)) return { ok: false, reason: "mur inconnu" };
    if (edits.deletedWalls.includes(operation.entityId)) return { ok: true, edits };
    return { ok: true, edits: { ...edits, deletedWalls: [...edits.deletedWalls, operation.entityId] } };
  }
  if (operation.kind === "opening-add") {
    const validation = validateOpeningCreation(context, operation.opening);
    if (!validation.ok) return { ok: false, reason: validation.reason };
    return { ok: true, edits: { ...edits, addedOpenings: [...edits.addedOpenings, validation.opening] } };
  }
  if (operation.kind === "opening-delete") {
    if (!context.openings.some((candidate) => candidate.id === operation.entityId)) return { ok: false, reason: "ouverture inconnue" };
    if (edits.deletedOpenings.includes(operation.entityId)) return { ok: true, edits };
    return { ok: true, edits: { ...edits, deletedOpenings: [...edits.deletedOpenings, operation.entityId] } };
  }
  // Visite virtuelle 360° (ticket « VISITE VIRTUELLE ») : des POINTS DE VUE, jamais une seconde
  // géométrie. Un point n'a de sens que rattaché à un niveau RÉELLEMENT présent dans la scène —
  // sinon la visite proposerait un hotspot menant dans le vide.
  if (operation.kind === "tour-point-add") {
    if (edits.tour.length >= TOUR_LIMITS.points.max) return { ok: false, reason: `Une visite ne peut pas dépasser ${TOUR_LIMITS.points.max} points.` };
    if (!context.levelIds.includes(operation.point.levelId)) return { ok: false, reason: "niveau inconnu" };
    if (edits.tour.some((point) => point.id === operation.point.id)) return { ok: false, reason: "point de visite déjà existant" };
    const point: TourPoint = { ...operation.point, name: operation.point.name.trim(), yaw: normalizeYaw(operation.point.yaw), pitch: clampPitch(operation.point.pitch), order: nextTourOrder(edits.tour) };
    const problem = describeTourPointProblem(point);
    if (problem) return { ok: false, reason: problem };
    return { ok: true, edits: { ...edits, tour: [...edits.tour, point] } };
  }
  if (operation.kind === "tour-point-update") {
    const existing = edits.tour.find((point) => point.id === operation.pointId);
    if (!existing) return { ok: false, reason: "point de visite inconnu" };
    // `order` ne se modifie PAS par un patch : il n'est déplacé que par tour-point-move, qui seul
    // garantit une numérotation dense et sans collision.
    const patch = { ...operation.patch };
    delete patch.order;
    const merged: TourPoint = { ...existing, ...defined(patch) };
    if (patch.position !== undefined || patch.eyeHeight !== undefined || patch.levelId !== undefined) delete merged.panoramaUrl;
    if (patch.name !== undefined) merged.name = String(patch.name).trim();
    if (patch.yaw !== undefined) merged.yaw = normalizeYaw(merged.yaw);
    if (patch.pitch !== undefined) merged.pitch = clampPitch(merged.pitch);
    if (patch.levelId !== undefined && !context.levelIds.includes(merged.levelId)) return { ok: false, reason: "niveau inconnu" };
    const problem = describeTourPointProblem(merged);
    if (problem) return { ok: false, reason: problem };
    return { ok: true, edits: { ...edits, tour: edits.tour.map((point) => (point.id === merged.id ? merged : point)) } };
  }
  if (operation.kind === "tour-point-delete") {
    if (!edits.tour.some((point) => point.id === operation.pointId)) return { ok: false, reason: "point de visite inconnu" };
    return { ok: true, edits: { ...edits, tour: renumberTourPoints(edits.tour.filter((point) => point.id !== operation.pointId)) } };
  }
  if (operation.kind === "tour-point-move") {
    if (!edits.tour.some((point) => point.id === operation.pointId)) return { ok: false, reason: "point de visite inconnu" };
    return { ok: true, edits: { ...edits, tour: moveTourPoint(edits.tour, operation.pointId, operation.direction) } };
  }

  // Niveaux (ticket « NIVEAUX + TOITURE/TERRASSE ») : ajouter, modifier, masquer, supprimer,
  // dupliquer. Rien n'est écrit dans le ProjectPlan — un niveau du plan « supprimé » est listé dans
  // deletedLevels, ce qui le retire de la scène tout en restant annulable et réversible.
  if (operation.kind === "level-add") {
    const problem = describeLevelProblem(operation.level);
    if (problem) return { ok: false, reason: problem };
    if (context.levelIds.includes(operation.level.id) || edits.addedLevels.some((level) => level.id === operation.level.id)) return { ok: false, reason: "identifiant déjà utilisé" };
    return { ok: true, edits: { ...edits, addedLevels: [...edits.addedLevels, operation.level], deletedLevels: edits.deletedLevels.filter((id) => id !== operation.level.id) } };
  }
  if (operation.kind === "level-update") {
    if (!context.levelIds.includes(operation.levelId) && !edits.addedLevels.some((level) => level.id === operation.levelId)) return { ok: false, reason: "niveau inconnu" };
    const patch = defined(operation.patch);
    const problem = describeLevelOverrideProblem(patch);
    if (problem) return { ok: false, reason: problem };
    if (Object.keys(patch).length === 0) return { ok: true, edits };
    // Le nom est conservé tel que saisi mais débarrassé de ses espaces de bord : « Étage 1 » et
    // « Étage 1  » désignent le même étage pour l'utilisateur.
    const cleaned = patch.name !== undefined ? { ...patch, name: patch.name.trim() } : patch;
    const levels = { ...edits.levels, [operation.levelId]: { ...(edits.levels[operation.levelId] ?? {}), ...cleaned } };
    // La toiture est dessinée en repère MONDE (hors du groupe de niveau) : surélever le niveau
    // qu'elle couvre doit la surélever d'autant, sinon elle reste plantée à son ancienne altitude et
    // traverse les murs. Le décalage est appliqué à la différence RÉELLE d'élévation.
    const previousElevation = edits.levels[operation.levelId]?.elevationZ;
    const level = context.levels?.find((candidate) => candidate.id === operation.levelId);
    const before = previousElevation ?? level?.elevationZ;
    const shift = cleaned.elevationZ !== undefined && before !== undefined ? cleaned.elevationZ - before : 0;
    const roof = edits.roof && edits.roof.levelId === operation.levelId && shift !== 0 ? { ...edits.roof, baseElevationZ: edits.roof.baseElevationZ + shift, ...(edits.roof.sections ? {sections:edits.roof.sections.map(section=>({...section,baseElevationZ:section.baseElevationZ+shift}))} : {}) } : edits.roof;
    return { ok: true, edits: { ...edits, levels, roof } };
  }
  if (operation.kind === "level-delete") {
    const isAdded = edits.addedLevels.some((level) => level.id === operation.levelId);
    if (!context.levelIds.includes(operation.levelId) && !isAdded) return { ok: false, reason: "niveau inconnu" };
    // Le dernier niveau ne peut pas être supprimé : une scène sans aucun niveau n'a plus ni murs
    // visibles, ni emprise, ni toiture possible — l'utilisateur se retrouverait devant du vide.
    const remaining = new Set([...context.levelIds, ...edits.addedLevels.map((level) => level.id)]);
    for (const id of edits.deletedLevels) remaining.delete(id);
    remaining.delete(operation.levelId);
    if (remaining.size === 0) return { ok: false, reason: "le dernier niveau ne peut pas être supprimé" };
    if (edits.deletedLevels.includes(operation.levelId)) return { ok: true, edits };
    // Un niveau ajouté puis supprimé disparaît vraiment (rien à conserver) ; un niveau du plan est
    // seulement listé comme supprimé. Les murs ajoutés SUR ce niveau partent avec lui, et le toit
    // qui s'y appuyait aussi — sinon il resterait suspendu dans le vide.
    const addedWalls = edits.addedWalls.filter((wall) => wall.levelId !== operation.levelId);
    const removedWallIds = new Set(edits.addedWalls.filter((wall) => wall.levelId === operation.levelId).map((wall) => wall.id));
    return { ok: true, edits: {
      ...edits,
      addedLevels: edits.addedLevels.filter((level) => level.id !== operation.levelId),
      deletedLevels: isAdded ? edits.deletedLevels : [...edits.deletedLevels, operation.levelId],
      addedWalls,
      addedOpenings: edits.addedOpenings.filter((opening) => opening.hostWallId === undefined || !removedWallIds.has(opening.hostWallId)),
      roof: edits.roof && edits.roof.levelId === operation.levelId ? null : edits.roof,
    } };
  }
  if (operation.kind === "level-duplicate") {
    if (!context.levelIds.includes(operation.sourceLevelId) && !edits.addedLevels.some((level) => level.id === operation.sourceLevelId)) return { ok: false, reason: "niveau inconnu" };
    const problem = describeLevelProblem(operation.level);
    if (problem) return { ok: false, reason: problem };
    if (context.levelIds.includes(operation.level.id) || edits.addedLevels.some((level) => level.id === operation.level.id)) return { ok: false, reason: "identifiant déjà utilisé" };
    // Chaque mur copié passe par la MÊME validation qu'un mur créé à la main : une duplication ne
    // peut pas introduire une géométrie que l'ajout manuel aurait refusée.
    const walls: Wall[] = [];
    for (const wall of operation.walls) {
      if (context.walls.some((candidate) => candidate.id === wall.id) || walls.some((candidate) => candidate.id === wall.id)) return { ok: false, reason: "identifiant déjà utilisé" };
      const validation = validateWallCreation({ ...context, levelIds: [...context.levelIds, operation.level.id], walls: [...context.walls, ...walls] }, wall);
      if (!validation.ok) return { ok: false, reason: validation.reason };
      walls.push(validation.wall);
    }
    const openings = operation.openings.filter((opening) => opening.hostWallId !== undefined && walls.some((wall) => wall.id === opening.hostWallId));
    return { ok: true, edits: { ...edits, addedLevels: [...edits.addedLevels, operation.level], addedWalls: [...edits.addedWalls, ...walls], addedOpenings: [...edits.addedOpenings, ...openings] } };
  }
  // Terrasse sur toit (objectif 3) : UNE seule opération pose la toiture plate ET le niveau
  // « Terrasse toiture » qui repose dessus. Deux commits enchaînés depuis le même gestionnaire
  // partiraient du MÊME historique et le second écraserait le premier — bug déjà rencontré avec la
  // saison (voir "season-set" plus haut). Un clic reste donc aussi un seul « annuler ».
  if (operation.kind === "roof-terrace-create") {
    const roofProblem = describeRoofProblem(operation.roof);
    if (roofProblem) return { ok: false, reason: roofProblem };
    if (operation.roof.kind !== "flat") return { ok: false, reason: "une terrasse de toit demande une toiture plate" };
    if (!context.levelIds.includes(operation.roof.levelId)) return { ok: false, reason: "niveau inconnu" };
    const levelProblem = describeLevelProblem(operation.level);
    if (levelProblem) return { ok: false, reason: levelProblem };
    if (context.levelIds.includes(operation.level.id) || edits.addedLevels.some((level) => level.id === operation.level.id)) return { ok: false, reason: "identifiant déjà utilisé" };
    return { ok: true, edits: { ...edits, roof: operation.roof, addedLevels: [...edits.addedLevels, operation.level] } };
  }
  // Toit (point 1) : une seule définition par projet en V1 — poser un toit alors qu'il en existe
  // déjà le REMPLACE, plutôt que d'empiler deux toitures qui se traverseraient. `null` retire le toit.
  // Clôture (ticket « MUR DE CLÔTURE + PORTAIL / PORTILLON RÉELS ») : l'utilisateur ne peut que
  // RENSEIGNER ce que le dossier ne dit pas (la hauteur) et masquer l'ouvrage. Ni le tracé, ni les
  // ouvertures, ni l'épaisseur ne sont éditables : ce sont des mesures du plan.
  if (operation.kind === "boundary-set") {
    const height = operation.patch.heightM;
    if (height !== undefined && (!Number.isFinite(height) || height < 0.3 || height > 6)) return { ok: false, reason: "hauteur de clôture attendue entre 0,30 et 6 m" };
    return { ok: true, edits: { ...edits, boundary: { ...edits.boundary, ...operation.patch } } };
  }
  if (operation.kind === "roof-reset") return {ok:true,edits:{...edits,roof:null,roofDismissed:false}};
  if (operation.kind === "roof-set") {
    // RETIRER UNE TOITURE DOCUMENTÉE DOIT POUVOIR SE DIRE. Auparavant, « supprimer » alors qu'aucune
    // toiture d'édition n'existait ne produisait AUCUN changement — un no-op. Depuis que la toiture
    // cotée par le dossier s'affiche d'office (voir documentedRoofFor, roof.ts), ce no-op laissait
    // l'utilisateur sans moyen de s'en défaire : elle revenait au rendu suivant.
    if (operation.roof === null) return edits.roof === null && edits.roofDismissed === true
      ? { ok: true, edits }
      : { ok: true, edits: { ...edits, roof: null, roofDismissed: true } };
    const problem = describeRoofProblem(operation.roof);
    if (problem) return { ok: false, reason: problem };
    if (!context.levelIds.includes(operation.roof.levelId)) return { ok: false, reason: "niveau inconnu" };
    return { ok: true, edits: { ...edits, roof: operation.roof, roofDismissed: false } };
  }
  // Extérieur (point 2) : liste plate, une entrée par objet — ajouter/déplacer/supprimer suivent la
  // même mécanique que le mobilier, mais sans catalogue d'asset obligatoire (la plupart des natures
  // sont rendues procéduralement, voir exterior-catalog.ts).
  if (operation.kind === "exterior-add") {
    if (edits.exterior.some((candidate) => candidate.entityId === operation.object.entityId)) return { ok: false, reason: "identifiant déjà utilisé" };
    const validation = validateExteriorObject(operation.object);
    if (!validation.ok) return { ok: false, reason: validation.reason };
    return { ok: true, edits: { ...edits, exterior: [...edits.exterior, validation.object] } };
  }
  if (operation.kind === "exterior-transform") {
    const existing = edits.exterior.find((candidate) => candidate.entityId === operation.entityId);
    if (!existing) return { ok: false, reason: "objet extérieur inconnu" };
    const validation = validateExteriorObject(mergeExteriorObject(existing, defined(operation.patch)));
    if (!validation.ok) return { ok: false, reason: validation.reason };
    return { ok: true, edits: { ...edits, exterior: edits.exterior.map((candidate) => candidate.entityId === operation.entityId ? validation.object : candidate) } };
  }
  if (operation.kind === "exterior-delete") {
    if (!edits.exterior.some((candidate) => candidate.entityId === operation.entityId)) return { ok: false, reason: "objet extérieur inconnu" };
    return { ok: true, edits: { ...edits, exterior: edits.exterior.filter((candidate) => candidate.entityId !== operation.entityId) } };
  }
  // material-override (étape "FINAL PRODUCT PASS", point 14) : couleur libre, rugosité, échelle et
  // rotation du motif, appliquées à UNE surface. Volontairement permissif sur l'identifiant, comme
  // wall-material/room-material : un override qui viserait une surface disparue ne casse rien, il
  // n'est simplement jamais lu. Les valeurs, elles, sont bornées — une échelle nulle ou négative
  // ferait disparaître la texture, une rugosité hors [0,1] n'a pas de sens physique.
  if (operation.kind === "furniture-finish") {
    if (!context.placements.some(p=>p.entityId===operation.entityId)||edits.deletedFurniture.includes(operation.entityId)) return {ok:false,reason:"meuble inconnu"};
    if(operation.patch!==null&&!isFurnitureFinish(operation.patch))return {ok:false,reason:"finition de meuble invalide"};
    const furnitureFinishes={...edits.furnitureFinishes};
    if(operation.patch===null)delete furnitureFinishes[operation.entityId];
    else {
      const next=Object.fromEntries(Object.entries({...furnitureFinishes[operation.entityId],...operation.patch}).filter(([,v])=>v!==undefined));
      if(Object.keys(next).length)furnitureFinishes[operation.entityId]=next;
      else delete furnitureFinishes[operation.entityId];
    }
    return {ok:true,edits:{...edits,furnitureFinishes}};
  }
  if (operation.kind === "material-override") {
    const current = edits.materialOverrides ?? {};
    if (operation.patch === null) {
      if (!(operation.entityId in current)) return { ok: true, edits };
      const materialOverrides = { ...current };
      delete materialOverrides[operation.entityId];
      return { ok: true, edits: { ...edits, materialOverrides } };
    }
    const patch = operation.patch;
    if (patch.color !== undefined && !/^#[0-9a-f]{6}$/i.test(patch.color)) return { ok: false, reason: "couleur invalide" };
    if (patch.roughness !== undefined && (!Number.isFinite(patch.roughness) || patch.roughness < 0 || patch.roughness > 1)) return { ok: false, reason: "rugosité hors bornes" };
    if (patch.scale !== undefined && (!Number.isFinite(patch.scale) || patch.scale < 0.1 || patch.scale > 12)) return { ok: false, reason: "échelle hors bornes" };
    if (patch.rotationDegrees !== undefined && (!Number.isFinite(patch.rotationDegrees) || patch.rotationDegrees < -180 || patch.rotationDegrees > 180)) return { ok: false, reason: "rotation hors bornes" };
    const merged = { ...(current[operation.entityId] ?? {}), ...patch };
    // Un override vidé de toute valeur est retiré plutôt que conservé vide.
    const cleaned = Object.fromEntries(Object.entries(merged).filter(([, value]) => value !== undefined));
    if (Object.keys(cleaned).length === 0) {
      const materialOverrides = { ...current };
      delete materialOverrides[operation.entityId];
      return { ok: true, edits: { ...edits, materialOverrides } };
    }
    return { ok: true, edits: { ...edits, materialOverrides: { ...current, [operation.entityId]: cleaned } } };
  }
  if (operation.kind === "wall-material") {
    if (!context.walls.some((candidate) => candidate.id === operation.entityId)) return { ok: false, reason: "mur inconnu" };
    if (operation.face !== undefined && operation.face !== "front" && operation.face !== "back") return { ok: false, reason: "face de mur invalide" };
    const key = operation.face ? `${operation.entityId}:face:${operation.face}` : operation.entityId;
    if (operation.materialId === null) { if (!(key in edits.wallMaterials)) return { ok: true, edits }; const wallMaterials = { ...edits.wallMaterials }; delete wallMaterials[key]; return { ok: true, edits: { ...edits, wallMaterials } }; }
    if (typeof operation.materialId !== "string" || operation.materialId.length === 0) return { ok: false, reason: "identifiant de matériau invalide" };
    return { ok: true, edits: { ...edits, wallMaterials: { ...edits.wallMaterials, [key]: operation.materialId } } };
  }
  // room-material (Phase 4 — Asset & Material Foundation) : même mécanique que wall-material
  // ci-dessus, appliquée au sol d'une pièce plutôt qu'à un mur.
  if (operation.kind === "room-material") {
    if (!context.rooms.some((candidate) => candidate.id === operation.entityId)) return { ok: false, reason: "pièce inconnue" };
    if (operation.materialId === null) { if (!(operation.entityId in edits.roomMaterials)) return { ok: true, edits }; const roomMaterials = { ...edits.roomMaterials }; delete roomMaterials[operation.entityId]; return { ok: true, edits: { ...edits, roomMaterials } }; }
    if (typeof operation.materialId !== "string" || operation.materialId.length === 0) return { ok: false, reason: "identifiant de matériau invalide" };
    return { ok: true, edits: { ...edits, roomMaterials: { ...edits.roomMaterials, [operation.entityId]: operation.materialId } } };
  }
  // surface-material : terrain, jardin, terrasse, plage, dalle, toit — les surfaces de la scène qui
  // ne sont ni un mur ni le sol d'une pièce (voir scene-surfaces.ts). Même mécanique : un
  // identifiant de matériau inconnu retombe sur le rendu par défaut, jamais une erreur.
  if (operation.kind === "surface-material") {
    if (typeof operation.entityId !== "string" || operation.entityId.length === 0) return { ok: false, reason: "surface inconnue" };
    const current = edits.surfaceMaterials ?? {};
    if (operation.materialId === null) { if (!(operation.entityId in current)) return { ok: true, edits }; const surfaceMaterials = { ...current }; delete surfaceMaterials[operation.entityId]; return { ok: true, edits: { ...edits, surfaceMaterials } }; }
    if (typeof operation.materialId !== "string" || operation.materialId.length === 0) return { ok: false, reason: "identifiant de matériau invalide" };
    return { ok: true, edits: { ...edits, surfaceMaterials: { ...current, [operation.entityId]: operation.materialId } } };
  }
  // furniture-variant (Phase 4) : contrairement à wall-material/room-material (un materialId
  // inconnu est accepté et retombe simplement sur le rendu par défaut), un variantId est validé
  // contre les variantes RÉELLES de l'asset résolu — une variante n'existe que si le catalogue la
  // déclare (voir furniture-catalog.ts), jamais une valeur simulée.
  if (operation.kind === "furniture-variant") {
    const placement = context.placements.find((candidate) => candidate.entityId === operation.entityId);
    if (!placement) return { ok: false, reason: "meuble inconnu" };
    if (operation.variantId === null) { if (!(operation.entityId in edits.furnitureVariants)) return { ok: true, edits }; const furnitureVariants = { ...edits.furnitureVariants }; delete furnitureVariants[operation.entityId]; return { ok: true, edits: { ...edits, furnitureVariants } }; }
    const asset = resolveFurnitureAsset(context.catalog, placement);
    if (!asset.asset) return { ok: false, reason: asset.reason ?? "asset invalide" };
    if (!asset.asset.variants?.some((variant) => variant.id === operation.variantId)) return { ok: false, reason: "variante inconnue pour cet objet" };
    return { ok: true, edits: { ...edits, furnitureVariants: { ...edits.furnitureVariants, [operation.entityId]: operation.variantId } } };
  }
  // furniture-replace (Smart Placement + Duplication + Replace) : change l'assetId RENDU d'un
  // placement (d'origine ou ajouté par l'utilisateur, sans distinction — même mécanique de surcouche
  // que furnitureVariants ci-dessus) sans jamais inventer d'asset : le nouvel identifiant doit
  // résoudre dans le catalogue réel. Position
  // et rotation ne sont jamais touchées ici (aucune des deux n'est même lue) : elles restent donc
  // exactement celles déjà en place. L'échelle n'est conservée que si l'ancien et le nouvel asset
  // sont structurellement comparables (même nature — gltf/placeholder — et gabarit nominal connu
  // des deux côtés) ; sinon elle est réinitialisée à 1 plutôt que de laisser un facteur pensé pour
  // un objet complètement différent. Toute variante choisie pour l'ancien asset est effacée : un
  // identifiant de variante n'a de sens que pour l'asset qui l'a déclaré (voir furnitureVariants).
  if (operation.kind === "furniture-replace") {
    const placement = context.placements.find((candidate) => candidate.entityId === operation.entityId);
    if (!placement) return { ok: false, reason: "meuble inconnu" };
    if (typeof operation.assetId !== "string" || operation.assetId.length === 0) return { ok: false, reason: "identifiant d'asset invalide" };
    if (operation.assetId === (edits.furnitureAssets[operation.entityId] ?? placement.assetId)) return { ok: true, edits };
    const nextAsset = findFurnitureAsset(context.catalog, operation.assetId);
    if (!nextAsset) return { ok: false, reason: "asset inconnu" };
    const fixedProblem = fixedSizeProblem(nextAsset, mergeFurnitureTransform(placement.transform, edits.furniture[operation.entityId]).scale);
    if(fixedProblem) return {ok:false,reason:fixedProblem};
    const currentAsset = findFurnitureAsset(context.catalog, edits.furnitureAssets[operation.entityId] ?? placement.assetId);
    const scaleCompatible = currentAsset !== null && currentAsset.kind === nextAsset.kind && currentAsset.nominalDimensions !== undefined && nextAsset.nominalDimensions !== undefined;
    const furnitureVariants = operation.entityId in edits.furnitureVariants ? Object.fromEntries(Object.entries(edits.furnitureVariants).filter(([id]) => id !== operation.entityId)) : edits.furnitureVariants;
    const furniture = scaleCompatible ? edits.furniture : { ...edits.furniture, [operation.entityId]: { ...edits.furniture[operation.entityId], scale: { x: 1, y: 1, z: 1 } } };
    return { ok: true, edits: { ...edits, furnitureAssets: { ...edits.furnitureAssets, [operation.entityId]: operation.assetId }, furnitureVariants, furniture, ...(edits.furnitureFinishes ? {furnitureFinishes:Object.fromEntries(Object.entries(edits.furnitureFinishes).filter(([id])=>id!==operation.entityId))}: {}) } };
  }
  // design-variant-apply (Imagine V1) : applique ATOMIQUEMENT une DesignVariant déjà générée —
  // matériaux murs/sol, mobilier suggéré, variantes de mobilier existant, lumière/environnement —
  // jamais l'architecture (cette opération ne lit ni ne modifie start/end/openings/dimensions de
  // ProjectPlan). UNE seule entrée d'historique pour toute la variante, même principe que
  // "ambiance-set" (environnement+lumière ensemble) : un undo annule tout, jamais un sous-ensemble
  // incohérent. `environmentId`/`lightingPresetId` à `null` sur la variante signifie "pas de
  // changement proposé pour ce réglage", jamais "revenir à l'ambiance par défaut" — cohérent avec le
  // fait qu'une variante peut légitimement ne proposer AUCUNE lumière (V1 la laisse alors inchangée,
  // exactement comme un commit qui ne toucherait pas ce champ).
  if (operation.kind === "design-variant-apply") {
    const rejection = validateDesignVariantApplication(context, operation.variant);
    if (rejection) return { ok: false, reason: rejection };
    const variant = operation.variant;
    const suggested = suggestedFurniturePlacements(variant, context);
    if (suggested.some((placement) => context.placements.some((existing) => existing.entityId === placement.entityId))) return { ok: false, reason: "cette variante est déjà appliquée" };
    return { ok: true, edits: {
      ...edits,
      wallMaterials: { ...edits.wallMaterials, ...variant.wallMaterials },
      roomMaterials: variant.roomMaterial !== null ? { ...edits.roomMaterials, [variant.roomId]: variant.roomMaterial } : edits.roomMaterials,
      furnitureVariants: { ...edits.furnitureVariants, ...variant.furnitureVariants },
      addedFurniture: [...edits.addedFurniture, ...suggested],
      environmentId: variant.environmentId !== null ? variant.environmentId : edits.environmentId,
      lightingId: variant.lightingPresetId !== null ? variant.lightingPresetId : edits.lightingId,
    } };
  }
  if (operation.kind === "furniture-transform" || operation.kind === "furniture-reset") {
    if (!context.placements.some((candidate) => candidate.entityId === operation.entityId)) return { ok: false, reason: "meuble inconnu" };
    if (operation.kind === "furniture-reset") { if (!(operation.entityId in edits.furniture)) return { ok: true, edits }; const furniture = { ...edits.furniture }; delete furniture[operation.entityId]; return { ok: true, edits: { ...edits, furniture } }; }
    const placement = context.placements.find(p=>p.entityId===operation.entityId)!;
    const actualAsset = findFurnitureAsset(context.catalog, edits.furnitureAssets[operation.entityId]??placement.assetId);
    const fixedProblem = fixedSizeProblem(actualAsset, operation.patch.scale??edits.furniture[operation.entityId]?.scale??placement.transform.scale);
    if(fixedProblem) return {ok:false,reason:fixedProblem};
    // Dans l'atelier, l'objet reste dans la pièce ouverte (résolue par sa géométrie, comme partout).
    const workshopRoom = edits.workshop ? resolveWorkshopRoom(context.rooms, edits.workshop) : null;
    const validation = validateFurnitureEdit(context, operation.entityId, { ...(edits.furniture[operation.entityId] ?? {}), ...defined(operation.patch) }, edits.furnitureAssets[operation.entityId], workshopRoom?.polygon ? { name: workshopRoom.name, polygon: workshopRoom.polygon, levelId: workshopRoom.levelId } : null);
    if (!validation.ok) return { ok: false, reason: validation.reason };
    return { ok: true, edits: { ...edits, furniture: { ...edits.furniture, [operation.entityId]: validation.override } } };
  }
  if (operation.kind === "opening-transform" || operation.kind === "opening-reset") {
    if (!context.openings.some((candidate) => candidate.id === operation.entityId)) return { ok: false, reason: "ouverture inconnue" };
    if (operation.kind === "opening-reset") { if (!(operation.entityId in edits.openings)) return { ok: true, edits }; const openings = { ...edits.openings }; delete openings[operation.entityId]; return { ok: true, edits: { ...edits, openings } }; }
    const validation = validateOpeningEdit(context, operation.entityId, { ...(edits.openings[operation.entityId] ?? {}), ...defined(operation.patch) });
    if (!validation.ok) return { ok: false, reason: validation.reason };
    return { ok: true, edits: { ...edits, openings: { ...edits.openings, [operation.entityId]: validation.override } } };
  }
  if (!context.walls.some((candidate) => candidate.id === operation.entityId)) return { ok: false, reason: "mur inconnu" };
  if (operation.kind === "wall-reset") { if (!(operation.entityId in edits.walls)) return { ok: true, edits }; const walls = { ...edits.walls }; delete walls[operation.entityId]; return { ok: true, edits: { ...edits, walls } }; }
  const validation = validateWallEdit(context, operation.entityId, { ...(edits.walls[operation.entityId] ?? {}), ...defined(operation.patch) });
  if (!validation.ok) return { ok: false, reason: validation.reason };
  return { ok: true, edits: { ...edits, walls: { ...edits.walls, [operation.entityId]: validation.override } } };
}

const isFiniteNumber = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);

const isFiniteCoordinate = (value: unknown): value is { x: number; y: number; z: number } => { if (!value || typeof value !== "object") return false; const c = value as Record<string, unknown>; return isFiniteNumber(c.x) && isFiniteNumber(c.y) && isFiniteNumber(c.z); };

/** Valide une vue caméra enregistrée (voir "camera-save" ci-dessus et isSceneEdits.cameraViews) :
 *  position/target doivent être des coordonnées finies, fov et exposure (si fournie) strictement
 *  positifs — jamais de NaN/Infinity qui ferait planter la caméra Three.js au rendu. */
export function isCameraPreset(value: unknown): value is CameraPreset {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Record<string, unknown>;
  if (typeof candidate.id !== "string" || candidate.id.length === 0) return false;
  if (typeof candidate.name !== "string" || candidate.name.length === 0) return false;
  if (!isFiniteCoordinate(candidate.position) || !isFiniteCoordinate(candidate.target)) return false;
  if (!isFiniteNumber(candidate.fov) || candidate.fov <= 0) return false;
  if (candidate.exposure !== undefined && (!isFiniteNumber(candidate.exposure) || candidate.exposure <= 0)) return false;
  return true;
}

/** Un soubassement enregistré : face connue, matériau nommé, hauteur réaliste (5 cm à 3 m). */
function validWallPlinth(value: unknown): boolean {
  const plinth = value as Record<string, unknown> | null;
  return Boolean(plinth) && typeof plinth === "object" && ["front", "back", "both"].includes(String(plinth!.face)) && typeof plinth!.materialId === "string" && plinth!.materialId.length > 0
    && typeof plinth!.height === "number" && Number.isFinite(plinth!.height) && plinth!.height >= .05 && plinth!.height <= 3
    && (plinth!.override === undefined || (Boolean(plinth!.override) && typeof plinth!.override === "object" && !Array.isArray(plinth!.override)));
}

export function isSceneEdits(value: unknown): value is SceneEdits {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Record<string, unknown>;
  if (candidate.cadRoofDimensions !== undefined && (!candidate.cadRoofDimensions || typeof candidate.cadRoofDimensions !== "object" || Array.isArray(candidate.cadRoofDimensions) || !Object.values(candidate.cadRoofDimensions).every(validRoofDimensions))) return false;
  if (candidate.roomDefinitions !== undefined && (!candidate.roomDefinitions || typeof candidate.roomDefinitions !== "object" || Array.isArray(candidate.roomDefinitions) || !Object.values(candidate.roomDefinitions).every(isRoomDefinition))) return false;
  if(candidate.furnitureGroups!==undefined&&(!Array.isArray(candidate.furnitureGroups)||!candidate.furnitureGroups.every(validFurnitureGroup)||new Set(candidate.furnitureGroups.map(g=>g.id)).size!==candidate.furnitureGroups.length)) return false;
  if (candidate.furnishingZones !== undefined && (!Array.isArray(candidate.furnishingZones) || !candidate.furnishingZones.every(validFurnishingZone) || new Set(candidate.furnishingZones.map(z=>z.id)).size !== candidate.furnishingZones.length)) return false;
  if (candidate.drawingCalibration!==undefined&&!validDrawingCalibration(candidate.drawingCalibration))return false;
  if (candidate.version !== SCENE_EDITS_VERSION) return false;
  if (candidate.buildingReview !== undefined && (!candidate.buildingReview || typeof candidate.buildingReview !== "object" || Array.isArray(candidate.buildingReview) || !Object.values(candidate.buildingReview).every(isBuildingReviewDecision))) return false;
  if (!candidate.furniture || typeof candidate.furniture !== "object") return false;
  if (!candidate.walls || typeof candidate.walls !== "object") return false;
  if (!candidate.openings || typeof candidate.openings !== "object") return false;
  const validFurniture = Object.values(candidate.furniture as Record<string, unknown>).every((override) => {
    if (!override || typeof override !== "object") return false;
    const item = override as FurnitureTransformOverride;
    if (item.position !== undefined && (!isFiniteNumber(item.position.x) || !isFiniteNumber(item.position.y))) return false;
    if (item.elevationZ !== undefined && !isFiniteNumber(item.elevationZ)) return false;
    if (item.rotationZ !== undefined && !isFiniteNumber(item.rotationZ)) return false;
    if (item.scale !== undefined && ![item.scale.x, item.scale.y, item.scale.z].every((value) => isFiniteNumber(value) && value > 0)) return false;
    return true;
  });
  if (!validFurniture) return false;
  const validOpenings = Object.values(candidate.openings as Record<string, unknown>).every((override) => {
    if (!override || typeof override !== "object") return false;
    const item = override as OpeningTransformOverride;
    if (item.hostWallId !== undefined && (typeof item.hostWallId !== "string" || !item.hostWallId)) return false;
    if (item.type !== undefined && !["door", "window", "opening"].includes(item.type)) return false;
    if (item.positionOnWall !== undefined && (!isFiniteNumber(item.positionOnWall) || item.positionOnWall < 0 || item.positionOnWall > 1)) return false;
    if (item.width !== undefined && (!isFiniteNumber(item.width) || item.width <= 0)) return false;
    if (item.height !== undefined && (!isFiniteNumber(item.height) || item.height <= 0)) return false;
    if (item.elevationZ !== undefined && !isFiniteNumber(item.elevationZ)) return false;
    return true;
  });
  if (!validOpenings) return false;
  const validWalls = Object.values(candidate.walls as Record<string, unknown>).every((override) => {
    if (!override || typeof override !== "object") return false;
    const item = override as WallTransformOverride;
    if (item.baseElevationZ !== undefined && !isFiniteNumber(item.baseElevationZ)) return false;
    if (item.thickness !== undefined && (!isFiniteNumber(item.thickness) || item.thickness <= 0)) return false;
    if (item.height !== undefined && (!isFiniteNumber(item.height) || item.height <= 0)) return false;
    return true;
  });
  if (!validWalls) return false;
  const validWallEndpoints = Object.values(candidate.walls as Record<string, unknown>).every((override) => {
    const item = override as WallTransformOverride;
    for (const key of ["start", "end"] as const) { const point = item[key]; if (point !== undefined && (!isFiniteNumber(point.x) || !isFiniteNumber(point.y))) return false; }
    return true;
  });
  if (!validWallEndpoints) return false;
  // Visite 360° (v9) : chaque point relu du disque repasse par sa validation métier. Un document
  // trafiqué ne doit jamais pouvoir injecter une hauteur de caméra ou une position non finie, qui
  // placerait la caméra hors du monde au premier rendu de la visite.
  if (!Array.isArray(candidate.tour)) return false;
  if ((candidate.tour as unknown[]).some((point) => describeTourPointProblem(point as TourPoint) !== null)) return false;
  // Structure ajoutée/supprimée (v6) : un mur ou une ouverture rechargés depuis le disque sont
  // revalidés champ par champ, exactement comme addedFurniture — un document trafiqué ne doit jamais
  // pouvoir injecter une géométrie non finie qui planterait la scène au premier rendu.
  if (!Array.isArray(candidate.addedWalls)) return false;
  const validAddedWalls = (candidate.addedWalls as unknown[]).every((item) => {
    if (!item || typeof item !== "object") return false;
    const wall = item as Record<string, unknown>;
    if (typeof wall.id !== "string" || wall.id.length === 0) return false;
    const start = wall.start as { x?: unknown; y?: unknown } | undefined;
    const end = wall.end as { x?: unknown; y?: unknown } | undefined;
    if (!start || !end || !isFiniteNumber(start.x) || !isFiniteNumber(start.y) || !isFiniteNumber(end.x) || !isFiniteNumber(end.y)) return false;
    if (!isFiniteNumber(wall.height) || wall.height <= 0) return false;
    if (!isFiniteNumber(wall.baseElevationZ)) return false;
    if (wall.thickness !== undefined && (!isFiniteNumber(wall.thickness) || wall.thickness <= 0)) return false;
    return true;
  });
  if (!validAddedWalls) return false;
  if (!Array.isArray(candidate.deletedWalls) || !(candidate.deletedWalls as unknown[]).every((item) => typeof item === "string")) return false;
  if (!Array.isArray(candidate.addedOpenings)) return false;
  const validAddedOpenings = (candidate.addedOpenings as unknown[]).every((item) => {
    if (!item || typeof item !== "object") return false;
    const opening = item as Record<string, unknown>;
    if (typeof opening.id !== "string" || opening.id.length === 0) return false;
    if (opening.type !== "door" && opening.type !== "window") return false;
    if (typeof opening.hostWallId !== "string" || opening.hostWallId.length === 0) return false;
    if (!isFiniteNumber(opening.positionOnWall) || opening.positionOnWall < 0 || opening.positionOnWall > 1) return false;
    if (!isFiniteNumber(opening.width) || opening.width <= 0) return false;
    if (!isFiniteNumber(opening.height) || opening.height <= 0) return false;
    if (!isFiniteNumber(opening.elevationZ)) return false;
    return true;
  });
  if (!validAddedOpenings) return false;
  if (!Array.isArray(candidate.deletedOpenings) || !(candidate.deletedOpenings as unknown[]).every((item) => typeof item === "string")) return false;
  // Niveaux (v8) : mêmes règles qu'à l'édition — un document rechargé ne doit jamais pouvoir
  // injecter une hauteur nulle ou une élévation non finie qui rendrait la scène incalculable.
  if (!candidate.levels || typeof candidate.levels !== "object" || Array.isArray(candidate.levels)) return false;
  const validLevelOverrides = Object.values(candidate.levels as Record<string, unknown>).every((override) => {
    if (!override || typeof override !== "object") return false;
    return describeLevelOverrideProblem(override as LevelOverride) === null;
  });
  if (!validLevelOverrides) return false;
  if (!Array.isArray(candidate.addedLevels) || !(candidate.addedLevels as unknown[]).every((item) => item !== null && typeof item === "object" && describeLevelProblem(item as Level) === null)) return false;
  if (!Array.isArray(candidate.deletedLevels) || !(candidate.deletedLevels as unknown[]).every((item) => typeof item === "string")) return false;
  // `roof` doit être présent et explicitement `null` quand il n'y a pas de toit : un champ absent
  // signale un document non migré, jamais « pas de toit ».
  if (candidate.roof !== null) {
    if (!candidate.roof || typeof candidate.roof !== "object") return false;
    if (describeRoofProblem(candidate.roof as RoofDefinition) !== null) return false;
  }
  if (!Array.isArray(candidate.exterior)) return false;
  if (!(candidate.exterior as unknown[]).every((item) => item !== null && typeof item === "object" && describeExteriorProblem(item as ExteriorObject) === null)) return false;
  if (!Array.isArray(candidate.addedFurniture)) return false;
  const validAdded = (candidate.addedFurniture as unknown[]).every((item) => {
    if (!item || typeof item !== "object") return false;
    const placement = item as Record<string, unknown>;
    if (typeof placement.entityId !== "string" || placement.entityId.length === 0) return false;
    if (placement.roomId !== undefined && (typeof placement.roomId !== "string" || !placement.roomId)) return false;
    if (placement.entityType !== "furniture") return false;
    if (typeof placement.assetId !== "string" || placement.assetId.length === 0) return false;
    return isFurnitureTransformValid(placement.transform as FurnitureTransform);
  });
  if (!validAdded) return false;
  if (!Array.isArray(candidate.deletedFurniture) || !(candidate.deletedFurniture as unknown[]).every((item) => typeof item === "string")) return false;
  if (!candidate.wallMaterials || typeof candidate.wallMaterials !== "object" || Array.isArray(candidate.wallMaterials)) return false;
  if (candidate.wallPlinths !== undefined && (!candidate.wallPlinths || typeof candidate.wallPlinths !== "object" || Array.isArray(candidate.wallPlinths) || !Object.values(candidate.wallPlinths).every(validWallPlinth))) return false;
  if (!Object.values(candidate.wallMaterials as Record<string, unknown>).every((materialId) => typeof materialId === "string" && materialId.length > 0)) return false;
  if (!candidate.roomMaterials || typeof candidate.roomMaterials !== "object" || Array.isArray(candidate.roomMaterials)) return false;
  if (!Object.values(candidate.roomMaterials as Record<string, unknown>).every((materialId) => typeof materialId === "string" && materialId.length > 0)) return false;
  if (candidate.furnitureFinishes !== undefined && !isFurnitureFinishMap(candidate.furnitureFinishes)) return false;
  if (!candidate.furnitureVariants || typeof candidate.furnitureVariants !== "object" || Array.isArray(candidate.furnitureVariants)) return false;
  if (!Object.values(candidate.furnitureVariants as Record<string, unknown>).every((variantId) => typeof variantId === "string" && variantId.length > 0)) return false;
  if (!candidate.furnitureAssets || typeof candidate.furnitureAssets !== "object" || Array.isArray(candidate.furnitureAssets)) return false;
  if (!Object.values(candidate.furnitureAssets as Record<string, unknown>).every((assetId) => typeof assetId === "string" && assetId.length > 0)) return false;
  if (candidate.environmentId !== null && typeof candidate.environmentId !== "string") return false;
  if (candidate.lightingId !== null && typeof candidate.lightingId !== "string") return false;
  if (candidate.seasonId !== null && typeof candidate.seasonId !== "string") return false;
  if (!Array.isArray(candidate.cameraViews) || !(candidate.cameraViews as unknown[]).every((item) => isCameraPreset(item))) return false;
  if (candidate.activeCameraViewId !== null && typeof candidate.activeCameraViewId !== "string") return false;
  // `workshop` est facultatif : absent pour tout projet enregistré avant l'atelier intégré. Présent,
  // il doit être complet — une référence bancale rouvrirait le projet sur une pièce inexistante.
  if (candidate.workshop !== undefined && candidate.workshop !== null) {
    const workshop = candidate.workshop as Record<string, unknown>;
    if (typeof workshop !== "object" || Array.isArray(workshop)) return false;
    if (typeof workshop.roomId !== "string" || workshop.roomId.length === 0) return false;
    if (workshop.levelId !== undefined && (typeof workshop.levelId !== "string" || workshop.levelId.length === 0)) return false;
    const anchor = workshop.anchor as Record<string, unknown> | undefined;
    if (!anchor || typeof anchor !== "object" || typeof anchor.x !== "number" || typeof anchor.y !== "number" || !Number.isFinite(anchor.x) || !Number.isFinite(anchor.y)) return false;
  }
  return true;
}

export function serializeSceneEdits(edits: SceneEdits): string { return JSON.stringify(edits); }
export function parseSceneEdits(json: string): SceneEdits | null { try { const value: unknown = JSON.parse(json); return isSceneEdits(value) ? value : null; } catch { return null; } }
