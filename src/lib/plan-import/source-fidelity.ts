// FIDÉLITÉ SOURCE → MODÈLE (ticket « FIDÉLITÉ AU PLAN SOURCE »).
//
// La validation du bâtiment vérifie qu'un modèle est COHÉRENT : murs raccordés, dalles, toiture.
// Un bâtiment peut l'être parfaitement et pourtant ne pas être celui du dessin — mesuré : une
// maison en grille rectangulaire, 29 murs raccordés, « Bâtiment cohérent », sans aucune fenêtre
// de façade. Ce contrôle pose l'autre question : la reconstruction correspond-elle au plan image ?
//
// Il reprojette la reconstruction sur la grille de preuves lue dans l'image (raster-wall-mass.ts)
// et mesure, sans rien supposer du projet :
//   - murs inventés   : part des murs du modèle posée sur de la masse de mur dessinée ;
//   - murs omis       : part de la masse dessinée couverte par un mur du modèle ;
//   - enveloppe       : recouvrement des emprises (décrochements compris) ;
//   - zones inventées ou oubliées : plus grande région où les emprises divergent ;
//   - ouvertures de façade : baies prouvées sur l'enveloppe dessinée, retrouvées dans le modèle ;
//   - distribution    : répartition des murs intérieurs sur l'emprise ;
//   - surface         : rapport des surfaces d'emprise.
// Aucun seuil ne dépend d'un fichier : ce sont des proportions et des mètres.
import type { Coordinate, ProjectPlan } from "../../types";
import { toMeters } from "../3d/coordinates.ts";
import type { RasterEvidence } from "./raster-wall-mass.ts";
import type { ElementStatus } from "../building/building-model.ts";

export const FIDELITY_MISMATCH_MESSAGE = "Reconstruction à confirmer : la géométrie extraite ne correspond pas suffisamment au plan source.";

export const FIDELITY_THRESHOLDS = {
  wallPrecision: 0.75,
  wallRecall: 0.7,
  footprintIoU: 0.85,
  /** Une région divergente au-delà de 4 m² ET de 3 % de l'emprise est une pièce inventée ou oubliée. */
  discrepancyM2: 4,
  discrepancyShare: 0.03,
  facadeOpeningRecall: 0.5,
  /** Sous ce nombre de baies de façade prouvées, le critère ne juge rien. */
  minFacadeOpenings: 3,
  distribution: 0.3,
  areaRatio: [0.85, 1.15] as const,
  interiorOpeningRecall: 0.5,
  minInteriorOpenings: 3,
  /** À partir de ce nombre de pièces nommées sans espace reconstruit, la topologie n'est pas celle du plan. */
  labelsWithoutSpace: 2,
  /** Au-delà de cette surface, la zone d'un nom n'est pas « fermée par les murs dessinés ». */
  enclosedLabelMaxM2: 80,
};

export interface SourceFidelityMetrics {
  wallPrecision: number;
  wallRecall: number;
  footprintIoU: number;
  largestDiscrepancyM2: number;
  facadeOpenings: { evidence: number; matched: number; recall: number | null };
  distributionDistance: number | null;
  areaRatio: number;
  /** Baies prouvées ailleurs qu'en façade, retrouvées dans le modèle. */
  interiorOpenings?: { evidence: number; matched: number; recall: number | null };
  /** Noms de pièces écrits dans une zone fermée par les murs dessinés, sans pièce du modèle autour. */
  labelsWithoutSpace?: string[];
}

export interface SourceFidelity {
  status: "faithful" | "mismatch";
  message: string;
  metrics: SourceFidelityMetrics;
  /** Chaque critère manqué, en clair et avec sa mesure. */
  reasons: string[];
  /** Ce qui a été mesuré, en clair, quand la mesure n'est pas celle d'un plan image (dessin CAD :
   *  voir cad-fidelity.ts). Absent : la validation compose le résumé à partir des métriques. */
  summary?: string;
  /** Verdicts SÉPARÉS quand le dessin porte plus que des murs (planche CAD) : la structure, la
   *  toiture lue sur les plans d'étage, la piscine et le site. `none` : le dessin n'en montre pas. */
  parts?: Array<{ name: "structure" | "roof" | "site"; status: "faithful" | "mismatch" | "none"; summary: string }>;
  /** Comment le modèle a été posé sur l'image : à l'identique (géométrie lue dans cette image) ou
   *  recalé (géométrie venue d'ailleurs, un modèle de vision par exemple). */
  registration: { mode: "identity" | "fitted"; scale: number; offset: Coordinate };
}

