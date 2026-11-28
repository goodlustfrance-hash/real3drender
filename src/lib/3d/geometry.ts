import { openingEvidenceBlock } from "../building/opening-evidence.ts";
import { openingsOnWall } from "./opening-hosts.ts";
import type { Coordinate, Level, Opening, PlanUnit, Wall } from "../../types";
import type { OpeningGeometry, OpeningWallFiller, SceneFraming, SegmentedPlanResult, SegmentedWallResult, WallExtrusionDimensions, WallGeometryInput, WallSegmentGeometry } from "./types";
import { toMeters } from "./coordinates.ts";

const validNumber = (value: number, label: string) => { if (!Number.isFinite(value)) throw new RangeError(`${label} doit être fini.`); return value; };
const validPoint = (point: Coordinate, label: string) => { validNumber(point.x, `${label}.x`); validNumber(point.y, `${label}.y`); };

export function segmentLength(start: Coordinate, end: Coordinate, unit: PlanUnit = "m"): number { validPoint(start, "start"); validPoint(end, "end"); return Math.hypot(toMeters(end.x - start.x, unit), toMeters(end.y - start.y, unit)); }
export function segmentOrientation(start: Coordinate, end: Coordinate): number { validPoint(start, "start"); validPoint(end, "end"); if (start.x === end.x && start.y === end.y) throw new RangeError("Un segment doit avoir une longueur non nulle."); return Math.atan2(end.y - start.y, end.x - start.x); }
export function segmentMidpoint(start: Coordinate, end: Coordinate): Coordinate { validPoint(start, "start"); validPoint(end, "end"); return { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2, space: "plan" }; }
export function pointOnSegment(start: Coordinate, end: Coordinate, relativePosition: number): Coordinate { validPoint(start, "start"); validPoint(end, "end"); if (!Number.isFinite(relativePosition) || relativePosition < 0 || relativePosition > 1) throw new RangeError("La position relative doit être comprise entre 0 et 1."); return { x: start.x + (end.x - start.x) * relativePosition, y: start.y + (end.y - start.y) * relativePosition, space: "plan" }; }
// Un mur "épaisseur inconnue" doit rester extrudé et sélectionnable — jamais absent de la scène
// (bug réel confirmé : la scène entière restait vide/illisible dès qu'une seule valeur manquait,
// et le mur devenait aussi non-sélectionnable donc son édition, pourtant déjà construite dans
// EntityPropertiesPanel, restait inatteignable). thickness (confirmée) prime sur estimatedThickness
// (aperçu, voir geometry-to-plan.ts) qui prime sur un dernier repli codé en dur — jamais une valeur
// preview présentée comme une mesure réelle : thicknessStatus reste "unknown" dans le ProjectPlan,
// c'est UNIQUEMENT le rendu 3D qui n'attend plus une confirmation pour exister (voir
// EntityPropertiesPanel.tsx, qui affiche déjà "(estimée)" dès que thicknessStatus === "unknown").
const FALLBACK_WALL_THICKNESS_METERS = 0.15;
export function wallExtrusionDimensions(wall: WallGeometryInput, unit: PlanUnit = "m"): WallExtrusionDimensions { const length = segmentLength(wall.start, wall.end, unit); if (!Number.isFinite(wall.height) || wall.height <= 0) throw new RangeError("La hauteur du mur doit être strictement positive."); const declaredThickness = wall.thickness ?? wall.estimatedThickness; if (declaredThickness !== undefined && (!Number.isFinite(declaredThickness) || declaredThickness <= 0)) throw new RangeError("L'épaisseur du mur doit être strictement positive."); const thickness = declaredThickness !== undefined ? toMeters(declaredThickness, unit) : FALLBACK_WALL_THICKNESS_METERS; return { length, thickness, height: toMeters(wall.height, unit) }; }

const openingInterval = (position: number, width: number, wallLengthInUnit: number): [number, number] => { const ratio = width / wallLengthInUnit; if (position === 0) return [0, ratio]; if (position === 1) return [1 - ratio, 1]; return [position - ratio / 2, position + ratio / 2]; };

