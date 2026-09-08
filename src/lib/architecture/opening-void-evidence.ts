import type { Opening, Wall } from "../../types/index.ts";
import type { ArchitecturalSources } from "../../types/canonical-architecture.ts";

// The PDF retrace gap, not a tolerance on opening centres or architectural wall spacing.
const TRACE_GAP = 0.022;
const axisOf = (w: Wall): "x" | "y" | null => Math.abs(w.start.y - w.end.y) < 0.001 ? "x" : Math.abs(w.start.x - w.end.x) < 0.001 ? "y" : null;
interface Stroke { key: string; lo: number; hi: number; bottom: number; top: number }
export interface VoidEvidence {
  matched: boolean;
  jambs: Array<{ connected: boolean; sourceTraceIds: string[]; endpoints: number[]; clippedBandEnds: boolean[] }>;
  barrier: boolean;
}

/** A search envelope only. Passing this predicate is never evidence of a duplicate. */
export function voidCandidate(a: Opening, b: Opening, aw: Wall, bw: Wall): boolean {
  const axis = axisOf(aw);
  if (!axis || axis !== axisOf(bw) || a.levelId !== b.levelId || aw.levelId !== bw.levelId || a.hostWallId === b.hostWallId) return false;
  if (!a.width || !b.width || !aw.thickness || !bw.thickness) return false;
  if (a.joinery && b.joinery && a.joinery.reference !== b.joinery.reference) return false;
  if (a.type !== "opening" && b.type !== "opening" && a.type !== b.type) return false;
  if (!(["height", "elevationZ"] as const).every(k => a[k] === undefined || b[k] === undefined || Math.abs(a[k]! - b[k]!) <= 0.001)) return false;
  const across = axis === "x" ? "y" : "x";
  // Partial bands can describe opposite leaves of a cavity wall. The jamb graph,
  // not overlap between band footprints, must prove that they belong to one void.
  const depth = aw.thickness + bw.thickness;
  const overlap = Math.min(a.position[axis] + a.width / 2, b.position[axis] + b.width / 2) - Math.max(a.position[axis] - a.width / 2, b.position[axis] - b.width / 2);
  return Math.abs(a.position[across] - b.position[across]) <= depth + TRACE_GAP
    && Math.abs(a.position[axis] - b.position[axis]) <= depth
    && Math.abs(a.width - b.width) <= 2 * depth && overlap >= Math.max(a.width, b.width) / 2;
}

