import type { ProjectPlan, Wall } from '../../types/index.ts';
import type { PdfVectorPage } from './pdf-vector-extract.ts';

/** A named open porch plus a matching interruption on BOTH masonry faces proves that the
 * outer alignment is not a continuous wall. Keep the source axis; subtract only that measured
 * full-height interval. A missing door jamb alone is never this proof. */
export function applyDocumentedRecesses(plan: ProjectPlan, page: PdfVectorPage, scale: number, pageNumber: number): ProjectPlan {
  if (plan.unit !== 'm' || plan.levels.length !== 1 || !(scale > 0)) return plan;
  const porches = page.texts.filter(t => /^porche\b/i.test(t.text)).map(t => ({ x: (t.x + (t.width ?? 0) / 2) * scale, y: t.y * scale }));
  if (!porches.length) return plan;
  const walls = plan.walls.map(w => {
    if (!w.thickness || w.provenance?.source === 'user' || w.userConfirmation || w.sourceVoids?.length) return w;
    const dx = w.end.x - w.start.x, dy = w.end.y - w.start.y, length = Math.hypot(dx, dy);
    if (Math.min(Math.abs(dx), Math.abs(dy)) > .001 || length < 2) return w;
    const along = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y', across = along === 'x' ? 'y' : 'x';
    const lo = Math.min(w.start[along], w.end[along]), hi = Math.max(w.start[along], w.end[along]), centre = w.start[across];
    const labels = porches.filter(p => p[along] > lo && p[along] < hi && Math.abs(p[across] - centre) < .6);
    if (!labels.length) return w;
    const colours = new Map<string, [number, number]>();
    for (const s of page.segments) {
      if (s.paint !== 20 || /^#f{6}$/i.test(s.colour)) continue;
      const a = { x: s.ax * scale, y: s.ay * scale }, b = { x: s.bx * scale, y: s.by * scale };
      if (Math.abs(a[across] - b[across]) > .003 || Math.abs(a[along] - b[along]) < .035) continue;
      const overlap = Math.max(0, Math.min(hi, Math.max(a[along], b[along])) - Math.max(lo, Math.min(a[along], b[along])));
      const counts = colours.get(s.colour) ?? [0, 0];
      [-1, 1].forEach((side, i) => { if (Math.abs(a[across] - (centre + side * w.thickness! / 2)) < .012) counts[i] += overlap; });
      colours.set(s.colour, counts);
    }
    // The same masonry ink must support both faces. Furniture strokes crossing just one face
    // must not bridge the porch again (the original defect).
    const ranked = [...colours].map(([colour, lengths]) => ({ colour, support: Math.min(...lengths) })).filter(c => c.support > .08).sort((a, b) => b.support - a.support);
    if (!ranked.length) return w;
    const masonryColour = ranked[0].colour;
    const faces = [-1, 1].map(side => {
      const fixed = centre + side * w.thickness! / 2;
      const spans = page.segments.flatMap(s => {
        if (s.paint !== 20 || s.colour !== masonryColour) return [];
        const a = { x: s.ax * scale, y: s.ay * scale }, b = { x: s.bx * scale, y: s.by * scale };
        if (Math.abs(a[across] - b[across]) > .003 || Math.abs((a[across] + b[across]) / 2 - fixed) > .012 || Math.abs(a[along] - b[along]) < .035) return [];
        return [[Math.max(lo, Math.min(a[along], b[along])), Math.min(hi, Math.max(a[along], b[along]))]];
      }).filter(s => s[1] > s[0]).sort((a, b) => a[0] - b[0]);
      const gaps: Array<[number, number]> = [];
      if (!spans.length) return gaps;
      let end = spans[0][1];
      for (const span of spans.slice(1)) { if (span[0] - end > 1.2) gaps.push([end, span[0]]); end = Math.max(end, span[1]); }
      return gaps;
    });
    const sourceVoids: NonNullable<Wall['sourceVoids']> = [];
    for (const a of faces[0]) for (const b of faces[1]) {
      const from = Math.max(a[0], b[0]), to = Math.min(a[1], b[1]);
      if (to - from < 1.2 || to - from > 6 || !labels.some(p => p[along] > from && p[along] < to)) continue;
      const ratios = [(from - w.start[along]) / (w.end[along] - w.start[along]), (to - w.start[along]) / (w.end[along] - w.start[along])].sort((x, y) => x - y);
      sourceVoids.push({ from: ratios[0], to: ratios[1], page: pageNumber, reason: 'Porche nommé et interruption mesurée sur les deux faces du mur.' });
    }
    return sourceVoids.length ? { ...w, sourceVoids } : w;
  });
  // An inset entrance bounds the depth of the named porch. Repetitive paving joints inside it
  // must not become full-height walls hiding the entrance.
  const resolved = walls.map(w => {
    if (w.sourceVoids?.length || !w.thickness || w.provenance?.source === 'user' || w.userConfirmation) return w;
    for (const front of walls.filter(f => f.sourceVoids?.length)) {
      const along = Math.abs(front.end.x - front.start.x) > Math.abs(front.end.y - front.start.y) ? 'x' : 'y';
      const across = along === 'x' ? 'y' : 'x';
      if (Math.abs(w.start[across] - w.end[across]) > .001) continue;
      for (const gap of front.sourceVoids!) {
        const endpoints = [gap.from, gap.to].map(t => front.start[along] + t * (front.end[along] - front.start[along])).sort((a, b) => a - b);
        const label = porches.find(p => p[along] > endpoints[0] && p[along] < endpoints[1] && Math.abs(p[across] - front.start[across]) < .6);
        if (!label) continue;
        const sign = Math.sign(label[across] - front.start[across]);
        const entries = plan.doors.filter(d => d.provenance?.analysisVersion === 'dimensioned-joinery-v1' && d.position[along] > endpoints[0] && d.position[along] < endpoints[1]
          && (d.position[across] - front.start[across]) * sign > .3 && (d.position[across] - front.start[across]) * sign < 3);
        if (entries.length !== 1) continue;
        const depth = (w.start[across] - front.start[across]) * sign;
        if (depth <= .02 || depth >= (entries[0].position[across] - front.start[across]) * sign - .02) continue;
        const lo = Math.max(endpoints[0], Math.min(w.start[along], w.end[along])), hi = Math.min(endpoints[1], Math.max(w.start[along], w.end[along]));
        if (hi - lo < .3) continue;
        const faceSegments = [-1, 1].map(side => page.segments.flatMap(s => {
          if (s.paint !== 20 || /^#f{6}$/i.test(s.colour)) return [];
          const a = { x: s.ax * scale, y: s.ay * scale }, b = { x: s.bx * scale, y: s.by * scale };
          if (Math.abs(a[across] - b[across]) > .003 || Math.abs(a[across] - (w.start[across] + side * w.thickness! / 2)) > .012) return [];
          const length = Math.max(0, Math.min(hi, Math.max(a[along], b[along])) - Math.max(lo, Math.min(a[along], b[along])));
          return length > .02 ? [{ length, sourceLength: Math.abs(a[along] - b[along]), from: Math.min(a[along], b[along]), to: Math.max(a[along], b[along]), colour: s.colour }] : [];
        }));
        const tiling = faceSegments.every(segments => {
          if (segments.length < 4 || new Set(segments.map(s => s.colour)).size !== 1) return false;
          const lengths = segments.map(s => s.length).sort((a, b) => a - b), median = lengths[Math.floor(lengths.length / 2)];
          return median >= .1 && median <= .8 && lengths.filter(n => Math.abs(n - median) < .015).length >= lengths.length * .7;
        });
        // At an entrance a paving joint may be paired with the threshold, creating a narrow
        // false wall. Require repeated paving on one face AND a measured threshold exactly
        // aligned with the documented door on the other; an arbitrary short wall is retained.
        const entry = entries[0], width = entry.width;
        const nearThreshold = (entry.position[across] - w.start[across]) * sign;
        const threshold = width != null && nearThreshold > .1 && nearThreshold < .5
          && Math.abs((lo + hi) / 2 - entry.position[along]) < .02 && Math.abs(hi - lo - width) < .02
          && faceSegments.some((segments, i) => {
            if (segments.length < 2 || new Set(segments.map(s => s.colour)).size !== 1) return false;
            const lengths = segments.map(s => s.sourceLength).sort((a, b) => a - b), median = lengths[Math.floor(lengths.length / 2)];
            if (median < .1 || median > .8 || lengths.some(n => Math.abs(n - median) > .015)) return false;
            return faceSegments[1 - i].some(s => s.colour !== segments[0].colour
              && Math.abs(s.from - (entry.position[along] - width / 2)) < .02
              && Math.abs(s.to - (entry.position[along] + width / 2)) < .02);
          });
        if (!tiling && !threshold) continue;
        const ratios = [lo, hi].map(n => (n - w.start[along]) / (w.end[along] - w.start[along])).sort((a, b) => a - b);
        return { ...w, sourceVoids: [{ from: ratios[0], to: ratios[1], page: pageNumber, reason: threshold ? 'Joint du dallage associé au seuil de la porte cotée dans le porche ouvert ; pas un mur.' : 'Joints répétitifs du dallage dans le porche ouvert, entre la façade et la porte cotée ; pas un mur.' }] };
      }
    }
    return w;
  });
  return resolved.some((w, i) => w !== plan.walls[i]) ? { ...plan, walls: resolved } : plan;
}