// CAD transforms from large world coordinates can leave sub-micrometre roundoff.
// Tolerate at most 0.1 micrometre at touching cuts; measured overlaps remain rejected.
export function segmentWallWithOpenings(wall: Wall, openings: Opening[], unit: PlanUnit = "m"): SegmentedWallResult { const wallLength = segmentLength(wall.start, wall.end, unit); const wallLengthInUnit = wallLength / (unit === "m" ? 1 : unit === "cm" ? .01 : .001); if (!Number.isFinite(wall.height) || wall.height <= 0) throw new RangeError("La hauteur du mur doit être strictement positive."); const cadIds = new Set(openings.filter(o => o.provenance?.provider === "cad-walls" || o.provenance?.analysisVersion === "dimensioned-joinery-v1").map(o => o.id)); const tolerance = 1e-7 / wallLength; const candidates: Array<OpeningGeometry & { interval: [number, number] }> = []; const rejectedOpenings = openingsOnWall(openings, wall.id).filter((opening) => !opening.levelId || opening.levelId === wall.levelId).map((opening) => { const evidenceBlock = openingEvidenceBlock(opening); if (evidenceBlock) return { id: opening.id, reason: evidenceBlock }; const width = opening.width; const height = opening.height; const elevationZ = opening.elevationZ ?? 0; if (width === undefined || !Number.isFinite(width) || width <= 0) return { id: opening.id, reason: "largeur manquante ou invalide" }; if (height === undefined || !Number.isFinite(height) || height <= 0) return { id: opening.id, reason: "hauteur manquante ou invalide" }; if (!Number.isFinite(elevationZ) || elevationZ < 0 || elevationZ + height > wall.height) return { id: opening.id, reason: "hauteur ou elevationZ hors limites du mur" }; if (opening.positionOnWall === undefined || !Number.isFinite(opening.positionOnWall) || opening.positionOnWall < 0 || opening.positionOnWall > 1) return { id: opening.id, reason: "positionOnWall hors limites" }; const interval = openingInterval(opening.positionOnWall, width, wallLengthInUnit); if (cadIds.has(opening.id)) { if (interval[0] < 0 && interval[0] >= -tolerance) interval[0] = 0; if (interval[1] > 1 && interval[1] <= 1 + tolerance) interval[1] = 1; } if (interval[0] < 0 || interval[1] > 1 || interval[1] <= interval[0]) return { id: opening.id, reason: "ouverture trop large pour le mur" }; const position = pointOnSegment(wall.start, wall.end, (interval[0] + interval[1]) / 2); candidates.push({ id: opening.id, type: opening.type, sourceWallId: wall.id, position, positionOnWall: opening.positionOnWall, width: toMeters(width, unit), height: toMeters(height, unit), elevationZ: toMeters(elevationZ, unit), interval }); return null; }).filter((item): item is { id: string; reason: string } => item !== null); candidates.sort((first, second) => first.interval[0] - second.interval[0]); for (let index = 1; index < candidates.length; index += 1) if (candidates[index].interval[0] < candidates[index - 1].interval[1] - (cadIds.has(candidates[index].id) && cadIds.has(candidates[index - 1].id) ? tolerance : 0)) rejectedOpenings.push({ id: candidates[index].id, reason: "ouverture chevauchante" }); const accepted = candidates.filter((candidate) => !rejectedOpenings.some((rejected) => rejected.id === candidate.id)); const boundaries = [0, ...accepted.flatMap((opening) => opening.interval), 1].sort((first, second) => first - second); const segments: WallSegmentGeometry[] = []; for (let index = 0; index < boundaries.length - 1; index += 1) { const startRatio = boundaries[index]; const endRatio = boundaries[index + 1]; const openingIntervalExists = accepted.some((opening) => Math.abs(startRatio - opening.interval[0]) < 1e-8 && Math.abs(endRatio - opening.interval[1]) < 1e-8); if (endRatio - startRatio > 1e-8 && !openingIntervalExists) { const start = pointOnSegment(wall.start, wall.end, startRatio); const end = pointOnSegment(wall.start, wall.end, endRatio); segments.push({ id: `${wall.id}:segment:${segments.length}`, sourceWallId: wall.id, start, end, length: segmentLength(start, end, unit) }); } } return { segments: subtractSourceWallVoids(wall, segments, unit), validOpenings: accepted.map((opening) => { const { interval, ...publicOpening } = opening; void interval; return publicOpening; }), rejectedOpenings }; }
export function segmentWallsWithOpenings(walls: Wall[], openings: Opening[], unit: PlanUnit = "m"): SegmentedPlanResult { const wallMap = new Map(walls.map((wall) => [wall.id, segmentWallWithOpenings(wall, openings, unit)])); const rejectedOpenings = openings.filter((opening) => opening.hostWallId === undefined || !walls.some((wall) => wall.id === opening.hostWallId && (!opening.levelId || opening.levelId === wall.levelId))).map((opening) => ({ id: opening.id, reason: opening.hostWallId ? "mur hôte inexistant ou niveau incompatible" : "hostWallId manquant" })); return { walls: wallMap, rejectedOpenings: [...rejectedOpenings, ...Array.from(wallMap.values()).flatMap((result) => result.rejectedOpenings)] }; }
const EPSILON = 1e-6;

