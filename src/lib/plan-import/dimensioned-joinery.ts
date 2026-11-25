import type { Coordinate, Door, Opening, ProjectPlan, Wall, Window } from '../../types/index.ts';
import type { PdfVectorPage } from './pdf-vector-extract.ts';

/** Printed dimensions and symbols are independent evidence. Never infer a door from a gap alone. */
export interface PrintedOpeningDimension {
  width: number; height: number; centre: Coordinate; direction: Coordinate; label: string;
}
const dot = (a: Coordinate, b: Coordinate) => a.x * b.x + a.y * b.y;
const minus = (a: Coordinate, b: Coordinate): Coordinate => ({ x: a.x - b.x, y: a.y - b.y });
const distance = (a: Coordinate, b: Coordinate) => Math.hypot(a.x - b.x, a.y - b.y);
const round = (n: number) => Math.round(n * 1000) / 1000;
function textPosition(t: PdfVectorPage['texts'][number]): Coordinate {
  const a = t.rotation ?? 0;
  return { x: t.x + Math.cos(a) * (t.width ?? 0) / 2, y: t.y + Math.sin(a) * (t.width ?? 0) / 2 };
}
function metres(text: string): number | null {
  if (!/^\d{1,3}(?:[.,]\d{1,2})?$/.test(text)) return null;
  const n = Number(text.replace(',', '.'));
  return /[.,]/.test(text) ? n : n / 100;
}
export function readPrintedOpeningDimensions(page: PdfVectorPage): PrintedOpeningDimension[] {
  const result: PrintedOpeningDimension[] = [];
  for (const t of page.texts) {
    const width = metres(t.text);
    if (width === null || width < .3 || width > 6 || !t.height) continue;
    const a = t.rotation ?? 0, direction = { x: Math.cos(a), y: Math.sin(a) }, normal = { x: -direction.y, y: direction.x };
    const centre = textPosition(t);
    // A width above a height, aligned in the text's own frame (including rotated dimension chains).
    const below = page.texts.filter(h => h !== t && Math.abs((h.rotation ?? 0) - a) < .02 && h.height && Math.abs(h.height - t.height!) < .1)
      .map(h => ({ h, delta: minus(textPosition(h), centre), value: metres(h.text) }))
      .filter(v => v.value !== null && v.value >= .5 && v.value <= 3 && Math.abs(dot(v.delta, direction)) < 1.2
        && dot(v.delta, normal) > t.height! * 1.05 && dot(v.delta, normal) < t.height! * 1.4);
    if (below.length !== 1) continue;
    result.push({ width, height: below[0].value!, centre, direction, label: `${t.text} × ${below[0].h.text}` });
  }
  return result;
}
export interface JoineryReading {
  plan: ProjectPlan;
  applied: Array<{ id: string; type: string; width: number; height: number; evidence: string }>;
  unresolved: string[];
}
interface Host { wall: Wall; position: Coordinate; positionOnWall: number; distance: number }
function hostAt(wall: Wall, position: Coordinate, width: number, direction: Coordinate): Host | null {
  const v = minus(wall.end, wall.start), length = Math.hypot(v.x, v.y);
  if (!length || !wall.thickness || wall.canonical?.canonicalizationStatus === 'ambiguous') return null;
  const u = { x: v.x / length, y: v.y / length };
  if (Math.abs(dot(u, direction)) < .999) return null;
  const t = dot(minus(position, wall.start), u);
  const projected = { x: wall.start.x + t * u.x, y: wall.start.y + t * u.y };
  if (t - width / 2 < -.001 || t + width / 2 > length + .001) return null;
  return { wall, position: projected, positionOnWall: t / length, distance: distance(position, projected) };
}

