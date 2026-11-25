import type { Point2 } from './design.ts';
import { organicProblem } from './organic.ts';

export const MAX_STROKE_POINTS = 2048;
const distance = (a: Point2, b: Point2) => Math.hypot(a.x - b.x, a.y - b.y);

/** Iterative Douglas–Peucker: bounded input and no recursion on pointer data. */
function simplify(points: Point2[], tolerance: number): Point2[] {
  const keep = new Set([0, points.length - 1]);
  const stack = [[0, points.length - 1]];
  while (stack.length) {
    const [start, end] = stack.pop()!;
    const a = points[start], b = points[end];
    const dx = b.x - a.x, dy = b.y - a.y, length2 = dx * dx + dy * dy;
    let maximum = tolerance, chosen = -1;
    for (let i = start + 1; i < end; i++) {
      const p = points[i];
      const t = length2 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / length2)) : 0;
      const d = distance(p, { x: a.x + t * dx, y: a.y + t * dy });
      if (d > maximum) { maximum = d; chosen = i; }
    }
    if (chosen >= 0) { keep.add(chosen); stack.push([start, chosen], [chosen, end]); }
  }
  return points.filter((_, i) => keep.has(i));
}

/** A stroke becomes editable curve handles, never an unvalidated mesh. */
export function prepareFreehandStroke(stroke: readonly Point2[], lathe: boolean): { points: Point2[]; error: string | null } {
  const fail = (error: string) => ({ points: [] as Point2[], error });
  if (stroke.length > MAX_STROKE_POINTS || stroke.some(p => !Number.isFinite(p.x) || !Number.isFinite(p.y)))
    return fail('Ce tracé est trop long ou illisible. Dessinez une forme plus simple.');
  let clean: Point2[] = [];
  for (const p of stroke) {
    const q = { x: Math.max(0, Math.min(1, p.x)), y: Math.max(0, Math.min(1, p.y)) };
    if (!clean.length || distance(clean.at(-1)!, q) >= 0.002) clean.push(q);
  }
  if (clean.length < 3) return fail('Gardez le doigt ou la souris appuyé pour dessiner une forme.');
  const xs = clean.map(p => p.x), ys = clean.map(p => p.y);
  if (Math.max(...ys) - Math.min(...ys) < 0.035 || (!lathe && Math.max(...xs) - Math.min(...xs) < 0.035))
    return fail('Dessinez une forme plus grande pour lui donner du volume.');

  if (lathe) {
    // Accept a bottom-to-top stroke too; never sort a folded silhouette silently.
    if (clean[0].y > clean.at(-1)!.y) clean.reverse();
    const ordered = [clean[0]];
    for (const p of clean.slice(1)) {
      const previous = ordered.at(-1)!;
      if (p.y < previous.y - 0.018) return fail('Tracez le profil de haut en bas, sans boucle ni retour en arrière.');
      if (p.y > previous.y + 0.008) ordered.push(p);
    }
    clean = ordered;
  } else if (distance(clean[0], clean.at(-1)!) < 0.04) {
    // The curve closes itself. A duplicate endpoint causes a cusp or zero edge.
    while (clean.length > 3 && distance(clean[0], clean.at(-1)!) < 0.04) clean.pop();
  }

  let points = clean;
  for (let tolerance = 0.004; tolerance <= 0.08; tolerance *= 1.35) {
    points = simplify(clean, tolerance);
    if (points.length <= 32) break;
  }
  const problem = organicProblem(points, lathe);
  return problem ? fail(problem) : { points, error: null };
}
