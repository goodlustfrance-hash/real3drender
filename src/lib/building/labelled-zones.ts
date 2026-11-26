// ESPACES OUVERTS NOMMÉS PAR LE PLAN.
//
// Une pièce se déduit de murs qui la FERMENT. Or les grands espaces d'un restaurant, d'un commerce
// ou d'un plateau — la salle, la cuisine ouverte, la véranda — ne sont fermés par rien : une file
// de poteaux, une cloison qui s'arrête, un passage sans porte. Le plan les nomme pourtant en toutes
// lettres (« Restaurant 237 m² », « Cuisine »), et sans eux le bâtiment n'avait pour pièces que ses
// cabines de toilettes.
//
// Ce module ne ferme aucun mur et n'en invente aucun. Il part de ce qui est SÛR — l'emprise du
// niveau, ses murs, ses pièces déjà fermées, et la position de chaque nom écrit — et attribue
// chaque point libre de l'emprise au nom le plus proche EN CONTOURNANT LES MURS (distance de
// parcours, pas à vol d'oiseau). Un mur plein sépare donc deux espaces exactement là où il est ;
// là où rien ne les sépare, la limite tombe à mi-chemin et le contour est dit « à confirmer ».
import type { Coordinate, Room, Wall } from "../../types";
import { gridIndex, stampPolygon, stampSegment, traceRings, signedRingArea, type Grid } from "./grid.ts";

export interface ZoneLabel { text: string; point: Coordinate }

/** En deçà, ce n'est pas un espace : un recoin que le nom d'à côté n'a pas atteint. */
const MIN_ZONE_M2 = 6;
const SIMPLIFY_M = 0.12;
/** Portée à laquelle un nom écrit sur un trait de mur retrouve l'espace libre voisin. */
const SEED_REACH_M = 0.6;
export const LABELLED_ZONE_NOTE = "espace ouvert délimité autour du nom écrit sur le plan — contour à confirmer";

export interface LabelledZoneInput {
  grid: Grid;
  /** Emprise du niveau sur la grille (mètres). */
  footprint: Uint8Array;
  walls: Wall[];
  /** Pièces déjà fermées du niveau : elles ne sont ni recouvertes ni renommées. */
  rooms: Room[];
  labels: ZoneLabel[];
  levelId: string;
  /** Mètres par unité du plan. */
  metre: number;
  /** Les traits du dessin source (unités du plan) : ils servent à suivre le TRAIT DE RAPPEL d'un nom
   *  écrit hors du plan, dans un encadré, jusqu'à l'espace qu'il désigne. */
  paths?: Coordinate[][];
}

/** Portée autour d'un nom sans encadré où peut partir son trait de rappel. */
const LEADER_START_M = 1.5;
const MIN_LEADER_M = 1;
const MAX_LEADER_M = 30;
const MAX_CALLOUT_DIAGONAL_M = 15;

