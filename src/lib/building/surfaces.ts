// EMPRISES, DALLES ET COUVERTURES.
//
// Un bâtiment posé sur rien, ou ouvert vers le ciel, n'est pas un bâtiment. La reconstruction tire
// de chaque niveau l'emprise que ses murs FERMENT, et en fait :
//   - la dalle du niveau (son dessus est le plancher du niveau : les murs démarrent dessus) ;
//   - la couverture de ce qui n'est surmonté par rien — sauf quand le dossier documente sa toiture,
//     ou quand le niveau du dessus est une terrasse, dont la dalle est le toit.
//
// Une zone bordée de murs sur trois côtés et ouverte sur le quatrième (terrasse, porche, patio
// ouvert) n'est ni tout à fait intérieure ni tout à fait extérieure : elle reçoit une dalle
// distincte, marquée « à confirmer », et n'est jamais couverte d'office.
//
// Tout est calculé sur une grille commune à tous les niveaux, en mètres : « ce qui dépasse de
// l'étage » est une simple différence de cellules, sans booléen de polygones fragile.
import type { Coordinate, Level, ProjectPlan, Wall } from "../../types";
import { toMeters } from "../3d/coordinates.ts";
import type { BuildingCover, BuildingRoofSummary, BuildingSlab, PlanBounds } from "./building-model.ts";
import { createGrid, dilate, erode, maskArea, maskComponents, outsideOf, pointInRing, signedRingArea, stampPolygon, stampSegment, traceRings, type Grid } from "./grid.ts";

const CELL_M = 0.1;
/** Rayon de fermeture : un écart de moins de 2 × 0,3 m entre deux murs n'ouvre pas le bâtiment. */
const CLOSE_M = 0.3;
const FALLBACK_THICKNESS_M = 0.15;
const MIN_FOOTPRINT_M2 = 3;
/** En deçà de cette part de son enveloppe convexe, l'emprise n'est pas celle du bâtiment. */
const MIN_CLOSED_RATIO = 0.4;
/** Portée à laquelle un mur « borde » une zone ouverte. */
const BORDER_REACH_M = 10;
const SIMPLIFY_M = 0.08;
/** Largeur en deçà de laquelle une zone fermée est l'épaisseur d'une paroi, pas un espace à couvrir. */
const MIN_COVERED_WIDTH_M = 1.2;
export const DEFAULT_SLAB_THICKNESS_M = 0.2;
export const COVER_THICKNESS_M = 0.25;
export const COVER_OVERHANG_M = 0.25;
const MIN_COVER_M2 = 2;

export interface LevelFootprint {
  levelId: string;
  /** Emprise complète : cœur fermé + zones bordées. */
  mask: Uint8Array;
  /** Ce que les murs ferment réellement. */
  core: Uint8Array;
  /** Zones bordées sur trois côtés, à confirmer. */
  bordered: Uint8Array;
  area: number;
  /** `false` : les murs ne ferment rien de significatif, l'emprise est l'enveloppe convexe. */
  closed: boolean;
  outside: Uint8Array;
}

export interface Footprints { grid: Grid; byLevel: Map<string, LevelFootprint> }

const wallsOfLevel = (plan: ProjectPlan, level: Level): Wall[] => plan.walls.filter((wall) => !wall.levelId || wall.levelId === level.id);

function convexHull(points: Coordinate[]): Coordinate[] {
  const sorted = [...points].sort((a, b) => a.x - b.x || a.y - b.y);
  if (sorted.length < 3) return sorted;
  const cross = (o: Coordinate, a: Coordinate, b: Coordinate) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const lower: Coordinate[] = [];
  for (const point of sorted) { while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], point) <= 0) lower.pop(); lower.push(point); }
  const upper: Coordinate[] = [];
  for (const point of [...sorted].reverse()) { while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], point) <= 0) upper.pop(); upper.push(point); }
  return [...lower.slice(0, -1), ...upper.slice(0, -1)];
}

