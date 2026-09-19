import { createGrid, stampPolygon, outsideOf, maskComponents, traceRings, erode } from "../building/grid.ts";
import type { Room, Wall, Opening, PlanUnit } from '../../types/index.ts';
import type { UnresolvedElement } from '../building/building-model.ts';
import { toMeters } from '../3d/coordinates.ts';
import { reconnectWalls } from '../building/wall-topology.ts';

export interface CadPerimeter {
  status: 'resolved' | 'needs_confirmation';
  polygon: Array<{ x: number; y: number }>;
  wallIds: string[];
  reason: string;
}
type Point = { x: number; y: number };
const cross = (a: Point, b: Point) => a.x * b.y - a.y * b.x;
const sub = (a: Point, b: Point): Point => ({ x: a.x - b.x, y: a.y - b.y });
const area = (p: Point[]) => p.reduce((a, q, i) => a + cross(q, p[(i + 1) % p.length]), 0) / 2;
/** Emprise d'une liste de points, par boucle : `Math.min(...)` déborde la pile sur un grand plan. */
const boundsOfPoints = (points: Point[]) => {
  const bounds = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
  for (const p of points) { if (p.x < bounds.minX) bounds.minX = p.x; if (p.x > bounds.maxX) bounds.maxX = p.x; if (p.y < bounds.minY) bounds.minY = p.y; if (p.y > bounds.maxY) bounds.maxY = p.y; }
  return bounds;
};

/** Inspect the exterior face of the main connected wall component, in metres.
 * Supports remain continuous through their hosted openings. Reuse the building's
 * thickness-bounded junction rules, then split crossings and walk oriented faces.
 * Neither a bounding rectangle nor a longest-wall test establishes an envelope. */
