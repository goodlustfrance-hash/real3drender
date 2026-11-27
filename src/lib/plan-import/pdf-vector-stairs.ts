// LES ESCALIERS RÉELLEMENT DESSINÉS SUR UN PLAN (ticket « ESCALIERS ARCHITECTURAUX RÉELS — VILLA
// MIMOUN »).
//
// CE QUE CE MODULE REFUSE DE FAIRE. Deviner un escalier parce qu'un bâtiment a deux niveaux et
// « doit bien en avoir un ». Un escalier n'existe ici que s'il est ÉCRIT et DESSINÉ : le mot porté
// sur le plan, puis les nez de marche, à intervalle constant, mesurés un par un. Sans les deux,
// rien n'est produit — c'est la règle du ticket, et c'est aussi la seule façon de ne pas fabriquer
// un ouvrage crédible et faux.
//
// CE QU'IL LIT, SUR LE DOSSIER RÉEL (Villa Mimoun, plans de maçonnerie p.3 RDC et p.4 étage) :
//
//   « Escalier »              le mot, imprimé à côté de l'ouvrage           -> preuve d'existence
//   22 traits horizontaux     y de 12,720 à 19,019 m, pas de 0,300 m        -> volée droite, 21 marches
//   3 traits verticaux        x de 16,235 à 16,832 m, pas de 0,299 m        -> volée droite, 2 marches
//   1 diagonale               dans le carré d'angle entre les deux volées   -> 2 marches balancées
//   « 1 »… « 25 »             un numéro imprimé DANS chaque marche          -> ordre et sens de montée
//   « 1.29 »                  cote imprimée à côté de l'emmarchement        -> confirme 1,287 m mesuré
//
// Total : 2 + 2 + 21 = 25 marches, exactement les 25 numéros imprimés. C'est ce recoupement — la
// géométrie et le texte disent la même chose — qui distingue une lecture d'une supposition.
//
// CE QU'IL NE PEUT PAS LIRE. La hauteur de marche : un plan est une coupe HORIZONTALE, il ne la
// porte pas, et les coupes A-A / B-B du dossier ne traversent pas la cage. Elle est donc laissée à
// la reconstruction verticale (voir architecture/stairs.ts), qui la déduit de la hauteur d'étage —
// et la marque comme déduite.
//
// Module PUR : il ne connaît ni PDF ni pdfjs, seulement des segments et des textes déjà exprimés en
// MÈTRES dans le repère du plan.
import type { Coordinate, StairFlight, StairLanding } from "../../types";

export interface StairSegment { ax: number; ay: number; bx: number; by: number; }
export interface StairText { text: string; x: number; y: number; }

/** Le mot qui autorise à chercher. Rien d'autre ne déclenche la lecture. */
const STAIR_WORD = /^escaliers?\b/i;
/** Un numéro de marche imprimé : un entier nu de 1 à 99. */
const STEP_NUMBER = /^([1-9]\d?)$/;
/** Une cote imprimée en mètres (« 1.29 ») — jamais un entier nu, qui est un numéro. */
const PRINTED_DIMENSION = /^(\d{1,2})[.,](\d{1,2})$/;

/** Giron : profondeur d'une marche droite. En dessous de 22 cm on ne monte plus, au-dessus de 40 cm
 *  ce n'est plus un escalier mais un emmarchement de terrasse. */
export const MIN_TREAD_M = 0.22;
export const MAX_TREAD_M = 0.40;
/** Emmarchement : largeur utile entre limons. 60 cm est le minimum d'un escalier de service ;
 *  au-delà de 2,50 m, la nappe de traits parallèles est un dallage, pas une volée. */
export const MIN_STAIR_WIDTH_M = 0.60;
export const MAX_STAIR_WIDTH_M = 2.50;
/** Une volée se prouve à partir de 3 nez de marche alignés — donc 2 marches. En dessous, deux
 *  traits parallèles quelconques suffiraient. */
export const MIN_NOSINGS = 3;
/** Deux traits sont le même nez de marche à 1,5 cm près (tolérance déjà retenue pour les murs). */
export const COLLINEAR_TOLERANCE_M = 0.015;
/** Un nez de marche EN POINTILLÉS arrive découpé en tirets : sur la page RDC de la Villa Mimoun,
 *  chaque marche située au-dessus du plan de coupe est tracée en 7 à 11 morceaux, pour 60 à 65 % de
 *  matière sur la longueur. Un nez de marche est donc reconnu à sa COUVERTURE de l'emmarchement,
 *  jamais en recollant les tirets bout à bout : recoller attrapait au passage le trait voisin qui
 *  affleure (un bout de mur de 10 cm à 11 cm de là) et faisait disparaître la marche, parce que le
 *  trait obtenu ne ressemblait plus aux autres. */
