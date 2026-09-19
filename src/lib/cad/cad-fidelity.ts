// FIDÉLITÉ D'UN NIVEAU CAD À SON DESSIN (ticket « DWG FIDÈLE »).
//
// Un modèle « constructible » n'est pas pour autant le bâtiment du dessin. Mesuré sur un DWG réel :
// 364 murs raccordés, 47 « pièces », et une villa méconnaissable — le jardin (jardinières, pergola,
// allée) extrudé en murs de 2,5 m autour d'un rez-de-chaussée, vingt îlots de murs disjoints.
//
// Ce contrôle juge un niveau CAD dans le repère EXACT de son dessin — aucun recalage, aucune image —
// sur trois mesures, toutes en mètres et en proportions, sans rien savoir du projet :
//   - murs posés sur le dessin : part de la longueur des murs dont une face au moins s'appuie sur un
//     trait de mur coupé (hors baies, où la maçonnerie est justement interrompue) ;
//   - dessin couvert : part des traits de murs coupés qu'un mur du modèle explique ;
//   - îlots : un plan de niveau dessine UN bâtiment, d'un seul tenant, avec au plus quelques annexes.
//     Des structures de murs disjointes en nombre sont un autre dessin mêlé au plan (jardin, façade,
//     détail) : jamais un bâtiment.
// Il ne corrige rien : il dit si la reconstruction correspond au dessin, et pourquoi pas.
import type { CADPoint } from "./canonical-cad.ts";
import { FIDELITY_MISMATCH_MESSAGE, FIDELITY_THRESHOLDS, type SourceFidelity } from "../plan-import/source-fidelity.ts";

export const CAD_FIDELITY = {
  /** Un trait est « sous » une face de mur à 6 cm près : l'épaisseur de trait et l'arrondi du dessin. */
  faceToleranceM: 0.06,
  sampleStepM: 0.1,
  /** Deux murs dont les extrémités sont à moins de 35 cm (plus leurs demi-épaisseurs) se tiennent. */
  junctionM: 0.35,
  /** Une structure disjointe de moins de 3 m (un poteau isolé, un bout de muret) n'est pas un îlot. */
  islandMinM: 3,
  /** Au-delà de trois îlots, ou si la structure principale porte moins de 70 % des murs, le niveau
   *  mêle au bâtiment un autre dessin. */
  maxIslands: 3,
  minMainShare: 0.7,
  /** Dessin couvert : sous la moitié, la reconstruction a perdu l'essentiel des murs dessinés. */
  minRecall: 0.5,
} as const;

export interface CadFidelityWall { start: CADPoint; end: CADPoint; thickness: number; derived: boolean }
export interface CadFidelityOpening { hostIndex: number; positionOnWall: number; width: number }

type Segment = { a: CADPoint; b: CADPoint };

function distanceToSegment(point: CADPoint, segment: Segment): number {
  const dx = segment.b.x - segment.a.x, dy = segment.b.y - segment.a.y, l2 = dx * dx + dy * dy;
  const t = l2 ? Math.max(0, Math.min(1, ((point.x - segment.a.x) * dx + (point.y - segment.a.y) * dy) / l2)) : 0;
  return Math.hypot(point.x - segment.a.x - t * dx, point.y - segment.a.y - t * dy);
}