export function openingWallFillers(opening: OpeningGeometry, wallHeight: number): OpeningWallFiller[] { if (!Number.isFinite(wallHeight) || wallHeight <= 0) throw new RangeError("La hauteur du mur doit être strictement positive."); const lintelHeight = wallHeight - opening.elevationZ - opening.height; const fillers: OpeningWallFiller[] = []; if (opening.elevationZ > EPSILON) fillers.push({ id: `${opening.id}:sill`, kind: "sill", sourceOpeningId: opening.id, position: opening.position, width: opening.width, height: opening.elevationZ, elevationZ: 0 }); if (lintelHeight > EPSILON) fillers.push({ id: `${opening.id}:lintel`, kind: "lintel", sourceOpeningId: opening.id, position: opening.position, width: opening.width, height: lintelHeight, elevationZ: opening.elevationZ + opening.height }); return fillers; }

/** Étendue supplémentaire à cadrer, en MÈTRES (repère monde) : toiture et objets extérieurs
 *  (étape "AUTHORING 3D") n'existent que dans SceneEdits, jamais dans `walls` — sans cela, poser un
 *  arbre ou une piscine à côté du bâtiment les laisserait hors champ, et « Recentrer » ne les
 *  ramènerait jamais. */
export interface FramingExtent { minX: number; maxX: number; minZ: number; maxZ: number; top: number;
  /** Les points réels de cette étendue, au sol : le cadrage serre ce qui EXISTE, pas les coins
   *  vides du rectangle qui l'entoure (un bâtiment en L et sa piscine laissent deux coins vides). */
  points?: Array<{ x: number; z: number }> }

/** Marge laissée autour du projet quand la caméra est ajustée à ce qu'il contient. */
const BOX_FIT_MARGIN = 1.12;

/** DISTANCE À LAQUELLE DES POINTS TIENNENT DANS LE CHAMP, vus selon `towardCamera` (unitaire, de
 *  la cible vers la caméra). Une sphère englobante suppose le pire dans toutes les directions : un
 *  projet large et bas — une villa de plain-pied sur son terrain — n'occupait qu'un tiers de
 *  l'écran. Chaque point est tenu dans le cône réel de la caméra, format de la vue compris. */