function axisPerimeter(input: Wall[]): CadPerimeter {
  const fail = (reason: string): CadPerimeter => ({ status: 'needs_confirmation', polygon: [], wallIds: [], reason });
  if (input.length < 3) return fail('moins de trois supports de mur');
  const walls = reconnectWalls(input, [], 'm').walls;
  const points: Point[] = [];
  const node = (p: Point) => {
    const found = points.findIndex(q => Math.hypot(p.x - q.x, p.y - q.y) < 0.002);
    if (found >= 0) return found;
    points.push(p); return points.length - 1;
  };
  const cuts = walls.map(w => [{ t: 0, n: node(w.start) }, { t: 1, n: node(w.end) }]);
  for (let i = 0; i < walls.length; i++) for (let j = i + 1; j < walls.length; j++) {
    const a = walls[i], b = walls[j], u = sub(a.end, a.start), v = sub(b.end, b.start), offset = sub(b.start, a.start);
    const denominator = cross(u, v);
    if (Math.abs(denominator) > 1e-9) {
      const t = cross(offset, v) / denominator, s = cross(offset, u) / denominator;
      if (t < -1e-6 || t > 1 + 1e-6 || s < -1e-6 || s > 1 + 1e-6) continue;
      const n = node({ x: a.start.x + t * u.x, y: a.start.y + t * u.y });
      cuts[i].push({ t, n }); cuts[j].push({ t: s, n });
    } else {
      for (const [wi, other] of [[i, j], [j, i]]) {
        const w = walls[wi], delta = sub(w.end, w.start), l2 = delta.x ** 2 + delta.y ** 2;
        if (!l2) continue;
        for (const p of [walls[other].start, walls[other].end]) {
          const d = sub(p, w.start), t = (d.x * delta.x + d.y * delta.y) / l2;
          if (t > 0 && t < 1 && Math.abs(cross(delta, d)) / Math.sqrt(l2) < 0.002) cuts[wi].push({ t, n: node(p) });
        }
      }
    }
  }
  const neighbours = new Map<number, Set<number>>();
  const source = new Map<string, Set<string>>();
  const key = (a: number, b: number) => `${Math.min(a, b)}:${Math.max(a, b)}`;
  cuts.forEach((list, i) => {
    list.sort((a, b) => a.t - b.t);
    for (let j = 1; j < list.length; j++) {
      const a = list[j - 1].n, b = list[j].n;
      if (a === b) continue;
      for (const [from, to] of [[a, b], [b, a]]) { const set = neighbours.get(from) ?? new Set(); set.add(to); neighbours.set(from, set); }
      const k = key(a, b), ids = source.get(k) ?? new Set(); ids.add(walls[i].id); source.set(k, ids);
    }
  });
  const seen = new Set<number>(), components: Array<{ nodes: Set<number>; length: number }> = [];
  for (const start of neighbours.keys()) {
    if (seen.has(start)) continue;
    const nodes = new Set<number>(), queue = [start]; let length = 0;
    while (queue.length) {
      const n = queue.pop()!; if (seen.has(n)) continue;
      seen.add(n); nodes.add(n);
      for (const other of neighbours.get(n) ?? []) { length += Math.hypot(points[n].x - points[other].x, points[n].y - points[other].y) / 2; if (!seen.has(other)) queue.push(other); }
    }
    components.push({ nodes, length });
  }
  components.sort((a, b) => b.length - a.length);
  const main = components[0]; if (!main) return fail('aucune composante de supports');
  const sorted = new Map([...neighbours].map(([n, others]) => [n, [...others].sort((a, b) => Math.atan2(points[a].y - points[n].y, points[a].x - points[n].x) - Math.atan2(points[b].y - points[n].y, points[b].x - points[n].x))]));
  const visited = new Set<string>();
  let exterior: number[] = [];
  for (const a of main.nodes) for (const b of sorted.get(a) ?? []) {
    if (visited.has(`${a}>${b}`)) continue;
    const ring: number[] = []; let from = a, to = b;
    for (let step = 0; step <= source.size * 2; step++) {
      const directed = `${from}>${to}`;
      if (visited.has(directed)) break;
      visited.add(directed); ring.push(from);
      const out = sorted.get(to)!;
      const next = out[(out.indexOf(from) - 1 + out.length) % out.length];
      from = to; to = next;
      if (from === a && to === b) break;
    }
    if (ring.length >= 3 && area(ring.map(n => points[n])) < -0.5) exterior = ring;
  }
  if (!exterior.length) return fail('aucune face extérieure fermée dans la composante principale');
  // A branch traversed out and back is not an enclosing boundary.
  let changed = true;
  while (changed && exterior.length > 3) {
    changed = false;
    for (let i = 0; i < exterior.length; i++) {
      if (exterior[i] !== exterior[(i + 2) % exterior.length]) continue;
      const rotated = [...exterior.slice(i), ...exterior.slice(0, i)];
      exterior = [rotated[0], ...rotated.slice(3)]; changed = true; break;
    }
  }
  const polygon = exterior.map(n => points[n]);
  const contains = (p: Point) => {
    let inside = false;
    for (let i = 0; i < polygon.length; i++) {
      const a = polygon[i], b = polygon[(i + 1) % polygon.length], u = sub(b, a), d = sub(p, a), l2 = u.x ** 2 + u.y ** 2;
      const t = l2 ? Math.max(0, Math.min(1, (d.x * u.x + d.y * u.y) / l2)) : 0;
      if (Math.hypot(d.x - t * u.x, d.y - t * u.y) < 0.03) return true;
      if ((a.y > p.y) !== (b.y > p.y) && p.x < (b.x - a.x) * (p.y - a.y) / (b.y - a.y) + a.x) inside = !inside;
    }
    return inside;
  };
  if ([...main.nodes].some(n => !contains(points[n]))) return fail('des supports de la composante principale dépassent la face fermée : enveloppe incomplète');
  if (new Set(exterior).size !== exterior.length) return fail('plusieurs cycles se rejoignent sans enveloppe extérieure simple');
  const wallIds = [...new Set(exterior.flatMap((n, i) => [...(source.get(key(n, exterior[(i + 1) % exterior.length])) ?? [])]))];
  return { status: 'resolved', polygon, wallIds, reason: 'face extérieure orientée de la composante principale des supports' };
}

/** The physical wall faces matter at filled junctions: an axis can stop on a
 * column face although masonry is continuous. Flood only the measured footprints;
 * no morphological closing, hull, bounding-box envelope or bridging missing ink. */