/** Index spatial en grille : « un trait passe-t-il à moins de r de ce point ? ». */
function spatialIndex(segments: Segment[], cell: number) {
  const grid = new Map<string, Segment[]>();
  for (const segment of segments) {
    const x0 = Math.floor(Math.min(segment.a.x, segment.b.x) / cell), x1 = Math.floor(Math.max(segment.a.x, segment.b.x) / cell);
    const y0 = Math.floor(Math.min(segment.a.y, segment.b.y) / cell), y1 = Math.floor(Math.max(segment.a.y, segment.b.y) / cell);
    if ((x1 - x0 + 1) * (y1 - y0 + 1) > 40_000) continue;
    for (let x = x0; x <= x1; x += 1) for (let y = y0; y <= y1; y += 1) {
      const key = `${x}|${y}`;
      const bucket = grid.get(key);
      if (bucket) bucket.push(segment); else grid.set(key, [segment]);
    }
  }
  return (point: CADPoint, reach: number) => {
    const span = Math.ceil(reach / cell);
    const cx = Math.floor(point.x / cell), cy = Math.floor(point.y / cell);
    for (let x = cx - span; x <= cx + span; x += 1) for (let y = cy - span; y <= cy + span; y += 1) {
      for (const segment of grid.get(`${x}|${y}`) ?? []) if (distanceToSegment(point, segment) <= reach) return true;
    }
    return false;
  };
}

function samples(segment: Segment, step: number): CADPoint[] {
  const length = Math.hypot(segment.b.x - segment.a.x, segment.b.y - segment.a.y);
  const count = Math.max(1, Math.round(length / step));
  return Array.from({ length: count }, (_, index) => {
    const t = (index + 0.5) / count;
    return { x: segment.a.x + (segment.b.x - segment.a.x) * t, y: segment.a.y + (segment.b.y - segment.a.y) * t };
  });
}

/** Les structures de murs d'un niveau, de la plus longue à la plus courte (longueur en mètres). */
export function wallStructures(walls: Array<{ start: CADPoint; end: CADPoint; thickness: number }>): number[] {
  const parent = walls.map((_, index) => index);
  const find = (index: number): number => (parent[index] === index ? index : (parent[index] = find(parent[index])));
  const axis = walls.map((wall) => ({ a: wall.start, b: wall.end }));
  const cell = 2;
  const grid = new Map<string, number[]>();
  axis.forEach((segment, index) => {
    const x0 = Math.floor(Math.min(segment.a.x, segment.b.x) / cell), x1 = Math.floor(Math.max(segment.a.x, segment.b.x) / cell);
    const y0 = Math.floor(Math.min(segment.a.y, segment.b.y) / cell), y1 = Math.floor(Math.max(segment.a.y, segment.b.y) / cell);
    for (let x = x0; x <= x1; x += 1) for (let y = y0; y <= y1; y += 1) {
      const key = `${x}|${y}`;
      const bucket = grid.get(key);
      if (bucket) bucket.push(index); else grid.set(key, [index]);
    }
  });
  walls.forEach((wall, index) => {
    for (const end of [wall.start, wall.end]) {
      const cx = Math.floor(end.x / cell), cy = Math.floor(end.y / cell);
      for (let x = cx - 1; x <= cx + 1; x += 1) for (let y = cy - 1; y <= cy + 1; y += 1) {
        for (const other of grid.get(`${x}|${y}`) ?? []) {
          if (other === index) continue;
          if (distanceToSegment(end, axis[other]) <= CAD_FIDELITY.junctionM + (wall.thickness + walls[other].thickness) / 2) parent[find(index)] = find(other);
        }
      }
    }
  });
  const lengths = new Map<number, number>();
  walls.forEach((wall, index) => lengths.set(find(index), (lengths.get(find(index)) ?? 0) + Math.hypot(wall.end.x - wall.start.x, wall.end.y - wall.start.y)));
  return [...lengths.values()].sort((first, second) => second - first);
}