type Grid = Uint8Array;

function dilate(grid: Grid, cols: number, rows: number, radius: number): Grid {
  if (radius <= 0) return Uint8Array.from(grid);
  const pass = (input: Grid, horizontal: boolean) => {
    const output = new Uint8Array(cols * rows);
    const lines = horizontal ? rows : cols, length = horizontal ? cols : rows;
    for (let line = 0; line < lines; line += 1) {
      let count = 0;
      const at = (p: number) => (horizontal ? input[line * cols + p] : input[p * cols + line]);
      for (let p = -radius; p < length; p += 1) {
        if (p + radius < length) count += at(p + radius);
        if (p - radius - 1 >= 0) count -= at(p - radius - 1);
        if (p < 0) continue;
        if (count > 0) { if (horizontal) output[line * cols + p] = 1; else output[p * cols + line] = 1; }
      }
    }
    return output;
  };
  return pass(pass(grid, true), false);
}

const invert = (grid: Grid) => grid.map((cell) => (cell ? 0 : 1));
const erode = (grid: Grid, cols: number, rows: number, radius: number) => invert(dilate(invert(grid), cols, rows, radius));
const count = (grid: Grid) => grid.reduce((total, cell) => total + cell, 0);
const both = (first: Grid, second: Grid) => first.reduce((total, cell, index) => total + (cell && second[index] ? 1 : 0), 0);

/** Ce que l'extérieur n'atteint pas. */
function fillHoles(grid: Grid, cols: number, rows: number): Grid {
  const reached = new Uint8Array(cols * rows);
  const queue: number[] = [];
  const push = (index: number) => { if (!grid[index] && !reached[index]) { reached[index] = 1; queue.push(index); } };
  for (let x = 0; x < cols; x += 1) { push(x); push((rows - 1) * cols + x); }
  for (let y = 0; y < rows; y += 1) { push(y * cols); push(y * cols + cols - 1); }
  while (queue.length > 0) {
    const index = queue.pop()!;
    const x = index % cols, y = (index - x) / cols;
    if (x > 0) push(index - 1); if (x < cols - 1) push(index + 1);
    if (y > 0) push(index - cols); if (y < rows - 1) push(index + cols);
  }
  return reached.map((cell) => (cell ? 0 : 1));
}

/** L'emprise d'un ensemble de murs : baies, portes et porte de garage refermées (fermeture de
 *  1,3 m, soit 2,6 m de vide), puis remplie. Un décrochement plus large reste un décrochement. */
function footprintOf(walls: Grid, cols: number, rows: number, cellM: number): Grid {
  const radius = Math.round(1.3 / cellM);
  // LA FERMETURE SE FAIT SUR UNE GRILLE ÉLARGIE. Un dessin posé près du bord de l'image (marge de
  // l'ordre de la fermeture) voyait ses murs dilatés toucher ce bord ; l'érosion, qui ne connaît
  // rien au-delà de la grille, n'y reprenait rien, et l'emprise « débordait » jusqu'au bord — d'un
  // côté de la comparaison seulement dès qu'une cellule d'écart séparait dessin et modèle (mesuré :
  // un appartement lu à l'identique jugé infidèle, recouvrement 77 %). Avec une marge vide plus
  // large que la fermeture, dilatation puis érosion referment les baies et rien d'autre.
  const pad = radius + 1, paddedCols = cols + pad * 2, paddedRows = rows + pad * 2;
  const padded = new Uint8Array(paddedCols * paddedRows);
  for (let row = 0; row < rows; row += 1) padded.set(walls.subarray(row * cols, (row + 1) * cols), (row + pad) * paddedCols + pad);
  const closed = erode(fillHoles(dilate(padded, paddedCols, paddedRows, radius), paddedCols, paddedRows), paddedCols, paddedRows, radius);
  const footprint = new Uint8Array(cols * rows);
  for (let row = 0; row < rows; row += 1) footprint.set(closed.subarray((row + pad) * paddedCols + pad, (row + pad) * paddedCols + pad + cols), row * cols);
  return footprint;
}