export function pointsFitDistance(points: Array<{ x: number; y: number; z: number }>, target: { x: number; y: number; z: number }, towardCamera: [number, number, number], fieldOfViewDegrees: number, aspect: number): number {
  const [dx, dy, dz] = towardCamera;
  // Repère de la caméra : `right` horizontal, `up` perpendiculaire à l'axe de visée.
  const horizontal = Math.hypot(dx, dz);
  const right = horizontal > 1e-9 ? { x: dz / horizontal, y: 0, z: -dx / horizontal } : { x: 1, y: 0, z: 0 };
  const up = { x: dy * right.z - dz * right.y, y: dz * right.x - dx * right.z, z: dx * right.y - dy * right.x };
  const tanV = Math.tan((fieldOfViewDegrees * Math.PI) / 360), tanH = tanV * aspect;
  let distance = 0;
  for (const point of points) {
    const vx = point.x - target.x, vy = point.y - target.y, vz = point.z - target.z;
    const along = vx * dx + vy * dy + vz * dz;
    const across = Math.abs(vx * right.x + vy * right.y + vz * right.z), above = Math.abs(vx * up.x + vy * up.y + vz * up.z);
    distance = Math.max(distance, along + across / tanH, along + above / tanV);
  }
  return distance;
}

/** LES POINTS QUE LE CADRAGE DOIT TENIR DANS LE CHAMP : chaque extrémité de mur, au pied et en tête
 *  de son bâtiment, et chaque point du site au sol (et à la hauteur des arbres quand ils dépassent
 *  les murs). Sans `extra`, le bâtiment seul. */
export function framingPoints(walls: Wall[], levels: Level[], unit: PlanUnit = "m", extra?: FramingExtent | null): Array<{ x: number; y: number; z: number }> {
  if (!walls.length) return [];
  const wallTop = Math.max(...(levels.length ? levels.map((level) => toMeters(level.elevationZ + level.height, level.unit)) : walls.map((wall) => toMeters(wall.baseElevationZ + wall.height, unit))));
  const wallBottom = Math.min(...(levels.length ? levels.map((level) => toMeters(level.elevationZ, level.unit)) : walls.map((wall) => toMeters(wall.baseElevationZ, unit))));
  const bottom = extra ? Math.min(0, wallBottom) : wallBottom;
  const points: Array<{ x: number; y: number; z: number }> = [];
  for (const wall of walls) for (const end of [wall.start, wall.end]) { const x = toMeters(end.x, unit), z = toMeters(end.y, unit); points.push({ x, y: wallBottom, z }, { x, y: wallTop, z }); }
  if (extra) {
    const ground = extra.points ?? [{ x: extra.minX, z: extra.minZ }, { x: extra.minX, z: extra.maxZ }, { x: extra.maxX, z: extra.minZ }, { x: extra.maxX, z: extra.maxZ }];
    for (const point of ground) { points.push({ x: point.x, y: bottom, z: point.z }); if (extra.top > wallTop) points.push({ x: point.x, y: extra.top, z: point.z }); }
  }
  return points;
}

/** `aspect` (largeur / hauteur de la vue) ajuste la distance au contenu réel du projet ; sans
 *  lui, la distance reste celle de la sphère englobante. */
