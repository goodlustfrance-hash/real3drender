// MURS ET OUVERTURES D'UN DESSIN CAD (ticket « MOTEUR GÉNÉRAL PLAN → ARCHITECTURE → 3D »).
//
// Un DWG n'est jamais « toutes les LINE = murs ». Dans un dessin d'architecte, un mur est dessiné
// par ses DEUX FACES : deux traits parallèles, à quelques centimètres l'un de l'autre, sur un calque
// de maçonnerie. Une ligne isolée est une arête de meuble, une cote, un faîtage — pas un mur.
//
// Règles générales, valables à tout angle (murs obliques compris) :
//   - deux traits de mur parallèles (±1,5°), face à face sur au moins 15 cm, séparés de 5 à 65 cm,
//     forment un mur dont l'axe est au milieu et l'épaisseur est l'écart MESURÉ ;
//   - chaque face ne sert qu'une fois de chaque côté : un couloir entre deux murs n'est pas un mur ;
//   - les tronçons d'un même mur (même axe, même épaisseur) sont fusionnés, et un écart plus court
//     qu'une baie (poteau de chaînage, reprise de trait) ne l'interrompt pas ;
//   - l'interruption d'un mur est une OUVERTURE quand le dessin la prouve : traits de porte ou de
//     fenêtre (calques ou blocs développés) dans l'interruption ou dans le débattement. Le mur est
//     alors continu, percé à cet endroit. Une interruption étroite sans preuve est un passage ;
//     une large interruption sans preuve reste une interruption ;
//   - des traits de menuiserie posés DANS l'épaisseur d'un mur continu y percent une fenêtre ;
//   - une menuiserie dessinée par ses deux faces là où aucune maçonnerie ne passe est un mur vitré,
//     occupé par sa fenêtre sur toute sa longueur ;
//   - un muret ou garde-corps dessiné d'un seul trait devient un mur bas d'épaisseur estimée.
// Les seuils sont en MÈTRES et convertis dans l'unité du fichier : ils ne dépendent d'aucun plan.
import { CAD_UNIT_TO_METERS, type CADPoint, type CanonicalCADDocument } from "./canonical-cad.ts";
import type { LayerFilter } from "./cad-layers.ts";

export const MIN_WALL_THICKNESS_M = 0.05;
export const MAX_WALL_THICKNESS_M = 0.65;
const ANGLE_TOLERANCE = (1.5 * Math.PI) / 180;
const MIN_FACE_OVERLAP_M = 0.15;
const MIN_SEGMENT_M = 0.08;
const MERGE_OFFSET_M = 0.03;
const MERGE_GAP_M = 0.03;
const MIN_OPENING_M = 0.4;
const MAX_OPENING_M = 4.5;
/** Une interruption sans preuve plus étroite que cela est un passage (baie libre). */
const MAX_BARE_PASSAGE_M = 1.3;
/** Débattement d'une porte, de part et d'autre du mur. */
const SWING_REACH_M = 1.0;
const LOW_WALL_THICKNESS_M = 0.15;
const MIN_LOW_WALL_M = 0.8;
const MIN_GLAZING_THICKNESS_M = 0.03;
const MAX_GLAZING_THICKNESS_M = 0.4;
const MIN_GLAZED_WALL_M = 0.6;
const GLAZED_WALL_MIN_THICKNESS_M = 0.1;

export interface CadWall { id: string; start: CADPoint; end: CADPoint; thickness: number; low: boolean; glazed: boolean; layers: string[] }
export interface CadOpening { id: string; kind: "door" | "window" | "opening"; hostWallId: string; position: CADPoint; width: number; positionOnWall: number; evidence: string }
export interface CadWallExtraction {
  walls: CadWall[];
  openings: CadOpening[];
  report: { wallSegments: number; pairedFaces: number; unpairedFaces: number; bands: number; walls: number; lowWalls: number; glazedWalls: number; doors: number; windows: number; passages: number };
}

interface RawSegment { a: CADPoint; b: CADPoint; layer: string; block?: string }
interface Face { layer: string; low: boolean; offset: number; t0: number; t1: number }
interface Band { centre: number; thickness: number; t0: number; t1: number; low: boolean; layers: Set<string> }
interface Group { ux: number; uy: number; faces: Face[] }

const DOOR_LAYER = /door|porte|puerta|\bportas?\b|t[uü]r(en)?\b|\bdeur/i;
const WINDOW_LAYER = /window|fen[eê]tre|ventana|janela|finestr|fenster|\braam|glaz|vidri|cancel/i;