/** Enrich existing metric geometry; no wall axis, height, user decision or schedule is rewritten. */
export function applyDimensionedJoinery(plan: ProjectPlan, page: PdfVectorPage, perPoint: number, pageNumber: number): JoineryReading {
  if (plan.unit !== 'm' || !Number.isFinite(perPoint) || perPoint <= 0 || plan.levels.length !== 1) return { plan, applied: [], unresolved: [] };
  const transform = (p: Coordinate) => ({ x: p.x * perPoint, y: p.y * perPoint });
  const pairs = readPrintedOpeningDimensions(page).map(p => ({ ...p, centre: transform(p.centre) }));
  const sills = page.texts.flatMap(t => {
    const m = /^all(?:ège)?\.?\s*[:=]?\s*(\d[.,]\d{1,2})\b/i.exec(t.text);
    return m && !/pav[ée]|verre/i.test(t.text) ? [{ position: transform(textPosition(t)), value: Number(m[1].replace(',', '.')), text: t.text }] : [];
  });
  const all = [...plan.doors, ...plan.windows, ...plan.openings];
  const rejected = (plan.assistedDecisions ?? []).filter(d => d.kind === 'opening' && d.answer === 'not-opening')
    .flatMap(d => [...(d.undo?.doors ?? []), ...(d.undo?.windows ?? []), ...(d.undo?.openings ?? [])]);
  const changes = new Map<string, Opening>();
  const applied: JoineryReading['applied'] = [], unresolved: string[] = [];
  const protectedOpening = (o: Opening) => o.type !== 'opening' || !!o.userConfirmation || o.provenance?.source === 'user' || !!o.joinery || o.canonical?.physicalStatus === 'ambiguous'
    || o.reconstructionConcerns?.some(c => c === 'existence' || c === 'host' || c === 'semantic');
  const update = (o: Opening, type: 'door' | 'window', height: number, sill: number, label: string, symbol?: Opening['drawnSymbol']) => {
    if (protectedOpening(o) || !o.width || (o.height !== undefined && Math.abs(o.height - height) > .025)) return;
    const next: Opening = { ...o, type, height, heightStatus: 'known', elevationZ: sill, ...(type === 'window' ? { sillHeight: sill } : {}),
      ...(symbol ? { drawnSymbol: symbol } : {}), reconstructionStatus: 'documented', reconstructionConcerns: [], reconstructionNote: `Plan p. ${pageNumber} : ${label}.`,
      provenance: { ...o.provenance, source: 'imported', provider: 'pdf-vector', analysisVersion: 'dimensioned-joinery-v1' } };
    changes.set(o.id, next);
    applied.push({ id: o.id, type, width: o.width, height, evidence: next.reconstructionNote! });
  };
  for (const o of all) {
    if (protectedOpening(o) || !o.width || !o.hostWallId) continue;
    const wall = plan.walls.find(w => w.id === o.hostWallId);
    if (!wall) continue;
    const v = minus(wall.end, wall.start), length = Math.hypot(v.x, v.y), u = { x: v.x / length, y: v.y / length };
    const candidates = pairs.filter(p => Math.abs(p.width - o.width!) < .04 && Math.abs(dot(p.direction, u)) > .999
      && Math.abs(dot(minus(p.centre, o.position), u)) < .15 && distance(p.centre, o.position) < 3.6)
      .sort((a, b) => distance(a.centre, o.position) - distance(b.centre, o.position));
    if (candidates.length !== 1) continue;
    const notes = sills.filter(s => distance(s.position, o.position) < 1 && Math.abs(dot(minus(s.position, o.position), u)) < .3)
      .sort((a, b) => distance(a.position, o.position) - distance(b.position, o.position));
    if (!notes.length || (notes[1] && distance(notes[1].position, o.position) - distance(notes[0].position, o.position) < .2)) continue;
    const note = notes[0], pair = candidates[0];
    if (o.elevationZ !== undefined && Math.abs(o.elevationZ - note.value) > .02) continue;
    const glazed = /\b(?:vr|vi|vf)\b/i.test(note.text);
    if (note.value > 0 && !glazed) continue;
    update(o, glazed ? 'window' : 'door', pair.height, note.value, `${pair.width.toFixed(2)} × ${pair.height.toFixed(2)} m ; ${note.text}`, glazed ? 'glazing' : undefined);
  }

  // Quarter-circle door swings: control points must describe the actual 90° arc, and a nearby
  // printed W×H must agree with its radius. A north arrow / furniture arc cannot pass alone.
  const doorNotes = page.texts.flatMap(t => {
    const m = /^(\d{2,3})\s*[x×]\s*(\d{3})\b/i.exec(t.text);
    return m ? [{ width: Number(m[1]) / 100, height: Number(m[2]) / 100, position: transform(textPosition(t)), text: t.text }] : [];
  });
  for (const curve of page.curves ?? []) {
    if (curve.paint !== 20 || curve.points.length !== 4) continue;
    const [a, b, c, d] = curve.points.map(transform);
    const rx = Math.abs(d.x - a.x), ry = Math.abs(d.y - a.y);
    if (rx < .5 || rx > 1.5 || Math.abs(rx - ry) > .006) continue;
    const verticalStart = Math.abs(b.x - a.x) < .002 && Math.abs(c.y - d.y) < .002;
    const horizontalStart = Math.abs(b.y - a.y) < .002 && Math.abs(c.x - d.x) < .002;
    if (!verticalStart && !horizontalStart) continue;
    const hinge = verticalStart ? { x: d.x, y: a.y } : { x: a.x, y: d.y };
    if (Math.abs(distance(a, b) / rx - .552285) > .02 || Math.abs(distance(c, d) / rx - .552285) > .02) continue;
    const centre = { x: (a.x + d.x) / 2, y: (a.y + d.y) / 2 };
    const notes = doorNotes.filter(n => Math.abs(n.width - rx) < .015 && distance(n.position, centre) < .85).sort((a, b) => distance(a.position, centre) - distance(b.position, centre));
    if (!notes.length || (notes[1] && distance(notes[1].position, centre) - distance(notes[0].position, centre) < .2)) continue;
    const hosts = [a, d].flatMap(endpoint => {
      const u = { x: (endpoint.x - hinge.x) / rx, y: (endpoint.y - hinge.y) / rx };
      const position = { x: (hinge.x + endpoint.x) / 2, y: (hinge.y + endpoint.y) / 2 };
      return plan.walls.map(w => hostAt(w, position, notes[0].width, u)).filter((h): h is Host => !!h && h.distance <= h.wall.thickness! / 2 + .015);
    }).sort((a, b) => a.distance - b.distance);
    if (!hosts.length || (hosts[1] && hosts[1].distance - hosts[0].distance < .01)) { unresolved.push(`${notes[0].text} : mur hôte du battant non univoque.`); continue; }
    const host = hosts[0];
    if (rejected.some(o => distance(o.position, host.position) < .12 && Math.abs((o.width ?? 0) - notes[0].width) < .04)) continue;
    const nearby = all.filter(o => distance(o.position, host.position) < .12 && Math.abs((o.width ?? 0) - notes[0].width) < .04);
    if (nearby.length > 1 || (nearby[0] && protectedOpening(nearby[0]))) continue;
    const o: Opening = nearby[0] ?? { id: `${host.wall.id}:dimensioned-door-${round(host.positionOnWall)}`, type: 'opening', hostWallId: host.wall.id, levelId: host.wall.levelId, position: host.position, positionOnWall: host.positionOnWall, positionStatus: 'known', width: notes[0].width, confidence: .95 };
    if (!nearby.length && all.some(other => other.hostWallId === host.wall.id && distance(other.position, o.position) < ((other.width ?? 0) + o.width!) / 2)) continue;
    update(o, 'door', notes[0].height, 0, `${notes[0].text} cm et arc de battant mesuré`, 'swing');
  }
  if (!changes.size) return { plan, applied, unresolved };
  const updated = [...all.map(o => changes.get(o.id) ?? o), ...[...changes.values()].filter(o => !all.some(old => old.id === o.id))];
  return { plan: bindDimensionedOpeningHosts({ ...plan, doors: updated.filter((o): o is Door => o.type === 'door'), windows: updated.filter((o): o is Window => o.type === 'window'), openings: updated.filter(o => o.type === 'opening') }), applied, unresolved };
}