export function cadPerimeter(input: Wall[]): CadPerimeter {
  const exact = axisPerimeter(input);
  if (exact.status === "resolved" || input.length < 3) return exact;
  const points = input.flatMap(w => [w.start, w.end]);
  const grid = createGrid(boundsOfPoints(points), 0.02, 2);
  const ink = new Uint8Array(grid.cols * grid.rows);
  const polygons = input.map(w => {
    const dx = w.end.x - w.start.x, dy = w.end.y - w.start.y, length = Math.hypot(dx, dy);
    const half = (w.thickness ?? w.estimatedThickness ?? 0.15) / 2;
    const nx = length ? -dy / length * half : 0, ny = length ? dx / length * half : 0;
    return [{ x: w.start.x + nx, y: w.start.y + ny }, { x: w.end.x + nx, y: w.end.y + ny }, { x: w.end.x - nx, y: w.end.y - ny }, { x: w.start.x - nx, y: w.start.y - ny }];
  });
  for (const polygon of polygons) stampPolygon(grid, ink, [polygon]);
  const components = maskComponents(grid, ink).sort((a, b) => b.cells.length - a.cells.length);
  if (!components.length) return exact;
  const main = new Uint8Array(ink.length);
  for (const i of components[0].cells) main[i] = 1;
  const outside = outsideOf(grid, main);
  const interior = new Uint8Array(ink.length);
  let interiorCells = 0;
  for (let i = 0; i < ink.length; i++) if (!main[i] && !outside[i]) { interior[i] = 1; interiorCells++; }
  if (interiorCells * grid.cell ** 2 < 1) return exact;
  const sample = (mask: Uint8Array, x: number, y: number) => {
    const col = Math.floor((x - grid.minX) / grid.cell), row = Math.floor((y - grid.minY) / grid.cell);
    return col >= 0 && row >= 0 && col < grid.cols && row < grid.rows && mask[row * grid.cols + col] === 1;
  };
  const mainWalls = input.filter(w => sample(main, (w.start.x + w.end.x) / 2, (w.start.y + w.end.y) / 2));
  for (const w of mainWalls) {
    if (w.provenance?.provider === "cad-solid") continue;
    const dx = w.end.x - w.start.x, dy = w.end.y - w.start.y, length = Math.hypot(dx, dy);
    if (!length) continue;
    const reach = (w.thickness ?? w.estimatedThickness ?? 0.15) / 2 + grid.cell * 2;
    // Every portion must bound an enclosed space on at least one side. A small
    // closed room attached to an otherwise open facade does not prove an envelope.
    for (const t of [0.2, 0.5, 0.8]) {
      const x = w.start.x + dx * t, y = w.start.y + dy * t;
      if (!sample(interior, x - dy / length * reach, y + dx / length * reach) && !sample(interior, x + dy / length * reach, y - dx / length * reach)) return exact;
    }
  }
  const filled = new Uint8Array(ink.length);
  for (let i = 0; i < ink.length; i++) filled[i] = outside[i] ? 0 : 1;
  const rings = traceRings(grid, filled, grid.cell);
  if (rings.outers.length !== 1) return exact;
  return { status: "resolved", polygon: rings.outers[0], wallIds: mainWalls.map(w => w.id), reason: "face extérieure de la composante maçonnée ; raccords fermés par les faces SOLID mesurées" };
}

/** Rooms are the bounded free faces of the measured supports, including column
 * footprints. No dilation/stitching fills a missing source wall. */
