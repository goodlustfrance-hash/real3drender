import type { CADPoint, CanonicalCADDocument } from './canonical-cad.ts';

export interface CadDoorSymbol {
  sourceIds: string[];
  hinge: CADPoint;
  closed: CADPoint;
  radius: number;
}
const distance = (a: CADPoint, b: CADPoint) => Math.hypot(a.x - b.x, a.y - b.y);

/** A quarter-circle and its radial leaf are geometric evidence of a swinging door.
 * Block names and layer labels do not classify it. Expanded, mirrored block arcs
 * can be polylines; fit their circle and verify every sample before using them. */
export function cadDoorSymbols(document: CanonicalCADDocument, metre: number): CadDoorSymbol[] {
  const curves: Array<{ id: string; centre: CADPoint; radius: number; ends: CADPoint[] }> = [];
  for (const arc of document.arcs) {
    const sweep = ((arc.endAngle - arc.startAngle) % 360 + 360) % 360;
    if (Math.abs(sweep - 90) > 12) continue;
    curves.push({ id: arc.id, centre: arc.center, radius: arc.radius, ends: [arc.startAngle, arc.endAngle].map(degrees => ({ x: arc.center.x + arc.radius * Math.cos(degrees * Math.PI / 180), y: arc.center.y + arc.radius * Math.sin(degrees * Math.PI / 180) })) });
  }
  for (const poly of document.polylines) {
    if (poly.closed || poly.points.length < 5) continue;
    const a = poly.points[0], b = poly.points[Math.floor(poly.points.length / 2)], c = poly.points[poly.points.length - 1];
    // Compute in a local frame to remain stable with large CAD world coordinates.
    const bx = b.x - a.x, by = b.y - a.y, cx = c.x - a.x, cy = c.y - a.y;
    const det = 2 * (bx * cy - by * cx);
    if (Math.abs(det) < 1e-10) continue;
    const b2 = bx * bx + by * by, c2 = cx * cx + cy * cy;
    const centre = { x: a.x + (b2 * cy - c2 * by) / det, y: a.y + (bx * c2 - cx * b2) / det };
    const radius = distance(a, centre);
    if (radius * metre < 0.35 || radius * metre > 1.8) continue;
    if (poly.points.some(p => Math.abs(distance(p, centre) - radius) > radius * 0.01)) continue;
    const dot = ((a.x - centre.x) * (c.x - centre.x) + (a.y - centre.y) * (c.y - centre.y)) / (radius * radius);
    const length = poly.points.slice(1).reduce((sum, p, i) => sum + distance(p, poly.points[i]), 0);
    if (Math.abs(dot) > 0.21 || Math.abs(length / radius - Math.PI / 2) > 0.21) continue;
    curves.push({ id: poly.id, centre, radius, ends: [a, c] });
  }
  const segments = [
    ...document.lines.map(line => ({ id: line.id, a: line.start, b: line.end })),
    ...document.polylines.filter(p => p.points.length <= 4).flatMap(p => p.points.slice(1).map((b, i) => ({ id: p.id, a: p.points[i], b }))),
  ];
  const result: CadDoorSymbol[] = [];
  for (const curve of curves) {
    if (curve.radius * metre < 0.35 || curve.radius * metre > 1.8) continue;
    const tolerance = Math.max(0.025 / metre, curve.radius * 0.04);
    const matches = curve.ends.map((end, index) => ({ index, leaf: segments.find(s => (distance(s.a, curve.centre) <= tolerance && distance(s.b, end) <= tolerance) || (distance(s.b, curve.centre) <= tolerance && distance(s.a, end) <= tolerance)) })).filter(entry => entry.leaf);
    // Both radii drawn: no unique closed direction, retain no asserted door.
    if (matches.length !== 1) continue;
    const { index, leaf } = matches[0];
    const closed = curve.ends[1 - index];
    const duplicate = result.find(s => distance(s.hinge, curve.centre) <= tolerance && distance(s.closed, closed) <= tolerance);
    if (duplicate) { duplicate.sourceIds.push(curve.id, leaf!.id); continue; }
    result.push({ sourceIds: [curve.id, leaf!.id], hinge: curve.centre, closed, radius: curve.radius });
  }
  return result;
}
