import { resolveOpening as reconcileOpening } from "../architecture/opening-reconciliation.ts";
import type { Opening, ProjectPlan, Wall, SiteBoundaryWall } from "../../types";
import type { ExteriorObject, FurnitureAssetRef, FurniturePlacement, RoofDefinition } from "./types";
import type { ResolvedEntity, SceneSelection, SelectableEntityType } from "./types";
import { findExteriorKind } from "./exterior-catalog.ts";
import { planOpenings } from "./scene-model.ts";
import { findAssetVariant, resolveFurnitureAsset } from "./furniture.ts";
import { segmentLength, segmentMidpoint, segmentOrientation } from "./geometry.ts";
import { SURFACE_KIND_LABEL as SURFACE_LABELS } from "./scene-surfaces.ts";

const SELECTABLE: SelectableEntityType[] = ["wall", "door", "window", "opening", "room", "furniture", "roof", "exterior", "boundary", "boundary-opening", "stair", "surface"];

export interface SelectionContext { surfaces?: import("./scene-surfaces").SceneSurfaceRef[]; surfaceMaterials?: Record<string, string>; furniture?: FurniturePlacement[]; catalog?: FurnitureAssetRef[]; openings?: Opening[]; walls?: Wall[]; wallMaterials?: Record<string, string>; roomMaterials?: Record<string, string>; furnitureVariants?: Record<string, string>; roof?: RoofDefinition | null; exterior?: ExteriorObject[]; /** Le mur de clôture du plan de masse (ticket « MUR DE CLÔTURE »). */ boundary?: SiteBoundaryWall | null; }
const DERIVED_FROM_WALL = ["wall-segment", "wall-sill", "wall-lintel"];

export function isSelectableEntityType(value: unknown): value is SelectableEntityType { return typeof value === "string" && (SELECTABLE as string[]).includes(value); }

export function selectionFromUserData(userData: Record<string, unknown> | undefined | null): SceneSelection | null {
  if (!userData) return null;
  const entityType = userData.entityType;
  const levelId = typeof userData.levelId === "string" ? userData.levelId : undefined;
  if (typeof entityType === "string" && DERIVED_FROM_WALL.includes(entityType)) return typeof userData.sourceWallId === "string" ? { entityId: userData.sourceWallId, entityType: "wall", levelId } : null;
  if (!isSelectableEntityType(entityType) || typeof userData.entityId !== "string") return null;
  return { entityId: userData.entityId, entityType, levelId };
}

export function sameSelection(first: SceneSelection | null, second: SceneSelection | null): boolean { if (!first || !second) return first === second; return first.entityId === second.entityId && first.entityType === second.entityType && first.levelId === second.levelId && first.wallFace === second.wallFace; }

const matchesLevel = (entityLevelId: string | undefined, selectionLevelId: string | undefined) => selectionLevelId === undefined || entityLevelId === undefined || entityLevelId === selectionLevelId;

// angle (étape "FINITION DU WORKFLOW CORE", point 5) : jamais éditable (start/end ne le sont pas,
// voir WallEditor) — une valeur purement dérivée, affichée pour que l'orientation du mur soit
// clairement visible dans l'inspecteur sans avoir à déduire un angle depuis deux coordonnées brutes.
function resolveWall(plan: ProjectPlan, wall: Wall, materialId: string | undefined): ResolvedEntity { return { entityId: wall.id, entityType: "wall", architecturalRole: wall.architecturalRole, unit: plan.unit, levelId: wall.levelId, levelName: plan.levels.find((level) => level.id === wall.levelId)?.name, start: wall.start, end: wall.end, position: segmentMidpoint(wall.start, wall.end), length: segmentLength(wall.start, wall.end, plan.unit), angle: segmentOrientation(wall.start, wall.end), height: wall.height, heightStatus: wall.heightStatus, baseElevationZ: wall.baseElevationZ, thickness: wall.thickness ?? wall.estimatedThickness, thicknessStatus: wall.thicknessStatus, materialId, confidence: wall.confidence, provenance: wall.provenance }; }

