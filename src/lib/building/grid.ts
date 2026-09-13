// OPÉRATIONS SUR GRILLE, en mètres.
//
// Les emprises de bâtiment ne se calculent pas bien sur des segments : deux murs qui s'arrêtent à
// la face l'un de l'autre, une cloison qui ne touche pas tout à fait, un patio fermé — autant de
// cas où la topologie exacte échoue. Une grille fine (10 cm) tolère ces écarts et rend les
// opérations booléennes triviales : fermeture, intérieur/extérieur, différence entre deux étages.
// Le résultat est rendu en contours simplifiés, jamais en cellules.
import type { Coordinate } from "../../types";
import type { PlanBounds } from "./building-model.ts";

export interface Grid {
  minX: number;
  minY: number;
  cell: number;
  cols: number;
  rows: number;
}

/** Nombre maximal de cellules : au-delà, la taille de cellule est augmentée. Un bâtiment de
 *  200 × 200 m tient à 10 cm ; un site plus vaste perd en finesse, jamais en justesse. */
const MAX_CELLS = 4_000_000;

export function createGrid(bounds: PlanBounds, cell: number, margin: number): Grid {
  const width = bounds.maxX - bounds.minX + margin * 2;
  const height = bounds.maxY - bounds.minY + margin * 2;
  let size = cell;
  while ((width / size) * (height / size) > MAX_CELLS) size *= 1.5;
  return { minX: bounds.minX - margin, minY: bounds.minY - margin, cell: size, cols: Math.max(3, Math.ceil(width / size) + 1), rows: Math.max(3, Math.ceil(height / size) + 1) };
}

export const gridIndex = (grid: Grid, col: number, row: number): number => row * grid.cols + col;

/** Marque les cellules à moins de `radius` du segment [a, b]. */
export function stampSegment(grid: Grid, mask: Uint8Array, a: Coordinate, b: Coordinate, radius: number): void {
  const minCol = Math.max(0, Math.floor((Math.min(a.x, b.x) - radius - grid.minX) / grid.cell));
  const maxCol = Math.min(grid.cols - 1, Math.ceil((Math.max(a.x, b.x) + radius - grid.minX) / grid.cell));
  const minRow = Math.max(0, Math.floor((Math.min(a.y, b.y) - radius - grid.minY) / grid.cell));
  const maxRow = Math.min(grid.rows - 1, Math.ceil((Math.max(a.y, b.y) + radius - grid.minY) / grid.cell));
  const dx = b.x - a.x, dy = b.y - a.y;
  const lengthSquared = dx * dx + dy * dy;
  // Une cellule est marquée quand son CENTRE est à portée : l'emprise s'arrête à la face, sans la
  // demi-cellule de trop qui élargissait chaque dalle de 5 cm par côté.
  const reach = radius;
  for (let row = minRow; row <= maxRow; row += 1) {
    const y = grid.minY + (row + 0.5) * grid.cell;
    for (let col = minCol; col <= maxCol; col += 1) {
      const x = grid.minX + (col + 0.5) * grid.cell;
      const t = lengthSquared === 0 ? 0 : Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / lengthSquared));
      if (Math.hypot(x - (a.x + dx * t), y - (a.y + dy * t)) <= reach) mask[gridIndex(grid, col, row)] = 1;
    }
  }
}