export const MIN_NOSING_COVERAGE = 0.55;
/** Un trait qui TRAVERSE l'emmarchement en étant beaucoup plus long que lui n'est pas un nez de
 *  marche : c'est un mur, un axe, une ligne de cote qui passe par là. Le test porte sur la longueur
 *  du trait lui-même, pas sur ce qu'il y a à côté — un nez de marche prolongé bout à bout par le
 *  trait du garde-corps reste un nez de marche. */
export const MAX_NOSING_OVERRUN_M = 0.20;
/** Un nez de marche va d'un limon à l'autre : il DOIT atteindre les deux bords de l'emmarchement.
 *  Sans cette règle, une nappe reconnue sur un intervalle trop large (le mur du bas, 2,00 m)
 *  ravalait les vraies marches de 1,29 m — couvertes à 64 %, donc « suffisamment » — et l'escalier
 *  sortait avec deux volées superposées et des marches comptées deux fois. */
export const NOSING_END_TOLERANCE_M = 0.10;
/** Deux bords d'emprise distants de moins de 2 cm sont le même bord (voir rectilinearOutline). */
export const OUTLINE_SNAP_M = 0.02;
/** Deux nez de marche appartiennent à la même volée si leurs extrémités coïncident à 5 cm près. */
export const EXTENT_TOLERANCE_M = 0.05;
/** Le pas entre deux nez de marche doit être constant à 2 cm près. */
export const SPACING_TOLERANCE_M = 0.02;
/** Le mot « Escalier » est écrit À CÔTÉ de la cage, pas dedans : il compte s'il est à moins de
 *  6 m de l'emprise. Au-delà, il désigne un autre ouvrage. */
export const LABEL_DISTANCE_M = 6;
/** Une cote imprimée confirme l'emmarchement si elle est à moins de 2 m de la volée et vaut la
 *  largeur mesurée à 3 cm près. */
export const WIDTH_LABEL_DISTANCE_M = 2;
export const WIDTH_LABEL_TOLERANCE_M = 0.03;

export interface StairTread { kind: "straight" | "winder"; polygon: Coordinate[]; printedNumber?: number; }

export interface ExtractedStair {
  id: string;
  name: string;
  footprint: Coordinate[];
  centre: Coordinate;
  bounds: { minX: number; minY: number; maxX: number; maxY: number };
  width: number;
  printedWidth?: number;
  tread: number;
  flights: StairFlight[];
  landings: StairLanding[];
  /** Les marches DANS L'ORDRE DE MONTÉE. */
  treads: StairTread[];
  /** Nez de marche réellement comptés sur le dessin, diagonales des marches balancées comprises. */
  nosings: number;
  ascent: { from: Coordinate; to: Coordinate };
  warnings: string[];
}

const round = (value: number) => Math.round(value * 1000) / 1000;
const isHorizontal = (segment: StairSegment) => Math.abs(segment.ay - segment.by) <= 0.004;
const isVertical = (segment: StairSegment) => Math.abs(segment.ax - segment.bx) <= 0.004;

export interface Run { fixed: number; lo: number; hi: number; }
export interface FixedGroup { fixed: number; spans: Array<[number, number]>; }

/** Les traits d'un même axe, rangés par coordonnée fixe. Les morceaux ne sont PAS recollés : ce sont
 *  leurs spans bruts qui serviront à mesurer une couverture. */
export function fixedGroups(segments: StairSegment[], axis: "h" | "v"): FixedGroup[] {
  const raw = segments
    .filter((segment) => (axis === "h" ? isHorizontal(segment) : isVertical(segment)))
    .map((segment) => (axis === "h"
      ? { fixed: (segment.ay + segment.by) / 2, lo: Math.min(segment.ax, segment.bx), hi: Math.max(segment.ax, segment.bx) }
      : { fixed: (segment.ax + segment.bx) / 2, lo: Math.min(segment.ay, segment.by), hi: Math.max(segment.ay, segment.by) }))
    .filter((run) => run.hi - run.lo > 0)
    .sort((first, second) => first.fixed - second.fixed);
  const groups: Array<FixedGroup & { total: number }> = [];
  for (const run of raw) {
    const last = groups[groups.length - 1];
    // La coordonnée du groupe est la MOYENNE de ses traits, pas celle du premier rencontré : un nez
    // de marche est souvent tracé deux fois à un millimètre près, et l'anti-crénelage du dessin
    // décalait alors la marche de la valeur du premier trait vu.
    if (last && Math.abs(run.fixed - last.fixed) <= COLLINEAR_TOLERANCE_M) {
      last.spans.push([run.lo, run.hi]);
      last.total += run.fixed;
      last.fixed = last.total / last.spans.length;
      continue;
    }
    groups.push({ fixed: run.fixed, total: run.fixed, spans: [[run.lo, run.hi]] });
  }
  return groups.map(({ fixed, spans }) => ({ fixed, spans }));
}