/** Cellules libres qu'un mur borde dans au moins trois des quatre directions, à moins de `reach`. */
function borderedCells(grid: Grid, ink: Uint8Array, reach: number): Uint8Array {
  const { cols, rows } = grid;
  const limit = Math.ceil(reach / grid.cell);
  const hits = new Uint8Array(cols * rows);
  for (let row = 0; row < rows; row += 1) {
    let last = -Infinity;
    for (let col = 0; col < cols; col += 1) { const index = row * cols + col; if (ink[index]) last = col; else if (col - last <= limit) hits[index] += 1; }
    last = Infinity;
    for (let col = cols - 1; col >= 0; col -= 1) { const index = row * cols + col; if (ink[index]) last = col; else if (last - col <= limit) hits[index] += 1; }
  }
  for (let col = 0; col < cols; col += 1) {
    let last = -Infinity;
    for (let row = 0; row < rows; row += 1) { const index = row * cols + col; if (ink[index]) last = row; else if (row - last <= limit) hits[index] += 1; }
    last = Infinity;
    for (let row = rows - 1; row >= 0; row -= 1) { const index = row * cols + col; if (ink[index]) last = row; else if (last - row <= limit) hits[index] += 1; }
  }
  const result = new Uint8Array(cols * rows);
  for (let index = 0; index < result.length; index += 1) result[index] = !ink[index] && hits[index] >= 3 ? 1 : 0;
  return result;
}

const dropSmall = (grid: Grid, mask: Uint8Array): Uint8Array => {
  for (const component of maskComponents(grid, mask)) if (component.cells.length * grid.cell * grid.cell < MIN_FOOTPRINT_M2) for (const cell of component.cells) mask[cell] = 0;
  return mask;
};

/** Emprises de tous les niveaux, sur une grille commune, en mètres. */
export function levelFootprints(plan: ProjectPlan): Footprints | null {
  const metre = toMeters(1, plan.unit);
  const points = plan.walls.flatMap((wall) => [wall.start, wall.end]).filter((point) => Number.isFinite(point.x) && Number.isFinite(point.y));
  if (points.length === 0) return null;
  const bounds: PlanBounds = {
    minX: Math.min(...points.map((point) => point.x)) * metre, minY: Math.min(...points.map((point) => point.y)) * metre,
    maxX: Math.max(...points.map((point) => point.x)) * metre, maxY: Math.max(...points.map((point) => point.y)) * metre,
  };
  const grid = createGrid(bounds, CELL_M, CLOSE_M * 4 + 1);
  // Une zone d'eau déjà lue dans le dossier ne peut pas devenir une terrasse par
  // le seul test « entourée sur trois côtés ». Les pièces réellement fermées
  // restent prioritaires ; ce masque contraint seulement les emprises proposées.
  const water = new Uint8Array(grid.cols * grid.rows);
  for (const pool of plan.site?.pools ?? []) {
    if (pool.polygon.length >= 3) stampPolygon(grid, water, [pool.polygon.map(point => ({ x: point.x * metre, y: point.y * metre }))]);
  }
  const byLevel = new Map<string, LevelFootprint>();
  for (const level of plan.levels) {
    const walls = wallsOfLevel(plan, level);
    if (walls.length === 0) continue;
    const ink = new Uint8Array(grid.cols * grid.rows);
    // LES BAIES DE FAÇADE FERMENT L'EMPRISE comme elles ferment les pièces (room-cells.ts). Sans
    // elles, l'extérieur « entrait » par le châssis de 4,80 m de la suite parentale : la suite et son
    // dressing devenaient une zone ouverte, sans dalle confirmée ni toiture — vues de l'intérieur,
    // deux pièces à ciel ouvert. Ce sont des éléments mesurés et documentés ; rien n'est inventé.
    const spans = (plan.facadeSpans ?? []).filter((span) => !span.levelId || span.levelId === level.id)
      .map((span) => ({ start: span.start, end: span.end, thickness: span.thickness, estimatedThickness: undefined as number | undefined }));
    for (const wall of [...walls, ...spans]) {
      const half = ((wall.thickness ?? wall.estimatedThickness ?? FALLBACK_THICKNESS_M / metre) * metre) / 2;
      stampSegment(grid, ink, { x: wall.start.x * metre, y: wall.start.y * metre }, { x: wall.end.x * metre, y: wall.end.y * metre }, half + CLOSE_M);
    }
    const outside = outsideOf(grid, ink);
    const interior = new Uint8Array(ink.length);
    for (let index = 0; index < ink.length; index += 1) interior[index] = outside[index] ? 0 : 1;
    const core = dropSmall(grid, erode(grid, interior, CLOSE_M));

    const hull = convexHull(walls.flatMap((wall) => [wall.start, wall.end]).map((point) => ({ x: point.x * metre, y: point.y * metre })));
    const hullMask = new Uint8Array(ink.length);
    if (hull.length >= 3) stampPolygon(grid, hullMask, [hull]);
    const hullArea = hull.length >= 3 ? Math.abs(signedRingArea(hull)) : 0;
    // Zones bordées : ouvertes sur un côté, dans l'enveloppe du bâtiment, et touchant ses murs.
    const borderedRaw = borderedCells(grid, ink, BORDER_REACH_M);
    let bordered: Uint8Array = new Uint8Array(ink.length);
    for (let index = 0; index < ink.length; index += 1) bordered[index] = borderedRaw[index] && hullMask[index] && outside[index] ? 1 : 0;
    bordered = dilate(grid, erode(grid, bordered, CLOSE_M), CLOSE_M + CLOSE_M);
    for (let index = 0; index < ink.length; index += 1) if (core[index] || !hullMask[index] || water[index]) bordered[index] = 0;
    bordered = dropSmall(grid, bordered);
    // UN TROU AU MILIEU D'UNE DALLE N'EST PAS UN VIDE. Le centre d'une grande salle ouverte est à plus
    // de dix mètres de trois de ses murs : il n'était « bordé » par rien et restait sans sol, alors
    // que la dalle l'entourait de toutes parts (mesuré : une salle de restaurant de 15 × 16 m, sol
    // percé de rectangles entre ses poteaux). Ce que l'emprise et les murs enferment entièrement
    // appartient à l'emprise — une cour, elle, est fermée par des MURS et relève déjà du cœur.
    {
      const solid = new Uint8Array(ink.length);
      for (let index = 0; index < ink.length; index += 1) solid[index] = ink[index] || core[index] || bordered[index] ? 1 : 0;
      const reachable = outsideOf(grid, solid);
      for (let index = 0; index < ink.length; index += 1) if (!solid[index] && !reachable[index] && hullMask[index] && !water[index]) bordered[index] = 1;
    }

    let mask: Uint8Array = new Uint8Array(ink.length);
    for (let index = 0; index < ink.length; index += 1) mask[index] = core[index] || bordered[index] ? 1 : 0;
    let area = maskArea(grid, mask);
    let closed = maskArea(grid, core) >= MIN_FOOTPRINT_M2;
    if (hullArea > MIN_FOOTPRINT_M2 && area < hullArea * MIN_CLOSED_RATIO) {
      mask = hullMask.map((cell, index) => water[index] ? 0 : cell);
      area = maskArea(grid, mask);
      closed = false;
    }
    if (area < MIN_FOOTPRINT_M2) continue;
    byLevel.set(level.id, { levelId: level.id, mask, core: closed ? core : new Uint8Array(ink.length), bordered: closed ? bordered : new Uint8Array(ink.length), area, closed, outside });
  }
  return { grid, byLevel };
}

