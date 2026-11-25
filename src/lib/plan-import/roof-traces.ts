import type { Coordinate } from '../../types/index.ts';
import type { PdfVectorPage } from './pdf-vector-extract.ts';

export interface PlanRoofTrace {
  outline: Coordinate[]; panes: Coordinate[][]; ridge: [Coordinate, Coordinate];
  page: number; method: 'repeated-dashes';
}
interface Line { a: Coordinate; b: Coordinate }
const dist = (a: Coordinate, b: Coordinate) => Math.hypot(a.x - b.x, a.y - b.y);
const cross = (a: Coordinate, b: Coordinate) => a.x * b.y - a.y * b.x;
const sub = (a: Coordinate, b: Coordinate) => ({ x: a.x - b.x, y: a.y - b.y });
const area = (p: Coordinate[]) => p.reduce((s, a, i) => s + cross(a, p[(i + 1) % p.length]), 0) / 2;

/** Roof projection expressed as actual repeated strokes, rather than a PDF dash operator.
 * A connected network of closed faces and a shared internal ridge is required. Colour alone
 * never creates a roof. Solid partitions, dimension chains and incomplete traces are rejected. */
export function readPlanRoofTrace(page: PdfVectorPage, scale: number, pageNumber: number): PlanRoofTrace | null {
  if (!(scale > 0)) return null;
  const groups: Array<{ direction: Coordinate; normal: Coordinate; fixed: number; colour: string; pieces: Array<[number, number]> }> = [];
  for (const s of page.segments) {
    if (s.paint !== 20 || !/^#[0-9a-f]{6}$/i.test(s.colour)) continue;
    const rgb = [1, 3, 5].map(i => parseInt(s.colour.slice(i, i + 2), 16));
    if (Math.max(...rgb) - Math.min(...rgb) < 40) continue;
    const a = { x: s.ax * scale, y: s.ay * scale }, b = { x: s.bx * scale, y: s.by * scale };
    const len = dist(a, b);
    if (len < .015 || len > .65) continue;
    let direction = { x: (b.x - a.x) / len, y: (b.y - a.y) / len };
    if (direction.x < -.001 || (Math.abs(direction.x) < .001 && direction.y < 0)) direction = { x: -direction.x, y: -direction.y };
    let group = groups.find(g => g.colour === s.colour && Math.abs(cross(g.direction, direction)) < .001
      && Math.abs(a.x * g.normal.x + a.y * g.normal.y - g.fixed) < .005);
    if (!group) {
      const normal = { x: -direction.y, y: direction.x };
      group = { direction, normal, fixed: a.x * normal.x + a.y * normal.y, colour: s.colour, pieces: [] };
      groups.push(group);
    }
    group.pieces.push([a.x * group.direction.x + a.y * group.direction.y, b.x * group.direction.x + b.y * group.direction.y].sort((x, y) => x - y) as [number, number]);
  }
  const byColour = new Map<string, Line[]>();
  for (const g of groups) {
    const pieces = g.pieces.sort((a, b) => a[0] - b[0]).filter((p, i, all) => !i || Math.abs(p[0] - all[i - 1][0]) > .005);
    if (pieces.length < 4) continue;
    const lengths = pieces.map(p => p[1] - p[0]).sort((a, b) => a - b), median = lengths[Math.floor(lengths.length / 2)];
    const gaps = pieces.slice(1).map((p, i) => p[0] - pieces[i][1]);
    if (lengths.filter(n => Math.abs(n - median) < .015).length < pieces.length * .7 || gaps.some(n => n < .01 || n > median * .8)) continue;
    const point = (t: number) => ({ x: t * g.direction.x + g.fixed * g.normal.x, y: t * g.direction.y + g.fixed * g.normal.y });
    const lines = byColour.get(g.colour) ?? [];
    lines.push({ a: point(pieces[0][0]), b: point(pieces.at(-1)![1]) }); byColour.set(g.colour, lines);
  }
  const candidates: PlanRoofTrace[] = [];
  for (const lines of byColour.values()) {
    if (lines.length < 6 || lines.length > 24) continue;
    const vertices: Coordinate[] = [], onLines = lines.map(() => new Set<number>());
    for (let i = 0; i < lines.length; i++) for (let j = i + 1; j < lines.length; j++) {
      const a = lines[i], b = lines[j], u = sub(a.b, a.a), v = sub(b.b, b.a), det = cross(u, v);
      if (Math.abs(det) < .001) continue;
      const delta = sub(b.a, a.a), t = cross(delta, v) / det, s = cross(delta, u) / det;
      // Complete only the last missing dash, never bridge a missing span of roof.
      if (t * dist(a.a, a.b) < -.35 || (t - 1) * dist(a.a, a.b) > .35 || s * dist(b.a, b.b) < -.35 || (s - 1) * dist(b.a, b.b) > .35) continue;
      const p = { x: a.a.x + t * u.x, y: a.a.y + t * u.y };
      let index = vertices.findIndex(v => dist(v, p) < .01);
      if (index < 0) { index = vertices.length; vertices.push(p); }
      onLines[i].add(index); onLines[j].add(index);
    }
    if (onLines.some(s => s.size < 2)) continue;
    const neighbours = vertices.map(() => new Set<number>());
    onLines.forEach((v, i) => {
      const ordered = [...v].sort((a, b) => dist(vertices[a], lines[i].a) - dist(vertices[b], lines[i].a));
      for (let j = 1; j < ordered.length; j++) { neighbours[ordered[j - 1]].add(ordered[j]); neighbours[ordered[j]].add(ordered[j - 1]); }
    });
    const sorted = neighbours.map((ns, i) => [...ns].sort((a, b) => Math.atan2(vertices[a].y - vertices[i].y, vertices[a].x - vertices[i].x) - Math.atan2(vertices[b].y - vertices[i].y, vertices[b].x - vertices[i].x)));
    const visited = new Set<string>(), faces: number[][] = [];
    for (let i = 0; i < vertices.length; i++) for (const j of sorted[i]) {
      if (visited.has(`${i}:${j}`)) continue;
      const face: number[] = []; let a = i, b = j;
      for (let n = 0; n < 100; n++) {
        if (visited.has(`${a}:${b}`)) break;
        visited.add(`${a}:${b}`); face.push(a);
        const ns = sorted[b], next = ns[(ns.indexOf(a) - 1 + ns.length) % ns.length]; a = b; b = next;
        if (a === i && b === j) { faces.push(face); break; }
      }
    }
    const outside = faces.filter(f => area(f.map(i => vertices[i])) < -4);
    const inside = faces.filter(f => area(f.map(i => vertices[i])) > 4);
    if (outside.length !== 1 || inside.length < 2 || inside.length > 8) continue;
    const outer = outside[0], perimeter = new Set(outer.map((n, i) => [n, outer[(i + 1) % outer.length]].sort((a, b) => a - b).join(':')));
    const internal: Array<[number, number]> = [];
    neighbours.forEach((ns, i) => ns.forEach(j => { if (j > i && !perimeter.has(`${i}:${j}`)) internal.push([i, j]); }));
    const ridge = internal.filter(([i, j]) => Math.min(Math.abs(vertices[i].x - vertices[j].x), Math.abs(vertices[i].y - vertices[j].y)) < .01).sort((a, b) => dist(vertices[b[0]], vertices[b[1]]) - dist(vertices[a[0]], vertices[a[1]]));
    if (ridge.length !== 1 || internal.length < 3 || dist(vertices[ridge[0][0]], vertices[ridge[0][1]]) < 2) continue;
    candidates.push({ outline: outer.map(i => vertices[i]), panes: inside.map(f => f.map(i => vertices[i])), ridge: ridge[0].map(i => vertices[i]) as [Coordinate, Coordinate], page: pageNumber, method: 'repeated-dashes' });
  }
  const unique = candidates.filter((c, i) => !candidates.slice(0, i).some(other => c.outline.length === other.outline.length && c.outline.every(p => other.outline.some(q => dist(p, q) < .01))));
  return unique.length === 1 ? unique[0] : null;
}