/** Proves BOTH jambs in a bounded local graph of original masonry strokes, after registration. */
export function createVoidEvidence(sources: ArchitecturalSources) {
  const byLevel = new Map(sources.levels.map(level => {
    const pdf = level.plan.pdfEvidence;
    return [level.levelId, !pdf ? [] : pdf.segments.flatMap(t => {
      if (!/^#0{3,8}$/i.test(t.colour) || Math.round(t.width * 100) / 100 !== pdf.geometry.strokeWidth) return [];
      const ax = t.ax * pdf.metresPerPoint + level.offset.x, ay = t.ay * pdf.metresPerPoint + level.offset.y;
      const bx = t.bx * pdf.metresPerPoint + level.offset.x, by = t.by * pdf.metresPerPoint + level.offset.y;
      if (Math.min(Math.abs(ax - bx), Math.abs(ay - by)) > 0.001) return [];
      return [{ key: JSON.stringify([level.levelId, pdf.page, t.ax, t.ay, t.bx, t.by, t.width, t.colour, t.paint]),
        x: Math.min(ax, bx), y: Math.min(ay, by), u: Math.max(ax, bx), v: Math.max(ay, by) }];
    }).sort((a, b) => a.key.localeCompare(b.key))] as const;
  }));
  return (a: Opening, b: Opening, aw: Wall, bw: Wall): VoidEvidence | null => {
    if (!voidCandidate(a, b, aw, bw)) return null;
    const axis = axisOf(aw)!, across = axis === "x" ? "y" : "x";
    const strokes: Stroke[] = (byLevel.get(a.levelId!) ?? []).map(s => ({ key: s.key,
      lo: axis === "x" ? s.x : s.y, hi: axis === "x" ? s.u : s.v,
      bottom: axis === "x" ? s.y : s.x, top: axis === "x" ? s.v : s.u }));
    const bottom = Math.min(a.position[across] - aw.thickness! / 2, b.position[across] - bw.thickness! / 2);
    const top = Math.max(a.position[across] + aw.thickness! / 2, b.position[across] + bw.thickness! / 2);
    const jambs = [-1, 1].map(sign => {
      const clippedBandEnds: boolean[] = [];
      const endpoints = [[a, aw], [b, bw]].map(([opening, wall]) => {
        const o = opening as Opening, w = wall as Wall;
        const end = o.position[axis] + sign * o.width! / 2;
        const clipped = Math.min(Math.abs(end - w.start[axis]), Math.abs(end - w.end[axis])) <= 0.001;
        clippedBandEnds.push(clipped);
        if (!clipped) return end;
        // Extraction may clip a void at a band boundary. Only that artificial endpoint may
        // consult the nearest real perpendicular cap within the measured masonry depth.
        const caps = strokes.filter(s => s.hi - s.lo < 0.001 && Math.abs(s.lo - end) <= Math.max(aw.thickness!, bw.thickness!)
          && Math.min(s.top, o.position[across] + w.thickness! / 2) - Math.max(s.bottom, o.position[across] - w.thickness! / 2) > 0.01);
        return caps.sort((s, t) => Math.abs(s.lo - end) - Math.abs(t.lo - end) || s.key.localeCompare(t.key))[0]?.lo ?? end;
      });
      const lo = Math.min(...endpoints) - TRACE_GAP, hi = Math.max(...endpoints) + TRACE_GAP;
      const local = strokes.filter(s => s.lo <= hi && s.hi >= lo && s.bottom <= top + TRACE_GAP && s.top >= bottom - TRACE_GAP)
        .map(s => ({ ...s, lo: Math.max(s.lo, lo), hi: Math.min(s.hi, hi), bottom: Math.max(s.bottom, bottom - TRACE_GAP), top: Math.min(s.top, top + TRACE_GAP) }));
      const seeds = (end: number, o: Opening, w: Wall) => new Set(local.flatMap((s, i) => s.hi - s.lo < 0.001 && Math.abs(s.lo - end) <= TRACE_GAP
        && Math.min(s.top, o.position[across] + w.thickness! / 2) - Math.max(s.bottom, o.position[across] - w.thickness! / 2) > 0.01 ? [i] : []));
      const visited = seeds(endpoints[0], a, aw), target = seeds(endpoints[1], b, bw), stack = [...visited];
      while (stack.length) {
        const s = local[stack.pop()!];
        local.forEach((t, i) => {
          if (visited.has(i)) return;
          const gap = Math.hypot(Math.max(0, s.lo - t.hi, t.lo - s.hi), Math.max(0, s.bottom - t.top, t.bottom - s.top));
          if (gap <= TRACE_GAP) { visited.add(i); stack.push(i); }
        });
      }
      return { connected: [...target].some(i => visited.has(i)), endpoints, clippedBandEnds,
        sourceTraceIds: [...visited].map(i => local[i].key).sort() };
    });
    // Two aligned holes in genuinely separate parallel walls are not one passage. A
    // longitudinal masonry trace through the shared void is a separating barrier.
    const commonLo = Math.max(a.position[axis] - a.width! / 2, b.position[axis] - b.width! / 2);
    const commonHi = Math.min(a.position[axis] + a.width! / 2, b.position[axis] + b.width! / 2);
    const midLo = commonLo + (commonHi - commonLo) / 3, midHi = commonHi - (commonHi - commonLo) / 3;
    const barrier = strokes.some(s => s.top - s.bottom < 0.001 && s.bottom > Math.min(a.position[across], b.position[across]) + TRACE_GAP
      && s.top < Math.max(a.position[across], b.position[across]) - TRACE_GAP && s.lo <= midLo && s.hi >= midHi);
    return { matched: !barrier && jambs.every(j => j.connected), jambs, barrier };
  };
}