/** Marque les cellules dont le centre est dans le polygone (règle pair-impair, trous compris). */
export function stampPolygon(grid: Grid, mask: Uint8Array, rings: Coordinate[][]): void {
  const all = rings.flat();
  if (all.length === 0) return;
  const minRow = Math.max(0, Math.floor((Math.min(...all.map((p) => p.y)) - grid.minY) / grid.cell));
  const maxRow = Math.min(grid.rows - 1, Math.ceil((Math.max(...all.map((p) => p.y)) - grid.minY) / grid.cell));
  for (let row = minRow; row <= maxRow; row += 1) {
    const y = grid.minY + (row + 0.5) * grid.cell;
    const crossings: number[] = [];
    for (const ring of rings) {
      for (let index = 0, previous = ring.length - 1; index < ring.length; previous = index++) {
        const p = ring[previous], q = ring[index];
        if ((p.y > y) !== (q.y > y)) crossings.push(p.x + ((y - p.y) * (q.x - p.x)) / (q.y - p.y));
      }
    }
    crossings.sort((first, second) => first - second);
    for (let pair = 0; pair + 1 < crossings.length; pair += 2) {
      const from = Math.max(0, Math.ceil((crossings[pair] - grid.minX) / grid.cell - 0.5));
      const to = Math.min(grid.cols - 1, Math.floor((crossings[pair + 1] - grid.minX) / grid.cell - 0.5));
      for (let col = from; col <= to; col += 1) mask[gridIndex(grid, col, row)] = 1;
    }
  }
}

/** Cellules libres atteignables depuis le bord de la grille (4-connexité) : l'extérieur. */
export function outsideOf(grid: Grid, walls: Uint8Array): Uint8Array {
  const outside = new Uint8Array(grid.cols * grid.rows);
  const stack: number[] = [];
  const push = (col: number, row: number) => {
    const index = gridIndex(grid, col, row);
    if (walls[index] || outside[index]) return;
    outside[index] = 1;
    stack.push(index);
  };
  for (let col = 0; col < grid.cols; col += 1) { push(col, 0); push(col, grid.rows - 1); }
  for (let row = 0; row < grid.rows; row += 1) { push(0, row); push(grid.cols - 1, row); }
  while (stack.length > 0) {
    const index = stack.pop() as number;
    const col = index % grid.cols, row = (index - col) / grid.cols;
    if (col > 0) push(col - 1, row);
    if (col < grid.cols - 1) push(col + 1, row);
    if (row > 0) push(col, row - 1);
    if (row < grid.rows - 1) push(col, row + 1);
  }
  return outside;
}

/** Distance (en cellules, métrique de chanfrein 3-4 divisée par 3) de chaque cellule à la
 *  cellule de valeur 0 la plus proche. */
function chamferDistance(grid: Grid, mask: Uint8Array): Float32Array {
  const { cols, rows } = grid;
  const distance = new Float32Array(cols * rows);
  const far = cols + rows;
  for (let index = 0; index < distance.length; index += 1) distance[index] = mask[index] ? far : 0;
  for (let row = 0; row < rows; row += 1) {
    for (let col = 0; col < cols; col += 1) {
      const index = row * cols + col;
      if (distance[index] === 0) continue;
      let best = distance[index];
      if (col > 0) best = Math.min(best, distance[index - 1] + 1);
      if (row > 0) best = Math.min(best, distance[index - cols] + 1);
      if (col > 0 && row > 0) best = Math.min(best, distance[index - cols - 1] + 4 / 3);
      if (col < cols - 1 && row > 0) best = Math.min(best, distance[index - cols + 1] + 4 / 3);
      distance[index] = best;
    }
  }
  for (let row = rows - 1; row >= 0; row -= 1) {
    for (let col = cols - 1; col >= 0; col -= 1) {
      const index = row * cols + col;
      if (distance[index] === 0) continue;
      let best = distance[index];
      if (col < cols - 1) best = Math.min(best, distance[index + 1] + 1);
      if (row < rows - 1) best = Math.min(best, distance[index + cols] + 1);
      if (col < cols - 1 && row < rows - 1) best = Math.min(best, distance[index + cols + 1] + 4 / 3);
      if (col > 0 && row < rows - 1) best = Math.min(best, distance[index + cols - 1] + 4 / 3);
      distance[index] = best;
    }
  }
  return distance;
}