function segmentsOfDocument(document: CanonicalCADDocument, accept: (layer: string) => boolean, withArcs: boolean): RawSegment[] {
  const result: RawSegment[] = [];
  for (const line of document.lines) if (accept(line.layer)) result.push({ a: line.start, b: line.end, layer: line.layer, block: line.block });
  for (const polyline of document.polylines) {
    if (!accept(polyline.layer)) continue;
    const points = polyline.points;
    for (let index = 0; index + 1 < points.length; index += 1) result.push({ a: points[index], b: points[index + 1], layer: polyline.layer, block: polyline.block });
    if (polyline.closed && points.length > 2) result.push({ a: points[points.length - 1], b: points[0], layer: polyline.layer, block: polyline.block });
  }
  if (withArcs) {
    for (const arc of document.arcs) {
      if (!accept(arc.layer)) continue;
      const steps = 6;
      const start = (arc.startAngle * Math.PI) / 180, end = (arc.endAngle * Math.PI) / 180;
      const sweep = end >= start ? end - start : end + Math.PI * 2 - start;
      for (let index = 0; index < steps; index += 1) {
        const p = start + (sweep * index) / steps, q = start + (sweep * (index + 1)) / steps;
        result.push({ a: { x: arc.center.x + arc.radius * Math.cos(p), y: arc.center.y + arc.radius * Math.sin(p) }, b: { x: arc.center.x + arc.radius * Math.cos(q), y: arc.center.y + arc.radius * Math.sin(q) }, layer: arc.layer, block: arc.block });
      }
    }
  }
  return result;
}

/** Regroupe des traits par orientation, et les exprime dans le repère de leur groupe. */
function orientationGroups(segments: RawSegment[], isLow: (layer: string) => boolean): Group[] {
  const oriented = segments.map((segment) => {
    let angle = Math.atan2(segment.b.y - segment.a.y, segment.b.x - segment.a.x);
    if (angle < 0) angle += Math.PI;
    if (angle >= Math.PI) angle -= Math.PI;
    return { angle, segment, length: Math.hypot(segment.b.x - segment.a.x, segment.b.y - segment.a.y) };
  }).sort((first, second) => first.angle - second.angle);
  const clusters: Array<typeof oriented> = [];
  let current: typeof oriented = [];
  for (const entry of oriented) {
    if (current.length > 0 && entry.angle - current[current.length - 1].angle > ANGLE_TOLERANCE) { clusters.push(current); current = []; }
    current.push(entry);
  }
  if (current.length > 0) clusters.push(current);
  // Les orientations proches de 0 et de 180° sont la même direction.
  if (clusters.length > 1 && Math.PI - clusters[clusters.length - 1][clusters[clusters.length - 1].length - 1].angle + clusters[0][0].angle <= ANGLE_TOLERANCE) {
    const last = clusters.pop() as typeof oriented;
    clusters[0].push(...last.map((entry) => ({ ...entry, angle: entry.angle - Math.PI })));
  }
  return clusters.map((cluster) => {
    // Direction pondérée par la longueur : les longs traits de mur fixent l'axe, pas les petits.
    const sin = cluster.reduce((total, entry) => total + Math.sin(entry.angle * 2) * entry.length, 0);
    const cos = cluster.reduce((total, entry) => total + Math.cos(entry.angle * 2) * entry.length, 0);
    const mean = Math.atan2(sin, cos) / 2;
    const ux = Math.cos(mean), uy = Math.sin(mean);
    return { ux, uy, faces: cluster.map(({ segment }) => {
      const ta = segment.a.x * ux + segment.a.y * uy, tb = segment.b.x * ux + segment.b.y * uy;
      const offset = ((-segment.a.x * uy + segment.a.y * ux) + (-segment.b.x * uy + segment.b.y * ux)) / 2;
      return { layer: segment.layer, low: isLow(segment.layer), offset, t0: Math.min(ta, tb), t1: Math.max(ta, tb) };
    }) };
  });
}

/** Apparie les faces d'un groupe : chaque face ne sert qu'une fois de chaque côté, la plus proche
 *  d'abord, et rien ne doit s'intercaler entre les deux. */