function largestComponent(grid: Grid, cols: number, rows: number): number {
  const seen = new Uint8Array(cols * rows);
  let best = 0;
  for (let start = 0; start < grid.length; start += 1) {
    if (!grid[start] || seen[start]) continue;
    let size = 0;
    const stack = [start];
    seen[start] = 1;
    while (stack.length > 0) {
      const index = stack.pop()!;
      size += 1;
      const x = index % cols, y = (index - x) / cols;
      for (const next of [x > 0 ? index - 1 : -1, x < cols - 1 ? index + 1 : -1, y > 0 ? index - cols : -1, y < rows - 1 ? index + cols : -1]) {
        if (next >= 0 && grid[next] && !seen[next]) { seen[next] = 1; stack.push(next); }
      }
    }
    best = Math.max(best, size);
  }
  return best;
}

interface PlanGeometry {
  walls: Array<{ id: string; start: Coordinate; end: Coordinate; thickness: number }>;
  openings: Coordinate[];
  /** Portions de murs percées par une ouverture : dans le dessin, il n'y a pas de masse de mur là. */
  spans: Array<{ hostWallId: string; position: Coordinate; width: number }>;
}

/** Murs et ouvertures du modèle, en mètres. */
function planGeometry(plan: ProjectPlan): PlanGeometry {
  const metre = toMeters(1, plan.unit);
  const point = (p: Coordinate) => ({ x: p.x * metre, y: p.y * metre });
  const openings = [...plan.doors, ...plan.windows, ...plan.openings];
  return {
    walls: plan.walls.map((wall) => ({ id: wall.id, start: point(wall.start), end: point(wall.end), thickness: (wall.thickness ?? wall.estimatedThickness ?? 0.15 / metre) * metre })),
    openings: openings.map((opening) => point(opening.position)),
    spans: openings.flatMap((opening) => opening.hostWallId && (opening.width ?? opening.estimatedWidth) ? [{ hostWallId: opening.hostWallId, position: point(opening.position), width: (opening.width ?? opening.estimatedWidth)! * metre }] : []),
  };
}

/** Les baies PROUVÉES de l'image, refermées comme le mur qu'elles interrompent : pour l'emprise. */
function closedEvidenceWalls(evidence: RasterEvidence): Grid {
  const { cols, rows, cellM } = evidence;
  const grid = Uint8Array.from(evidence.wall);
  for (const opening of evidence.openings) {
    if (!opening.direction) continue;
    const half = Math.max(opening.thickness ?? 0.1, cellM * 2) / 2, reach = opening.width / 2 + cellM;
    const { x: ux, y: uy } = opening.direction;
    const x0 = Math.max(0, Math.floor((opening.position.x - reach - half) / cellM)), x1 = Math.min(cols - 1, Math.ceil((opening.position.x + reach + half) / cellM));
    const y0 = Math.max(0, Math.floor((opening.position.y - reach - half) / cellM)), y1 = Math.min(rows - 1, Math.ceil((opening.position.y + reach + half) / cellM));
    for (let y = y0; y <= y1; y += 1) for (let x = x0; x <= x1; x += 1) {
      const dx = (x + 0.5) * cellM - opening.position.x, dy = (y + 0.5) * cellM - opening.position.y;
      if (Math.abs(dx * ux + dy * uy) <= reach && Math.abs(-dx * uy + dy * ux) <= half) grid[y * cols + x] = 1;
    }
  }
  return grid;
}

