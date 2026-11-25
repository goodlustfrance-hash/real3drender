import type { CadRoof, Coordinate, ProjectPlan } from '../../types/index.ts';
import type { PdfVectorPage } from '../plan-import/pdf-vector-extract.ts';
import type { PlanRoofTrace } from '../plan-import/roof-traces.ts';
import type { AltitudeMark } from './document-marks.ts';
import { dossierRoof } from './document-marks.ts';

export interface FlatRoofLine { altitude: number; length: number; page: number; documentId: string }
/** A bare elevation directly above a long horizontal roof edge. Keep its measured span too:
 * the number alone is insufficient to place a flat roof elsewhere in the building. */
export function readFlatRoofLines(page: PdfVectorPage, scale: number, documentId: string, pageNumber: number): FlatRoofLine[] {
  return page.texts.flatMap(t => {
    const match = /^\+(\d[.,]\d{2})$/.exec(t.text);
    if (!match) return [];
    const spans = page.segments.filter(s => s.paint === 20 && s.colour === '#000000' && Math.abs(s.ay - s.by) < .01
      && s.ay - t.y > 1 && s.ay - t.y < (t.height ?? 8) && Math.min(s.ax, s.bx) - 2 < t.x
      && Math.max(s.ax, s.bx) + 2 > t.x && Math.abs(s.ax - s.bx) * scale > 2);
    if (spans.length !== 1) return [];
    return [{ altitude: Number(match[1].replace(',', '.')), length: Math.abs(spans[0].ax - spans[0].bx) * scale, documentId, page: pageNumber }];
  });
}
const area = (ring: Coordinate[]) => Math.abs(ring.reduce((sum, p, i) => { const n = ring[(i + 1) % ring.length]; return sum + p.x * n.y - n.x * p.y; }, 0)) / 2;
const bounds = (ps: Coordinate[]) => ({ minX: Math.min(...ps.map(p => p.x)), maxX: Math.max(...ps.map(p => p.x)), minY: Math.min(...ps.map(p => p.y)), maxY: Math.max(...ps.map(p => p.y)) });
const round = (v: number) => Math.round(v * 1000) / 1000;
function inside(p: Coordinate, ring: Coordinate[]): boolean {
  let yes = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i], b = ring[j];
    if ((a.y > p.y) !== (b.y > p.y) && p.x < (b.x - a.x) * (p.y - a.y) / (b.y - a.y) + a.x) yes = !yes;
  }
  return yes;
}

/** Narrow, evidence-driven reconstruction: one traced roof at a single level. Unknown/multiple
 * ridges, inconsistent elevations and annexes without two matching façade spans are refused. */