/** Murs dont une face donne sur l'extérieur du niveau. */
export function exteriorWallIds(plan: ProjectPlan, footprints: Footprints | null): Set<string> {
  const result = new Set<string>();
  if (!footprints) return result;
  const metre = toMeters(1, plan.unit);
  const { grid } = footprints;
  for (const wall of plan.walls) {
    const footprint = footprints.byLevel.get(wall.levelId ?? plan.levels[0]?.id ?? "");
    if (!footprint) continue;
    const dx = (wall.end.x - wall.start.x) * metre, dy = (wall.end.y - wall.start.y) * metre;
    const length = Math.hypot(dx, dy);
    if (length === 0) continue;
    const nx = -dy / length, ny = dx / length;
    const reach = ((wall.thickness ?? wall.estimatedThickness ?? FALLBACK_THICKNESS_M / metre) * metre) / 2 + CLOSE_M + grid.cell * 2;
    let outsideSamples = 0;
    for (const t of [0.25, 0.5, 0.75]) {
      for (const side of [1, -1]) {
        const x = wall.start.x * metre + dx * t + nx * reach * side;
        const y = wall.start.y * metre + dy * t + ny * reach * side;
        const col = Math.round((x - grid.minX) / grid.cell - 0.5), row = Math.round((y - grid.minY) / grid.cell - 0.5);
        if (col < 0 || row < 0 || col >= grid.cols || row >= grid.rows || footprint.outside[row * grid.cols + col]) outsideSamples += 1;
      }
    }
    if (outsideSamples >= 2) result.add(wall.id);
  }
  return result;
}

function ringsToSurfaces(grid: Grid, mask: Uint8Array, perMetre: number): Array<{ outer: Coordinate[]; holes: Coordinate[][]; area: number }> {
  const { outers, holes } = traceRings(grid, mask, SIMPLIFY_M);
  return outers.map((outer) => {
    const own = holes.filter((hole) => pointInRing(hole[0], outer));
    const area = Math.abs(signedRingArea(outer)) - own.reduce((total, hole) => total + Math.abs(signedRingArea(hole)), 0);
    const scale = (ring: Coordinate[]) => ring.map((point) => ({ x: Math.round(point.x * perMetre * 1000) / 1000, y: Math.round(point.y * perMetre * 1000) / 1000 }));
    return { outer: scale(outer), holes: own.map(scale), area: Math.round(area * 100) / 100 };
  }).filter((surface) => surface.area > 0);
}