function rasterizeWalls(geometry: PlanGeometry, evidence: RasterEvidence, transform: { scale: number; offset: Coordinate }, perforated = true): Grid {
  const { cols, rows, cellM } = evidence;
  const grid = new Uint8Array(cols * rows);
  for (const wall of geometry.walls) {
    const a = { x: wall.start.x * transform.scale + transform.offset.x, y: wall.start.y * transform.scale + transform.offset.y };
    const b = { x: wall.end.x * transform.scale + transform.offset.x, y: wall.end.y * transform.scale + transform.offset.y };
    const half = Math.max(wall.thickness * transform.scale, cellM * 2) / 2;
    const d = { x: b.x - a.x, y: b.y - a.y }, lengthSq = d.x * d.x + d.y * d.y;
    // Les intervalles percés, en paramètre le long du mur : ce que le modèle n'y bâtit pas.
    const length = Math.sqrt(lengthSq);
    const holes = geometry.spans.filter((span) => perforated && span.hostWallId === wall.id && length > 0).map((span) => {
      const p = { x: span.position.x * transform.scale + transform.offset.x, y: span.position.y * transform.scale + transform.offset.y };
      const centre = ((p.x - a.x) * d.x + (p.y - a.y) * d.y) / lengthSq;
      const halfSpan = (span.width * transform.scale) / 2 / length;
      return [centre - halfSpan, centre + halfSpan] as const;
    });
    const x0 = Math.max(0, Math.floor((Math.min(a.x, b.x) - half) / cellM)), x1 = Math.min(cols - 1, Math.ceil((Math.max(a.x, b.x) + half) / cellM));
    const y0 = Math.max(0, Math.floor((Math.min(a.y, b.y) - half) / cellM)), y1 = Math.min(rows - 1, Math.ceil((Math.max(a.y, b.y) + half) / cellM));
    for (let y = y0; y <= y1; y += 1) for (let x = x0; x <= x1; x += 1) {
      const p = { x: (x + 0.5) * cellM, y: (y + 0.5) * cellM };
      const raw = lengthSq === 0 ? 0 : ((p.x - a.x) * d.x + (p.y - a.y) * d.y) / lengthSq;
      const t = Math.max(0, Math.min(1, raw));
      if (holes.some(([from, to]) => raw > from && raw < to)) continue;
      if (Math.hypot(p.x - (a.x + d.x * t), p.y - (a.y + d.y * t)) <= half) grid[y * cols + x] = 1;
    }
  }
  return grid;
}

function boundsOf(grid: Grid, cols: number, cellM: number): { minX: number; maxX: number; minY: number; maxY: number } | null {
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  grid.forEach((cell, index) => {
    if (!cell) return;
    const x = index % cols, y = (index - x) / cols;
    minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y);
  });
  return Number.isFinite(minX) ? { minX: minX * cellM, maxX: (maxX + 1) * cellM, minY: minY * cellM, maxY: (maxY + 1) * cellM } : null;
}

/** Le modèle posé sur l'image. `identity` : la géométrie est déjà dans le repère de l'image.
 *  `fit` : emprises alignées (et mises à l'échelle si l'échelle de l'image n'est pas connue), puis
 *  meilleur calage local — la chance la plus favorable est laissée au modèle avant de le juger. */
function register(geometry: PlanGeometry, evidence: RasterEvidence, mode: "identity" | "fit", scaleKnown: boolean): SourceFidelity["registration"] {
  if (mode === "identity" || geometry.walls.length === 0) return { mode: "identity", scale: 1, offset: { x: 0, y: 0 } };
  const target = boundsOf(evidence.wall, evidence.cols, evidence.cellM);
  if (!target) return { mode: "fitted", scale: 1, offset: { x: 0, y: 0 } };
  const xs = geometry.walls.flatMap((wall) => [wall.start.x, wall.end.x]), ys = geometry.walls.flatMap((wall) => [wall.start.y, wall.end.y]);
  const source = { minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys) };
  const scale = scaleKnown ? 1 : (((target.maxX - target.minX) / Math.max(source.maxX - source.minX, 1e-6)) + ((target.maxY - target.minY) / Math.max(source.maxY - source.minY, 1e-6))) / 2;
  const base = {
    x: (target.minX + target.maxX) / 2 - ((source.minX + source.maxX) / 2) * scale,
    y: (target.minY + target.maxY) / 2 - ((source.minY + source.maxY) / 2) * scale,
  };
  const tolerant = dilate(evidence.wall, evidence.cols, evidence.rows, 2);
  let best = { offset: base, score: -1 };
  for (let dy = -6; dy <= 6; dy += 1) for (let dx = -6; dx <= 6; dx += 1) {
    const offset = { x: base.x + dx * 0.1, y: base.y + dy * 0.1 };
    const score = both(rasterizeWalls(geometry, evidence, { scale, offset }), tolerant);
    if (score > best.score) best = { offset, score };
  }
  return { mode: "fitted", scale, offset: best.offset };
}

/** UNE GÉOMÉTRIE QU'AUCUNE PREUVE NE PERMET DE VÉRIFIER — échelle de l'image illisible : elle est à
 *  confirmer, jamais présentée comme lue dans le dessin. */