function resolveOpening(plan: ProjectPlan, opening: Opening): ResolvedEntity { const resolved = reconcileOpening(opening, plan); const scale = plan.unit === "m" ? 1 : plan.unit === "cm" ? .01 : .001; if (resolved?.status === "canonicalized") opening = {...opening, position: resolved.centre, width: resolved.width / scale, height: resolved.height / scale, elevationZ: resolved.sill / scale, confidence: resolved.confidence, ...(opening.joinery ? {joinery:{...opening.joinery,lintel:resolved.lintel,warnings:[...(opening.joinery.warnings ?? []),...resolved.evidenceConflict.map(c => `${c.property}: ${c.valueA} / ${c.valueB} m — ${c.reason}`)]}} : {})}; return { entityId: opening.id, entityType: opening.type, unit: plan.unit, levelId: opening.levelId, levelName: plan.levels.find((level) => level.id === opening.levelId)?.name, position: opening.position, positionStatus: opening.positionStatus, width: opening.width ?? opening.estimatedWidth, height: opening.height, elevationZ: opening.elevationZ, hostWallId: opening.hostWallId, positionOnWall: opening.positionOnWall, roomId: opening.roomId, confidence: opening.confidence, provenance: opening.provenance, ...(opening.joinery ? { joinery: opening.joinery } : {}) }; }

// effectiveVariantId : l'override utilisateur (SceneEdits.furnitureVariants, voir Real3DScene.tsx)
// prime sur la variante d'origine du placement — exactement le même principe de priorité que
// wallMaterials pour resolveWall ci-dessus, jamais un second état métier.
function resolveFurniture(plan: ProjectPlan, placement: FurniturePlacement, catalog: FurnitureAssetRef[], effectiveVariantId: string | undefined): ResolvedEntity { const resolved = resolveFurnitureAsset(catalog, placement); const asset = resolved.asset; return { entityId: placement.entityId, entityType: "furniture", unit: plan.unit, name: asset?.name, levelId: placement.levelId, levelName: plan.levels.find((level) => level.id === placement.levelId)?.name, position: placement.transform.position, elevationZ: placement.transform.elevationZ, rotationZ: placement.transform.rotationZ, scale: placement.transform.scale, assetId: placement.assetId, assetName: asset?.name, assetKind: asset?.kind, assetFormat: asset && asset.kind === "gltf" ? asset.format : undefined, variantName: asset ? findAssetVariant(asset, effectiveVariantId)?.name : undefined, availableVariants: asset?.variants, modelRef: asset?.modelRef, assetStatus: asset ? "résolu" : "introuvable", nominalDimensions: asset?.nominalDimensions, variant: effectiveVariantId, materialRef: placement.materialRef, confidence: placement.confidence, provenance: placement.provenance }; }