export function buildSlabs(plan: ProjectPlan, footprints: Footprints | null): BuildingSlab[] {
  if (!footprints) return [];
  const perMetre = 1 / toMeters(1, plan.unit);
  const slabs: BuildingSlab[] = [];
  for (const level of plan.levels) {
    if (level.role === "roof") continue;
    const footprint = footprints.byLevel.get(level.id);
    if (!footprint) continue;
    const thickness = level.slabThickness ?? DEFAULT_SLAB_THICKNESS_M;
    if (!footprint.closed) {
      ringsToSurfaces(footprints.grid, footprint.mask, perMetre).forEach((surface, index) => slabs.push({
        id: `slab-${level.id}-${index}`, levelId: level.id, ...surface, thickness, status: "needs_confirmation",
        reason: "Les murs ne ferment pas l'emprise : dalle proposée sur l'enveloppe des murs, à confirmer.",
      }));
      continue;
    }
    ringsToSurfaces(footprints.grid, footprint.core, perMetre).forEach((surface, index) => slabs.push({
      id: `slab-${level.id}-${index}`, levelId: level.id, ...surface, thickness, status: "inferred",
      reason: "Dalle tirée de l'emprise fermée par les murs du niveau.",
    }));
    ringsToSurfaces(footprints.grid, footprint.bordered, perMetre).forEach((surface, index) => slabs.push({
      id: `slab-${level.id}-open-${index}`, levelId: level.id, ...surface, thickness, status: "needs_confirmation",
      reason: "Zone bordée de murs sur trois côtés et ouverte sur le quatrième (terrasse, porche ?) : dalle proposée, à confirmer.",
    }));
  }
  return slabs;
}

/** Un niveau à ciel ouvert : une terrasse de toit, dont les murs sont des garde-corps. */
export function isOpenTerrace(level: Level): boolean {
  return /terrasse|terrace|toiture|\broof\b|azotea|terraza|cubierta|dach/i.test(level.name) || level.height <= 1.6;
}

/** Haut des murs d'un niveau, en mètres au-dessus de son plancher. */
export function wallTopOf(plan: ProjectPlan, level: Level): number {
  const metre = toMeters(1, plan.unit);
  const tops = wallsOfLevel(plan, level).map((wall) => (wall.baseElevationZ + wall.height) * metre).filter((value) => Number.isFinite(value));
  return tops.length > 0 ? Math.max(...tops) : toMeters(level.height, level.unit);
}

/** Niveau qui porte une toiture cotée par le dossier : le plus haut niveau habitable. */
export function documentedRoofLevel(plan: ProjectPlan, footprints: Footprints | null): Level | null {
  if (!plan.documentedRoof || !footprints) return null;
  const floors = [...plan.levels].filter((level) => !isOpenTerrace(level) && footprints.byLevel.has(level.id)).sort((a, b) => b.elevationZ - a.elevationZ);
  return floors[0] ?? null;
}

