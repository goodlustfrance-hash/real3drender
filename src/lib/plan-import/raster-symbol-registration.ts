import type { RasterColourJoinery } from './raster-colour-joinery.ts';

type Point = { x: number; y: number };
export interface RasterRegistration { scale: number; offset: Point; matches: number; rms: number }
const centre = (s: RasterColourJoinery): Point => ({ x: (s.start.x + s.end.x) / 2, y: (s.start.y + s.end.y) / 2 });
const length = (s: RasterColourJoinery) => Math.hypot(s.end.x - s.start.x, s.end.y - s.start.y);
const horizontal = (s: RasterColourJoinery) => Math.abs(s.end.x - s.start.x) > Math.abs(s.end.y - s.start.y);

/** Register a companion drawing on the floor plan using multiple physical openings. No
 * bounding-box fit: matching width, symbol and position in two dimensions is required.
 * Identical rows of windows alone are insufficient to establish a registration. */
export function registerRasterSymbols(target: RasterColourJoinery[], companion: RasterColourJoinery[]): RasterRegistration | null {
  // Repeated window grids can otherwise create a quartic correspondence search.
  if (target.length > 96 || companion.length > 96) return null;
  const pairs = companion.flatMap((c, ci) => target.flatMap((t, ti) => c.symbol === t.symbol && horizontal(c) === horizontal(t)
    && length(t) / length(c) >= .75 && length(t) / length(c) <= 1.33 ? [{ ci, ti, c: centre(c), t: centre(t) }] : []));
  if (pairs.length > 512) return null;
  const candidates: RasterRegistration[] = [];
  for (let i = 0; i < pairs.length; i++) for (let j = i + 1; j < pairs.length; j++) {
    const a = pairs[i], b = pairs[j];
    if (a.ci === b.ci || a.ti === b.ti) continue;
    const dx = b.c.x - a.c.x, dy = b.c.y - a.c.y, squared = dx * dx + dy * dy;
    if (squared < 100 * 100) continue;
    const scale = ((b.t.x - a.t.x) * dx + (b.t.y - a.t.y) * dy) / squared;
    if (scale < .75 || scale > 1.33) continue;
    const offset = { x: a.t.x - a.c.x * scale, y: a.t.y - a.c.y * scale };
    const usedTarget = new Set<number>(), usedCompanion = new Set<number>();
    const matches = pairs.map(p => ({ ...p, error: Math.hypot(p.c.x * scale + offset.x - p.t.x, p.c.y * scale + offset.y - p.t.y) }))
      .filter(p => p.error <= 1.5 && Math.abs(length(companion[p.ci]) * scale - length(target[p.ti])) <= 2)
      .sort((p, q) => p.error - q.error).filter(p => {
        if (usedTarget.has(p.ti) || usedCompanion.has(p.ci)) return false;
        usedTarget.add(p.ti); usedCompanion.add(p.ci); return true;
      });
    if (matches.length < 4) continue;
    const xs = matches.map(p => p.t.x), ys = matches.map(p => p.t.y);
    if (Math.max(...xs) - Math.min(...xs) < 50 || Math.max(...ys) - Math.min(...ys) < 50) continue;
    candidates.push({ scale, offset, matches: matches.length, rms: Math.sqrt(matches.reduce((n, p) => n + p.error * p.error, 0) / matches.length) });
  }
  candidates.sort((a, b) => b.matches - a.matches || a.rms - b.rms);
  const best = candidates[0];
  if (!best) return null;
  // Two equally supported but spatially different registrations must be reviewed, not guessed.
  if (candidates.some(c => c.matches === best.matches && Math.hypot(c.offset.x - best.offset.x, c.offset.y - best.offset.y) > 3)) return null;
  return best;
}