export function resolveSelection(plan: ProjectPlan, selection: SceneSelection | null, context: SelectionContext = {}): ResolvedEntity | null {
  if (!selection) return null;
  if (selection.entityType === "furniture") { const placement = (context.furniture ?? []).find((candidate) => candidate.entityId === selection.entityId && matchesLevel(candidate.levelId, selection.levelId)); return placement ? resolveFurniture(plan, placement, context.catalog ?? [], context.furnitureVariants?.[placement.entityId] ?? placement.variant) : null; }
  if (selection.entityType === "wall") { const wall = (context.walls ?? plan.walls).find((candidate) => candidate.id === selection.entityId && matchesLevel(candidate.levelId, selection.levelId)); return wall ? resolveWall(plan, wall, context.wallMaterials?.[wall.id]) : null; }
  // Toit et objets extérieurs (étape "AUTHORING 3D") ne viennent PAS du ProjectPlan : ils n'existent
  // que dans SceneEdits, et sont donc résolus depuis le contexte. L'entité résolue porte la
  // définition complète (`roof`/`exterior`) plutôt que d'éclater chaque champ en propriété plate :
  // l'inspecteur a besoin de la forme, de l'axe de faîtage ou de la nature, qui n'ont aucun
  // équivalent sur un mur ou un meuble.
  if (selection.entityType === "roof") {
    const roof = context.roof;
    if (!roof) return null;
    return { entityId: "roof", entityType: "roof", unit: plan.unit, name: roof.kind === "flat" ? "Toit plat" : "Toit 2 pans", levelId: roof.levelId, levelName: plan.levels.find((level) => level.id === roof.levelId)?.name, roof, height: roof.ridgeHeight, baseElevationZ: roof.baseElevationZ, thickness: roof.thickness, materialId: roof.materialId ?? undefined };
  }
  if (selection.entityType === "exterior") {
    const object = (context.exterior ?? []).find((candidate) => candidate.entityId === selection.entityId);
    if (!object) return null;
    return { entityId: object.entityId, entityType: "exterior", unit: plan.unit, name: findExteriorKind(object.kind)?.label ?? object.name, exterior: object, position: object.position, elevationZ: object.elevationZ, rotationZ: object.rotationZ, width: object.dimensions.width, depth: object.dimensions.depth, height: object.dimensions.height, materialId: object.materialId ?? undefined, assetId: object.assetId };
  }
  // Clôture : elle n'est pas dans `plan.walls` — c'est un ouvrage du SITE, résolu depuis le plan
  // de masse. Le sélectionner ne doit jamais la faire passer pour un mur du bâtiment.
  // UNE SURFACE DE LA SCÈNE (terrain, jardin, terrasse, bassin, dalle, toit) : résolue depuis la liste
  // des surfaces réellement dessinées, jamais depuis le seul identifiant.
  if (selection.entityType === "surface") {
    const surface = (context.surfaces ?? []).find((candidate) => candidate.id === selection.entityId);
    const kind = surface?.kind ?? selection.surfaceKind ?? "other";
    const levelId = surface?.levelId ?? selection.levelId;
    return { entityId: selection.entityId, entityType: "surface", unit: plan.unit, name: surface?.label ?? SURFACE_LABELS[kind], surface: surface ?? { id: selection.entityId, kind, label: SURFACE_LABELS[kind] }, levelId, levelName: plan.levels.find((level) => level.id === levelId)?.name, estimatedArea: surface?.areaM2, elevationZ: surface?.elevationZ, materialId: context.surfaceMaterials?.[selection.entityId] ?? surface?.defaultMaterialId };
  }
  if (selection.entityType === "boundary") {
    const boundary = context.boundary;
    return boundary ? { entityId: "site-boundary", entityType: "boundary", unit: plan.unit, name: "Mur de clôture", boundary, thickness: boundary.thickness, height: boundary.height ?? undefined, elevationZ: boundary.elevationZ, length: boundary.totalLength, confidence: boundary.confidence } : null;
  }
  if (selection.entityType === "boundary-opening") {
    const boundary = context.boundary;
    const opening = boundary?.openings.find((candidate) => candidate.id === selection.entityId);
    return boundary && opening ? { entityId: opening.id, entityType: "boundary-opening", unit: plan.unit, name: "Ouverture de clôture", boundary, boundaryOpening: opening, width: opening.width, position: opening.center, start: opening.start, end: opening.end, elevationZ: boundary.elevationZ, confidence: opening.confidence } : null;
  }
  // L'ESCALIER se résout depuis le PLAN, comme un mur : c'est un ouvrage lu dans le dossier, pas un
  // objet ajouté dans la scène. L'entité résolue porte la définition complète — cotes, provenance
  // de chaque cote, avertissements — parce qu'un escalier n'a aucun équivalent plat parmi les
  // champs d'un mur ou d'un meuble, et que ce sont justement ces champs-là qu'il faut pouvoir lire.
  if (selection.entityType === "stair") {
    const stair = plan.stairs.find((candidate) => candidate.id === selection.entityId && matchesLevel(candidate.levelId, selection.levelId));
    return stair ? {
      entityId: stair.id, entityType: "stair", unit: plan.unit, name: stair.name ?? "Escalier", stair,
      levelId: stair.levelId, levelName: plan.levels.find((level) => level.id === stair.levelId)?.name,
      position: stair.position, dimensions: stair.dimensions, width: stair.width, height: stair.totalRise,
      confidence: stair.confidence, provenance: stair.provenance,
    } : null;
  }
  if (selection.entityType === "room") { const room = plan.rooms.find((candidate) => candidate.id === selection.entityId && matchesLevel(candidate.levelId, selection.levelId)); return room ? { entityId: room.id, entityType: "room", roomType: room.type, semanticSource: room.semanticSource, unit: plan.unit, name: room.name, levelId: room.levelId, levelName: plan.levels.find((level) => level.id === room.levelId)?.name, position: room.position, dimensions: room.dimensions, estimatedArea: room.estimatedArea, materialId: context.roomMaterials?.[room.id], confidence: room.confidence, provenance: room.provenance } : null; }
  const opening = (context.openings ?? planOpenings(plan)).find((candidate) => candidate.id === selection.entityId && candidate.type === selection.entityType && matchesLevel(candidate.levelId, selection.levelId));
  return opening ? resolveOpening(plan, opening) : null;
}

export function selectionWallId(plan: ProjectPlan, selection: SceneSelection | null, openings?: Opening[]): string | null { if (!selection) return null; if (selection.entityType === "wall") return selection.entityId; if (selection.entityType === "room" || selection.entityType === "furniture" || selection.entityType === "roof" || selection.entityType === "exterior" || selection.entityType === "boundary" || selection.entityType === "boundary-opening" || selection.entityType === "stair") return null; return (openings ?? planOpenings(plan)).find((candidate) => candidate.id === selection.entityId)?.hostWallId ?? null; }