export function planFraming(walls: Wall[], levels: Level[], unit: PlanUnit = "m", fieldOfViewDegrees = 45, direction: [number, number, number] = [8, 7, 9], extra?: FramingExtent | null, aspect?: number | null): SceneFraming | null { if (!walls.length) return null; if (!Number.isFinite(fieldOfViewDegrees) || fieldOfViewDegrees <= 0 || fieldOfViewDegrees >= 180) throw new RangeError("Le champ de vision doit être compris entre 0 et 180 degrés."); const xs = walls.flatMap((wall) => [toMeters(wall.start.x, unit), toMeters(wall.end.x, unit)]); const zs = walls.flatMap((wall) => [toMeters(wall.start.y, unit), toMeters(wall.end.y, unit)]); const wallTop = Math.max(...(levels.length ? levels.map((level) => toMeters(level.elevationZ + level.height, level.unit)) : walls.map((wall) => toMeters(wall.baseElevationZ + wall.height, unit)))); const wallBottom = Math.min(...(levels.length ? levels.map(level => toMeters(level.elevationZ, level.unit)) : walls.map(wall => toMeters(wall.baseElevationZ, unit)))); const bottom = extra ? Math.min(0, wallBottom) : wallBottom; const top = extra ? Math.max(wallTop, extra.top) : wallTop; const minX = extra ? Math.min(Math.min(...xs), extra.minX) : Math.min(...xs); const maxX = extra ? Math.max(Math.max(...xs), extra.maxX) : Math.max(...xs); const minZ = extra ? Math.min(Math.min(...zs), extra.minZ) : Math.min(...zs); const maxZ = extra ? Math.max(Math.max(...zs), extra.maxZ) : Math.max(...zs); const target = { x: (minX + maxX) / 2, y: (top + bottom) / 2, z: (minZ + maxZ) / 2 }; const radius = Math.max(Math.hypot(maxX - minX, maxZ - minZ, top - bottom) / 2, 1); const length = Math.hypot(...direction); if (length === 0) throw new RangeError("La direction de la caméra doit être non nulle."); const sphereDistance = radius / Math.sin(fieldOfViewDegrees * Math.PI / 360); const content = aspect && Number.isFinite(aspect) && aspect > 0 ? framingPoints(walls, levels, unit, extra) : []; const fitted = content.length > 0 ? pointsFitDistance(content, target, [direction[0] / length, direction[1] / length, direction[2] / length], fieldOfViewDegrees, aspect as number) * BOX_FIT_MARGIN : sphereDistance; /* Une vue ÉTROITE (téléphone tenu droit) demande plus de recul que la sphère, calculée pour le seul champ vertical : sans lui, un projet large y était coupé des deux côtés. */ const distance = content.length > 0 ? Math.max(fitted, radius * 1.05) : sphereDistance; /* Rayon et centre du BÂTIMENT SEUL (murs), calculés sur les bornes d'origine avant fusion avec `extra` : un terrain de 40 m autour d'une maison de 16 m ne doit pas faire reculer les vues qui cadrent le bâtiment (voir SceneFraming, types.ts). */ const wallMinX = Math.min(...xs); const wallMaxX = Math.max(...xs); const wallMinZ = Math.min(...zs); const wallMaxZ = Math.max(...zs); const buildingRadius = Math.max(Math.hypot(wallMaxX - wallMinX, wallMaxZ - wallMinZ, wallTop - wallBottom) / 2, 1); const buildingCenter = { x: (wallMinX + wallMaxX) / 2, y: (wallTop + wallBottom) / 2, z: (wallMinZ + wallMaxZ) / 2 }; return { target, radius, buildingRadius, buildingCenter, position: { x: target.x + direction[0] / length * distance, y: target.y + direction[1] / length * distance, z: target.z + direction[2] / length * distance } }; }

/** Remove documentary full-height recesses without turning them into doors or changing wall IDs. */
export function subtractSourceWallVoids(wall: Wall, segments: WallSegmentGeometry[], unit: PlanUnit): WallSegmentGeometry[] {
  const voids = (wall.sourceVoids ?? []).filter(v => Number.isFinite(v.from) && Number.isFinite(v.to) && v.from >= 0 && v.to <= 1 && v.to > v.from);
  if (!voids.length) return segments;
  const dx = wall.end.x - wall.start.x, dy = wall.end.y - wall.start.y, sq = dx * dx + dy * dy;
  if (!sq) return segments;
  const ratio = (p: Coordinate) => ((p.x - wall.start.x) * dx + (p.y - wall.start.y) * dy) / sq;
  return segments.flatMap(segment => {
    let spans = [[ratio(segment.start), ratio(segment.end)]];
    for (const gap of voids) spans = spans.flatMap(([a,b]) => gap.to <= a || gap.from >= b ? [[a,b]] : [[a,Math.min(b,gap.from)],[Math.max(a,gap.to),b]].filter(([x,y])=>y-x>1e-8));
    return spans.map(([a,b],i) => { const start=pointOnSegment(wall.start,wall.end,Math.max(0,a)),end=pointOnSegment(wall.start,wall.end,Math.min(1,b)); return { ...segment,id:`${segment.id}:source-${i}`,start,end,length:segmentLength(start,end,unit) }; });
  });
}