function pairFaces(group: Group, minThickness: number, maxThickness: number, minOverlap: number): { bands: Band[]; paired: Set<number> } {
  const faces = group.faces.sort((first, second) => first.offset - second.offset);
  const usedBelow = new Map<number, Array<[number, number]>>();
  const usedAbove = new Map<number, Array<[number, number]>>();
  const covered = (used: Map<number, Array<[number, number]>>, face: number, lo: number, hi: number) => (used.get(face) ?? []).reduce((total, [a, b]) => total + Math.max(0, Math.min(b, hi) - Math.max(a, lo)), 0) >= (hi - lo) * 0.8;
  const mark = (used: Map<number, Array<[number, number]>>, face: number, lo: number, hi: number) => { const list = used.get(face); if (list) list.push([lo, hi]); else used.set(face, [[lo, hi]]); };
  const candidates: Array<{ i: number; j: number; thickness: number; lo: number; hi: number }> = [];
  for (let i = 0; i < faces.length; i += 1) {
    for (let j = i + 1; j < faces.length; j += 1) {
      const thickness = faces[j].offset - faces[i].offset;
      if (thickness < minThickness) continue;
      if (thickness > maxThickness) break;
      const lo = Math.max(faces[i].t0, faces[j].t0), hi = Math.min(faces[i].t1, faces[j].t1);
      if (hi - lo < minOverlap) continue;
      candidates.push({ i, j, thickness, lo, hi });
    }
  }
  candidates.sort((first, second) => first.thickness - second.thickness);
  const bands: Band[] = [];
  const paired = new Set<number>();
  for (const candidate of candidates) {
    if (covered(usedAbove, candidate.i, candidate.lo, candidate.hi) || covered(usedBelow, candidate.j, candidate.lo, candidate.hi)) continue;
    const between = faces.slice(candidate.i + 1, candidate.j).some((face) => Math.min(face.t1, candidate.hi) - Math.max(face.t0, candidate.lo) > (candidate.hi - candidate.lo) * 0.5);
    if (between) continue;
    mark(usedAbove, candidate.i, candidate.lo, candidate.hi);
    mark(usedBelow, candidate.j, candidate.lo, candidate.hi);
    paired.add(candidate.i); paired.add(candidate.j);
    const a = faces[candidate.i], b = faces[candidate.j];
    bands.push({ centre: (a.offset + b.offset) / 2, thickness: candidate.thickness, t0: candidate.lo, t1: candidate.hi, low: a.low && b.low, layers: new Set([a.layer, b.layer]) });
  }
  return { bands, paired };
}

/** Fusionne les tronçons d'un même mur (même axe, même épaisseur, qui se touchent). */
function mergeBands(bands: Band[], offsetTolerance: number, gapTolerance: number): Band[] {
  const sorted = [...bands].sort((first, second) => first.centre - second.centre || first.t0 - second.t0);
  const out: Band[] = [];
  for (const band of sorted) {
    const target = out.find((existing) => Math.abs(existing.centre - band.centre) <= offsetTolerance && Math.abs(existing.thickness - band.thickness) <= offsetTolerance && band.t0 <= existing.t1 + gapTolerance && band.t1 >= existing.t0 - gapTolerance);
    if (target) {
      const length = target.t1 - target.t0, extra = band.t1 - band.t0;
      target.centre = (target.centre * length + band.centre * extra) / Math.max(length + extra, 1e-9);
      target.t0 = Math.min(target.t0, band.t0); target.t1 = Math.max(target.t1, band.t1);
      target.low = target.low && band.low;
      band.layers.forEach((layer) => target.layers.add(layer));
    } else out.push({ ...band, layers: new Set(band.layers) });
  }
  return out;
}

const kindOfLayers = (segments: RawSegment[], outsideBand: boolean): "door" | "window" => {
  const doorish = segments.some((segment) => DOOR_LAYER.test(segment.layer) || (segment.block !== undefined && DOOR_LAYER.test(segment.block)));
  const windowish = segments.some((segment) => WINDOW_LAYER.test(segment.layer) || (segment.block !== undefined && WINDOW_LAYER.test(segment.block)));
  return doorish && !windowish ? "door" : windowish && !doorish ? "window" : outsideBand ? "door" : "window";
};