export function buildCovers(plan: ProjectPlan, footprints: Footprints | null): { covers: BuildingCover[]; roof: BuildingRoofSummary[] } {
  const covers: BuildingCover[] = [];
  const roof: BuildingRoofSummary[] = [];
  if (!footprints) return { covers, roof: [{ kind: "none", levelId: null, status: "unresolved", reason: "Aucun niveau fermé : aucune couverture possible.", connected: false }] };
  const perMetre = 1 / toMeters(1, plan.unit);
  const { grid } = footprints;
  const documentedLevel = documentedRoofLevel(plan, footprints);
  const ordered = [...plan.levels].sort((a, b) => a.elevationZ - b.elevationZ);
  for (const level of ordered) {
    const footprint = footprints.byLevel.get(level.id);
    if (!footprint) continue;
    const levelBase = toMeters(level.elevationZ, level.unit);
    if (isOpenTerrace(level)) {
      const below = ordered.filter((other) => other.elevationZ < level.elevationZ && !isOpenTerrace(other)).pop();
      const belowTop = below ? toMeters(below.elevationZ, below.unit) + wallTopOf(plan, below) : 0;
      const gap = levelBase - belowTop;
      roof.push({ kind: "open-terrace", levelId: level.id, status: "documented", reason: "Terrasse accessible : sa dalle couvre le niveau inférieur.", connected: !below || (gap >= -0.05 && gap <= (level.slabThickness ?? DEFAULT_SLAB_THICKNESS_M) + 0.4) });
      continue;
    }
    if (documentedLevel && documentedLevel.id === level.id) {
      roof.push({ kind: "documented", levelId: level.id, status: "documented", reason: "Toiture cotée par le dossier (sablière et faîtage).", connected: true });
      continue;
    }
    // LES TOITS LUS SUR LE PLAN D'ÉTAGE (cad-roofs.ts) couvrent ce niveau : la couverture neutre ne
    // vient pas s'y superposer — ce qui est dessiné prime sur ce qui serait déduit.
    const drawn = (plan.cadRoofs ?? []).filter((entry) => entry.status === "kept" && entry.levelId === level.id);
    if (drawn.length > 0) {
      roof.push({ kind: "documented", levelId: level.id, status: "documented", reason: `Toiture lue sur le plan d'étage : ${drawn.length} toit(s) (${drawn.filter((entry) => entry.kind === "pitched").length} à pans, ${drawn.filter((entry) => entry.kind !== "pitched").length} plat(s)/terrasse(s)).`, connected: true });
      continue;
    }
    // Seul le cœur fermé est couvert : une terrasse ouverte ne reçoit jamais un toit d'office.
    const source = footprint.closed ? footprint.core : footprint.mask;
    const covered = new Uint8Array(source.length);
    for (const other of ordered) {
      if (other.elevationZ <= level.elevationZ) continue;
      const above = footprints.byLevel.get(other.id);
      if (above) for (let index = 0; index < covered.length; index += 1) if (above.mask[index]) covered[index] = 1;
    }
    // UN VIDE ÉCRIT SUR LE PLAN D'ÉTAGE (« VIDE SUR PATIO ») reste à ciel ouvert : la couverture
    // déduite ne le referme pas.
    const openVoids = (plan.cadRoofs ?? []).filter((entry) => entry.open && entry.levelId === level.id && entry.outline.length >= 3);
    if (openVoids.length > 0) {
      const metre = toMeters(1, plan.unit);
      const open = new Uint8Array(source.length);
      for (const entry of openVoids) stampPolygon(grid, open, [entry.outline.map((point) => ({ x: point.x * metre, y: point.y * metre }))]);
      for (let index = 0; index < covered.length; index += 1) if (open[index]) covered[index] = 1;
    }
    let exposed: Uint8Array = new Uint8Array(source.length);
    for (let index = 0; index < exposed.length; index += 1) exposed[index] = source[index] && !covered[index] ? 1 : 0;
    // Une lisière de quelques centimètres entre deux étages n'est pas un toit à couvrir.
    exposed = dilate(grid, erode(grid, exposed, 0.3), 0.3);
    // UN TOIT COUVRE UNE PIÈCE, PAS UN MUR. L'intervalle entre les deux traits d'une façade vitrée
    // ou d'un mur double est « fermé » sans être un espace : couvert, il posait un chapeau sombre
    // sur chaque mur de la maquette. N'est couvert que ce qui, quelque part, fait plus d'un mètre
    // vingt de large.
    {
      const wide = dilate(grid, erode(grid, exposed, MIN_COVERED_WIDTH_M / 2), MIN_COVERED_WIDTH_M / 2 + 0.2);
      const kept = new Uint8Array(exposed.length);
      for (const component of maskComponents(grid, exposed)) if (component.cells.some((cell) => wide[cell])) for (const cell of component.cells) kept[cell] = 1;
      exposed = kept;
    }
    if (maskArea(grid, exposed) < MIN_COVER_M2) continue;
    const base = levelBase + wallTopOf(plan, level);
    const surfaces = ringsToSurfaces(grid, dilate(grid, exposed, COVER_OVERHANG_M), perMetre);
    surfaces.forEach((surface, index) => covers.push({
      id: `cover-${level.id}-${index}`, levelId: level.id, ...surface, baseElevationZ: Math.round(base * 1000) / 1000,
      thickness: COVER_THICKNESS_M, overhang: COVER_OVERHANG_M, status: "inferred",
      reason: "Aucune toiture documentée : couverture neutre posée sur le haut des murs, modifiable.",
    }));
    if (surfaces.length > 0) roof.push({ kind: "inferred-cover", levelId: level.id, status: "inferred", reason: "Aucune toiture documentée : couverture neutre déduite de l'emprise.", connected: true });
  }
  if (roof.length === 0) roof.push({ kind: "none", levelId: null, status: "unresolved", reason: "Aucune partie du bâtiment n'est à couvrir.", connected: false });
  return { covers, roof };
}