export function labelledZones(input: LabelledZoneInput): Room[] {
  const { grid, footprint, metre } = input;
  if (input.labels.length === 0) return [];
  const size = grid.cols * grid.rows;
  const toMetres = (point: Coordinate): Coordinate => ({ x: point.x * metre, y: point.y * metre });
  // Ce qui arrête le parcours : les murs (une cellule et demie au moins, pour qu'aucun mur fin ou
  // oblique ne laisse passer en diagonale) et les pièces déjà fermées.
  const blocked = new Uint8Array(size);
  for (const wall of input.walls) {
    const half = ((wall.thickness ?? wall.estimatedThickness ?? 0.15 / metre) * metre) / 2;
    stampSegment(grid, blocked, toMetres(wall.start), toMetres(wall.end), Math.max(half, grid.cell * 0.75));
  }
  for (const room of input.rooms) if (room.polygon && room.polygon.length >= 3) stampPolygon(grid, blocked, [room.polygon.map(toMetres)]);
  const free = (index: number) => footprint[index] === 1 && blocked[index] === 0;

  const cellOf = (point: { x: number; y: number }): { col: number; row: number } => ({ col: Math.floor((point.x - grid.minX) / grid.cell), row: Math.floor((point.y - grid.minY) / grid.cell) });
  const valid = (col: number, row: number) => col >= 0 && row >= 0 && col < grid.cols && row < grid.rows;
  const owner = new Int16Array(size).fill(-1);
  const queue: number[] = [];
  const seeded: ZoneLabel[] = [];
  // Le nom est souvent écrit à cheval sur un trait : on prend la cellule libre la plus proche.
  const nearestFree = (point: Coordinate): number => {
    const at = cellOf(point);
    let best = -1, bestDistance = Infinity;
    const reach = Math.ceil(SEED_REACH_M / grid.cell);
    for (let dr = -reach; dr <= reach; dr += 1) for (let dc = -reach; dc <= reach; dc += 1) {
      const col = at.col + dc, row = at.row + dr;
      if (!valid(col, row)) continue;
      const index = gridIndex(grid, col, row);
      const distance = dc * dc + dr * dr;
      if (free(index) && owner[index] === -1 && distance < bestDistance) { best = index; bestDistance = distance; }
    }
    return best;
  };
  // UN NOM ÉCRIT HORS DU PLAN, DANS UN ENCADRÉ, DÉSIGNE SON ESPACE PAR UN TRAIT DE RAPPEL. Sur une
  // planche technique chargée, « CUISINE 54 m² » est reporté en marge et une flèche pointe dans la
  // cuisine : pris à sa position écrite, le nom tombait hors du bâtiment et la cuisine n'existait
  // pas. Le trait suivi part de l'encadré du nom (à défaut, de son voisinage immédiat) et sa
  // pointe tombe dans un espace libre du niveau ; rien n'est déduit quand aucun trait ne le fait.
  const paths = (input.paths ?? []).filter((path) => path.length >= 2).map((path) => path.map(toMetres));
  const leaderTarget = (point: Coordinate): Coordinate | null => {
    const boxes = paths.flatMap((path) => {
      const ring = path.length === 5 && Math.hypot(path[0].x - path[4].x, path[0].y - path[4].y) < 1e-6 ? path.slice(0, 4) : path;
      if (ring.length !== 4) return [];
      const xs = ring.map((corner) => corner.x), ys = ring.map((corner) => corner.y);
      const box = { minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys) };
      const diagonal = Math.hypot(box.maxX - box.minX, box.maxY - box.minY);
      return diagonal <= MAX_CALLOUT_DIAGONAL_M && point.x >= box.minX && point.x <= box.maxX && point.y >= box.minY && point.y <= box.maxY ? [{ box, diagonal }] : [];
    }).sort((first, second) => first.diagonal - second.diagonal);
    const callout = boxes[0]?.box;
    const near = (candidate: Coordinate) => callout
      ? candidate.x >= callout.minX - 0.3 && candidate.x <= callout.maxX + 0.3 && candidate.y >= callout.minY - 0.3 && candidate.y <= callout.maxY + 0.3
      : Math.hypot(candidate.x - point.x, candidate.y - point.y) <= LEADER_START_M;
    let target: Coordinate | null = null, longest = 0;
    for (const path of paths) {
      const first = path[0], last = path[path.length - 1];
      let length = 0;
      for (let index = 1; index < path.length; index += 1) length += Math.hypot(path[index].x - path[index - 1].x, path[index].y - path[index - 1].y);
      if (length < MIN_LEADER_M || length > MAX_LEADER_M || length <= longest) continue;
      for (const [from, to] of [[first, last], [last, first]] as const) {
        if (!near(from) || near(to) || nearestFree(to) === -1) continue;
        target = to; longest = length;
      }
    }
    return target;
  };
  for (const label of input.labels) {
    const written = toMetres(label.point);
    let best = nearestFree(written);
    if (best === -1) { const pointed = leaderTarget(written); if (pointed) best = nearestFree(pointed); }
    if (best === -1) continue;
    owner[best] = seeded.length;
    seeded.push(label);
    queue.push(best);
  }
  if (seeded.length === 0) return [];
  // Parcours en largeur depuis tous les noms à la fois : chaque cellule libre revient au nom qui
  // l'atteint le premier.
  for (let head = 0; head < queue.length; head += 1) {
    const index = queue[head];
    const col = index % grid.cols, row = (index - col) / grid.cols;
    for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const nextCol = col + dc, nextRow = row + dr;
      if (!valid(nextCol, nextRow)) continue;
      const next = gridIndex(grid, nextCol, nextRow);
      if (owner[next] !== -1 || !free(next)) continue;
      owner[next] = owner[index];
      queue.push(next);
    }
  }

  const zones: Room[] = [];
  seeded.forEach((label, zone) => {
    const mask = new Uint8Array(size);
    let cells = 0;
    for (let index = 0; index < size; index += 1) if (owner[index] === zone) { mask[index] = 1; cells += 1; }
    const area = cells * grid.cell * grid.cell;
    if (area < MIN_ZONE_M2) return;
    const outer = traceRings(grid, mask, SIMPLIFY_M).outers.sort((first, second) => Math.abs(signedRingArea(second)) - Math.abs(signedRingArea(first)))[0];
    if (!outer || outer.length < 3) return;
    const polygon = outer.map((point) => ({ x: Math.round((point.x / metre) * 1000) / 1000, y: Math.round((point.y / metre) * 1000) / 1000, space: "plan" as const }));
    zones.push({
      id: `zone-${input.levelId}-${zone}-${Math.round(label.point.x * 20)}-${Math.round(label.point.y * 20)}`,
      name: label.text, type: "unknown", levelId: input.levelId, polygon,
      estimatedArea: Math.round(area * 10) / 10, position: { ...label.point, space: "plan" as const },
      confidence: 0.6, provenance: { source: "computed", provider: "cad-supports" },
      reconstructionStatus: "needs_confirmation", reconstructionNote: LABELLED_ZONE_NOTE,
    } as Room);
  });
  return zones;
}