export function extractCadWalls(document: CanonicalCADDocument, filter: LayerFilter): CadWallExtraction {
  const metre = CAD_UNIT_TO_METERS[document.units] || 1;
  const m = (value: number) => value / metre;
  const wallRole = (layer: string) => {
    const role = filter.role(layer);
    return role === "wall" || role === "low_wall" || (!filter.prefersNamedLayers && role === "other");
  };
  const isLow = (layer: string) => filter.role(layer) === "low_wall";
  const longEnough = (segment: RawSegment) => Math.hypot(segment.b.x - segment.a.x, segment.b.y - segment.a.y) >= m(MIN_SEGMENT_M);
  const segments = segmentsOfDocument(document, wallRole, false).filter(longEnough);
  const evidence = segmentsOfDocument(document, (layer) => filter.role(layer) === "opening", true);

  // 1. MURS : appariement des faces, murets d'un seul trait, fusion des tronçons.
  let pairedFaces = 0;
  let bandCount = 0;
  const groups = orientationGroups(segments, isLow);
  const walls: CadWall[] = [];
  const openings: CadOpening[] = [];
  let doors = 0, windows = 0, passages = 0;
  const addOpening = (kind: CadOpening["kind"], wall: CadWall, along: { t0: number; t1: number; ux: number; uy: number; wallT0: number; wallLength: number }, proof: string) => {
    const centre = (along.t0 + along.t1) / 2;
    const offsetCentre = { x: wall.start.x + along.ux * (centre - along.wallT0), y: wall.start.y + along.uy * (centre - along.wallT0) };
    openings.push({ id: `cad-opening-${openings.length}`, kind, hostWallId: wall.id, position: offsetCentre, width: along.t1 - along.t0, positionOnWall: (centre - along.wallT0) / along.wallLength, evidence: proof });
    if (kind === "door") doors += 1; else if (kind === "window") windows += 1; else passages += 1;
  };
  const wallFrames = new Map<string, { ux: number; uy: number; centre: number; t0: number; t1: number; thickness: number }>();

  for (const group of groups) {
    const { bands: paired, paired: pairedSet } = pairFaces(group, m(MIN_WALL_THICKNESS_M), m(MAX_WALL_THICKNESS_M), m(MIN_FACE_OVERLAP_M));
    pairedFaces += pairedSet.size;
    const bands = [...paired];
    group.faces.forEach((face, index) => {
      if (pairedSet.has(index) || !face.low || face.t1 - face.t0 < m(MIN_LOW_WALL_M)) return;
      bands.push({ centre: face.offset, thickness: m(LOW_WALL_THICKNESS_M), t0: face.t0, t1: face.t1, low: true, layers: new Set([face.layer]) });
    });
    bandCount += bands.length;
    // Parcours LE LONG des murs : un tronçon ne cherche sa suite que vers l'avant, il doit donc être
    // traité avant elle.
    const merged = mergeBands(bands, m(MERGE_OFFSET_M), m(MERGE_GAP_M)).sort((first, second) => first.t0 - second.t0);
    const consumed = new Set<Band>();
    for (const band of merged) {
      if (consumed.has(band)) continue;
      consumed.add(band);
      let wall = { ...band, layers: new Set(band.layers) };
      const gaps: Array<{ lo: number; hi: number; kind: CadOpening["kind"]; evidence: string }> = [];
      for (;;) {
        const next = merged.filter((other) => !consumed.has(other) && Math.abs(other.centre - wall.centre) <= m(MERGE_OFFSET_M) * 2 && Math.abs(other.thickness - wall.thickness) <= m(MERGE_OFFSET_M) * 2 && other.t0 >= wall.t1 - m(MERGE_GAP_M))
          .sort((first, second) => first.t0 - second.t0)[0];
        if (!next) break;
        const gap = next.t0 - wall.t1;
        if (gap > m(MAX_OPENING_M)) break;
        // Un écart plus court qu'une ouverture est un joint : un poteau de chaînage, une reprise
        // de trait. Le mur continue, et la recherche d'ouvertures aussi.
        if (gap < m(MIN_OPENING_M)) {
          consumed.add(next);
          wall = { ...wall, t1: Math.max(wall.t1, next.t1), low: wall.low && next.low, layers: new Set([...wall.layers, ...next.layers]) };
          continue;
        }
        const inGap = evidence.filter((segment) => {
          const midX = (segment.a.x + segment.b.x) / 2, midY = (segment.a.y + segment.b.y) / 2;
          const t = midX * group.ux + midY * group.uy;
          const offset = -midX * group.uy + midY * group.ux;
          return t > wall.t1 - m(0.05) && t < next.t0 + m(0.05) && Math.abs(offset - wall.centre) <= wall.thickness / 2 + m(SWING_REACH_M);
        });
        let kind: CadOpening["kind"] | null = null;
        let proof = "";
        if (inGap.length > 0) {
          const outside = inGap.some((segment) => Math.abs(-((segment.a.x + segment.b.x) / 2) * group.uy + ((segment.a.y + segment.b.y) / 2) * group.ux - wall.centre) > wall.thickness / 2 + m(0.1));
          kind = kindOfLayers(inGap, outside);
          proof = `${inGap.length} trait(s) de menuiserie (${[...new Set(inGap.map((segment) => segment.layer))].slice(0, 2).join(", ")})`;
        } else if (gap <= m(MAX_BARE_PASSAGE_M)) {
          kind = "opening";
          proof = "interruption du mur sans menuiserie dessinée";
        }
        if (!kind) break;
        gaps.push({ lo: wall.t1, hi: next.t0, kind, evidence: proof });
        consumed.add(next);
        wall = { ...wall, t1: next.t1, low: wall.low && next.low, layers: new Set([...wall.layers, ...next.layers]) };
      }
      const point = (t: number): CADPoint => ({ x: group.ux * t - group.uy * wall.centre, y: group.uy * t + group.ux * wall.centre });
      const cadWall: CadWall = { id: `cad-wall-${walls.length}`, start: point(wall.t0), end: point(wall.t1), thickness: wall.thickness, low: wall.low, glazed: false, layers: [...wall.layers] };
      walls.push(cadWall);
      wallFrames.set(cadWall.id, { ux: group.ux, uy: group.uy, centre: wall.centre, t0: wall.t0, t1: wall.t1, thickness: wall.thickness });
      for (const gap of gaps) addOpening(gap.kind, cadWall, { t0: gap.lo, t1: gap.hi, ux: group.ux, uy: group.uy, wallT0: wall.t0, wallLength: wall.t1 - wall.t0 }, gap.evidence);
    }
  }

  // 2. MENUISERIES DANS L'ÉPAISSEUR D'UN MUR CONTINU : une fenêtre dessinée dans le mur, sans que
  //    la maçonnerie soit interrompue sur le dessin.
  for (const wall of walls) {
    const frame = wallFrames.get(wall.id);
    if (!frame || wall.low) continue;
    const inside = evidence.filter((segment) => {
      const dx = segment.b.x - segment.a.x, dy = segment.b.y - segment.a.y;
      const length = Math.hypot(dx, dy);
      if (length < m(0.1) || Math.abs(dx * frame.uy - dy * frame.ux) / length > Math.sin(3 * Math.PI / 180)) return false;
      const mid = { x: (segment.a.x + segment.b.x) / 2, y: (segment.a.y + segment.b.y) / 2 };
      return Math.abs(-mid.x * frame.uy + mid.y * frame.ux - frame.centre) <= frame.thickness / 2 + m(0.02);
    });
    const intervals = inside.map((segment) => {
      const ta = segment.a.x * frame.ux + segment.a.y * frame.uy, tb = segment.b.x * frame.ux + segment.b.y * frame.uy;
      return { lo: Math.max(frame.t0, Math.min(ta, tb)), hi: Math.min(frame.t1, Math.max(ta, tb)), segment };
    }).filter((entry) => entry.hi - entry.lo > m(0.05)).sort((first, second) => first.lo - second.lo);
    const runs: Array<{ lo: number; hi: number; segments: RawSegment[] }> = [];
    for (const entry of intervals) {
      const last = runs[runs.length - 1];
      if (last && entry.lo <= last.hi + m(0.1)) { last.hi = Math.max(last.hi, entry.hi); last.segments.push(entry.segment); }
      else runs.push({ lo: entry.lo, hi: entry.hi, segments: [entry.segment] });
    }
    const existing = openings.filter((opening) => opening.hostWallId === wall.id).map((opening) => {
      const centre = frame.t0 + opening.positionOnWall * (frame.t1 - frame.t0);
      return { lo: centre - opening.width / 2, hi: centre + opening.width / 2 };
    });
    for (const run of runs) {
      if (run.hi - run.lo < m(MIN_OPENING_M) || run.hi - run.lo > frame.t1 - frame.t0 - m(0.1)) continue;
      if (existing.some((other) => Math.min(other.hi, run.hi) - Math.max(other.lo, run.lo) > 0)) continue;
      addOpening(kindOfLayers(run.segments, false), wall, { t0: run.lo, t1: run.hi, ux: frame.ux, uy: frame.uy, wallT0: frame.t0, wallLength: frame.t1 - frame.t0 }, `${run.segments.length} trait(s) de menuiserie dans l'épaisseur du mur`);
      existing.push({ lo: run.lo, hi: run.hi });
    }
  }

  // 3. MURS VITRÉS : une menuiserie dessinée par ses deux faces là où aucune maçonnerie ne passe.
  let glazedWalls = 0;
  const glazingSegments = segmentsOfDocument(document, (layer) => filter.role(layer) === "opening", false).filter((segment) => Math.hypot(segment.b.x - segment.a.x, segment.b.y - segment.a.y) >= m(0.3));
  for (const group of orientationGroups(glazingSegments, () => false)) {
    const { bands } = pairFaces(group, m(MIN_GLAZING_THICKNESS_M), m(MAX_GLAZING_THICKNESS_M), m(MIN_GLAZED_WALL_M));
    for (const band of mergeBands(bands, m(0.05), m(0.1))) {
      if (band.t1 - band.t0 < m(MIN_GLAZED_WALL_M)) continue;
      // Déjà portée par un mur (fenêtre dans l'épaisseur) ou par une baie (fenêtre dans une
      // interruption) : ce n'est pas un mur de plus.
      const carried = walls.some((wall) => {
        const frame = wallFrames.get(wall.id);
        if (!frame || Math.abs(frame.ux * group.uy - frame.uy * group.ux) > Math.sin(2 * Math.PI / 180)) return false;
        const sign = frame.ux * group.ux + frame.uy * group.uy >= 0 ? 1 : -1;
        const lateral = Math.abs(band.centre * sign - frame.centre);
        const lo = Math.min(band.t0 * sign, band.t1 * sign), hi = Math.max(band.t0 * sign, band.t1 * sign);
        const overlap = Math.min(hi, frame.t1 + m(0.05)) - Math.max(lo, frame.t0 - m(0.05));
        return lateral <= frame.thickness / 2 + band.thickness / 2 + m(0.05) && overlap >= (hi - lo) * 0.5;
      });
      if (carried) continue;
      // Un MOTIF n'est pas une menuiserie : des traits parallèles répétés à pas régulier (hachure
      // de balcon, calepinage) s'apparient deux à deux sans rien dessiner de construit.
      const neighbours = group.faces.filter((face) => Math.abs(face.offset - band.centre) <= band.thickness * 3 && Math.min(face.t1, band.t1) - Math.max(face.t0, band.t0) > (band.t1 - band.t0) * 0.5).length;
      if (neighbours >= 5) continue;
      const point = (t: number): CADPoint => ({ x: group.ux * t - group.uy * band.centre, y: group.uy * t + group.ux * band.centre });
      // Un mur vitré s'appuie sur la maçonnerie : au moins une de ses extrémités rejoint un mur.
      const touchesMasonry = [point(band.t0), point(band.t1)].some((end) => walls.some((wall) => {
        if (wall.glazed) return false;
        const dx = wall.end.x - wall.start.x, dy = wall.end.y - wall.start.y;
        const lengthSquared = dx * dx + dy * dy;
        const t = lengthSquared === 0 ? 0 : Math.max(0, Math.min(1, ((end.x - wall.start.x) * dx + (end.y - wall.start.y) * dy) / lengthSquared));
        return Math.hypot(end.x - (wall.start.x + dx * t), end.y - (wall.start.y + dy * t)) <= wall.thickness / 2 + m(0.35);
      }));
      if (!touchesMasonry) continue;
      const thickness = Math.max(band.thickness, m(GLAZED_WALL_MIN_THICKNESS_M));
      const cadWall: CadWall = { id: `cad-wall-${walls.length}`, start: point(band.t0), end: point(band.t1), thickness, low: false, glazed: true, layers: [...band.layers] };
      walls.push(cadWall);
      wallFrames.set(cadWall.id, { ux: group.ux, uy: group.uy, centre: band.centre, t0: band.t0, t1: band.t1, thickness });
      const margin = Math.min(m(0.05), (band.t1 - band.t0) * 0.05);
      addOpening("window", cadWall, { t0: band.t0 + margin, t1: band.t1 - margin, ux: group.ux, uy: group.uy, wallT0: band.t0, wallLength: band.t1 - band.t0 }, "menuiserie dessinée sans maçonnerie (mur vitré)");
      glazedWalls += 1;
    }
  }

  return {
    walls,
    openings,
    report: { wallSegments: segments.length, pairedFaces, unpairedFaces: segments.length - pairedFaces, bands: bandCount, walls: walls.length, lowWalls: walls.filter((wall) => wall.low).length, glazedWalls, doors, windows, passages },
  };
}