/** Érosion d'un masque de `radius` mètres. */
export function erode(grid: Grid, mask: Uint8Array, radius: number): Uint8Array {
  if (radius <= 0) return mask.slice();
  const distance = chamferDistance(grid, mask);
  const limit = radius / grid.cell;
  const result = new Uint8Array(mask.length);
  for (let index = 0; index < mask.length; index += 1) result[index] = distance[index] > limit ? 1 : 0;
  return result;
}

/** Dilatation d'un masque de `radius` mètres. */
export function dilate(grid: Grid, mask: Uint8Array, radius: number): Uint8Array {
  if (radius <= 0) return mask.slice();
  const inverse = new Uint8Array(mask.length);
  for (let index = 0; index < mask.length; index += 1) inverse[index] = mask[index] ? 0 : 1;
  const eroded = erode(grid, inverse, radius);
  const result = new Uint8Array(mask.length);
  for (let index = 0; index < mask.length; index += 1) result[index] = eroded[index] ? 0 : 1;
  return result;
}

/** Composantes 4-connexes d'un masque, avec leur nombre de cellules. */
export function maskComponents(grid: Grid, mask: Uint8Array): Array<{ cells: number[] }> {
  const label = new Int32Array(mask.length).fill(-1);
  const result: Array<{ cells: number[] }> = [];
  for (let start = 0; start < mask.length; start += 1) {
    if (!mask[start] || label[start] >= 0) continue;
    const cells: number[] = [];
    const stack = [start];
    label[start] = result.length;
    while (stack.length > 0) {
      const index = stack.pop() as number;
      cells.push(index);
      const col = index % grid.cols, row = (index - col) / grid.cols;
      const neighbours = [col > 0 ? index - 1 : -1, col < grid.cols - 1 ? index + 1 : -1, row > 0 ? index - grid.cols : -1, row < grid.rows - 1 ? index + grid.cols : -1];
      for (const next of neighbours) {
        if (next < 0 || !mask[next] || label[next] >= 0) continue;
        label[next] = result.length;
        stack.push(next);
      }
    }
    result.push({ cells });
  }
  return result;
}

export function signedRingArea(points: Coordinate[]): number {
  let total = 0;
  for (let index = 0; index < points.length; index += 1) {
    const a = points[index], b = points[(index + 1) % points.length];
    total += a.x * b.y - b.x * a.y;
  }
  return total / 2;
}

export function pointInRing(point: Coordinate, ring: Coordinate[]): boolean {
  let inside = false;
  for (let index = 0, previous = ring.length - 1; index < ring.length; previous = index++) {
    const a = ring[previous], b = ring[index];
    if ((b.y > point.y) !== (a.y > point.y) && point.x < ((a.x - b.x) * (point.y - b.y)) / (a.y - b.y) + b.x) inside = !inside;
  }
  return inside;
}

function perpendicularDistance(point: Coordinate, a: Coordinate, b: Coordinate): number {
  const dx = b.x - a.x, dy = b.y - a.y;
  const length = Math.hypot(dx, dy);
  if (length === 0) return Math.hypot(point.x - a.x, point.y - a.y);
  return Math.abs(dx * (a.y - point.y) - dy * (a.x - point.x)) / length;
}

function simplifyOpen(points: Coordinate[], epsilon: number): Coordinate[] {
  if (points.length <= 2) return points;
  let worst = 0, at = 0;
  for (let index = 1; index < points.length - 1; index += 1) {
    const distance = perpendicularDistance(points[index], points[0], points[points.length - 1]);
    if (distance > worst) { worst = distance; at = index; }
  }
  if (worst <= epsilon) return [points[0], points[points.length - 1]];
  return [...simplifyOpen(points.slice(0, at + 1), epsilon).slice(0, -1), ...simplifyOpen(points.slice(at), epsilon)];
}