export function cadRoomCandidates(walls: Wall[], levelId: string, options: { unit?: PlanUnit; openings?: Opening[] } = {}): { rooms: Room[]; unresolved: UnresolvedElement[] } {
  const metre = toMeters(1, options.unit ?? 'm');
  const input = walls.map(w => ({ ...w, start: { x: w.start.x * metre, y: w.start.y * metre }, end: { x: w.end.x * metre, y: w.end.y * metre }, thickness: (w.thickness ?? w.estimatedThickness ?? .15 / metre) * metre }));
  const rooms: Room[] = [], unresolved: UnresolvedElement[] = [];
  if (input.length < 3) return { rooms, unresolved };
  const points = input.flatMap(w => [w.start, w.end]);
  const grid = createGrid(boundsOfPoints(points), 0.02, 2);
  const ink = new Uint8Array(grid.cols * grid.rows);
  for (const w of input) {
    const dx = w.end.x - w.start.x, dy = w.end.y - w.start.y, length = Math.hypot(dx, dy);
    if (!length) continue;
    const half = (w.thickness ?? w.estimatedThickness ?? 0.15) / 2;
    const nx = -dy / length * half, ny = dx / length * half;
    stampPolygon(grid, ink, [[{ x: w.start.x + nx, y: w.start.y + ny }, { x: w.end.x + nx, y: w.end.y + ny }, { x: w.end.x - nx, y: w.end.y - ny }, { x: w.start.x - nx, y: w.start.y - ny }]]);
  }
  const outside = outsideOf(grid, ink), inside = new Uint8Array(ink.length);
  for (let i = 0; i < ink.length; i++) inside[i] = !ink[i] && !outside[i] ? 1 : 0;
  // A usable core distinguishes circulation from the void between wall faces.
  // Erosion only CLASSIFIES the measured cell; it never changes its contour or
  // closes a missing boundary. No surface threshold removes a small WC.
  const usable = erode(grid, inside, .28), comfortable = erode(grid, inside, .38);
  maskComponents(grid, inside).forEach((component, index) => {
    const mask = new Uint8Array(ink.length);
    for (const i of component.cells) mask[i] = 1;
    const polygon = traceRings(grid, mask, grid.cell).outers[0];
    const anchor = component.cells.find(i => comfortable[i]) ?? component.cells.find(i => usable[i]) ?? component.cells[Math.floor(component.cells.length / 2)];
    const position = { x: (grid.minX + (anchor % grid.cols + .5) * grid.cell) / metre, y: (grid.minY + (Math.floor(anchor / grid.cols) + .5) * grid.cell) / metre };
    const boundary = (polygon ?? []).map(p => ({ x: p.x / metre, y: p.y / metre }));
    const borders = input.filter(w => w.provenance?.provider !== 'cad-solid' && (polygon ?? []).some(p => {
      const dx = w.end.x - w.start.x, dy = w.end.y - w.start.y, l2 = dx * dx + dy * dy;
      const t = l2 ? Math.max(0, Math.min(1, ((p.x - w.start.x) * dx + (p.y - w.start.y) * dy) / l2)) : 0;
      return Math.hypot(p.x - w.start.x - t * dx, p.y - w.start.y - t * dy) <= w.thickness / 2 + grid.cell * 2;
    }));
    const access = (options.openings ?? []).some(o => o.type !== 'window' && o.reconstructionStatus !== 'unresolved' && borders.some(w => w.id === o.hostWallId) && (o.width ?? 0) * metre >= .5 && (o.elevationZ ?? 0) * metre < .15);
    const canUse = component.cells.some(i => usable[i]);
    const spacious = component.cells.some(i => comfortable[i]);
    const id = `${levelId}:cad-room-${index + 1}`;
    if (!polygon || borders.length < 3 || !canUse || (!spacious && !access)) {
      unresolved.push({ id, kind: 'room', levelId, status: 'needs_confirmation', position, polygon: boundary, reason: !canUse ? 'Cellule étroite : gaine ou intervalle entre faces, usage à préciser' : borders.length < 3 ? 'Cellule sans limites architecturales suffisantes' : 'Circulation étroite sans accès identifié : usage à préciser' });
      return;
    }
    rooms.push({ id, name: `Pièce ${rooms.length + 1}`, type: 'unknown', levelId, polygon: boundary, estimatedArea: component.cells.length * grid.cell ** 2, position, confidence: access ? .8 : .65, provenance: { source: 'computed', provider: 'cad-supports' }, reconstructionStatus: 'inferred', reconstructionNote: access ? 'Espace fermé par les supports CAD, accès identifié' : 'Espace fermé utilisable ; nom et accès non documentés' });
  });
  return { rooms, unresolved };
}

export function cadRooms(input: Wall[], levelId: string, options: { unit?: PlanUnit; openings?: Opening[] } = {}): Room[] {
  return cadRoomCandidates(input, levelId, options).rooms;
}