/** Le trait couvre-t-il [lo, hi] d'un bord à l'autre, tirets compris ? */
export function spansNosing(spans: Array<[number, number]>, lo: number, hi: number): boolean {
  const clipped = spans.map(([a, b]) => [Math.max(a, lo), Math.min(b, hi)] as const).filter(([a, b]) => b > a);
  if (clipped.length === 0) return false;
  return Math.min(...clipped.map(([a]) => a)) - lo <= NOSING_END_TOLERANCE_M
    && hi - Math.max(...clipped.map(([, b]) => b)) <= NOSING_END_TOLERANCE_M;
}

/** Part de l'intervalle [lo, hi] réellement couverte par des traits. */
export function coverage(spans: Array<[number, number]>, lo: number, hi: number): number {
  if (hi <= lo) return 0;
  const clipped = spans
    .map(([a, b]) => [Math.max(a, lo), Math.min(b, hi)] as [number, number])
    .filter(([a, b]) => b > a)
    .sort((first, second) => first[0] - second[0]);
  let total = 0;
  let cursor = lo;
  for (const [a, b] of clipped) {
    if (b <= cursor) continue;
    total += b - Math.max(a, cursor);
    cursor = b;
  }
  return total / (hi - lo);
}

/** Les traits candidats à servir d'emmarchement de référence : un morceau assez long pour porter
 *  toute la largeur d'une volée. Un escalier entièrement pointillé n'en aurait pas — mais un même
 *  escalier est dessiné plein sur au moins une des pages du dossier, et une seule suffit. */
function seeds(groups: FixedGroup[]): Array<[number, number]> {
  const found: Array<[number, number]> = [];
  for (const group of groups) {
    for (const [lo, hi] of group.spans) {
      if (hi - lo < MIN_STAIR_WIDTH_M || hi - lo > MAX_STAIR_WIDTH_M) continue;
      if (found.some(([a, b]) => Math.abs(a - lo) <= EXTENT_TOLERANCE_M && Math.abs(b - hi) <= EXTENT_TOLERANCE_M)) continue;
      found.push([lo, hi]);
    }
  }
  return found;
}

/** `between` : les traits de la même famille qui tombent ENTRE deux nez de marche retenus, loin de
 *  l'un comme de l'autre. Un trait d'axe en traverse quelques-uns ; un sol à lames (parquet,
 *  bardage, caillebotis) en a un dans chaque intervalle. */
export interface Ladder { axis: "h" | "v"; lines: number[]; lo: number; hi: number; tread: number; between?: number; }

/** LA PLUS LONGUE SUITE À PAS CONSTANT parmi des traits alignés. Écrite comme une PROGRESSION —
 *  « où est le trait suivant, à un giron d'ici ? » — et non comme un parcours de proche en proche :
 *  les plans d'exécution font traverser la cage par des traits d'axe en pointillés, qui tombent
 *  entre deux marches. Un parcours de proche en proche cassait la volée en morceaux à chaque
 *  traversée ; une progression les ignore, parce qu'ils ne sont pas là où la marche suivante doit
 *  être. Aucun trou n'est toléré : une marche non trouvée arrête la volée, elle n'est pas inventée. */
export function longestRegularChain(lines: number[]): { chain: number[]; step: number } {
  let best: number[] = [];
  let bestStep = 0;
  for (let first = 0; first < lines.length; first += 1) {
    for (let second = first + 1; second < lines.length; second += 1) {
      const step = lines[second] - lines[first];
      if (step < MIN_TREAD_M || step > MAX_TREAD_M) continue;
      const chain = [lines[first], lines[second]];
      let expected = lines[second] + step;
      for (let index = second + 1; index < lines.length; index += 1) {
        if (lines[index] < expected - SPACING_TOLERANCE_M) continue;
        if (lines[index] > expected + SPACING_TOLERANCE_M) break;
        chain.push(lines[index]);
        expected = lines[index] + step;
      }
      if (chain.length > best.length) { best = chain; bestStep = step; }
    }
  }
  return { chain: best, step: bestStep };
}

