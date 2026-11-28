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
import { cadDoorSymbols } from "./cad-opening-symbols.ts";
import type { LayerFilter } from "./cad-layers.ts";

export const MIN_WALL_THICKNESS_M = 0.05;
export const MAX_WALL_THICKNESS_M = 0.65;
const ANGLE_TOLERANCE = (1.5 * Math.PI) / 180;
const MIN_FACE_OVERLAP_M = 0.15;
const MIN_SEGMENT_M = 0.005;
const MERGE_OFFSET_M = 0.03;
const MERGE_GAP_M = 0.03;
const MIN_OPENING_M = 0.4;
/** Longueur maximale d'un poteau ou d'un trumeau isolé, et entraxe à partir duquel deux d'entre eux
 *  ne forment plus un mur percé. */
const MAX_PIER_LENGTH_M = 1.6;
const PIER_MIN_SPACING_M = 2.5;
const MAX_OPENING_M = 8;
const LOW_WALL_THICKNESS_M = 0.15;
const MIN_LOW_WALL_M = 0.8;
const MIN_GLAZING_THICKNESS_M = 0.03;
const MAX_GLAZING_THICKNESS_M = 0.4;
const MIN_GLAZED_WALL_M = 0.6;
const GLAZED_WALL_MIN_THICKNESS_M = 0.1;
/** Longueur minimale d'une paroi fine reprise hors des calques de murs : au-delà de tout meuble. */
const MIN_FINE_ENCLOSURE_M = 2.5;
/** Une paroi dessinée en aplat hors calque de murs : épaisseur de cloison à mur, longueur de paroi. */
const MIN_STRIP_THICKNESS_M = 0.05;
const MAX_STRIP_THICKNESS_M = 0.5;
const MIN_STRIP_LENGTH_M = 1.5;
/** Épaisseur du support d'une porte dessinée entre deux murs, sans mur dans son axe (huisserie). */
const DOOR_SUPPORT_THICKNESS_M = 0.08;
/** Portée à laquelle un élément poché en trait fin « touche » un mur coupé. */
const POCHE_ATTACH_M = 0.08;
/** Portée à laquelle une paroi dessinée en aplat « rejoint » un mur lu. */
const STRIP_ATTACH_M = 0.35;

export interface CadWall { id: string; start: CADPoint; end: CADPoint; thickness: number; low: boolean; glazed: boolean; layers: string[]; solidSourceId?: string }
export interface CadOpening { id: string; kind: "door" | "window" | "opening"; hostWallId: string; position: CADPoint; width: number; positionOnWall: number; evidence: string }
export interface CadWallExtraction {
  walls: CadWall[];
  /** Les traits de murs COUPÉS dont les murs sont tirés (traits vus libres exclus) : c'est contre eux
   *  que la reconstruction est jugée (voir cad-fidelity.ts). */
  faces: Array<{ a: CADPoint; b: CADPoint }>;
  /** Les traits VUS libres des calques de murs, tels quels : toitures du niveau inférieur, pergola,
   *  jardinières. Écartés des murs, JAMAIS jetés — ils sont lus ensuite comme toitures (cad-roofs.ts). */
  seenInk: Array<{ a: CADPoint; b: CADPoint }>;
  openings: CadOpening[];
  unresolvedGeometry: Array<{ sourceId: string; position: CADPoint; reason: string }>;
  unresolvedSymbols: Array<{ sourceIds: string[]; position: CADPoint; width: number }>;
  /** `projectedLines` : traits des calques de murs écartés comme traits VUS libres (voir freeProjectedInk). */
  report: { wallSegments: number; pairedFaces: number; unpairedFaces: number; bands: number; walls: number; lowWalls: number; glazedWalls: number; doors: number; windows: number; passages: number; projectedLines: number };
}

interface RawSegment { id: string; a: CADPoint; b: CADPoint; layer: string; block?: string; weight?: number }
interface Face { sourceId: string; layer: string; low: boolean; offset: number; t0: number; t1: number }
interface Band { centre: number; thickness: number; t0: number; t1: number; low: boolean; layers: Set<string> }
interface Group { ux: number; uy: number; faces: Face[] }


function segmentsOfDocument(document: CanonicalCADDocument, accept: (layer: string) => boolean, withArcs: boolean): RawSegment[] {
  const result: RawSegment[] = [];
  for (const line of document.lines) if (accept(line.layer)) result.push({ id: line.id, a: line.start, b: line.end, layer: line.layer, block: line.block, weight: line.weight });
  for (const polyline of document.polylines) {
    if (!accept(polyline.layer)) continue;
    const points = polyline.points;
    for (let index = 0; index + 1 < points.length; index += 1) result.push({ id: polyline.id, a: points[index], b: points[index + 1], layer: polyline.layer, block: polyline.block, weight: polyline.weight });
    if (polyline.closed && points.length > 2) result.push({ id: polyline.id, a: points[points.length - 1], b: points[0], layer: polyline.layer, block: polyline.block, weight: polyline.weight });
  }
  if (withArcs) {
    for (const arc of document.arcs) {
      if (!accept(arc.layer)) continue;
      const steps = 6;
      const start = (arc.startAngle * Math.PI) / 180, end = (arc.endAngle * Math.PI) / 180;
      const sweep = end >= start ? end - start : end + Math.PI * 2 - start;
      for (let index = 0; index < steps; index += 1) {
        const p = start + (sweep * index) / steps, q = start + (sweep * (index + 1)) / steps;
        result.push({ id: arc.id, a: { x: arc.center.x + arc.radius * Math.cos(p), y: arc.center.y + arc.radius * Math.sin(p) }, b: { x: arc.center.x + arc.radius * Math.cos(q), y: arc.center.y + arc.radius * Math.sin(q) }, layer: arc.layer, block: arc.block, weight: arc.weight });
      }
    }
  }
  return result;
}

/** Épaisseur de trait (mm) à partir de laquelle un trait de mur est COUPÉ par le plan. */
export const CUT_LINE_MIN_MM = 0.25;

/** LE TRAIT COUPÉ ET LE TRAIT VU. Un plan d'architecte trace en trait FORT ce que le plan de coupe
 *  traverse — les murs, à hauteur d'homme — et en trait FIN ce qu'il voit plus bas ou au-delà :
 *  muret, jardinière, pergola, bord d'allée, et, sur un plan d'étage, les toitures du niveau
 *  inférieur. Mesuré sur un DWG réel : murs coupés à 0,30 mm, tout le reste des calques de murs à
 *  0,13–0,18 mm ; sans cette distinction, les toits du rez-de-chaussée devenaient un étage entier et
 *  les jardinières du jardin des murs de 2,5 m.
 *
 *  La règle ne joue que quand le dessin porte LES DEUX classes — des traits coupés (≥ 0,25 mm) sur
 *  au moins 10 m, et des traits fins (< 0,25 mm) sur au moins 5 % des calques de murs. Un fichier
 *  sans épaisseurs, ou d'une seule classe, garde exactement le comportement d'avant. Rend le test
 *  « trait vu », ou `null` quand le dessin ne distingue rien. */
export function projectedWallWeight(segments: Array<{ a: CADPoint; b: CADPoint; weight?: number }>, metre: number): ((segment: { weight?: number }) => boolean) | null {
  let cut = 0, seen = 0, total = 0;
  for (const segment of segments) {
    const length = Math.hypot(segment.b.x - segment.a.x, segment.b.y - segment.a.y) * metre;
    total += length;
    if (segment.weight === undefined) continue;
    if (segment.weight >= CUT_LINE_MIN_MM) cut += length; else seen += length;
  }
  if (total === 0 || cut < 10 || seen < total * 0.05) return null;
  return (segment) => segment.weight !== undefined && segment.weight < CUT_LINE_MIN_MM;
}

/** Portée (m) à laquelle l'extrémité d'un trait vu « touche » un trait coupé. */
const ATTACHED_M = 0.6;

