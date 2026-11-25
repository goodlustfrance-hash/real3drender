import type { Coordinate, ProjectPlan, Wall } from '../../types/index.ts';
import type { PdfVectorPage } from './pdf-vector-extract.ts';

type Span = [number, number];
const overlap = (a: Span, b: Span) => Math.max(0, Math.min(a[1], b[1]) - Math.max(a[0], b[0]));
const round = (n: number) => Math.round(n * 1000) / 1000;
function merge(spans: Span[]): Span[] {
  const result: Span[] = [];
  for (const span of spans.sort((a, b) => a[0] - b[0])) {
    const last = result.at(-1);
    if (last && span[0] <= last[1] + .002) last[1] = Math.max(last[1], span[1]);
    else result.push([...span]);
  }
  return result;
}
function subtract(spans: Span[], covered: Span): Span[] {
  return spans.flatMap(([a, b]) => overlap([a, b], covered) === 0 ? [[a, b] as Span]
    : [[a, Math.min(b, covered[0])], [Math.max(a, covered[1]), b]].filter(([x, y]) => y - x > .001) as Span[]);
}

/** Recover a short, omitted piece of an already identified wall alignment. Two continuous
 * source faces, the same masonry ink as the existing wall, interior hatching, and a physical
 * junction with a perpendicular wall are all required. Never bridge a blank interval in the
 * drawing, an opening, a porch, or a user correction. Existing wall axes/IDs stay unchanged. */
export function recoverDocumentedWallFragments(plan: ProjectPlan, page: Pick<PdfVectorPage, 'segments'>, scale: number, pageNumber: number): ProjectPlan {
  if (plan.unit !== 'm' || plan.levels.length !== 1 || !Number.isFinite(scale) || scale <= 0) return plan;
  const strokes = page.segments.filter(s => s.paint === 20 && /^#[0-9a-f]{6}$/i.test(s.colour)
    && !/^#ffffff$/i.test(s.colour)).map(s => ({
      a: { x: s.ax * scale, y: s.ay * scale }, b: { x: s.bx * scale, y: s.by * scale }, colour: s.colour,
    }));
  const additions: Wall[] = [];
  const openings = [...plan.doors, ...plan.windows, ...plan.openings];
  for (const wall of plan.walls) {
    if (wall.provenance?.provider !== 'pdf-vector' || wall.provenance.source === 'user' || wall.userConfirmation
      || wall.sourceVoids?.length || !wall.thickness || wall.thickness < .08 || wall.heightStatus === 'preview-default') continue;
    const dx = wall.end.x - wall.start.x, dy = wall.end.y - wall.start.y;
    if (Math.min(Math.abs(dx), Math.abs(dy)) > .001) continue;
    const along = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y', across = along === 'x' ? 'y' : 'x';
    const fixed = wall.start[across], span: Span = [Math.min(wall.start[along], wall.end[along]), Math.max(wall.start[along], wall.end[along])];
    if (span[1] - span[0] < 1) continue;
    const faces = new Map<string, [Span[], Span[]]>();
    for (const s of strokes) {
      if (Math.abs(s.a[across] - s.b[across]) > .002 || Math.abs(s.a[along] - s.b[along]) < .035) continue;
      const pair = faces.get(s.colour) ?? [[], []];
      for (const [i, side] of [-1, 1].entries()) {
        if (Math.abs(s.a[across] - (fixed + side * wall.thickness / 2)) < .012)
          pair[i].push([Math.min(s.a[along], s.b[along]), Math.max(s.a[along], s.b[along])]);
      }
      faces.set(s.colour, pair);
    }
    const inks = [...faces].map(([colour, pair]) => {
      const runs = pair.map(merge);
      return { colour, runs, support: Math.min(...runs.map(face => face.reduce((sum, s) => sum + overlap(s, span), 0))) };
    }).filter(ink => ink.support > .25).sort((a, b) => b.support - a.support);
    if (!inks.length) continue;
    const { colour, runs } = inks[0];
    let candidates = merge(runs[0].flatMap(a => runs[1].flatMap(b => overlap(a, b) > .15 ? [[Math.max(a[0], b[0]), Math.min(a[1], b[1])] as Span] : [])));
    // Full existing axes protect both their masonry and their openings, including untyped ones.
    for (const other of [...plan.walls, ...additions]) {
      if (other.levelId !== wall.levelId || Math.abs(other.start[across] - other.end[across]) > .001
        || Math.abs(other.start[across] - fixed) > Math.max(other.thickness ?? 0, wall.thickness) / 2 + .012) continue;
      candidates = subtract(candidates, [Math.min(other.start[along], other.end[along]), Math.max(other.start[along], other.end[along])]);
    }
    for (const [lo, hi] of candidates) {
      if (hi - lo < .15 || hi - lo > 2 || Math.min(Math.abs(hi - span[0]), Math.abs(lo - span[1])) > 3) continue;
      const point = (at: number): Coordinate => along === 'x' ? { x: at, y: fixed } : { x: fixed, y: at };
      const connects = plan.walls.some(other => other.levelId === wall.levelId && other.thickness
        && Math.abs(other.start[along] - other.end[along]) < .001
        && [lo, hi].some(end => Math.abs(end - other.start[along]) <= other.thickness! / 2 + .015)
        && fixed >= Math.min(other.start[across], other.end[across]) - wall.thickness! / 2 - .015
        && fixed <= Math.max(other.start[across], other.end[across]) + wall.thickness! / 2 + .015);
      if (!connects) continue;
      // Several diagonal hatch strokes INSIDE the strip distinguish solid material from a
      // window's parallel rails, a dimension chain, or a pair of terrace paving joints.
      const hatched = strokes.filter(s => s.colour === colour && Math.abs(s.a.x - s.b.x) > .01 && Math.abs(s.a.y - s.b.y) > .01
        && [s.a, s.b].every(p => p[along] >= lo - .002 && p[along] <= hi + .002 && Math.abs(p[across] - fixed) < wall.thickness! / 2 + .002));
      if (hatched.length < 6) continue;
      if (openings.some(o => (!o.levelId || o.levelId === wall.levelId) && Math.abs(o.position[across] - fixed) < wall.thickness! / 2 + .02
        && overlap([lo, hi], [o.position[along] - (o.width ?? .15) / 2, o.position[along] + (o.width ?? .15) / 2]) > .005)) continue;
      const start = point(round(lo)), end = point(round(hi));
      additions.push({ id: `${wall.levelId ?? 'level-0'}:source-fragment:${start.x},${start.y}:${end.x},${end.y}`,
        start, end, thickness: wall.thickness, thicknessStatus: 'known', height: wall.height, heightStatus: wall.heightStatus,
        baseElevationZ: wall.baseElevationZ, levelId: wall.levelId, confidence: .95,
        provenance: { ...wall.provenance, analysisVersion: 'documented-wall-fragment-v1' }, reconstructionStatus: 'documented',
        reconstructionNote: `Fragment de maçonnerie relevé p. ${pageNumber} : deux faces et hachures, raccord au mur voisin. Hauteur reprise de l’alignement ${wall.id}.` });
    }
  }
  return additions.length ? { ...plan, walls: [...plan.walls, ...additions] } : plan;
}