/** LES NAPPES DE NEZ DE MARCHE : des traits qui couvrent le même emmarchement d'un limon à l'autre,
 *  régulièrement espacés. Le pas constant est la signature d'une volée — une trame d'axes ou un
 *  dessin de mobilier ne l'a pas. */
export function ladders(segments: StairSegment[], axis: "h" | "v"): Ladder[] {
  const groups = fixedGroups(segments, axis);
  const found: Ladder[] = [];
  for (const [lo, hi] of seeds(groups)) {
    const lines = groups
      .filter((group) => spansNosing(group.spans, lo, hi)
        && coverage(group.spans, lo, hi) >= MIN_NOSING_COVERAGE
        && !group.spans.some(([a, b]) => Math.min(b, hi) - Math.max(a, lo) > EXTENT_TOLERANCE_M && b - a > hi - lo + MAX_NOSING_OVERRUN_M))
      .map((group) => group.fixed);
    const { chain, step } = longestRegularChain(lines);
    if (chain.length < MIN_NOSINGS) continue;
    const between = lines.filter((line) => line > chain[0] && line < chain[chain.length - 1] && chain.every((nosing) => Math.abs(nosing - line) > step * 0.25)).length;
    found.push({ axis, lines: chain, lo, hi, tread: step, between });
  }
  // Plusieurs amorces décrivent la même volée, plus ou moins bien : celle qui couvre le plus de
  // surface de marches est la bonne lecture, et elle interdit les autres au même endroit. Un
  // escalier compté deux fois serait pire qu'un escalier manqué.
  const kept: Ladder[] = [];
  const area = (ladder: Ladder) => (ladder.lines.length - 1) * ladder.tread * (ladder.hi - ladder.lo);
  for (const ladder of [...found].sort((first, second) => area(second) - area(first))) {
    const box = ladderBox(ladder);
    const overlaps = kept.some((other) => {
      const against = ladderBox(other);
      const width = Math.min(box.maxX, against.maxX) - Math.max(box.minX, against.minX);
      const height = Math.min(box.maxY, against.maxY) - Math.max(box.minY, against.minY);
      return width > 0 && height > 0 && (width * height) / ((box.maxX - box.minX) * (box.maxY - box.minY)) > 0.4;
    });
    if (!overlaps) kept.push(ladder);
  }
  return kept;
}

/** Emprise d'une nappe : le rectangle réellement couvert par ses marches. */
function ladderBox(ladder: Ladder): { minX: number; minY: number; maxX: number; maxY: number } {
  const first = ladder.lines[0];
  const last = ladder.lines[ladder.lines.length - 1];
  return ladder.axis === "h"
    ? { minX: ladder.lo, maxX: ladder.hi, minY: first, maxY: last }
    : { minX: first, maxX: last, minY: ladder.lo, maxY: ladder.hi };
}

const boxDistance = (box: { minX: number; minY: number; maxX: number; maxY: number }, point: Coordinate) =>
  Math.hypot(Math.max(box.minX - point.x, 0, point.x - box.maxX), Math.max(box.minY - point.y, 0, point.y - box.maxY));

const rectangle = (box: { minX: number; minY: number; maxX: number; maxY: number }): Coordinate[] =>
  [{ x: box.minX, y: box.minY }, { x: box.maxX, y: box.minY }, { x: box.maxX, y: box.maxY }, { x: box.minX, y: box.maxY }];

/** Point dans un polygone (lancer de rayon). Sert à rendre à chaque marche le numéro imprimé
 *  DEDANS : c'est le dessin qui donne l'ordre de montée, pas une hypothèse sur le sens. */