/** Douglas-Peucker sur un anneau fermé. */
export function simplifyRing(ring: Coordinate[], epsilon: number): Coordinate[] {
  if (ring.length <= 4) return ring;
  let far = 0, farDistance = -1;
  for (let index = 1; index < ring.length; index += 1) {
    const distance = Math.hypot(ring[index].x - ring[0].x, ring[index].y - ring[0].y);
    if (distance > farDistance) { farDistance = distance; far = index; }
  }
  const first = simplifyOpen(ring.slice(0, far + 1), epsilon);
  const second = simplifyOpen([...ring.slice(far), ring[0]], epsilon);
  const merged = [...first.slice(0, -1), ...second.slice(0, -1)];
  return merged.length >= 3 ? merged : ring;
}

/** Contours d'un masque : anneaux extérieurs (aire positive) et trous (aire négative), en
 *  mètres, simplifiés à `epsilon`. Un anneau est orienté intérieur à gauche. */
export function traceRings(grid: Grid, mask: Uint8Array, epsilon: number): { outers: Coordinate[][]; holes: Coordinate[][] } {
  const inside = (col: number, row: number) => col >= 0 && row >= 0 && col < grid.cols && row < grid.rows && mask[gridIndex(grid, col, row)] === 1;
  const key = (col: number, row: number) => col * (grid.rows + 1) + row;
  const outgoing = new Map<number, Array<[number, number, number, number]>>();
  const add = (c0: number, r0: number, c1: number, r1: number) => {
    const list = outgoing.get(key(c0, r0));
    if (list) list.push([c0, r0, c1, r1]); else outgoing.set(key(c0, r0), [[c0, r0, c1, r1]]);
  };
  for (let row = 0; row < grid.rows; row += 1) {
    for (let col = 0; col < grid.cols; col += 1) {
      if (!inside(col, row)) continue;
      if (!inside(col, row - 1)) add(col, row, col + 1, row);
      if (!inside(col + 1, row)) add(col + 1, row, col + 1, row + 1);
      if (!inside(col, row + 1)) add(col + 1, row + 1, col, row + 1);
      if (!inside(col - 1, row)) add(col, row + 1, col, row);
    }
  }
  const outers: Coordinate[][] = [];
  const holes: Coordinate[][] = [];
  for (const [startKey, list] of outgoing) {
    while (list.length > 0) {
      const first = list.pop() as [number, number, number, number];
      const ring: Array<[number, number]> = [[first[0], first[1]]];
      let current = first;
      let guard = 0;
      while (guard++ < 10_000_000) {
        const nextKey = key(current[2], current[3]);
        if (nextKey === startKey && ring.length > 1 && (outgoing.get(nextKey)?.length ?? 0) === 0) break;
        const candidates = outgoing.get(nextKey);
        if (!candidates || candidates.length === 0) break;
        // Au point-selle (deux cellules pleines en diagonale), on tourne à DROITE : les deux
        // cellules restent deux contours distincts, jamais un contour qui se recoupe.
        const dx = current[2] - current[0], dy = current[3] - current[1];
        const rank = (edge: [number, number, number, number]) => {
          const ex = edge[2] - edge[0], ey = edge[3] - edge[1];
          const cross = dx * ey - dy * ex;
          return cross < 0 ? 0 : cross === 0 ? 1 : 2;
        };
        candidates.sort((a, b) => rank(b) - rank(a));
        current = candidates.pop() as [number, number, number, number];
        ring.push([current[0], current[1]]);
        if (key(current[2], current[3]) === startKey && (outgoing.get(startKey)?.length ?? 0) === 0) break;
      }
      if (ring.length < 4) continue;
      const points = ring.map(([col, row]) => ({ x: grid.minX + col * grid.cell, y: grid.minY + row * grid.cell }));
      const simplified = simplifyRing(points, epsilon);
      const area = signedRingArea(simplified);
      if (Math.abs(area) < grid.cell * grid.cell * 2) continue;
      (area > 0 ? outers : holes).push(simplified);
    }
  }
  return { outers, holes };
}

/** Surface d'un masque, en m². */
export const maskArea = (grid: Grid, mask: Uint8Array): number => mask.reduce((total, value) => total + value, 0) * grid.cell * grid.cell;