/** Rebind after level registration / canonicalization, using the final host identifiers. */
export function bindDimensionedOpeningHosts(plan: ProjectPlan): ProjectPlan {
  const changes = new Map<string, Opening>();
  // Apply the same measured aperture to overlapping, parallel masonry bands. The wall axes stay
  // unchanged; secondary hosts only receive the intersection and never a second window frame.
  for (const opening of [...plan.doors, ...plan.windows, ...plan.openings]) {
    if (opening.provenance?.analysisVersion !== 'dimensioned-joinery-v1' || opening.type === 'opening' || opening.userConfirmation) continue;
    const id = opening.id;
    const primary = plan.walls.find(w => w.id === opening.hostWallId);
    if (!primary || !opening.width || !primary.thickness) continue;
    const v = minus(primary.end, primary.start), length = Math.hypot(v.x, v.y), u = { x: v.x / length, y: v.y / length };
    const bindings = plan.walls.flatMap(w => {
      if (w.levelId !== primary.levelId || !w.thickness) return [];
      const v = minus(w.end, w.start), len = Math.hypot(v.x, v.y), dir = { x: v.x / len, y: v.y / len };
      if (Math.abs(dot(dir, u)) < .999) return [];
      if (w.id === primary.id) return [{ hostWallId: w.id, wallLength: len, positionOnWall: opening.positionOnWall!, position: opening.position, width: opening.width! }];
      const delta = minus(opening.position, w.start), t = dot(delta, dir);
      if (Math.abs(delta.x * dir.y - delta.y * dir.x) > Math.min(.08, (primary.thickness! + w.thickness) / 2) + .001) return [];
      const lo = Math.max(0, t - opening.width! / 2), hi = Math.min(len, t + opening.width! / 2);
      if (hi - lo < .01) return [];
      return [{ hostWallId: w.id, wallLength: len, positionOnWall: (lo + hi) / 2 / len,
        position: { x: w.start.x + dir.x * (lo + hi) / 2, y: w.start.y + dir.y * (lo + hi) / 2 }, width: hi - lo }];
    });
    if (bindings.length > 1) changes.set(id, { ...opening, hostBindings: bindings });
  }
  if (!changes.size) return plan;
  return { ...plan, doors: plan.doors.map(o => (changes.get(o.id) ?? o) as Door), windows: plan.windows.map(o => (changes.get(o.id) ?? o) as Window), openings: plan.openings };
}