/** LES TRAITS VUS LIBRES. Un trait fin qui relie deux traits coupés — allège ou seuil en travers
 *  d'une baie, jambage, cloison dessinée fine — complète le bâtiment : il reste une face de mur,
 *  comme avant. Un trait fin LIBRE, dont une extrémité au moins ne touche aucun trait coupé, est un
 *  élément vu : jardinière, pergola, bord d'allée, toiture du niveau inférieur. Mesuré sur un DWG
 *  réel : 145 traits libres (461 m, tout le jardin) contre 55 traits reliants (82 m) qui fermaient
 *  les chambres. */
function freeProjectedInk(ink: RawSegment[], seen: (segment: RawSegment) => boolean, metre: number): Set<RawSegment> {
  const reach = ATTACHED_M / metre;
  const cell = reach * 2;
  const grid = new Map<string, RawSegment[]>();
  const cut = ink.filter((segment) => !seen(segment));
  for (const segment of cut) {
    const x0 = Math.floor(Math.min(segment.a.x, segment.b.x) / cell), x1 = Math.floor(Math.max(segment.a.x, segment.b.x) / cell);
    const y0 = Math.floor(Math.min(segment.a.y, segment.b.y) / cell), y1 = Math.floor(Math.max(segment.a.y, segment.b.y) / cell);
    if ((x1 - x0 + 1) * (y1 - y0 + 1) > 10_000) continue;
    for (let x = x0; x <= x1; x += 1) for (let y = y0; y <= y1; y += 1) {
      const key = `${x}|${y}`;
      const bucket = grid.get(key);
      if (bucket) bucket.push(segment); else grid.set(key, [segment]);
    }
  }
  const touches = (point: CADPoint) => {
    const cx = Math.floor(point.x / cell), cy = Math.floor(point.y / cell);
    for (let x = cx - 1; x <= cx + 1; x += 1) for (let y = cy - 1; y <= cy + 1; y += 1) {
      for (const segment of grid.get(`${x}|${y}`) ?? []) {
        const dx = segment.b.x - segment.a.x, dy = segment.b.y - segment.a.y, l2 = dx * dx + dy * dy;
        const t = l2 ? Math.max(0, Math.min(1, ((point.x - segment.a.x) * dx + (point.y - segment.a.y) * dy) / l2)) : 0;
        if (Math.hypot(point.x - segment.a.x - t * dx, point.y - segment.a.y - t * dy) <= reach) return true;
      }
    }
    return false;
  };
  return new Set(ink.filter((segment) => seen(segment) && !(touches(segment.a) && touches(segment.b))));
}

/** Part du contour d'un aplat qui doit suivre des traits vus pour qu'il soit lui-même un élément vu. */
const SEEN_OUTLINE_SHARE = 0.5;
/** Part du contour bordée de traits coupés au-delà de laquelle l'aplat reste un mur coupé. */
const CUT_OUTLINE_SHARE = 0.1;

/** L'ÉPAISSEUR DE TRAIT DU CONTOUR D'UN APLAT. Rend, pour un contour donné, l'épaisseur du trait vu
 *  qui le borde — ou `undefined` quand il est bordé de traits coupés, ou d'aucun trait (un mur
 *  dessiné par son seul aplat reste un mur coupé, comme avant). Chaque arête est sondée en cinq
 *  points : un trait la borde quand il passe à `reach` de ces points. */
