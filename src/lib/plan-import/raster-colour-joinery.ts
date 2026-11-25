import type { Opening, ProjectPlan, Wall } from '../../types';
import { DEFAULT_DOOR_HEIGHT_M, DEFAULT_WINDOW_HEIGHT_M, DEFAULT_WINDOW_SILL_M } from '../building/opening-completion.ts';

type Point = { x: number; y: number };
/** Source coordinates (PDF points), independent of the printed scale. Both jambs must exist. */
export interface RasterColourJoinery {
  start: Point;
  end: Point;
  thickness: number;
  symbol: 'glazing' | 'swing';
}

/** Preserve coloured joinery separately from the monochrome masonry reader. Colour alone is
 * never an opening: glazing needs two masonry jambs; a door also needs a quarter-circle and leaf.
 * In particular, orange wardrobe fronts and filled pool/landscape areas are not glazing. */
export function readRasterColourJoinery(pixels: Uint8ClampedArray, width: number, height: number, scale: number): RasterColourJoinery[] {
  const mask = new Uint8Array(width * height);
  for (let i = 0; i < mask.length; i++) {
    const r = pixels[i * 4], g = pixels[i * 4 + 1], b = pixels[i * 4 + 2];
    if (b - r > 55 && b - g > 35) mask[i] = 1;
    else if (r - b > 18 && r - g > 7) mask[i] = 2;
  }
  const black = (x: number, y: number) => {
    x = Math.round(x); y = Math.round(y);
    if (x < 0 || y < 0 || x >= width || y >= height) return false;
    const i = (y * width + x) * 4, rgb = [pixels[i], pixels[i + 1], pixels[i + 2]];
    return Math.max(...rgb) < 185 && Math.max(...rgb) - Math.min(...rgb) < 40;
  };
  const result: RasterColourJoinery[] = [];
  const seen = new Uint8Array(mask.length);
  const neighbours = [-2, -1, 0, 1, 2]; // reconnect at most one anti-aliased pixel
  const jambs = (a: Point, b: Point): RasterColourJoinery | null => {
    const horizontal = Math.abs(b.x - a.x) > Math.abs(b.y - a.y);
    const lo = horizontal ? a.x : a.y, hi = horizontal ? b.x : b.y, fixed = horizontal ? a.y : a.x;
    const sample = (p: number, n: number) => horizontal ? black(p, n) : black(n, p);
    const runs = (edge: number) => {
      const found: Array<{ lo: number; hi: number; at: number }> = [];
      for (let p = Math.round(edge - 3 * scale); p <= edge + 3 * scale; p++) {
        let start = -1;
        for (let n = Math.round(fixed - 18 * scale); n <= fixed + 18 * scale; n++) {
          const ink = sample(p, n) || (sample(p - 1, n) && sample(p + 1, n));
          if (ink && start < 0) start = n;
          if (!ink && start >= 0) {
            if (n - start >= 3 * scale && n - start <= 25 * scale && start <= fixed + 2 * scale && n >= fixed - 2 * scale) found.push({ lo: start, hi: n - 1, at: p });
            start = -1;
          }
        }
      }
      return found;
    };
    const pairs = runs(lo).flatMap(left => runs(hi).flatMap(right => {
      if (Math.abs(left.lo - right.lo) > 2 * scale || Math.abs(left.hi - right.hi) > 2 * scale) return [];
      const outerBottom = Math.max(left.hi, right.hi), outerTop = Math.min(left.lo, right.lo);
      // The jambs must continue as TWO wall faces outside the opening, not a furniture frame.
      const face = (p: number, n: number) => [-1, 0, 1].some(d => sample(p, n + d));
      const continuation = (n: number) => [3, 5, 7].filter(d => face(left.at - d * scale, n) && face(right.at + d * scale, n)).length >= 2;
      const findFace = (expected: number) => {
        for (let delta = 0; delta <= 3 * scale; delta++) for (const sign of [-1, 1]) {
          const n = expected + delta * sign;
          if (continuation(n)) return n;
        }
        return null;
      };
      const top = findFace(outerTop), bottom = findFace(outerBottom);
      if (top === null || bottom === null || bottom - top < 3 * scale || top > fixed + 2 * scale || bottom < fixed - 2 * scale) return [];
      return [{ left, right, top, bottom, cost: Math.abs(left.at - lo) + Math.abs(right.at - hi) }];
    })).sort((a, b) => a.cost - b.cost);
    const best = pairs[0];
    if (!best) return null;
    const centre = (best.top + best.bottom) / 2 / scale;
    return {
      start: horizontal ? { x: best.left.at / scale, y: centre } : { x: centre, y: best.left.at / scale },
      end: horizontal ? { x: best.right.at / scale, y: centre } : { x: centre, y: best.right.at / scale },
      thickness: (best.bottom - best.top) / scale,
      symbol: 'glazing',
    };
  };
  // A reference label can touch the blue glazing stroke. Connected components then combine
  // text and glazing into one square, incorrectly discarding the window. Read straight blue
  // runs first, still requiring the same two jambs and masonry-face continuations.
  const runsSeen: Array<{ horizontal: boolean; lo: number; hi: number; fixed: number }> = [];
  for (const horizontal of [true, false]) {
    const across = horizontal ? height : width, along = horizontal ? width : height;
    const blue = (p: number, n: number) => p >= 0 && n >= 0 && p < along && n < across && mask[horizontal ? n * width + p : p * width + n] === 1;
    for (let n = 0; n < across; n++) {
      let lo = -1;
      for (let p = 0; p <= along; p++) {
        if (blue(p, n)) { if (lo < 0) lo = p; continue; }
        if (lo < 0) continue;
        const hi = p - 1, extent = hi - lo;
        if (extent >= 12 * scale && extent <= 250 * scale
          && !runsSeen.some(r => r.horizontal === horizontal && Math.abs(r.fixed - n) <= 3 * scale && Math.abs(r.lo - lo) <= 3 * scale && Math.abs(r.hi - hi) <= 3 * scale)) {
          runsSeen.push({ horizontal, lo, hi, fixed: n });
          // A filled blue area is not a glazing stroke, even with a rectangular black border.
          const middle = Math.round((lo + hi) / 2), reach = Math.ceil(4 * scale);
          if (!blue(middle, n - reach) && !blue(middle, n + reach)) {
            const found = jambs(horizontal ? { x: lo, y: n } : { x: n, y: lo }, horizontal ? { x: hi, y: n } : { x: n, y: hi });
            if (found) result.push(found);
          }
        }
        lo = -1;
      }
    }
  }
  for (let seed = 0; seed < mask.length; seed++) {
    if (!mask[seed] || seen[seed]) continue;
    const colour = mask[seed], stack = [seed], members: number[] = [];
    seen[seed] = 1;
    let x0 = width, x1 = 0, y0 = height, y1 = 0;
    while (stack.length) {
      const at = stack.pop()!, x = at % width, y = Math.floor(at / width);
      members.push(at); x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
      for (const dy of neighbours) for (const dx of neighbours) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
        const next = ny * width + nx;
        if (!seen[next] && mask[next] === colour) { seen[next] = 1; stack.push(next); }
      }
    }
    const dx = x1 - x0, dy = y1 - y0, extent = Math.max(dx, dy);
    if (members.length < 15 || extent < 12 * scale || extent > 250 * scale) continue;
    if (colour === 1 && extent >= 6 * Math.max(1, Math.min(dx, dy))) {
      const horizontal = dx > dy;
      const found = jambs(horizontal ? { x: x0, y: (y0 + y1) / 2 } : { x: (x0 + x1) / 2, y: y0 }, horizontal ? { x: x1, y: (y0 + y1) / 2 } : { x: (x0 + x1) / 2, y: y1 });
      if (found) result.push(found);
      continue;
    }
    // A quarter-circle must occupy a square. Rectangles, letters and filled areas fail the
    // angular coverage, leaf coverage and empty-sector checks below.
    if (Math.min(dx, dy) / extent < .8 || extent > 85 * scale) continue;
    const near = (x: number, y: number) => {
      const reach = Math.max(2, Math.round(scale));
      for (let yy = Math.round(y - reach); yy <= y + reach; yy++) for (let xx = Math.round(x - reach); xx <= x + reach; xx++) {
        if (xx >= 0 && yy >= 0 && xx < width && yy < height && mask[yy * width + xx] === colour) return true;
      }
      return false;
    };
    const candidates: RasterColourJoinery[] = [];
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) {
      const cx = sx === 1 ? x0 : x1, cy = sy === 1 ? y0 : y1, radius = (dx + dy) / 2;
      let arc = 0, horizontalLeaf = 0, verticalLeaf = 0, interior = 0;
      for (let j = 1; j <= 19; j++) {
        const t = j / 20, angle = t * Math.PI / 2;
        if (near(cx + sx * radius * Math.cos(angle), cy + sy * radius * Math.sin(angle))) arc++;
        if (near(cx + sx * radius * t, cy)) horizontalLeaf++;
        if (near(cx, cy + sy * radius * t)) verticalLeaf++;
        if (near(cx + sx * radius * .55 * Math.cos(angle), cy + sy * radius * .55 * Math.sin(angle))) interior++;
      }
      if (arc < 15 || interior > 3) continue;
      const point = { x: cx, y: cy };
      const end = horizontalLeaf >= 15 && verticalLeaf < 8 ? { x: cx, y: cy + sy * radius } : verticalLeaf >= 15 && horizontalLeaf < 8 ? { x: cx + sx * radius, y: cy } : null;
      if (!end) continue;
      const found = jambs({ x: Math.min(point.x, end.x), y: Math.min(point.y, end.y) }, { x: Math.max(point.x, end.x), y: Math.max(point.y, end.y) });
      if (found) candidates.push({ ...found, symbol: 'swing' });
    }
    if (candidates.length === 1) result.push(candidates[0]);
  }
  return result.filter((symbol, index) => !result.slice(0, index).some(other => other.symbol === symbol.symbol
    && Math.hypot(other.start.x - symbol.start.x, other.start.y - symbol.start.y) <= 3
    && Math.hypot(other.end.x - symbol.end.x, other.end.y - symbol.end.y) <= 3));
}