export function pointInPolygon(point: Coordinate, polygon: Coordinate[]): boolean {
  let inside = false;
  for (let index = 0, previous = polygon.length - 1; index < polygon.length; previous = index, index += 1) {
    const a = polygon[index];
    const b = polygon[previous];
    if ((a.y > point.y) !== (b.y > point.y) && point.x < ((b.x - a.x) * (point.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

/** Découpe un polygone convexe par une droite (Sutherland–Hodgman des deux côtés). Sert aux
 *  MARCHES BALANCÉES : le quart tournant est un carré traversé de diagonales, et chaque diagonale
 *  dessinée sépare deux marches réelles. */
export function splitPolygon(polygon: Coordinate[], line: { a: Coordinate; b: Coordinate }): Coordinate[][] {
  const nx = -(line.b.y - line.a.y);
  const ny = line.b.x - line.a.x;
  const side = (point: Coordinate) => nx * (point.x - line.a.x) + ny * (point.y - line.a.y);
  const clip = (keep: 1 | -1): Coordinate[] => {
    const output: Coordinate[] = [];
    for (let index = 0; index < polygon.length; index += 1) {
      const current = polygon[index];
      const next = polygon[(index + 1) % polygon.length];
      const currentIn = side(current) * keep >= -1e-9;
      const nextIn = side(next) * keep >= -1e-9;
      if (currentIn) output.push(current);
      if (currentIn !== nextIn) {
        const t = side(current) / (side(current) - side(next));
        output.push({ x: current.x + t * (next.x - current.x), y: current.y + t * (next.y - current.y) });
      }
    }
    return output;
  };
  return [clip(1), clip(-1)].filter((part) => polygonArea(part) > 1e-4);
}

export function polygonArea(polygon: Coordinate[]): number {
  let total = 0;
  for (let index = 0, previous = polygon.length - 1; index < polygon.length; previous = index, index += 1) {
    total += (polygon[previous].x - polygon[index].x) * (polygon[previous].y + polygon[index].y);
  }
  return Math.abs(total) / 2;
}

/** Contour RECTILINÉAIRE de l'union de rectangles : l'emprise d'un escalier en L n'est pas sa boîte
 *  englobante, qui annexerait la pièce voisine. Les rectangles sont redécoupés sur toutes les
 *  coordonnées présentes, puis les arêtes intérieures — parcourues deux fois en sens opposé —
 *  s'annulent, et il ne reste que le contour. */
export function rectilinearOutline(input: Array<{ minX: number; minY: number; maxX: number; maxY: number }>): Coordinate[] {
  let boxes = input;
  if (boxes.length === 0) return [];
  // DEUX BORDS QUI SE TOUCHENT DOIVENT ÊTRE LE MÊME NOMBRE. La limite haute d'une volée est la
  // moyenne de ses traits, la limite basse du quart tournant vient de l'amorce voisine : les deux
  // décrivent le même nez de marche mais tombent à un dixième de millimètre l'une de l'autre. Sans
  // ce recalage, la grille gagnait une bande d'épaisseur nulle et le contour se refermait sur la
  // seule volée principale, en oubliant le quart tournant.
  const snap = (values: number[]) => {
    const sorted = [...values].sort((a, b) => a - b);
    const kept: number[] = [];
    for (const value of sorted) if (kept.length === 0 || value - kept[kept.length - 1] > OUTLINE_SNAP_M) kept.push(value);
    return kept;
  };
  const nearest = (value: number, candidates: number[]) => candidates.reduce((best, candidate) => (Math.abs(candidate - value) < Math.abs(best - value) ? candidate : best), candidates[0]);
  const xs = snap(boxes.flatMap((box) => [box.minX, box.maxX]));
  const ys = snap(boxes.flatMap((box) => [box.minY, box.maxY]));
  boxes = boxes.map((box) => ({ minX: nearest(box.minX, xs), maxX: nearest(box.maxX, xs), minY: nearest(box.minY, ys), maxY: nearest(box.maxY, ys) }));
  const key = (x: number, y: number) => `${x.toFixed(4)}|${y.toFixed(4)}`;
  const edges = new Map<string, { from: Coordinate; to: Coordinate }>();
  const add = (from: Coordinate, to: Coordinate) => {
    const opposite = `${key(to.x, to.y)}>${key(from.x, from.y)}`;
    if (edges.has(opposite)) { edges.delete(opposite); return; }
    edges.set(`${key(from.x, from.y)}>${key(to.x, to.y)}`, { from, to });
  };
  for (let ix = 0; ix < xs.length - 1; ix += 1) {
    for (let iy = 0; iy < ys.length - 1; iy += 1) {
      const cx = (xs[ix] + xs[ix + 1]) / 2;
      const cy = (ys[iy] + ys[iy + 1]) / 2;
      if (!boxes.some((box) => cx > box.minX && cx < box.maxX && cy > box.minY && cy < box.maxY)) continue;
      const corners = [{ x: xs[ix], y: ys[iy] }, { x: xs[ix + 1], y: ys[iy] }, { x: xs[ix + 1], y: ys[iy + 1] }, { x: xs[ix], y: ys[iy + 1] }];
      for (let index = 0; index < 4; index += 1) add(corners[index], corners[(index + 1) % 4]);
    }
  }
  const outline: Coordinate[] = [];
  const byStart = new Map<string, { from: Coordinate; to: Coordinate }>();
  for (const edge of edges.values()) byStart.set(key(edge.from.x, edge.from.y), edge);
  let edge = edges.values().next().value;
  const start = edge ? key(edge.from.x, edge.from.y) : null;
  while (edge) {
    outline.push({ x: round(edge.from.x), y: round(edge.from.y) });
    const nextKey = key(edge.to.x, edge.to.y);
    if (nextKey === start) break;
    edge = byStart.get(nextKey);
  }
  // Les points alignés d'un même côté ne décrivent rien : on garde les seuls sommets.
  return outline.filter((point, index) => {
    const before = outline[(index - 1 + outline.length) % outline.length];
    const after = outline[(index + 1) % outline.length];
    return !((before.x === point.x && point.x === after.x) || (before.y === point.y && point.y === after.y));
  });
}

/** Le carré d'angle entre deux volées perpendiculaires, quand elles se touchent réellement. */
function cornerBox(first: Ladder, second: Ladder): { minX: number; minY: number; maxX: number; maxY: number } | null {
  const horizontal = first.axis === "h" ? first : second;
  const vertical = first.axis === "h" ? second : first;
  if (horizontal.axis !== "h" || vertical.axis !== "v") return null;
  const box = { minX: horizontal.lo, maxX: horizontal.hi, minY: vertical.lo, maxY: vertical.hi };
  const horizontalLines = horizontal.lines;
  const verticalLines = vertical.lines;
  const touches = (value: number, candidates: number[]) => candidates.some((candidate) => Math.abs(candidate - value) <= EXTENT_TOLERANCE_M);
  if (!touches(box.minY, horizontalLines) && !touches(box.maxY, horizontalLines)) return null;
  if (!touches(box.minX, verticalLines) && !touches(box.maxX, verticalLines)) return null;
  return box;
}

/** Les marches droites d'une nappe : une par intervalle entre deux nez de marche. */
function straightTreads(ladder: Ladder): StairTread[] {
  const treads: StairTread[] = [];
  for (let index = 1; index < ladder.lines.length; index += 1) {
    const lo = ladder.lines[index - 1];
    const hi = ladder.lines[index];
    treads.push({
      kind: "straight",
      polygon: rectangle(ladder.axis === "h"
        ? { minX: ladder.lo, maxX: ladder.hi, minY: lo, maxY: hi }
        : { minX: lo, maxX: hi, minY: ladder.lo, maxY: ladder.hi }),
    });
  }
  return treads;
}

/**
 * Les escaliers d'une page de plan. `segments` et `texts` sont déjà en MÈTRES dans le repère du
 * plan. Aucune valeur par défaut n'est produite : ce qui n'est pas dessiné n'existe pas.
 */
export function extractStairs(segments: StairSegment[], texts: StairText[], levelId: string): ExtractedStair[] {
  const labels = texts.filter((entry) => STAIR_WORD.test(entry.text.trim()));
  if (labels.length === 0) return [];

  // On ne cherche QUE là où le mot est écrit : c'est plus sûr — aucune nappe de traits d'une autre
  // partie du plan ne peut devenir un escalier — et c'est aussi ce qui rend la lecture instantanée
  // sur une page qui porte 27 000 traits.
  const zone = {
    minX: Math.min(...labels.map((label) => label.x)) - LABEL_DISTANCE_M - MAX_STAIR_WIDTH_M,
    maxX: Math.max(...labels.map((label) => label.x)) + LABEL_DISTANCE_M + MAX_STAIR_WIDTH_M,
    minY: Math.min(...labels.map((label) => label.y)) - LABEL_DISTANCE_M - MAX_STAIR_WIDTH_M,
    maxY: Math.max(...labels.map((label) => label.y)) + LABEL_DISTANCE_M + MAX_STAIR_WIDTH_M,
  };
  const local = segments.filter((segment) => Math.min(segment.ax, segment.bx) >= zone.minX && Math.max(segment.ax, segment.bx) <= zone.maxX
    && Math.min(segment.ay, segment.by) >= zone.minY && Math.max(segment.ay, segment.by) <= zone.maxY);

  const found = [...ladders(local, "h"), ...ladders(local, "v")]
    .filter((ladder) => labels.some((label) => boxDistance(ladderBox(ladder), label) <= LABEL_DISTANCE_M));
  if (found.length === 0) return [];

  const numbers = texts.flatMap((entry) => {
    const match = STEP_NUMBER.exec(entry.text.trim());
    return match ? [{ value: Number(match[1]), x: entry.x, y: entry.y }] : [];
  });
  const printed = texts.flatMap((entry) => {
    const match = PRINTED_DIMENSION.exec(entry.text.trim());
    return match ? [{ value: Number(`${match[1]}.${match[2]}`), x: entry.x, y: entry.y }] : [];
  });

  // CE QUI REJOINT L'OUVRAGE, ET CE QUI RESTE DEHORS. La plus grande nappe est la volée principale —
  // c'est elle que le mot désigne. Les autres n'y sont rattachées que si elles la TOUCHENT et si
  // elles portent au moins un numéro de marche imprimé : un plan d'exécution est plein de traits
  // parallèles régulièrement espacés (hachures, lignes de cote, dallage) qui feraient de très
  // convaincantes volées de deux marches. Le numéro imprimé est ce qui distingue une marche d'une
  // hachure, et il est écrit dans le dossier — pas déduit.
  const area = (ladder: Ladder) => (ladder.lines.length - 1) * ladder.tread * (ladder.hi - ladder.lo);
  const numbered = (ladder: Ladder) => straightTreads(ladder).some((tread) => numbers.some((number) => pointInPolygon(number, tread.polygon)));
  const touching = (ladder: Ladder, group: Ladder[]) => group.some((other) => {
    const box = ladderBox(other);
    const own = ladderBox(ladder);
    return boxDistance(box, { x: own.minX, y: own.minY }) <= EXTENT_TOLERANCE_M || boxDistance(box, { x: own.maxX, y: own.maxY }) <= EXTENT_TOLERANCE_M
      || boxDistance(box, { x: own.minX, y: own.maxY }) <= EXTENT_TOLERANCE_M || boxDistance(box, { x: own.maxX, y: own.minY }) <= EXTENT_TOLERANCE_M;
  });

  const stairs: ExtractedStair[] = [];
  const claimed: Ladder[] = [];
  for (const label of labels) {
    const near = found.filter((ladder) => boxDistance(ladderBox(ladder), label) <= LABEL_DISTANCE_M);
    if (near.length === 0) continue;
    const primary = near.reduce((best, ladder) => (area(ladder) > area(best) ? ladder : best), near[0]);
    // Deux fois le même mot pour le même ouvrage (« Escalier » puis « Escalier léger ») ne fait pas
    // deux escaliers.
    if (claimed.includes(primary)) continue;
    claimed.push(primary);
    const group = [primary];
    for (let grown = true; grown;) {
      grown = false;
      for (const candidate of near) {
        if (group.includes(candidate) || !touching(candidate, group) || !numbered(candidate)) continue;
        group.push(candidate);
        grown = true;
      }
    }
    const stair = buildStair(group, local, numbers, printed, labels, `${levelId}-stair${stairs.length}`);
    if (stair) stairs.push(stair);
  }
  return stairs;
}

function buildStair(
  group: Ladder[],
  segments: StairSegment[],
  numbers: Array<{ value: number; x: number; y: number }>,
  printed: Array<{ value: number; x: number; y: number }>,
  labels: StairText[],
  id: string,
): ExtractedStair | null {
  const warnings: string[] = [];
  const boxes = group.map(ladderBox);
  const treads: StairTread[] = group.flatMap(straightTreads);
  const landings: StairLanding[] = [];
  let nosings = group.reduce((total, ladder) => total + ladder.lines.length, 0);

  // LE QUART TOURNANT. Entre deux volées perpendiculaires il y a toujours une surface ; ce que le
  // dessin y met décide de sa nature. Des diagonales -> des marches balancées, autant que de
  // diagonales plus une. Rien -> un palier. On ne choisit pas : on lit.
  for (let first = 0; first < group.length; first += 1) {
    for (let second = first + 1; second < group.length; second += 1) {
      if (group[first].axis === group[second].axis) continue;
      const box = cornerBox(group[first], group[second]);
      if (!box) continue;
      boxes.push(box);
      const diagonals = segments.filter((segment) => !isHorizontal(segment) && !isVertical(segment)
        && Math.min(segment.ax, segment.bx) >= box.minX - COLLINEAR_TOLERANCE_M && Math.max(segment.ax, segment.bx) <= box.maxX + COLLINEAR_TOLERANCE_M
        && Math.min(segment.ay, segment.by) >= box.minY - COLLINEAR_TOLERANCE_M && Math.max(segment.ay, segment.by) <= box.maxY + COLLINEAR_TOLERANCE_M
        && Math.hypot(segment.bx - segment.ax, segment.by - segment.ay) >= Math.min(box.maxX - box.minX, box.maxY - box.minY) * 0.8);
      const unique: StairSegment[] = [];
      for (const diagonal of diagonals) {
        const duplicate = unique.some((other) => Math.hypot(other.ax - diagonal.ax, other.ay - diagonal.ay) < COLLINEAR_TOLERANCE_M && Math.hypot(other.bx - diagonal.bx, other.by - diagonal.by) < COLLINEAR_TOLERANCE_M);
        if (!duplicate) unique.push(diagonal);
      }
      if (unique.length === 0) {
        landings.push({ id: `${id}-palier${landings.length}`, polygon: rectangle(box), elevationZ: 0 });
        continue;
      }
      let parts: Coordinate[][] = [rectangle(box)];
      for (const diagonal of unique) {
        parts = parts.flatMap((part) => splitPolygon(part, { a: { x: diagonal.ax, y: diagonal.ay }, b: { x: diagonal.bx, y: diagonal.by } }));
      }
      for (const part of parts) treads.push({ kind: "winder", polygon: part });
      nosings += unique.length;
    }
  }
  if (treads.length === 0) return null;

  // CHAQUE MARCHE REÇOIT LE NUMÉRO IMPRIMÉ DEDANS. C'est ce qui donne l'ordre — donc le sens de
  // montée — sans jamais le supposer d'après la forme du bâtiment.
  for (const tread of treads) {
    const match = numbers.find((number) => pointInPolygon(number, tread.polygon));
    if (match) tread.printedNumber = match.value;
  }
  const numbered = treads.filter((tread) => tread.printedNumber !== undefined);
  const values = numbered.map((tread) => tread.printedNumber as number).sort((a, b) => a - b);
  const consecutive = values.length === treads.length && values.every((value, index) => value === index + 1);
  if (consecutive) treads.sort((first, second) => (first.printedNumber as number) - (second.printedNumber as number));
  else {
    // Sans numérotation complète, l'ordre — et donc le sens de montée — n'est pas démontré. On le
    // dit, et l'ouvrage part en reconstruction partielle plutôt qu'en escalier retourné.
    warnings.push(`Sens de montée à confirmer : ${numbered.length} marche(s) numérotée(s) lue(s) sur ${treads.length} dessinée(s).`);
    treads.sort((first, second) => (first.printedNumber ?? Number.MAX_SAFE_INTEGER) - (second.printedNumber ?? Number.MAX_SAFE_INTEGER));
  }

  const widest = group.reduce((best, ladder) => (ladder.lines.length > best.lines.length ? ladder : best), group[0]);
  const width = round(widest.hi - widest.lo);
  const bounds = {
    minX: Math.min(...boxes.map((box) => box.minX)), minY: Math.min(...boxes.map((box) => box.minY)),
    maxX: Math.max(...boxes.map((box) => box.maxX)), maxY: Math.max(...boxes.map((box) => box.maxY)),
  };
  const centre = { x: round((bounds.minX + bounds.maxX) / 2), y: round((bounds.minY + bounds.maxY) / 2) };
  const confirmation = printed
    .filter((entry) => Math.abs(entry.value - width) <= WIDTH_LABEL_TOLERANCE_M && boxDistance(bounds, entry) <= WIDTH_LABEL_DISTANCE_M)
    .sort((first, second) => boxDistance(bounds, first) - boxDistance(bounds, second))[0];

  const centroid = (polygon: Coordinate[]): Coordinate => ({
    x: round(polygon.reduce((total, point) => total + point.x, 0) / polygon.length),
    y: round(polygon.reduce((total, point) => total + point.y, 0) / polygon.length),
  });
  const flights: StairFlight[] = group.map((ladder, index) => {
    const own = straightTreads(ladder);
    const ordered = own
      .map((tread) => treads.findIndex((candidate) => candidate.polygon === tread.polygon))
      .filter((position) => position >= 0);
    const rising = ordered.length >= 2 && ordered[0] > ordered[ordered.length - 1] ? -1 : 1;
    return {
      id: `${id}-volee${index}`,
      steps: ladder.lines.length - 1,
      direction: ladder.axis === "h" ? { x: 0, y: rising } : { x: rising, y: 0 },
      width: round(ladder.hi - ladder.lo),
      tread: round(ladder.tread),
    };
  });

  const label = labels.sort((first, second) => boxDistance(bounds, first) - boxDistance(bounds, second))[0];
  return {
    id,
    name: label?.text.trim() ?? "Escalier",
    footprint: rectilinearOutline(boxes),
    centre,
    bounds: { minX: round(bounds.minX), minY: round(bounds.minY), maxX: round(bounds.maxX), maxY: round(bounds.maxY) },
    width,
    ...(confirmation ? { printedWidth: confirmation.value } : {}),
    tread: round(widest.tread),
    flights,
    landings,
    treads: treads.map((tread) => ({ ...tread, polygon: tread.polygon.map((point) => ({ x: round(point.x), y: round(point.y) })) })),
    nosings,
    ascent: { from: centroid(treads[0].polygon), to: centroid(treads[treads.length - 1].polygon) },
    warnings,
  };
}