export function unverifiableFidelity(reason: string): SourceFidelity {
  return {
    status: "mismatch",
    message: FIDELITY_MISMATCH_MESSAGE,
    metrics: { wallPrecision: 0, wallRecall: 0, footprintIoU: 0, largestDiscrepancyM2: 0, facadeOpenings: { evidence: 0, matched: 0, recall: null }, distributionDistance: null, areaRatio: 0 },
    reasons: [reason],
    registration: { mode: "identity", scale: 1, offset: { x: 0, y: 0 } },
  };
}

/** Le verdict POSÉ SUR LE PLAN. En désaccord, chaque mur et chaque ouverture passe « à confirmer »
 *  avec sa raison : la reconstruction reste utilisable, elle ne passe plus pour fidèle. */
export function withSourceFidelity(plan: ProjectPlan, fidelity: SourceFidelity, note: string): ProjectPlan {
  if (fidelity.status === "faithful") return { ...plan, sourceFidelity: fidelity };
  const unconfirmed = <T extends { reconstructionStatus?: ElementStatus; reconstructionNote?: string }>(element: T): T => ({ ...element, reconstructionStatus: "needs_confirmation", reconstructionNote: note });
  return { ...plan, sourceFidelity: fidelity, walls: plan.walls.map(unconfirmed), doors: plan.doors.map(unconfirmed), windows: plan.windows.map(unconfirmed), openings: plan.openings.map(unconfirmed) };
}

/** Les grilles comparées (murs et emprises, dessin et modèle), pour les vues de contrôle. */
export function fidelityGrids(plan: ProjectPlan, evidence: RasterEvidence, options: { registration: "identity" | "fit"; scaleKnown?: boolean }) {
  const geometry = planGeometry(plan);
  const registration = register(geometry, evidence, options.registration, options.scaleKnown ?? true);
  const modelWalls = rasterizeWalls(geometry, evidence, registration);
  return {
    modelWalls,
    drawnFootprint: footprintOf(closedEvidenceWalls(evidence), evidence.cols, evidence.rows, evidence.cellM),
    modelFootprint: footprintOf(rasterizeWalls(geometry, evidence, registration, false), evidence.cols, evidence.rows, evidence.cellM),
  };
}

function insidePolygon(point: Coordinate, polygon: Coordinate[]): boolean {
  let inside = false;
  for (let index = 0, previous = polygon.length - 1; index < polygon.length; previous = index++) {
    const a = polygon[previous], b = polygon[index];
    if ((b.y > point.y) !== (a.y > point.y) && point.x < ((a.x - b.x) * (point.y - b.y)) / (a.y - b.y) + b.x) inside = !inside;
  }
  return inside;
}

/** Surface (en cellules) de la zone libre qui contient `start`, si des murs la ferment ; `null` si
 *  elle rejoint le bord de la grille, dépasse `limit` cellules, ou si `start` est dans un mur. */
function enclosedCells(walls: Grid, cols: number, rows: number, start: number, limit: number): number | null {
  if (start < 0 || walls[start]) return null;
  const seen = new Uint8Array(cols * rows);
  const stack = [start];
  seen[start] = 1;
  let size = 0;
  while (stack.length > 0) {
    const index = stack.pop()!;
    size += 1;
    if (size > limit) return null;
    const x = index % cols, y = (index - x) / cols;
    if (x === 0 || y === 0 || x === cols - 1 || y === rows - 1) return null;
    for (const next of [index - 1, index + 1, index - cols, index + cols]) if (!walls[next] && !seen[next]) { seen[next] = 1; stack.push(next); }
  }
  return size;
}