function seenOutlineWeight(strokes: RawSegment[], seen: (segment: RawSegment) => boolean, reach: number, cell: number): (points: CADPoint[]) => number | undefined {
  const grid = new Map<string, RawSegment[]>();
  for (const stroke of strokes) {
    if (stroke.weight === undefined) continue;
    const x0 = Math.floor((Math.min(stroke.a.x, stroke.b.x) - reach) / cell), x1 = Math.floor((Math.max(stroke.a.x, stroke.b.x) + reach) / cell);
    const y0 = Math.floor((Math.min(stroke.a.y, stroke.b.y) - reach) / cell), y1 = Math.floor((Math.max(stroke.a.y, stroke.b.y) + reach) / cell);
    if ((x1 - x0 + 1) * (y1 - y0 + 1) > 10_000) continue;
    for (let x = x0; x <= x1; x += 1) for (let y = y0; y <= y1; y += 1) {
      const key = `${x}|${y}`;
      const bucket = grid.get(key);
      if (bucket) bucket.push(stroke); else grid.set(key, [stroke]);
    }
  }
  const along = (point: CADPoint, ux: number, uy: number): { seen: number | undefined; cut: boolean } => {
    let seenWeight: number | undefined, cut = false;
    for (const stroke of grid.get(`${Math.floor(point.x / cell)}|${Math.floor(point.y / cell)}`) ?? []) {
      const dx = stroke.b.x - stroke.a.x, dy = stroke.b.y - stroke.a.y, length = Math.hypot(dx, dy);
      // Le trait LONGE l'arête : un trait qui la croise (retour de mur, jambage) ne la borde pas.
      if (length === 0 || Math.abs(dx * uy - dy * ux) > length * 0.05) continue;
      const t = Math.max(0, Math.min(1, ((point.x - stroke.a.x) * dx + (point.y - stroke.a.y) * dy) / (length * length)));
      if (Math.hypot(point.x - stroke.a.x - t * dx, point.y - stroke.a.y - t * dy) > reach) continue;
      if (seen(stroke)) seenWeight = Math.max(seenWeight ?? 0, stroke.weight as number); else cut = true;
    }
    return { seen: seenWeight, cut };
  };
  return (points) => {
    let perimeter = 0, seenLength = 0, cutLength = 0, weight: number | undefined;
    for (let index = 0; index < points.length; index += 1) {
      const a = points[index], b = points[(index + 1) % points.length];
      const length = Math.hypot(b.x - a.x, b.y - a.y);
      if (length === 0) continue;
      perimeter += length;
      const ux = (b.x - a.x) / length, uy = (b.y - a.y) / length;
      for (const share of [0.1, 0.3, 0.5, 0.7, 0.9]) {
        const probe = along({ x: a.x + (b.x - a.x) * share, y: a.y + (b.y - a.y) * share }, ux, uy);
        if (probe.cut) cutLength += length / 5;
        else if (probe.seen !== undefined) { seenLength += length / 5; weight = Math.max(weight ?? 0, probe.seen); }
      }
    }
    return perimeter > 0 && seenLength >= perimeter * SEEN_OUTLINE_SHARE && cutLength <= perimeter * CUT_OUTLINE_SHARE ? weight : undefined;
  };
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
      return { sourceId: segment.id, layer: segment.layer, low: isLow(segment.layer), offset, t0: Math.min(ta, tb), t1: Math.max(ta, tb) };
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

export function extractCadWalls(document: CanonicalCADDocument, filter: LayerFilter, metreFactor?: number): CadWallExtraction {
  // Le facteur unité→mètre vient du FICHIER quand il le déclare, ou de l'INFÉRENCE de l'appelant
  // (canonical-to-plan lit l'unité sur les textes) : sans lui, tous les seuils — épaisseur de mur,
  // recouvrement des faces, largeur de baie — tombent en unités brutes, et un dessin millimétré
  // n'apparie plus aucune face (mesuré : 0 mur apparié, 143 traits isolés, zéro ouverture).
  const metre = metreFactor ?? CAD_UNIT_TO_METERS[document.units] ?? 1;
  const m = (value: number) => value / metre;
  const uniqueSegments = (items: RawSegment[]) => {
    const tolerance = m(0.00001);
    const same = (a: CADPoint, b: CADPoint) => Math.hypot(a.x - b.x, a.y - b.y) <= tolerance;
    const kept: RawSegment[] = [];
    for (const item of items) if (!kept.some(other => (same(item.a, other.a) && same(item.b, other.b)) || (same(item.a, other.b) && same(item.b, other.a)))) kept.push(item);
    return kept;
  };
  const wallRole = (layer: string) => {
    const role = filter.role(layer);
    return role === "wall" || role === "low_wall" || (!filter.prefersNamedLayers && role === "other");
  };
  const isLow = (layer: string) => filter.role(layer) === "low_wall";
  // Un SOLID est de la matière où qu'il soit ; une hachure ne l'est que pleine ET sur un calque de
  // murs — les aplats des autres calques colorent des meubles, des sols, des légendes.
  const masonryFill = (fill: { sourceEntityType: string; solid?: boolean; layer: string }) => fill.sourceEntityType !== "HATCH" || (fill.solid === true && (filter.role(fill.layer) === "wall" || filter.role(fill.layer) === "low_wall"));
  const longEnough = (segment: RawSegment) => Math.hypot(segment.b.x - segment.a.x, segment.b.y - segment.a.y) >= m(MIN_SEGMENT_M);
  const symbolLayer = (layer: string) => filter.keeps(layer) || filter.role(layer) === "other";
  const symbols = cadDoorSymbols({ ...document, lines: document.lines.filter(l => symbolLayer(l.layer)), polylines: document.polylines.filter(p => symbolLayer(p.layer)), arcs: document.arcs.filter(a => symbolLayer(a.layer)) }, metre);
  const swingIds = new Set(symbols.flatMap(symbol => symbol.sourceIds));
  // Les traits VUS et LIBRES des calques de murs (jardinière, pergola, toiture du niveau inférieur)
  // ne sont pas des faces de murs coupés : voir projectedWallWeight et freeProjectedInk.
  // LE MUR POCHÉ. Un aplat plein sur un calque de murs EST un mur coupé : son contour donne ses
  // faces, exactement comme deux traits parallèles. Certains exports ne dessinent leurs murs que
  // comme cela ; sans ces contours, il ne restait que les rares murs redessinés en traits.
  //
  // UN MUR PEUT AUSSI ÊTRE UN APLAT HORS CALQUE DE MURS : la « partie à construire » d'un projet
  // d'aménagement est couramment un rectangle coloré, long et mince, posé sur un calque quelconque
  // (mesuré : les cloisons neuves et le mur mitoyen d'un restaurant, en jaune sur un calque « None »).
  // N'est retenu qu'un rectangle exact aux proportions d'une paroi — jamais une surface de sol,
  // de couloir ou de meuble, qui n'ont pas cette minceur.
  const wallStrip = (points: CADPoint[]): boolean => {
    if (points.length !== 4) return false;
    const side = (index: number) => ({ x: points[(index + 1) % 4].x - points[index].x, y: points[(index + 1) % 4].y - points[index].y });
    const [a, b, c] = [side(0), side(1), side(2)];
    const la = Math.hypot(a.x, a.y), lb = Math.hypot(b.x, b.y), lc = Math.hypot(c.x, c.y);
    if (la === 0 || lb === 0 || Math.abs(a.x * b.x + a.y * b.y) > la * lb * 0.01 || Math.abs(la - lc) > Math.max(la, lc) * 0.01) return false;
    const thin = Math.min(la, lb), long = Math.max(la, lb);
    return thin >= m(MIN_STRIP_THICKNESS_M) && thin <= m(MAX_STRIP_THICKNESS_M) && long >= m(MIN_STRIP_LENGTH_M) && long >= thin * 4;
  };
  const solidFills = (document.fills ?? []).filter((fill) => fill.sourceEntityType === "HATCH" && fill.solid === true && fill.points.length >= 3);
  const wallFills = solidFills.filter((fill) => filter.role(fill.layer) === "wall" || filter.role(fill.layer) === "low_wall");
  const outlineOf = (fill: (typeof solidFills)[number], weight?: number): RawSegment[] => fill.points.map((point, index) => ({ id: fill.id, a: point, b: fill.points[(index + 1) % fill.points.length], layer: fill.layer, block: fill.block, ...(weight === undefined ? {} : { weight }) }));
  const strokeInk = segmentsOfDocument(document, wallRole, true);
  const stripFills = solidFills.filter((fill) => filter.role(fill.layer) === "other" && wallStrip(fill.points));
  const pocheFills = [...wallFills, ...stripFills];
  const seenFromAbove = projectedWallWeight([...strokeInk, ...pocheFills.flatMap((fill) => outlineOf(fill))], metre);
  // UN APLAT SUIT LE TRAIT QUI LE BORDE. Un mur poché est un mur coupé — sauf quand le dessin dit
  // lui-même le contraire : ses deux faces sont tracées en trait FIN, celui des éléments vus sous le
  // plan de coupe. ArchiCAD remplit ainsi ses murets et ses bacs comme ses murs ; lu comme coupé,
  // l'aplat ancrait ses propres traits fins et tout redevenait un mur de pleine hauteur (mesuré : les
  // quatre jardinières à palmier d'une piscine, 4 × 4 m, reliées en deux murs de 33 m percés de
  // « baies » de 6 m — sept pièces dans le bassin).
  //
  // RACCORDÉ À LA CONSTRUCTION, il reste un ouvrage du bâtiment — mais BAS : le trait fin dit qu'il
  // passe sous le plan de coupe. Muret de cour, cloison basse de sanitaires, garde-corps maçonné
  // (mesuré : l'enceinte d'une cour de service montait à la pleine hauteur du rez-de-chaussée).
  // Seul l'élément ISOLÉ — bac, jardinière — sort des murs : il est un élément vu du site.
  const seenPoche = seenFromAbove ? seenOutlineWeight(strokeInk, seenFromAbove, m(0.015), m(1)) : () => undefined;
  const pocheWeights = pocheFills.map((fill) => seenPoche(fill.points));
  /** Les murs pochés en trait fin RACCORDÉS à la construction : des murets (voir plus bas). */
  const lowFills: Array<(typeof pocheFills)[number]> = [];
  if (seenFromAbove && pocheWeights.some((weight) => weight !== undefined)) {
    const reach = m(POCHE_ATTACH_M);
    // L'appui est un trait réellement COUPÉ (trait fort) : un aplat sans trait, une dalle de
    // passerelle ou une margelle ne font pas d'une jardinière voisine un mur.
    const anchors: RawSegment[] = strokeInk.filter((segment) => segment.weight !== undefined && !seenFromAbove(segment));
    const near = (point: CADPoint) => anchors.some((segment) => {
      const dx = segment.b.x - segment.a.x, dy = segment.b.y - segment.a.y, l2 = dx * dx + dy * dy;
      const t = l2 ? Math.max(0, Math.min(1, ((point.x - segment.a.x) * dx + (point.y - segment.a.y) * dy) / l2)) : 0;
      return Math.hypot(point.x - segment.a.x - t * dx, point.y - segment.a.y - t * dy) <= reach;
    });
    for (let pass = 0; pass < 6; pass += 1) {
      const joined = pocheFills.map((fill, index) => (pocheWeights[index] !== undefined && fill.points.some(near) ? index : -1)).filter((index) => index >= 0);
      if (joined.length === 0) break;
      for (const index of joined) { pocheWeights[index] = undefined; lowFills.push(pocheFills[index]); anchors.push(...outlineOf(pocheFills[index])); }
    }
  }
  const pocheInk: RawSegment[] = pocheFills.flatMap((fill, index) => outlineOf(fill, pocheWeights[index]));
  const wallInk = [...strokeInk, ...pocheInk];
  const freeInk = seenFromAbove ? freeProjectedInk(wallInk, seenFromAbove, metre) : new Set<RawSegment>();
  const segments = wallInk.filter(segment => longEnough(segment) && !swingIds.has(segment.id) && !freeInk.has(segment));
  const evidence = segmentsOfDocument(document, (layer) => filter.role(layer) === "opening" || filter.role(layer) === "other", true);
  const glazingEvidence = evidence.filter(segment => !swingIds.has(segment.id));

  // 1. MURS : appariement des faces, murets d'un seul trait, fusion des tronçons.
  const unresolvedGeometry: CadWallExtraction["unresolvedGeometry"] = [];
  let pairedFaces = 0;
  let bandCount = 0;
  const groups = orientationGroups(segments, isLow);
  // CAD often splits a short jamb face into several collinear LINE entities.
  // Join touching ink before applying architectural overlap thresholds.
  for (const group of groups) {
    const faces: Face[] = [];
    for (const face of [...group.faces].sort((a, b) => a.t0 - b.t0)) {
      const previous = faces.find(other => other.low === face.low && Math.abs(other.offset - face.offset) <= m(0.001) && face.t0 <= other.t1 + m(0.005) && face.t1 >= other.t0 - m(0.005));
      if (previous) {
        previous.t0 = Math.min(previous.t0, face.t0); previous.t1 = Math.max(previous.t1, face.t1);
        previous.sourceId += `,${face.sourceId}`;
      } else faces.push({ ...face });
    }
    group.faces = faces;
  }
  const walls: CadWall[] = [];
  let nextWallId = 0;
  const openings: CadOpening[] = [];
  let nextOpeningId = 0;
  let doors = 0, windows = 0, passages = 0;
  const addOpening = (kind: CadOpening["kind"], wall: CadWall, along: { t0: number; t1: number; ux: number; uy: number; wallT0: number; wallLength: number }, proof: string) => {
    const centre = (along.t0 + along.t1) / 2;
    const offsetCentre = { x: wall.start.x + along.ux * (centre - along.wallT0), y: wall.start.y + along.uy * (centre - along.wallT0) };
    openings.push({ id: `cad-opening-${nextOpeningId++}`, kind, hostWallId: wall.id, position: offsetCentre, width: along.t1 - along.t0, positionOnWall: (centre - along.wallT0) / along.wallLength, evidence: proof });
    if (kind === "door") doors += 1; else if (kind === "window") windows += 1; else passages += 1;
  };
  const wallFrames = new Map<string, { ux: number; uy: number; centre: number; t0: number; t1: number; thickness: number }>();

  for (const group of groups) {
    const { bands: paired, paired: pairedSet } = pairFaces(group, m(MIN_WALL_THICKNESS_M), m(MAX_WALL_THICKNESS_M), m(MIN_FACE_OVERLAP_M));
    pairedFaces += pairedSet.size;
    group.faces.forEach((face, index) => {
      if (pairedSet.has(index)) return;
      const t = (face.t0 + face.t1) / 2;
      unresolvedGeometry.push({ sourceId: face.sourceId, position: { x: group.ux * t - group.uy * face.offset, y: group.uy * t + group.ux * face.offset }, reason: "face isolée : aucun appariement architectural démontré" });
    });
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
      let supportedLength = band.t1 - band.t0;
      const gaps: Array<{ lo: number; hi: number; kind: CadOpening["kind"]; evidence: string }> = [];
      for (;;) {
        const next = merged.filter((other) => !consumed.has(other) && Math.abs(other.centre - wall.centre) <= m(MERGE_OFFSET_M) * 2 && Math.abs(other.thickness - wall.thickness) <= m(MERGE_OFFSET_M) * 2 && other.t0 >= wall.t1 - m(MERGE_GAP_M))
          .sort((first, second) => first.t0 - second.t0)[0];
        if (!next) break;
        const gap = next.t0 - wall.t1;
        if (gap > m(MAX_OPENING_M)) break;
        // Two short returns must not create a thick wall across several metres
        // of another, thinner wall or an open room. Most of this proposed support
        // must be explained by masonry or by an opening profile spanning the gap.
        const nextSolid = next.t1 - next.t0;
        const coveringProfiles = glazingEvidence.filter(segment => {
          const dx = segment.b.x - segment.a.x, dy = segment.b.y - segment.a.y, length = Math.hypot(dx, dy);
          if (length < gap * 0.8 || Math.abs(dx * group.uy - dy * group.ux) > length * Math.sin(3 * Math.PI / 180)) return false;
          const ts = [segment.a, segment.b].map(p => p.x * group.ux + p.y * group.uy);
          const lateral = Math.abs(-segment.a.x * group.uy + segment.a.y * group.ux - wall.centre);
          return Math.min(...ts) <= wall.t1 + m(0.05) && Math.max(...ts) >= next.t0 - m(0.05) && lateral <= wall.thickness / 2 && filter.role(segment.layer) !== "wall";
        });
        const coveredByProfile = new Set(coveringProfiles.map(segment => Math.round((-segment.a.x * group.uy + segment.a.y * group.ux) / m(0.005)))).size >= 2;
        if (gap >= m(MIN_OPENING_M) && (supportedLength + nextSolid) / (next.t1 - wall.t0) < 0.3 && !coveredByProfile) {
          const t = (wall.t1 + next.t0) / 2;
          unresolvedGeometry.push({ sourceId: group.faces.filter(face => Math.abs(face.offset - wall.centre) <= wall.thickness / 2 + m(0.01)).map(face => face.sourceId).join(","), position: { x: group.ux * t - group.uy * wall.centre, y: group.uy * t + group.ux * wall.centre }, reason: "intervalle entre retours courts : continuité du support non démontrée" });
          break;
        }
        // DEUX POTEAUX ALIGNÉS NE SONT PAS UN MUR PERCÉ D'UNE BAIE. Deux massifs courts (la taille
        // d'un poteau ou d'un trumeau), séparés par bien plus qu'une porte, sans aucun profil de
        // menuiserie entre eux : ce sont deux éléments porteurs d'une salle ouverte. Reliés, ils
        // devenaient un mur plein de 60 cm d'épaisseur en travers de la salle (mesuré : la trame de
        // poteaux d'un restaurant, 1,4 m de massif tous les 6 m).
        if (!coveredByProfile && gap >= m(PIER_MIN_SPACING_M) && gap >= Math.max(wall.t1 - wall.t0, nextSolid) * 2 && wall.t1 - wall.t0 <= m(MAX_PIER_LENGTH_M) && nextSolid <= m(MAX_PIER_LENGTH_M)) break;
        supportedLength += nextSolid;
        // Un écart plus court qu'une ouverture est un joint : un poteau de chaînage, une reprise
        // de trait. Le mur continue, et la recherche d'ouvertures aussi.
        if (gap < m(MIN_OPENING_M)) {
          consumed.add(next);
          wall = { ...wall, t1: Math.max(wall.t1, next.t1), low: wall.low && next.low, layers: new Set([...wall.layers, ...next.layers]) };
          continue;
        }
        const filledJoint = (document.fills ?? []).some(fill => {
          if (!["wall", "structure", "other"].includes(filter.role(fill.layer)) || !masonryFill(fill)) return false;
          const along = fill.points.map(p => p.x * group.ux + p.y * group.uy), lateral = fill.points.map(p => -p.x * group.uy + p.y * group.ux);
          return Math.min(...along) <= wall.t1 + m(0.02) && Math.max(...along) >= next.t0 - m(0.02) && Math.min(...lateral) <= wall.centre && Math.max(...lateral) >= wall.centre;
        });
        if (filledJoint) {
          consumed.add(next);
          wall = { ...wall, t1: next.t1, layers: new Set([...wall.layers, ...next.layers]) };
          continue;
        }
        // The gap proves an opening interval, not its type or the leaf width.
        // A door and adjacent glazing may share this gap. Resolve their exact
        // spans below, then keep any unexplained remainder as a candidate.
        const leaf = evidence.find(segment => {
          const dx = segment.b.x - segment.a.x, dy = segment.b.y - segment.a.y, length = Math.hypot(dx, dy);
          if (Math.abs(length - gap) > m(0.04) || Math.abs(dx * group.ux + dy * group.uy) > length * Math.sin(3 * Math.PI / 180)) return false;
          return [segment.a, segment.b].some(p => {
            const t = p.x * group.ux + p.y * group.uy, lateral = Math.abs(-p.x * group.uy + p.y * group.ux - wall.centre);
            return lateral <= wall.thickness / 2 + m(0.02) && Math.min(Math.abs(t - wall.t1), Math.abs(t - next.t0)) <= m(0.04);
          });
        });
        gaps.push({ lo: wall.t1, hi: next.t0, kind: leaf ? "door" : "opening", evidence: leaf ? `vantail perpendiculaire sur jambage, longueur égale au passage ; source ${leaf.id}` : "interruption entre deux portions du même support ; nature à confirmer" });
        consumed.add(next);
        wall = { ...wall, t1: next.t1, low: wall.low && next.low, layers: new Set([...wall.layers, ...next.layers]) };
      }
      const point = (t: number): CADPoint => ({ x: group.ux * t - group.uy * wall.centre, y: group.uy * t + group.ux * wall.centre });
      const cadWall: CadWall = { id: `cad-wall-${nextWallId++}`, start: point(wall.t0), end: point(wall.t1), thickness: wall.thickness, low: wall.low, glazed: false, layers: [...wall.layers] };
      walls.push(cadWall);
      wallFrames.set(cadWall.id, { ux: group.ux, uy: group.uy, centre: wall.centre, t0: wall.t0, t1: wall.t1, thickness: wall.thickness });
      for (const gap of gaps) addOpening(gap.kind, cadWall, { t0: gap.lo, t1: gap.hi, ux: group.ux, uy: group.uy, wallT0: wall.t0, wallLength: wall.t1 - wall.t0 }, gap.evidence);
    }
  }

  // LES MURETS : un mur dont le corps est un aplat tracé en trait fin et raccordé à la construction.
  if (lowFills.length > 0) {
    const within = (point: CADPoint, polygon: CADPoint[]) => {
      let hit = false;
      for (let index = 0, previous = polygon.length - 1; index < polygon.length; previous = index++) {
        const a = polygon[index], b = polygon[previous];
        if ((a.y > point.y) !== (b.y > point.y) && point.x < ((b.x - a.x) * (point.y - a.y)) / (b.y - a.y) + a.x) hit = !hit;
      }
      return hit;
    };
    for (const wall of walls) {
      if (wall.low) continue;
      const samples = [0.25, 0.5, 0.75].map((t) => ({ x: wall.start.x + (wall.end.x - wall.start.x) * t, y: wall.start.y + (wall.end.y - wall.start.y) * t }));
      if (samples.every((point) => lowFills.some((fill) => within(point, fill.points)))) wall.low = true;
    }
  }

  // Nested parallel strokes inside an already reconstructed thicker support
  // are not a second independent wall (glazing commonly supplies such strokes).
  const nested = new Set(walls.filter(inner => {
    const f = wallFrames.get(inner.id)!;
    return walls.some(outer => {
      if (outer === inner || outer.thickness < inner.thickness + m(0.03)) return false;
      const g = wallFrames.get(outer.id)!;
      if (Math.abs(f.ux * g.uy - f.uy * g.ux) > Math.sin(ANGLE_TOLERANCE)) return false;
      const ends = [inner.start, inner.end].map(p => ({ t: p.x * g.ux + p.y * g.uy, lateral: Math.abs(-p.x * g.uy + p.y * g.ux - g.centre) }));
      return ends.every(p => p.t >= g.t0 - m(0.01) && p.t <= g.t1 + m(0.01) && p.lateral + inner.thickness / 2 <= outer.thickness / 2 + m(0.001));
    });
  }).map(w => w.id));
  // Gaps between strokes of that nested strip are not holes in the outer wall.
  // Actual leaves and glazing are resolved against the surviving support below.
  for (let i = openings.length - 1; i >= 0; i--) if (nested.has(openings[i].hostWallId)) openings.splice(i, 1);
  for (let i = walls.length - 1; i >= 0; i--) if (nested.has(walls[i].id)) { wallFrames.delete(walls[i].id); walls.splice(i, 1); }

  // Rectangular filled masonry at a wall junction (often an inserted column).
  // Its dimensions are measured from the transformed polygon, not from a name.
  for (const fill of document.fills ?? []) {
    if (!["wall", "structure", "other"].includes(filter.role(fill.layer)) || !masonryFill(fill) || fill.points.length !== 4) continue;
    const [a, b, c, d] = fill.points;
    const ux0 = b.x - a.x, uy0 = b.y - a.y, vx = d.x - a.x, vy = d.y - a.y;
    const length = Math.hypot(ux0, uy0), thickness = Math.hypot(vx, vy);
    if (Math.min(length, thickness) < m(0.12) || Math.max(length, thickness) > m(1.2)) continue;
    if (Math.abs(ux0 * vx + uy0 * vy) > length * thickness * 0.01 || Math.hypot(c.x - b.x - vx, c.y - b.y - vy) > m(0.01)) continue;
    const centre = { x: (a.x + c.x) / 2, y: (a.y + c.y) / 2 };
    const ux = ux0 / length, uy = uy0 / length;
    const touching = walls.some(w => {
      const dx = w.end.x - w.start.x, dy = w.end.y - w.start.y, l2 = dx * dx + dy * dy;
      const t = l2 ? Math.max(0, Math.min(1, ((centre.x - w.start.x) * dx + (centre.y - w.start.y) * dy) / l2)) : 0;
      return [w.start, w.end, { x: w.start.x + t * dx, y: w.start.y + t * dy }].some(p => Math.abs((p.x - centre.x) * ux + (p.y - centre.y) * uy) <= length / 2 + m(0.1) && Math.abs(-(p.x - centre.x) * uy + (p.y - centre.y) * ux) <= thickness / 2 + m(0.1));
    });
    if (!touching) continue;
    if (walls.some(w => w.solidSourceId && Math.hypot((w.start.x + w.end.x) / 2 - centre.x, (w.start.y + w.end.y) / 2 - centre.y) < m(0.01))) continue;
    const start = { x: centre.x - ux * length / 2, y: centre.y - uy * length / 2 };
    const end = { x: centre.x + ux * length / 2, y: centre.y + uy * length / 2 };
    const wall: CadWall = { id: `cad-wall-${nextWallId++}`, start, end, thickness, low: false, glazed: false, layers: [fill.layer], solidSourceId: fill.id };
    walls.push(wall);
    wallFrames.set(wall.id, { ux, uy, centre: -centre.x * uy + centre.y * ux, t0: start.x * ux + start.y * uy, t1: end.x * ux + end.y * uy, thickness });
  }

  // A swing at an end or corner also proves the support across the opening.
  // Extend only along the measured closed radius, with masonry at both jambs.
  const anchored = (point: CADPoint) => segments.some(segment => {
    const dx = segment.b.x - segment.a.x, dy = segment.b.y - segment.a.y, l2 = dx * dx + dy * dy;
    const t = l2 ? Math.max(0, Math.min(1, ((point.x - segment.a.x) * dx + (point.y - segment.a.y) * dy) / l2)) : 0;
    return Math.hypot(point.x - segment.a.x - t * dx, point.y - segment.a.y - t * dy) <= m(0.05);
  }) || glazingEvidence.some(cap => {
    const dx = cap.b.x - cap.a.x, dy = cap.b.y - cap.a.y, length = Math.hypot(dx, dy);
    if (length < m(0.05) || length > m(0.4)) return false;
    const t = ((point.x - cap.a.x) * dx + (point.y - cap.a.y) * dy) / length ** 2;
    if (t < 0 || t > 1 || Math.hypot(point.x - cap.a.x - t * dx, point.y - cap.a.y - t * dy) > m(0.03)) return false;
    // A glazing end cap is a jamb only when both ends meet perpendicular
    // profiles. A nearby isolated symbol stroke does not anchor a door.
    return [cap.a, cap.b].every(end => glazingEvidence.some(profile => {
      const px = profile.b.x - profile.a.x, py = profile.b.y - profile.a.y, pl = Math.hypot(px, py);
      return pl > m(0.3) && Math.abs(dx * px + dy * py) < length * pl * 0.05 && Math.min(Math.hypot(profile.a.x - end.x, profile.a.y - end.y), Math.hypot(profile.b.x - end.x, profile.b.y - end.y)) < m(0.03);
    }));
  }) || walls.some(wall => {
    if (wall.glazed || wall.low) return false;
    const dx = wall.end.x - wall.start.x, dy = wall.end.y - wall.start.y;
    const l2 = dx * dx + dy * dy;
    const t = l2 ? Math.max(0, Math.min(1, ((point.x - wall.start.x) * dx + (point.y - wall.start.y) * dy) / l2)) : 0;
    return Math.hypot(point.x - wall.start.x - t * dx, point.y - wall.start.y - t * dy) <= wall.thickness / 2 + m(0.12);
  });
  const spans = symbols.map(symbol => ({ a: symbol.hinge, b: symbol.closed, ids: [...symbol.sourceIds] }));
  // Opposing leaves meeting at their closed tips describe one double door.
  for (let i = 0; i < spans.length; i += 1) for (let j = spans.length - 1; j > i; j -= 1) {
    const a = spans[i], b = spans[j];
    const u = { x: a.b.x - a.a.x, y: a.b.y - a.a.y }, v = { x: b.b.x - b.a.x, y: b.b.y - b.a.y };
    if (u.x * v.x + u.y * v.y >= 0 || Math.abs(u.x * v.y - u.y * v.x) > Math.hypot(u.x, u.y) * Math.hypot(v.x, v.y) * 0.03) continue;
    const tips = Math.hypot(a.b.x - b.b.x, a.b.y - b.b.y) <= m(0.05);
    // DEUX VANTAUX SUR UN MÊME PIVOT : une grande porte d'entrée et son vantail semi-fixe tournent
    // autour d'un poteau central, leurs bouts fermés sur les deux jambages. Aucune charnière n'est
    // sur la maçonnerie — la baie va d'un jambage à l'autre (mesuré : une entrée de 2,92 m, vantaux
    // de 1,92 m et 1,00 m, restée sans porte).
    const pivot = !tips && Math.hypot(a.a.x - b.a.x, a.a.y - b.a.y) <= m(0.05);
    if (!tips && !pivot) continue;
    spans[i] = tips ? { a: a.a, b: b.a, ids: [...a.ids, ...b.ids] } : { a: a.b, b: b.b, ids: [...a.ids, ...b.ids] };
    spans.splice(j, 1);
  }
  for (const span of spans) {
    const dx = span.b.x - span.a.x, dy = span.b.y - span.a.y, length = Math.hypot(dx, dy);
    if (!anchored(span.a) || !anchored(span.b)) continue;
    const candidates = walls.flatMap(wall => {
      const frame = wallFrames.get(wall.id);
      if (!frame || wall.low || wall.glazed || wall.solidSourceId || Math.abs(dx * frame.uy - dy * frame.ux) > length * Math.sin(3 * Math.PI / 180)) return [];
      const values = [span.a, span.b].map(p => ({ t: p.x * frame.ux + p.y * frame.uy, lateral: Math.abs(-p.x * frame.uy + p.y * frame.ux - frame.centre) }));
      if (values.some(p => p.lateral > frame.thickness / 2 + m(0.05))) return [];
      const lo = Math.min(...values.map(p => p.t)), hi = Math.max(...values.map(p => p.t));
      if (lo > frame.t1 + m(0.15) + 1e-6 || hi < frame.t0 - m(0.15) - 1e-6) return [];
      return [{ wall, frame, lo, hi, extension: Math.max(0, frame.t0 - lo) + Math.max(0, hi - frame.t1) }];
    }).sort((a, b) => a.extension - b.extension);
    if (!candidates.length) {
      // UNE PORTE ENTRE DEUX MURS PORTE SON PROPRE SUPPORT. Au bout d'un dégagement, à l'entrée d'une
      // salle d'eau, la porte occupe toute la largeur entre deux murs parallèles : aucun mur n'est
      // dessiné dans son axe, seulement ses deux jambages — déjà vérifiés ancrés sur la maçonnerie.
      // Sans support, elle restait un symbole non rattaché et la pièce qu'elle ferme restait ouverte
      // (mesuré : sept portes de salles d'eau et de WC sur deux niveaux).
      if (length < m(MIN_OPENING_M) || length > m(MAX_PIER_LENGTH_M)) continue;
      const ux = dx / length, uy = dy / length;
      const support: CadWall = { id: `cad-wall-${nextWallId++}`, start: { ...span.a }, end: { ...span.b }, thickness: m(DOOR_SUPPORT_THICKNESS_M), low: false, glazed: false, layers: [] };
      walls.push(support);
      wallFrames.set(support.id, { ux, uy, centre: -span.a.x * uy + span.a.y * ux, t0: span.a.x * ux + span.a.y * uy, t1: span.b.x * ux + span.b.y * uy, thickness: support.thickness });
      const margin = Math.min(m(0.03), length * 0.04);
      const t0 = span.a.x * ux + span.a.y * uy;
      addOpening("door", support, { t0: t0 + margin, t1: t0 + length - margin, ux, uy, wallT0: t0, wallLength: length }, `arc et vantail radial entre deux jambages, sans mur dans son axe : la porte porte son support ; sources ${span.ids.join(", ")}`);
      continue;
    }
    const { wall, frame } = candidates[0];
    let { lo, hi } = candidates[0];
    const existing = openings.filter(o => o.hostWallId === wall.id).map(o => ({ o, centre: frame.t0 + o.positionOnWall * (frame.t1 - frame.t0) }));
    // Where masonry jambs enclose this leaf alone, the cut is the measured rough
    // opening (including its frame), not just the shorter radius of the leaf.
    const rough = existing.find(({ o, centre }) => o.kind === "opening" && centre - o.width / 2 <= lo + m(0.03) && centre + o.width / 2 >= hi - m(0.03) && o.width - (hi - lo) <= frame.thickness * 2 + m(0.03));
    if (rough) { lo = rough.centre - rough.o.width / 2; hi = rough.centre + rough.o.width / 2; }
    if (existing.some(({ o, centre }) => o.kind === "door" && Math.min(hi, centre + o.width / 2) - Math.max(lo, centre - o.width / 2) >= (hi - lo) * 0.8)) continue;
    const newLo = Math.min(frame.t0, lo), newHi = Math.max(frame.t1, hi);
    wall.start = { x: frame.ux * newLo - frame.uy * frame.centre, y: frame.uy * newLo + frame.ux * frame.centre };
    wall.end = { x: frame.ux * newHi - frame.uy * frame.centre, y: frame.uy * newHi + frame.ux * frame.centre };
    for (const { o, centre } of existing) o.positionOnWall = (centre - newLo) / (newHi - newLo);
    frame.t0 = newLo; frame.t1 = newHi;
    addOpening("door", wall, { t0: lo, t1: hi, ux: frame.ux, uy: frame.uy, wallT0: newLo, wallLength: newHi - newLo }, `arc et vantail radial, jambages sur maçonnerie ; sources ${span.ids.join(", ")}`);
  }

  // 2. MENUISERIES DANS L'ÉPAISSEUR D'UN MUR CONTINU : une fenêtre dessinée dans le mur, sans que
  //    la maçonnerie soit interrompue sur le dessin.
  for (const wall of walls) {
    const frame = wallFrames.get(wall.id);
    if (!frame || wall.low) continue;
    const inside = glazingEvidence.filter((segment) => {
      const dx = segment.b.x - segment.a.x, dy = segment.b.y - segment.a.y;
      const length = Math.hypot(dx, dy);
      if (length < m(0.1) || Math.abs(dx * frame.uy - dy * frame.ux) / length > Math.sin(3 * Math.PI / 180)) return false;
      const mid = { x: (segment.a.x + segment.b.x) / 2, y: (segment.a.y + segment.b.y) / 2 };
      return Math.abs(-mid.x * frame.uy + mid.y * frame.ux - frame.centre) < frame.thickness / 2 - m(0.005);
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
    const existing = openings.filter((opening) => opening.hostWallId === wall.id && opening.kind !== "opening").map((opening) => {
      const centre = frame.t0 + opening.positionOnWall * (frame.t1 - frame.t0);
      return { lo: centre - opening.width / 2, hi: centre + opening.width / 2 };
    });
    for (const run of runs) {
      const offsets = run.segments.map(segment => -segment.a.x * frame.uy + segment.a.y * frame.ux);
      if (new Set(offsets.map(offset => Math.round(offset / m(0.001)))).size < 2) continue;
      if (run.hi - run.lo < m(MIN_OPENING_M) || run.hi - run.lo > frame.t1 - frame.t0 - m(0.1)) continue;
      if (existing.some((other) => Math.min(other.hi, run.hi) - Math.max(other.lo, run.lo) > 0)) continue;
      addOpening("window", wall, { t0: run.lo, t1: run.hi, ux: frame.ux, uy: frame.uy, wallT0: frame.t0, wallLength: frame.t1 - frame.t0 }, `${run.segments.length} trait(s) de menuiserie dans l'épaisseur du mur`);
      existing.push({ lo: run.lo, hi: run.hi });
    }
  }

  // 3. MURS VITRÉS : une menuiserie dessinée par ses deux faces là où aucune maçonnerie ne passe.
  let glazedWalls = 0;
  const glazingSegments = uniqueSegments(segmentsOfDocument(document, (layer) => filter.role(layer) === "opening", false).filter((segment) => !swingIds.has(segment.id) && Math.hypot(segment.b.x - segment.a.x, segment.b.y - segment.a.y) >= m(0.3)));
  for (const group of orientationGroups(glazingSegments, () => false)) {
    const { bands } = pairFaces(group, m(MIN_GLAZING_THICKNESS_M), m(MAX_GLAZING_THICKNESS_M), m(MIN_GLAZED_WALL_M));
    // Multiple parallel profiles describe the outside faces of ONE frame.
    // Pairing only nearest strokes would create two displaced window supports.
    const frames = bands.map(band => {
      const profiles = group.faces.filter(face => Math.abs(face.offset - band.centre) <= m(MAX_GLAZING_THICKNESS_M) / 2 && Math.abs(face.t0 - band.t0) <= m(0.05) && Math.abs(face.t1 - band.t1) <= m(0.05));
      if (profiles.length < 2 || profiles.length > 4) return band;
      const offsets = profiles.map(face => face.offset), lo = Math.min(...offsets), hi = Math.max(...offsets);
      return { ...band, centre: (lo + hi) / 2, thickness: hi - lo };
    });
    for (const band of mergeBands(frames, m(0.005), m(0.03))) {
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
      const adjacent = walls.find(wall => {
        const f = wallFrames.get(wall.id);
        return f && !wall.solidSourceId && !wall.low && Math.abs(f.ux - group.ux) < 0.01 && Math.abs(f.uy - group.uy) < 0.01 && Math.abs(f.centre - band.centre) < m(0.015) && Math.abs(f.thickness - thickness) < m(0.025) && Math.min(Math.abs(f.t1 - band.t0), Math.abs(f.t0 - band.t1)) <= m(0.1);
      });
      if (adjacent) {
        const f = wallFrames.get(adjacent.id)!, oldLo = f.t0, oldLength = f.t1 - f.t0;
        f.t0 = Math.min(f.t0, band.t0); f.t1 = Math.max(f.t1, band.t1);
        for (const o of openings.filter(o => o.hostWallId === adjacent.id)) o.positionOnWall = (oldLo + o.positionOnWall * oldLength - f.t0) / (f.t1 - f.t0);
        adjacent.start = point(f.t0); adjacent.end = point(f.t1);
        addOpening("window", adjacent, { t0: band.t0, t1: band.t1, ux: group.ux, uy: group.uy, wallT0: f.t0, wallLength: f.t1 - f.t0 }, "profils de vitrage raccordés aux faces du même support");
        continue;
      }
      const cadWall: CadWall = { id: `cad-wall-${nextWallId++}`, start: point(band.t0), end: point(band.t1), thickness, low: false, glazed: true, layers: [...band.layers] };
      walls.push(cadWall);
      wallFrames.set(cadWall.id, { ux: group.ux, uy: group.uy, centre: band.centre, t0: band.t0, t1: band.t1, thickness });
      const margin = Math.min(m(0.05), (band.t1 - band.t0) * 0.05);
      addOpening("window", cadWall, { t0: band.t0 + margin, t1: band.t1 - margin, ux: group.ux, uy: group.uy, wallT0: band.t0, wallLength: band.t1 - band.t0 }, "menuiserie dessinée sans maçonnerie (mur vitré)");
      glazedWalls += 1;
    }
  }

  // 4. ENVELOPPE FINE HORS CALQUE DE MURS. Quand le fichier nomme ses murs, les calques non
  //    reconnus sont écartés — à raison, ils portent le mobilier et les détails. Mais certains
  //    exports (ArchiCAD) ne mettent sur le calque de murs que la MAÇONNERIE PORTEUSE : la façade
  //    vitrée entre les poteaux, la véranda et les cloisons légères sont de simples doubles traits
  //    sur un calque de dessin général. Sans eux le bâtiment reste ouvert sur trois côtés : aucun
  //    plancher, aucune pièce (mesuré : un restaurant dont seuls deux murs et sept poteaux sortaient).
  //    Ne sont repris que de LONGS doubles traits parallèles, d'épaisseur de cloison ou de vitrage,
  //    raccordés à une construction déjà lue — jamais un meuble isolé, jamais un motif répété. Ils
  //    sont posés comme parois vitrées à confirmer, pas comme maçonnerie.
  if (filter.prefersNamedLayers) {
    const fineInk = uniqueSegments(segmentsOfDocument(document, (layer) => filter.role(layer) === "other", false)
      .filter((segment) => !swingIds.has(segment.id) && Math.hypot(segment.b.x - segment.a.x, segment.b.y - segment.a.y) >= m(MIN_FINE_ENCLOSURE_M)));
    const candidates: Array<{ band: Band; ux: number; uy: number }> = [];
    for (const group of orientationGroups(fineInk, () => false)) {
      const { bands } = pairFaces(group, m(MIN_GLAZING_THICKNESS_M), m(MAX_GLAZING_THICKNESS_M), m(MIN_FINE_ENCLOSURE_M));
      for (const band of mergeBands(bands, m(0.005), m(0.03))) {
        if (band.t1 - band.t0 < m(MIN_FINE_ENCLOSURE_M)) continue;
        const neighbours = group.faces.filter((face) => Math.abs(face.offset - band.centre) <= Math.max(band.thickness * 3, m(0.6)) && Math.min(face.t1, band.t1) - Math.max(face.t0, band.t0) > (band.t1 - band.t0) * 0.5).length;
        if (neighbours >= 5) continue;
        candidates.push({ band, ux: group.ux, uy: group.uy });
      }
    }
    const distanceToWall = (point: CADPoint, wall: CadWall) => {
      const dx = wall.end.x - wall.start.x, dy = wall.end.y - wall.start.y, l2 = dx * dx + dy * dy;
      const t = l2 === 0 ? 0 : Math.max(0, Math.min(1, ((point.x - wall.start.x) * dx + (point.y - wall.start.y) * dy) / l2));
      return Math.hypot(point.x - (wall.start.x + dx * t), point.y - (wall.start.y + dy * t)) - wall.thickness / 2;
    };
    // Deux passes : une paroi raccordée à la maçonnerie peut à son tour porter la suivante (les
    // retours d'une véranda partent de la façade vitrée, pas d'un mur).
    for (let pass = 0; pass < 2; pass += 1) {
      for (const candidate of candidates.splice(0)) {
        const { band, ux, uy } = candidate;
        const point = (t: number): CADPoint => ({ x: ux * t - uy * band.centre, y: uy * t + ux * band.centre });
        const carried = walls.some((wall) => {
          const frame = wallFrames.get(wall.id);
          if (!frame || Math.abs(frame.ux * uy - frame.uy * ux) > Math.sin(2 * Math.PI / 180)) return false;
          const sign = frame.ux * ux + frame.uy * uy >= 0 ? 1 : -1;
          const lo = Math.min(band.t0 * sign, band.t1 * sign), hi = Math.max(band.t0 * sign, band.t1 * sign);
          const overlap = Math.min(hi, frame.t1 + m(0.05)) - Math.max(lo, frame.t0 - m(0.05));
          return Math.abs(band.centre * sign - frame.centre) <= frame.thickness / 2 + band.thickness / 2 + m(0.05) && overlap >= (hi - lo) * 0.5;
        });
        if (carried) continue;
        if (![point(band.t0), point(band.t1)].some((end) => walls.some((wall) => distanceToWall(end, wall) <= m(0.35)))) { candidates.push(candidate); continue; }
        const thickness = Math.max(band.thickness, m(GLAZED_WALL_MIN_THICKNESS_M));
        const cadWall: CadWall = { id: `cad-wall-${nextWallId++}`, start: point(band.t0), end: point(band.t1), thickness, low: false, glazed: true, layers: [...band.layers] };
        walls.push(cadWall);
        wallFrames.set(cadWall.id, { ux, uy, centre: band.centre, t0: band.t0, t1: band.t1, thickness });
        const margin = Math.min(m(0.05), (band.t1 - band.t0) * 0.05);
        addOpening("window", cadWall, { t0: band.t0 + margin, t1: band.t1 - margin, ux, uy, wallT0: band.t0, wallLength: band.t1 - band.t0 }, "paroi fine en double trait hors calque de murs (vitrage ou cloison légère) ; nature à confirmer");
        glazedWalls += 1;
      }
    }
  }

  // 5. UNE CLOISON S'APPUIE SUR LA CONSTRUCTION. Un aplat mince hors calque de murs (voir wallStrip)
  //    n'est une paroi que s'il rejoint un mur lu — maçonnerie, façade vitrée, ou une autre paroi
  //    déjà rattachée. Isolé, c'est un platelage, une marche, une tablette : rien ne le relie au
  //    bâtiment, il n'est pas extrudé en mur de pleine hauteur.
  if (filter.prefersNamedLayers && stripFills.length > 0) {
    const stripLayers = new Set(stripFills.map((fill) => fill.layer));
    const fromStrip = (wall: CadWall) => !wall.glazed && !wall.solidSourceId && wall.layers.length > 0 && wall.layers.every((layer) => stripLayers.has(layer) && filter.role(layer) === "other");
    const gapBetween = (first: CadWall, second: CadWall) => {
      const toBody = (point: CADPoint, wall: CadWall) => {
        const dx = wall.end.x - wall.start.x, dy = wall.end.y - wall.start.y, l2 = dx * dx + dy * dy;
        const t = l2 === 0 ? 0 : Math.max(0, Math.min(1, ((point.x - wall.start.x) * dx + (point.y - wall.start.y) * dy) / l2));
        return Math.hypot(point.x - (wall.start.x + dx * t), point.y - (wall.start.y + dy * t)) - wall.thickness / 2;
      };
      return Math.min(toBody(first.start, second), toBody(first.end, second), toBody(second.start, first), toBody(second.end, first));
    };
    const attached = walls.filter((wall) => !fromStrip(wall));
    let pending = walls.filter(fromStrip);
    for (let pass = 0; pass < 6 && pending.length > 0; pass += 1) {
      const joined = pending.filter((wall) => attached.some((support) => gapBetween(wall, support) <= m(STRIP_ATTACH_M)));
      if (joined.length === 0) break;
      attached.push(...joined);
      pending = pending.filter((wall) => !joined.includes(wall));
    }
    if (pending.length > 0) {
      const dropped = new Set(pending.map((wall) => wall.id));
      for (let index = openings.length - 1; index >= 0; index -= 1) if (dropped.has(openings[index].hostWallId)) openings.splice(index, 1);
      for (let index = walls.length - 1; index >= 0; index -= 1) if (dropped.has(walls[index].id)) { wallFrames.delete(walls[index].id); walls.splice(index, 1); }
    }
  }

  // Subtract proven leaves/glazing from bare support gaps without hiding a
  // remaining interval whose type is still unknown.
  const resolved = openings.filter(opening => opening.kind !== "opening");
  const remaining: CadOpening[] = [];
  for (const opening of openings.filter(item => item.kind === "opening")) {
    const wall = walls.find(w => w.id === opening.hostWallId)!;
    const frame = wallFrames.get(wall.id)!;
    const centre = frame.t0 + opening.positionOnWall * (frame.t1 - frame.t0);
    let spans = [{ lo: centre - opening.width / 2, hi: centre + opening.width / 2 }];
    for (const known of resolved.filter(item => item.hostWallId === wall.id)) {
      const middle = frame.t0 + known.positionOnWall * (frame.t1 - frame.t0), lo = middle - known.width / 2, hi = middle + known.width / 2;
      spans = spans.flatMap(span => hi <= span.lo || lo >= span.hi ? [span] : [{ lo: span.lo, hi: Math.min(lo, span.hi) }, { lo: Math.max(hi, span.lo), hi: span.hi }].filter(part => part.hi - part.lo >= m(MIN_OPENING_M)));
    }
    spans.forEach((span, i) => {
      const middle = (span.lo + span.hi) / 2;
      remaining.push({ ...opening, id: `${opening.id}-part-${i}`, width: span.hi - span.lo, positionOnWall: (middle - frame.t0) / (frame.t1 - frame.t0), position: { x: frame.ux * middle - frame.uy * frame.centre, y: frame.uy * middle + frame.ux * frame.centre } });
    });
  }
  openings.splice(0, openings.length, ...resolved, ...remaining);
  doors = openings.filter(o => o.kind === "door").length;
  windows = openings.filter(o => o.kind === "window").length;
  passages = remaining.length;

  return {
    walls,
    faces: segments.map((segment) => ({ a: segment.a, b: segment.b })),
    seenInk: [...freeInk].map((segment) => ({ a: segment.a, b: segment.b })),
    openings,
    unresolvedGeometry: [...unresolvedGeometry, ...document.arcs.filter(arc => filter.role(arc.layer) === "structure").map(arc => ({ sourceId: arc.id, position: arc.center, reason: "tracé structurel courbe : nature et hauteur non résolues" }))],
    unresolvedSymbols: symbols.filter(symbol => !openings.some(opening => opening.kind === "door" && symbol.sourceIds.some(id => opening.evidence.split(/[ ,;]+/).includes(id)))).map(symbol => ({ sourceIds: symbol.sourceIds, position: { x: (symbol.hinge.x + symbol.closed.x) / 2, y: (symbol.hinge.y + symbol.closed.y) / 2 }, width: symbol.radius })),
    report: { wallSegments: segments.length, pairedFaces, unpairedFaces: segments.length - pairedFaces, bands: bandCount, walls: walls.length, lowWalls: walls.filter((wall) => wall.low).length, glazedWalls, doors, windows, passages, projectedLines: freeInk.size },
  };
}