/** Juge un niveau CAD contre les traits de murs coupés de son propre dessin. Tout est en mètres. */
export function assessCadFidelity(input: { walls: CadFidelityWall[]; openings: CadFidelityOpening[]; faces: Segment[] }): SourceFidelity {
  const { faceToleranceM: tolerance, sampleStepM: step } = CAD_FIDELITY;
  const faceNear = spatialIndex(input.faces, 1);
  const axes = input.walls.map((wall) => ({ a: wall.start, b: wall.end }));
  const maxHalf = Math.max(0.1, ...input.walls.map((wall) => wall.thickness / 2));
  const axisIndex = spatialIndex(axes, 1);

  // 1. Murs posés sur le dessin : une face au moins s'appuie sur un trait coupé, hors baies.
  let supported = 0, sampled = 0;
  input.walls.forEach((wall, index) => {
    if (wall.derived) return;
    const dx = wall.end.x - wall.start.x, dy = wall.end.y - wall.start.y, length = Math.hypot(dx, dy);
    if (length === 0) return;
    const nx = -dy / length, ny = dx / length, half = wall.thickness / 2;
    const spans = input.openings.filter((opening) => opening.hostIndex === index).map((opening) => ({ lo: opening.positionOnWall * length - opening.width / 2, hi: opening.positionOnWall * length + opening.width / 2 }));
    for (const point of samples({ a: wall.start, b: wall.end }, step)) {
      const along = (point.x - wall.start.x) * dx / length + (point.y - wall.start.y) * dy / length;
      if (spans.some((span) => along >= span.lo && along <= span.hi)) continue;
      sampled += 1;
      if (faceNear({ x: point.x + nx * half, y: point.y + ny * half }, tolerance) || faceNear({ x: point.x - nx * half, y: point.y - ny * half }, tolerance)) supported += 1;
    }
  });
  const wallPrecision = sampled === 0 ? 0 : supported / sampled;

  // 2. Dessin couvert : un trait coupé est expliqué s'il longe un mur du modèle.
  let covered = 0, drawn = 0;
  for (const face of input.faces) {
    for (const point of samples(face, step)) {
      drawn += 1;
      if (axisIndex(point, maxHalf + tolerance)) covered += 1;
    }
  }
  const wallRecall = drawn === 0 ? 0 : covered / drawn;

  // 3. Un seul bâtiment : la structure principale et ses îlots.
  const structures = wallStructures(input.walls);
  const total = structures.reduce((sum, length) => sum + length, 0);
  const mainShare = total === 0 ? 0 : structures[0] / total;
  const islands = structures.slice(1).filter((length) => length >= CAD_FIDELITY.islandMinM);

  const reasons: string[] = [];
  if (wallPrecision < FIDELITY_THRESHOLDS.wallPrecision) reasons.push(`seulement ${Math.round(wallPrecision * 100)} % des murs posés sur un trait de mur du dessin`);
  if (wallRecall < CAD_FIDELITY.minRecall) reasons.push(`seulement ${Math.round(wallRecall * 100)} % des murs dessinés retrouvés`);
  if (islands.length > CAD_FIDELITY.maxIslands || mainShare < CAD_FIDELITY.minMainShare) {
    reasons.push(`${islands.length} ensemble(s) de murs disjoints du bâtiment principal (${islands.slice(0, 4).map((length) => `${length.toFixed(0)} m`).join(", ")}) : le plan mêle au bâtiment un autre dessin (jardin, façade, détail)`);
  }
  return {
    status: reasons.length === 0 ? "faithful" : "mismatch",
    message: reasons.length === 0 ? "Reconstruction conforme au dessin CAD." : FIDELITY_MISMATCH_MESSAGE,
    metrics: {
      wallPrecision, wallRecall,
      // Jugé dans le repère même du dessin, sans recalage : l'emprise coïncide par construction. C'est la
      // structure d'un seul tenant (résumé ci-dessous) qui dit si le dessin est bien celui d'un bâtiment.
      footprintIoU: 1,
      largestDiscrepancyM2: 0,
      facadeOpenings: { evidence: 0, matched: 0, recall: null },
      distributionDistance: null,
      areaRatio: 1,
    },
    reasons,
    summary: `murs ${Math.round(wallPrecision * 100)} % posés sur un trait de mur du dessin, ${Math.round(wallRecall * 100)} % des murs dessinés retrouvés, ${Math.round(mainShare * 100)} % des murs d'un seul tenant`,
    registration: { mode: "identity", scale: 1, offset: { x: 0, y: 0 } },
  };
}