/** Attach only to a coincident, fully containing host. When a measured interruption has no
 * host, its two proven jambs supply a local wall span; no neighbouring wall is moved or stretched. */
export function applyRasterColourJoinery(plan: ProjectPlan, symbols: RasterColourJoinery[], perPoint: number, levelId: string): ProjectPlan {
  const walls = [...plan.walls], doors = [...plan.doors], windows = [...plan.windows];
  for (const [index, symbol] of symbols.entries()) {
    const start = { x: symbol.start.x * perPoint, y: symbol.start.y * perPoint }, end = { x: symbol.end.x * perPoint, y: symbol.end.y * perPoint };
    const width = Math.hypot(end.x - start.x, end.y - start.y), horizontal = Math.abs(end.x - start.x) > Math.abs(end.y - start.y);
    const position = { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 }, thickness = symbol.thickness * perPoint;
    if (width < .2 || width > 8 || thickness < .035 || thickness > .65) continue;
    const fits = walls.filter(w => !w.levelId || w.levelId === levelId).flatMap(wall => {
      const dx = wall.end.x - wall.start.x, dy = wall.end.y - wall.start.y, length = Math.hypot(dx, dy);
      if (!length || (Math.abs(dx) > Math.abs(dy)) !== horizontal) return [];
      const distance = Math.abs((position.x - wall.start.x) * dy - (position.y - wall.start.y) * dx) / length;
      const t = ((position.x - wall.start.x) * dx + (position.y - wall.start.y) * dy) / (length * length);
      return distance <= Math.min(thickness, wall.thickness ?? thickness) / 2 + perPoint && t * length >= width / 2 - .01 && (1 - t) * length >= width / 2 - .01 ? [{ wall, t, distance }] : [];
    }).sort((a, b) => a.distance - b.distance);
    if (fits.length > 1) continue; // several physical hosts need reconciliation, never a guess
    let host = fits[0];
    const id = `${levelId}-colour-joinery-${index}`;
    if (!host) {
      const level = plan.levels.find(l => l.id === levelId);
      const wall: Wall = { id: `${id}-span`, start, end, thickness, thicknessStatus: 'known', height: level?.height ?? 2.5, heightStatus: level?.heightStatus ?? 'preview-default', baseElevationZ: level?.elevationZ ?? 0, levelId, confidence: .8, provenance: { source: 'imported', provider: 'pdf-raster:colour-jambs' } };
      host = { wall, t: .5, distance: 0 };
    }
    if ([...doors, ...windows, ...plan.openings].some(o => o.hostWallId === host.wall.id && Math.hypot(o.position.x - position.x, o.position.y - position.y) < width * .5)) continue;
    // Only XY and the symbol are measured here. Preview heights remain explicitly provisional;
    // they must never be reported as dimensions read from the architect's schedule.
    const door = symbol.symbol === 'swing', elevationZ = door ? 0 : DEFAULT_WINDOW_SILL_M;
    const height = Math.min(door ? DEFAULT_DOOR_HEIGHT_M : DEFAULT_WINDOW_HEIGHT_M, host.wall.height - elevationZ - .1);
    if (height <= .3) continue;
    if (!fits.length) walls.push(host.wall);
    const opening: Opening = { id, type: door ? 'door' : 'window', levelId, hostWallId: host.wall.id, position, positionStatus: 'known', positionOnWall: host.t, width, drawnSymbol: symbol.symbol, elevationZ, height, heightStatus: 'preview-default', reconstructionStatus: 'needs_confirmation', reconstructionConcerns: ['dimensions'], reconstructionNote: 'Symbole et deux jambages lus sur le plan. Hauteur et allège d’aperçu à recouper avec les façades et la nomenclature.', confidence: .8, provenance: { source: 'imported', provider: 'pdf-raster:colour-jambs' } };
    if (door) doors.push({ ...opening, type: 'door' });
    else windows.push({ ...opening, type: 'window', sillHeight: elevationZ });
  }
  return { ...plan, walls, doors, windows };
}