export function assessSourceFidelity(plan: ProjectPlan, evidence: RasterEvidence, options: { registration: "identity" | "fit"; scaleKnown?: boolean; labels?: Array<{ text: string; point: Coordinate }> }): SourceFidelity {
  const { cols, rows, cellM } = evidence;
  const geometry = planGeometry(plan);
  const registration = register(geometry, evidence, options.registration, options.scaleKnown ?? true);
  const modelWalls = rasterizeWalls(geometry, evidence, registration);
  const tolerance = Math.max(1, Math.round(0.1 / cellM));
  const wallPrecision = count(modelWalls) === 0 ? 0 : both(modelWalls, dilate(evidence.wall, cols, rows, tolerance)) / count(modelWalls);
  const wallRecall = count(evidence.wall) === 0 ? 0 : both(evidence.wall, dilate(modelWalls, cols, rows, tolerance)) / count(evidence.wall);

  // L'EMPRISE SE MESURE BAIES REFERMÉES : une grande baie vitrée n'ouvre pas le bâtiment sur le
  // dehors. Le modèle est pris avec ses murs pleins, le dessin avec ses baies prouvées refermées.
  const drawnFootprint = footprintOf(closedEvidenceWalls(evidence), cols, rows, cellM);
  const modelFootprint = footprintOf(rasterizeWalls(geometry, evidence, registration, false), cols, rows, cellM);
  const drawnArea = count(drawnFootprint), modelArea = count(modelFootprint);
  const union = drawnFootprint.reduce((total, cell, index) => total + (cell || modelFootprint[index] ? 1 : 0), 0);
  const footprintIoU = union === 0 ? 0 : both(drawnFootprint, modelFootprint) / union;
  // Les liserés d'un contour décalé de quelques centimètres ne sont pas une pièce : la divergence
  // est ouverte (érodée puis dilatée de 30 cm) avant d'être mesurée.
  const sliver = Math.max(1, Math.round(0.3 / cellM));
  const divergence = drawnFootprint.map((cell, index) => (cell !== modelFootprint[index] ? 1 : 0));
  const opened = dilate(erode(divergence, cols, rows, sliver), cols, rows, sliver).map((cell, index) => (cell && divergence[index] ? 1 : 0));
  const largestDiscrepancyM2 = Math.round(largestComponent(opened, cols, rows) * cellM * cellM * 10) / 10;

  // Baies de façade : prouvées sur l'enveloppe dessinée (à 45 cm de l'extérieur de l'emprise).
  const nearOutside = dilate(invert(drawnFootprint), cols, rows, Math.round(0.45 / cellM));
  const cellOf = (point: Coordinate) => {
    const x = Math.floor(point.x / cellM), y = Math.floor(point.y / cellM);
    return x >= 0 && y >= 0 && x < cols && y < rows ? y * cols + x : -1;
  };
  const facade = evidence.openings.filter((opening) => { const cell = cellOf(opening.position); return cell >= 0 && nearOutside[cell] === 1; });
  const modelOpenings = geometry.openings.map((point) => ({ x: point.x * registration.scale + registration.offset.x, y: point.y * registration.scale + registration.offset.y }));
  const matched = facade.filter((opening) => modelOpenings.some((point) => Math.hypot(point.x - opening.position.x, point.y - opening.position.y) <= Math.max(0.7, opening.width / 2))).length;
  const facadeRecall = facade.length === 0 ? null : matched / facade.length;
  // Baies intérieures : prouvées ailleurs qu'en façade (portes battantes, passages).
  const interior = evidence.openings.filter((opening) => !facade.includes(opening));
  const interiorMatched = interior.filter((opening) => modelOpenings.some((point) => Math.hypot(point.x - opening.position.x, point.y - opening.position.y) <= Math.max(0.7, opening.width / 2))).length;
  const interiorRecall = interior.length === 0 ? null : interiorMatched / interior.length;

  // PIÈCES NOMMÉES SANS ESPACE. Un nom écrit dans une zone que les murs DESSINÉS ferment (baies
  // prouvées refermées) doit tomber dans une pièce du modèle. Plusieurs noms orphelins alors que
  // leurs murs sont visibles autour : la topologie intérieure n'a pas été reconstruite.
  const metre = toMeters(1, plan.unit);
  const drawnClosed = closedEvidenceWalls(evidence);
  const roomPolygons = plan.rooms.flatMap((room) => room.polygon && room.polygon.length >= 3
    ? [room.polygon.map((p) => ({ x: p.x * metre * registration.scale + registration.offset.x, y: p.y * metre * registration.scale + registration.offset.y }))]
    : []);
  const labelsWithoutSpace = (options.labels ?? []).filter((label) => !roomPolygons.some((polygon) => insidePolygon(label.point, polygon))
    && enclosedCells(drawnClosed, cols, rows, cellOf(label.point), Math.round(FIDELITY_THRESHOLDS.enclosedLabelMaxM2 / (cellM * cellM))) !== null).map((label) => label.text);

  // Distribution : murs intérieurs répartis sur une grille 3 × 3 de l'emprise dessinée.
  const inner = erode(drawnFootprint, cols, rows, Math.round(0.6 / cellM));
  const box = boundsOf(drawnFootprint, cols, cellM);
  let distributionDistance: number | null = null;
  if (box) {
    const share = (walls: Grid) => {
      const bins = new Array(9).fill(0);
      walls.forEach((cell, index) => {
        if (!cell || !inner[index]) return;
        const x = ((index % cols) + 0.5) * cellM, y = (Math.floor(index / cols) + 0.5) * cellM;
        const bx = Math.min(2, Math.max(0, Math.floor(((x - box.minX) / (box.maxX - box.minX)) * 3)));
        const by = Math.min(2, Math.max(0, Math.floor(((y - box.minY) / (box.maxY - box.minY)) * 3)));
        bins[by * 3 + bx] += 1;
      });
      const total = bins.reduce((sum, value) => sum + value, 0);
      return total === 0 ? null : bins.map((value) => value / total);
    };
    const drawn = share(evidence.wall), model = share(modelWalls);
    if (drawn) distributionDistance = model ? Math.round(drawn.reduce((total, value, index) => total + Math.abs(value - model[index]), 0) * 50) / 100 : 1;
  }
  const areaRatio = drawnArea === 0 ? 0 : modelArea / drawnArea;

  const metrics: SourceFidelityMetrics = {
    wallPrecision: Math.round(wallPrecision * 100) / 100,
    wallRecall: Math.round(wallRecall * 100) / 100,
    footprintIoU: Math.round(footprintIoU * 100) / 100,
    largestDiscrepancyM2,
    facadeOpenings: { evidence: facade.length, matched, recall: facadeRecall === null ? null : Math.round(facadeRecall * 100) / 100 },
    distributionDistance,
    areaRatio: Math.round(areaRatio * 100) / 100,
    interiorOpenings: { evidence: interior.length, matched: interiorMatched, recall: interiorRecall === null ? null : Math.round(interiorRecall * 100) / 100 },
    labelsWithoutSpace,
  };
  const t = FIDELITY_THRESHOLDS;
  const percent = (value: number) => `${Math.round(value * 100)} %`;
  const reasons: string[] = [];
  if (wallPrecision < t.wallPrecision) reasons.push(`murs sans trait correspondant dans le plan : ${percent(1 - wallPrecision)} de leur surface`);
  if (wallRecall < t.wallRecall) reasons.push(`murs dessinés absents de la reconstruction : ${percent(1 - wallRecall)} de la masse de murs`);
  if (footprintIoU < t.footprintIoU) reasons.push(`enveloppe différente du plan : recouvrement ${percent(footprintIoU)}`);
  if (largestDiscrepancyM2 > t.discrepancyM2 && largestDiscrepancyM2 > drawnArea * cellM * cellM * t.discrepancyShare) reasons.push(`zone de ${largestDiscrepancyM2} m² inventée ou omise par rapport au plan`);
  if (facadeRecall !== null && facade.length >= t.minFacadeOpenings && facadeRecall < t.facadeOpeningRecall) reasons.push(`ouvertures de façade retrouvées : ${matched} sur ${facade.length}`);
  if (distributionDistance !== null && distributionDistance > t.distribution) reasons.push(`distribution intérieure différente du plan (écart ${percent(distributionDistance)})`);
  if (areaRatio < t.areaRatio[0] || areaRatio > t.areaRatio[1]) reasons.push(`surface d'emprise ${percent(areaRatio)} de celle du plan`);
  if (interiorRecall !== null && interior.length >= t.minInteriorOpenings && interiorRecall < t.interiorOpeningRecall) reasons.push(`ouvertures intérieures retrouvées : ${interiorMatched} sur ${interior.length}`);
  if (labelsWithoutSpace.length >= t.labelsWithoutSpace) reasons.push(`pièces nommées sur le plan sans espace reconstruit alors que leurs murs sont dessinés : ${labelsWithoutSpace.join(", ")}`);
  const status = reasons.length === 0 ? "faithful" : "mismatch";
  return {
    status,
    message: status === "faithful" ? "La reconstruction suit les murs, l'enveloppe et les ouvertures de façade du plan source." : FIDELITY_MISMATCH_MESSAGE,
    metrics,
    reasons,
    registration,
  };
}