export function resolveTracedRoofs(plan: ProjectPlan, trace: PlanRoofTrace | undefined, marks: AltitudeMark[], flatLines: FlatRoofLine[]): ProjectPlan {
  const documented = dossierRoof(marks);
  if (!trace || !documented || plan.unit !== 'm' || plan.levels.length !== 1 || plan.cadRoofs?.length) return plan;
  const level = plan.levels[0], box = bounds(trace.outline);
  const horizontal = Math.abs(trace.ridge[0].y - trace.ridge[1].y) < .01;
  const axis = horizontal ? 'x' : 'y', across = horizontal ? 'y' : 'x';
  const r = trace.ridge[0][across], ends = trace.ridge.map(p => p[axis]).sort((a, b) => a - b);
  const low = horizontal ? box.minY : box.minX, high = horizontal ? box.maxY : box.maxX;
  const run = Math.max(r - low, high - r);
  if (run < 1 || Math.abs((r - low) - (high - r)) > .08) return plan;
  const slope = (documented.ridgeZ - documented.eavesZ) / run;
  const heightAt = (p: Coordinate) => documented.ridgeZ - slope * Math.max(Math.abs(p[across] - r), Math.max(ends[0] - p[axis], p[axis] - ends[1], 0));
  const eaves = [...new Set(marks.filter(m => m.element === 'eaves').map(m => m.altitude))];
  // A shortened rear slope must agree with its separately printed eaves elevation (within
  // 5 cm drawing/cote tolerance); a different storey's altitude cannot silently raise it.
  const exteriorVertices = trace.outline.filter(p => !trace.ridge.some(q => Math.hypot(p.x - q.x, p.y - q.y) < .01));
  if (exteriorVertices.some(p => !eaves.some(z => Math.abs(z - heightAt(p)) <= .05))) return plan;
  const levelId = level.id;
  const pitched: CadRoof = { id: 'documented-plan-roof', levelId, kind: 'pitched', outline: trace.outline, panes: trace.panes,
    vertexElevations: trace.panes.map(pane => pane.map(p => round(heightAt(p)))), elevationZ: documented.eavesZ,
    thickness: .15, pitchDegrees: Math.atan(slope) * 180 / Math.PI, pitchStatus: 'documented', label: 'Toiture relevée sur le plan',
    areaM2: round(area(trace.outline)), status: 'kept', confidence: .9,
    reason: `Tracé du plan p. ${trace.page}, ${trace.panes.length} pans ; sablière ${documented.eavesZ} m et faîtage ${documented.ridgeZ} m lus sur les façades. Altitudes intermédiaires interpolées, écart aux cotes inférieur à 5 cm ; épaisseur de présentation 15 cm.` };
  // Close the upper part of exterior walls only. The roof outline's overhang does not move a wall.
  pitched.closures = [];
  for (const wall of plan.walls) {
    const centre = { x: (wall.start.x + wall.end.x) / 2, y: (wall.start.y + wall.end.y) / 2 };
    const v = { x: wall.end.x - wall.start.x, y: wall.end.y - wall.start.y }, len = Math.hypot(v.x, v.y);
    if (!len || !wall.thickness || !inside(centre, trace.outline)) continue;
    const normal = { x: -v.y / len, y: v.x / len };
    // Only walls near the perimeter trace, excluding the ridge and room partitions.
    let onEdge = false;
    for (let i = 0; i < trace.outline.length; i++) {
      const a = trace.outline[i], b = trace.outline[(i + 1) % trace.outline.length];
      const dx = b.x - a.x, dy = b.y - a.y, length = Math.hypot(dx, dy);
      if (!length || Math.abs((dx * v.y - dy * v.x) / length / len) > .01) continue;
      const t = ((centre.x - a.x) * dx + (centre.y - a.y) * dy) / length;
      if (t >= 0 && t <= length && Math.abs((centre.x - a.x) * dy - (centre.y - a.y) * dx) / length < .7) onEdge = true;
    }
    if (!onEdge) continue;
    const base = level.elevationZ + wall.baseElevationZ + wall.height;
    const points: Coordinate[] = [wall.start];
    const deltaAcross = wall.end[across] - wall.start[across];
    if (Math.abs(deltaAcross) > .01) {
      const t = (r - wall.start[across]) / deltaAcross;
      if (t > 0 && t < 1) points.push({ x: wall.start.x + t * v.x, y: wall.start.y + t * v.y });
    }
    points.push(wall.end);
    for (let i = 1; i < points.length; i++) for (const side of [-1, 1]) {
      const a = { x: points[i - 1].x + normal.x * wall.thickness / 2 * side, y: points[i - 1].y + normal.y * wall.thickness / 2 * side };
      const b = { x: points[i].x + normal.x * wall.thickness / 2 * side, y: points[i].y + normal.y * wall.thickness / 2 * side };
      const za = heightAt(a), zb = heightAt(b);
      if (za < base || zb < base || Math.max(za, zb) - base > 2.5) continue;
      pitched.closures.push([{ ...a, z: base }, { ...b, z: base }, { ...b, z: zb }, { ...a, z: za }]);
    }
  }
  const roofs = [pitched];
  // Annex beyond the gable: its two external extents must both be measured by flat façade lines
  // at the same altitude. This is not a generic rectangle around all walls.
  const gable = ends.find(end => Math.abs(end - (horizontal ? box.minX : box.minY)) < .02 || Math.abs(end - (horizontal ? box.maxX : box.maxY)) < .02);
  if (gable !== undefined) {
    const negative = Math.abs(gable - (horizontal ? box.minX : box.minY)) < .02;
    const points = plan.walls.flatMap(w => {
      if (!w.thickness || Math.min(w.start[axis], w.end[axis]) >= gable && negative || Math.max(w.start[axis], w.end[axis]) <= gable && !negative) return [];
      const h = w.thickness / 2;
      return [w.start, w.end].flatMap(p => [{ x: p.x - h, y: p.y - h }, { x: p.x + h, y: p.y + h }]);
    });
    if (points.length) {
      const b = bounds(points);
      if (horizontal) { if (negative) b.maxX = gable; else b.minX = gable; }
      else { if (negative) b.maxY = gable; else b.minY = gable; }
      const width = b.maxX - b.minX, depth = b.maxY - b.minY;
      const proof = flatLines.find(a => flatLines.some(other => other !== a && Math.abs(other.altitude - a.altitude) < .01 && Math.abs(other.length - depth) < .08) && Math.abs(a.length - width) < .08);
      if (!proof || width < 1 || depth < 1 || proof.altitude >= documented.ridgeZ || Math.abs(proof.altitude - documented.eavesZ) > 1) return plan;
      roofs.push({ id: 'documented-flat-annex', levelId, kind: 'flat', outline: [{ x: b.minX, y: b.minY }, { x: b.maxX, y: b.minY }, { x: b.maxX, y: b.maxY }, { x: b.minX, y: b.maxY }], elevationZ: proof.altitude - .15, thickness: .15,
        pitchDegrees: null, pitchStatus: 'flat', label: 'Volume annexe à toit plat', areaM2: round(width * depth), status: 'kept', confidence: .9,
        reason: `Toit plat à +${proof.altitude.toFixed(2)} m ; emprise ${width.toFixed(2)} × ${depth.toFixed(2)} m recoupée avec deux façades p. ${proof.page}. Épaisseur de présentation 15 cm.` });
    }
  }
  return { ...plan, documentedRoof: { ...documented, traced: true }, cadRoofs: roofs };
}
