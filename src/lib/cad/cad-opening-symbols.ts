import type { CADPoint, CanonicalCADDocument } from './canonical-cad.ts';

export interface CadDoorSymbol {
  sourceIds: string[];
  hinge: CADPoint;
  closed: CADPoint;
  radius: number;
}
const distance = (a: CADPoint, b: CADPoint) => Math.hypot(a.x - b.x, a.y - b.y);
/** Un vantail : de la porte de placard à la grande porte pivot d'une entrée. */
const MIN_LEAF_M = 0.35, MAX_LEAF_M = 2.1;
/** UN VANTAIL A UNE ÉPAISSEUR. Il est rarement un trait tiré de la charnière au bout de l'arc : un
 *  export le dessine par ses deux faces, à quelques centimètres de part et d'autre du rayon, ou par
 *  un rectangle qui démarre après la paumelle et s'arrête avant le bout de l'arc (mesuré : des
 *  vantaux de 10 cm d'épaisseur et des rectangles de 84 cm sur un rayon de 94 — vingt portes sur
 *  vingt-neuf n'étaient pas reconnues). Un trait EST le vantail quand il longe le rayon : ses deux
 *  bouts à moins de `lateral` du rayon, et il en couvre au moins les sept dixièmes. */
const LEAF = { lateralM: 0.06, lateralShare: 0.06, coverage: 0.7 };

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
    if (radius * metre < MIN_LEAF_M || radius * metre > MAX_LEAF_M) continue;
    if (poly.points.some(p => Math.abs(distance(p, centre) - radius) > radius * 0.01)) continue;
    const dot = ((a.x - centre.x) * (c.x - centre.x) + (a.y - centre.y) * (c.y - centre.y)) / (radius * radius);
    const length = poly.points.slice(1).reduce((sum, p, i) => sum + distance(p, poly.points[i]), 0);
    if (Math.abs(dot) > 0.21 || Math.abs(length / radius - Math.PI / 2) > 0.21) continue;
    curves.push({ id: poly.id, centre, radius, ends: [a, c] });
  }
  // L'ARC DE DÉBATTEMENT EN TRAITS BRISÉS. Certains exports (ArchiCAD vers DWG) ne tracent pas un
  // quart de cercle mais une polyligne de quatre à huit points, grossière, qui ne passe par aucun
  // cercle : l'ajustement ci-dessus la rejette, et aucune porte du fichier n'était reconnue. Sa
  // géométrie reste probante quand le VANTAIL est dessiné : un trait de la longueur d'une porte
  // part d'une extrémité de la polyligne et aboutit à la charnière, l'autre extrémité est à la même
  // distance de cette charnière, à angle droit. La charnière est donc LUE sur le vantail, jamais
  // déduite de la polyligne.
  const leafCandidates = document.lines.map(line => ({ a: line.start, b: line.end, length: distance(line.start, line.end) }))
    .filter(line => line.length * metre >= MIN_LEAF_M && line.length * metre <= MAX_LEAF_M);
  for (const poly of document.polylines) {
    if (poly.closed || poly.points.length < 4 || poly.points.length > 8 || curves.some(curve => curve.id === poly.id)) continue;
    const first = poly.points[0], last = poly.points[poly.points.length - 1];
    const found: Array<{ hinge: CADPoint; radius: number; ends: CADPoint[] }> = [];
    for (const [open, closed] of [[first, last], [last, first]] as const) {
      for (const leaf of leafCandidates) {
        const reach = Math.max(0.03 / metre, leaf.length * 0.04);
        const hinge = distance(leaf.a, open) <= reach ? leaf.b : distance(leaf.b, open) <= reach ? leaf.a : null;
        if (!hinge) continue;
        const toClosed = distance(hinge, closed);
        if (Math.abs(toClosed - leaf.length) > leaf.length * 0.1) continue;
        const cosine = ((open.x - hinge.x) * (closed.x - hinge.x) + (open.y - hinge.y) * (closed.y - hinge.y)) / (leaf.length * toClosed);
        if (Math.abs(cosine) > 0.26) continue;
        // Le tracé reste au voisinage du débattement. Aucune borne basse : ces polylignes sont des
        // arcs dégradés qui zigzaguent jusque près de la charnière (mesuré sur le fichier réel).
        if (poly.points.some(point => distance(point, hinge) > leaf.length * 1.6)) continue;
        if (!found.some(other => distance(other.hinge, hinge) <= reach)) found.push({ hinge, radius: leaf.length, ends: [open, closed] });
      }
    }
    // Une seule lecture possible, sinon rien n'est affirmé.
    if (found.length === 1) curves.push({ id: poly.id, centre: found[0].hinge, radius: found[0].radius, ends: found[0].ends });
  }
  const segments = [
    ...document.lines.map(line => ({ id: line.id, layer: line.layer, a: line.start, b: line.end })),
    // Un vantail en rectangle fermé a quatre côtés : celui qui referme le contour compte aussi.
    ...document.polylines.filter(p => p.points.length <= 4).flatMap(p => [...p.points.slice(1).map((b, i) => ({ id: p.id, layer: p.layer, a: p.points[i], b })), ...(p.closed && p.points.length > 2 ? [{ id: p.id, layer: p.layer, a: p.points[p.points.length - 1], b: p.points[0] }] : [])]),
  ];
  /** TOUS LES TRAITS DU VANTAIL appartiennent à la porte : sa seconde face, ses abouts. Laissés aux
   *  murs, les deux faces restantes de deux vantaux voisins s'appariaient en une « paroi vitrée »
   *  d'un mètre plantée dans la baie. Ne sont repris que les traits du MÊME calque que le vantail
   *  reconnu, posés sur son rayon — jamais le retour de mur contre lequel la porte s'ouvre. */
  const leafStrokes = (centre: CADPoint, end: CADPoint, radius: number, layer: string): string[] => {
    const ux = (end.x - centre.x) / radius, uy = (end.y - centre.y) / radius;
    const lateral = Math.max(LEAF.lateralM / metre, radius * LEAF.lateralShare);
    const on = (point: CADPoint) => { const t = (point.x - centre.x) * ux + (point.y - centre.y) * uy; return t >= -lateral && t <= radius + lateral && Math.abs(-(point.x - centre.x) * uy + (point.y - centre.y) * ux) <= lateral; };
    return segments.filter((segment) => segment.layer === layer && on(segment.a) && on(segment.b)).map((segment) => segment.id);
  };
  /** Le trait qui longe le rayon charnière → bout d'arc, s'il y en a un — le MIEUX posé sur ce rayon
   *  quand plusieurs s'en approchent : le vantail finit au bout de l'arc, pas le retour de mur qui
   *  se trouve à côté de lui. */
  const leafAlong = (centre: CADPoint, end: CADPoint, radius: number) => {
    const ux = (end.x - centre.x) / radius, uy = (end.y - centre.y) / radius;
    const lateral = Math.max(LEAF.lateralM / metre, radius * LEAF.lateralShare);
    let best: (typeof segments)[number] | undefined, bestScore = Infinity;
    for (const segment of segments) {
      const ta = (segment.a.x - centre.x) * ux + (segment.a.y - centre.y) * uy, tb = (segment.b.x - centre.x) * ux + (segment.b.y - centre.y) * uy;
      if (Math.abs(tb - ta) < radius * LEAF.coverage || Math.min(ta, tb) < -lateral || Math.max(ta, tb) > radius + lateral) continue;
      const la = Math.abs(-(segment.a.x - centre.x) * uy + (segment.a.y - centre.y) * ux), lb = Math.abs(-(segment.b.x - centre.x) * uy + (segment.b.y - centre.y) * ux);
      if (la > lateral || lb > lateral) continue;
      const score = la + lb + Math.abs(radius - Math.max(ta, tb));
      if (score < bestScore) { best = segment; bestScore = score; }
    }
    return best;
  };
  const result: CadDoorSymbol[] = [];
  for (const curve of curves) {
    if (curve.radius * metre < MIN_LEAF_M || curve.radius * metre > MAX_LEAF_M) continue;
    const tolerance = Math.max(0.025 / metre, curve.radius * 0.04);
    const matches = curve.ends.map((end, index) => ({ index, leaf: leafAlong(curve.centre, end, curve.radius) })).filter(entry => entry.leaf);
    // Both radii drawn: no unique closed direction, retain no asserted door.
    if (matches.length !== 1) continue;
    const { index, leaf } = matches[0];
    const closed = curve.ends[1 - index];
    const duplicate = result.find(s => distance(s.hinge, curve.centre) <= tolerance && distance(s.closed, closed) <= tolerance);
    const strokes = [...new Set([leaf!.id, ...leafStrokes(curve.centre, curve.ends[index], curve.radius, leaf!.layer)])];
    if (duplicate) { duplicate.sourceIds.push(curve.id, ...strokes); continue; }
    result.push({ sourceIds: [curve.id, ...strokes], hinge: curve.centre, closed, radius: curve.radius });
  }
  return result;
}
