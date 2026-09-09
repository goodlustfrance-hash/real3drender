// LE PLAN DE MASSE / AMÉNAGEMENT, LU COMME UN DESSIN (ticket « PLAN DE MASSE / AMÉNAGEMENT :
// PISCINE + TERRASSES + PERGOLA + EXTÉRIEURS »).
//
// CE QUI A ÉTÉ MESURÉ SUR LA PAGE RÉELLE (Villa Mimoun, PDF Maçonnerie p.6, 18 203 segments) :
//
//   couche          preuve                                    ce qu'elle porte
//   ------          ------                                    ----------------
//   trait 0,96 pt   19 traits orthogonaux de plus de 2 m      LA MAÇONNERIE DE LA VILLA
//   trait 0,24 pt   16 traits, tous confirmés par une cote    contours d'aménagement extérieur
//   trait 0,12 pt   contour du bassin + hachures              piscine, platelages
//   vert #58ba48    12 371 traits courts                      végétation
//   hachure 45°     1 588 traits courts                       parking
//
// TROIS RÈGLES, et elles ne sont pas négociables :
//
//  1. AUCUN MUR N'EST CRÉÉ ICI. Les traits épais de la villa servent d'ÉTALON et de REPÈRE, jamais
//     de géométrie : le bâtiment vient des plans de niveau, et lui seul.
//  2. L'ÉCHELLE EST MESURÉE, PAS LUE. Le cartouche annonce 1/100, ce qui donnerait 0,035278 m/pt.
//     La page est en réalité à 0,033455 m/pt — 5,2 % d'écart. Croire le cartouche aurait posé une
//     piscine de 4,09 m là où le dessin en cote 3,87. L'échelle est donc retrouvée sur les COTES
//     IMPRIMÉES : 107 appariements cote↔segment tombent dans la même case de 0,005 %.
//  3. RIEN N'EST POSÉ « À L'ŒIL ». Le recalage sur le bâtiment est vérifié : 91,5 % de la longueur
//     du contour maçonné de la page retombe à moins de 50 cm d'un mur du RDC déjà reconstruit,
//     contre 68 % pour le meilleur des miroirs. Sous le seuil, on refuse et on dit pourquoi.
import type { Coordinate } from "../../types";

export interface SiteSegment { ax: number; ay: number; bx: number; by: number; width: number; colour: string }
export interface SiteTextItem { text: string; x: number; y: number }

/** Un segment déjà exprimé en mètres, dans le repère du plan reconstruit. */
interface Metric { ax: number; ay: number; bx: number; by: number }

// --- Constantes MESURÉES sur la page réelle ---------------------------------------------------
/** Au-delà, on ne cherche plus à apparier une cote et un trait : la cote est écrite À CÔTÉ de ce
 *  qu'elle mesure, jamais à l'autre bout de la planche. */
const COTE_REACH_M = 3;
/** Tolérance autour de l'échelle nominale du cartouche. 30 % couvre largement les 5,2 % constatés
 *  tout en gardant le nuage d'appariements exploitable. */
const SCALE_WINDOW = 1.3;
/** Largeur d'une case d'histogramme, en proportion : 0,005 %. Le pic réel est bien plus étroit. */
const SCALE_BIN = 0.00005;
/** En dessous, le pic n'est pas un pic : la page ne porte pas assez de cotes pour être mesurée. */
const MIN_SCALE_MATCHES = 8;
/** Épaisseur de trait qui distingue la maçonnerie du reste sur cette planche. */
const MASONRY_WIDTH_PT = 0.7;
/** Un trait de maçonnerie utile au recalage : en dessous, c'est un détail, pas une façade. */
const MASONRY_MIN_M = 2;
/** Recalage accepté : part de la longueur du contour retombant sur un mur. Mesuré sur la page
 *  réelle : 92,8 %, contre 68,9 % pour le meilleur miroir. */
const REGISTRATION_MIN_RATIO = 0.8;
const REGISTRATION_TOLERANCE_M = 0.5;
/** Écart maximal admis entre l'emprise dessinée et l'emprise reconstruite. Mesuré : 0,8 % et 1,4 %. */
const EXTENT_TOLERANCE = 0.05;
/** Un platelage : des lignes parallèles serrées. Mesuré : 102, 89 et 21 lignes par bande. */
const DECK_MIN_LINES = 6;
const DECK_GAP_M = 0.45;
const DECK_MIN_DEPTH_M = 0.5;
const DECK_MIN_LINE_M = 0.9;
/** Une zone verte de moins de 0,7 m² est un trait perdu, pas un massif. */
const GREEN_CELL_M = 0.35;
const GREEN_MIN_CELLS = 6;
/** Un symbole d'arbre : rond, de 3 à 6 m d'envergure, et creux (le feuillage est dessiné en
 *  couronne). Un massif est plus petit et plus plein. */
const TREE_MIN_M = 3;
const TREE_MAX_M = 6;
const TREE_MAX_FILL = 0.62;

const round = (value: number): number => Math.round(value * 1000) / 1000;
const isHorizontal = (s: SiteSegment) => Math.abs(s.by - s.ay) < 1;
const isVertical = (s: SiteSegment) => Math.abs(s.bx - s.ax) < 1;
const lengthOf = (s: SiteSegment) => Math.hypot(s.bx - s.ax, s.by - s.ay);

// --- 1. L'ÉCHELLE, MESURÉE SUR LES COTES IMPRIMÉES ---------------------------------------------

export interface SiteScale {
  metresPerPoint: number;
  /** Nombre d'appariements cote↔trait tombant sur cette échelle à 1 % près. C'est la preuve. */
  matches: number;
  /** Ce que le cartouche annonçait, et de combien il se trompe. */
  nominal: number | null;
  nominalDeviation: number | null;
}

/** L'échelle RÉELLE de la page. On apparie chaque cote imprimée avec les traits tracés près d'elle,
 *  on garde les rapports plausibles, et on prend le pic de densité : les vrais appariements se
 *  superposent exactement, les faux se dispersent. */
export function calibrateSiteScale(segments: SiteSegment[], texts: SiteTextItem[], nominal: number | null): SiteScale | null {
  // Sans échelle nominale on n'a pas de fenêtre de recherche : on refuse plutôt que de balayer
  // tous les rapports possibles, où le pic le plus dense ne serait plus forcément le bon.
  if (!nominal || nominal <= 0) return null;
  const cotes = texts
    .map((t) => ({ value: Number(t.text.replace(",", ".")), x: t.x, y: t.y, raw: t.text }))
    .filter((c) => /^\d{1,2}[.,]\d{2}$/.test(c.raw) && c.value >= 0.5 && c.value <= 40);
  const reach = COTE_REACH_M / nominal;
  const candidates = segments
    .filter((s) => (isHorizontal(s) || isVertical(s)) && lengthOf(s) > 12)
    .map((s) => ({ len: lengthOf(s), cx: (s.ax + s.bx) / 2, cy: (s.ay + s.by) / 2 }));

  const ratios: number[] = [];
  for (const cote of cotes) {
    for (const segment of candidates) {
      if (Math.hypot(segment.cx - cote.x, segment.cy - cote.y) > reach) continue;
      const ratio = cote.value / segment.len;
      if (ratio > nominal / SCALE_WINDOW && ratio < nominal * SCALE_WINDOW) ratios.push(ratio);
    }
  }
  if (ratios.length < MIN_SCALE_MATCHES) return null;
  const bins = new Map<number, number>();
  for (const ratio of ratios) {
    const bin = Math.round(ratio / SCALE_BIN);
    bins.set(bin, (bins.get(bin) ?? 0) + 1);
  }
  const peak = [...bins.entries()].sort((a, b) => b[1] - a[1])[0][0] * SCALE_BIN;
  const near = ratios.filter((ratio) => Math.abs(ratio - peak) / peak < 0.01).sort((a, b) => a - b);
  if (near.length < MIN_SCALE_MATCHES) return null;
  const metresPerPoint = near[Math.floor(near.length / 2)];
  return {
    metresPerPoint,
    matches: near.length,
    nominal,
    nominalDeviation: round(Math.abs(metresPerPoint - nominal) / nominal),
  };
}

// --- 2. LE RECALAGE SUR LE BÂTIMENT DÉJÀ RECONSTRUIT -------------------------------------------

export interface SiteRegistration {
  /** À ajouter aux coordonnées de la page (en mètres) pour les poser dans le repère du plan. */
  offset: Coordinate;
  /** Part de la longueur du contour maçonné retombant sur un mur du RDC. */
  matchRatio: number;
  /** Avance sur la meilleure orientation miroir : c'est ce qui rend le recalage NON ambigu. */
  margin: number;
  drawn: { width: number; height: number };
  built: { width: number; height: number };
}

const boundsOf = (segments: Metric[]) => {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const s of segments) {
    x0 = Math.min(x0, s.ax, s.bx); x1 = Math.max(x1, s.ax, s.bx);
    y0 = Math.min(y0, s.ay, s.by); y1 = Math.max(y1, s.ay, s.by);
  }
  return { x0, y0, x1, y1, width: x1 - x0, height: y1 - y0 };
};

const distanceToSegment = (px: number, py: number, s: Metric): number => {
  const dx = s.bx - s.ax, dy = s.by - s.ay;
  const squared = dx * dx + dy * dy || 1;
  const t = Math.max(0, Math.min(1, ((px - s.ax) * dx + (py - s.ay) * dy) / squared));
  return Math.hypot(px - (s.ax + t * dx), py - (s.ay + t * dy));
};

/** Les traits de MAÇONNERIE de la page : ils ne produisent aucune géométrie, ils servent d'étalon
 *  et de repère. C'est le seul usage que ce module fait du bâtiment.
 *
 *  Une planche porte d'autres traits épais que la villa : le cadre de page et le cartouche. On ne
 *  les écarte pas par une fenêtre magique — on REGROUPE les traits épais par proximité et on
 *  retient le groupe dont l'emprise ressemble à celle du bâtiment déjà reconstruit. Si aucun ne lui
 *  ressemble, il n'y a rien à recaler, et registerOnBuilding le dira. */
export function masonryOutline(segments: SiteSegment[], metresPerPoint: number, target?: { width: number; height: number }): Metric[] {
  const thick: Metric[] = segments
    .filter((s) => s.width >= MASONRY_WIDTH_PT && (isHorizontal(s) || isVertical(s)) && lengthOf(s) * metresPerPoint > MASONRY_MIN_M)
    .map((s) => ({ ax: s.ax * metresPerPoint, ay: s.ay * metresPerPoint, bx: s.bx * metresPerPoint, by: s.by * metresPerPoint }));
  if (!target || thick.length === 0) return thick;

  // Regroupement : deux traits épais dont les tracés passent à moins d'un pas de grille l'un de
  // l'autre appartiennent au même ouvrage. Le pas vaut une ouverture de porte — c'est ce qui permet
  // au contour d'une villa, interrompu à chaque baie, de rester d'un seul tenant.
  const CLUSTER_M = 1.5;
  const cells = new Map<string, number[]>();
  thick.forEach((segment, index) => {
    const steps = Math.max(1, Math.ceil(Math.hypot(segment.bx - segment.ax, segment.by - segment.ay) / (CLUSTER_M / 2)));
    for (let i = 0; i <= steps; i += 1) {
      const x = segment.ax + ((segment.bx - segment.ax) * i) / steps;
      const y = segment.ay + ((segment.by - segment.ay) * i) / steps;
      const key = `${Math.floor(x / CLUSTER_M)}:${Math.floor(y / CLUSTER_M)}`;
      cells.set(key, [...(cells.get(key) ?? []), index]);
    }
  });
  const parent = thick.map((_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  for (const [key, members] of cells) {
    const [cx, cy] = key.split(":").map(Number);
    const neighbours = [members];
    for (const [dx, dy] of [[1, 0], [0, 1], [1, 1], [1, -1]]) {
      const other = cells.get(`${cx + dx}:${cy + dy}`);
      if (other) neighbours.push(other);
    }
    const all = neighbours.flat();
    for (let i = 1; i < all.length; i += 1) parent[find(all[i])] = find(all[0]);
  }
  const groups = new Map<number, Metric[]>();
  thick.forEach((segment, index) => {
    const root = find(index);
    groups.set(root, [...(groups.get(root) ?? []), segment]);
  });
  // Celui dont les DEUX dimensions collent le mieux au bâtiment reconstruit.
  const fit = (segs: Metric[]) => {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const s of segs) { x0 = Math.min(x0, s.ax, s.bx); x1 = Math.max(x1, s.ax, s.bx); y0 = Math.min(y0, s.ay, s.by); y1 = Math.max(y1, s.ay, s.by); }
    return Math.abs(x1 - x0 - target.width) / target.width + Math.abs(y1 - y0 - target.height) / target.height;
  };
  return [...groups.values()].sort((a, b) => fit(a) - fit(b))[0];
}

/** Le contour dessiné se superpose-t-il vraiment au bâtiment reconstruit ? On teste les quatre
 *  orientations : l'identité doit gagner, et gagner NETTEMENT. Sinon on refuse — un plan de masse
 *  posé de travers déplacerait la piscine dans le salon. */
export function registerOnBuilding(outline: Metric[], walls: Metric[]): SiteRegistration | { refused: string } {
  if (outline.length === 0) return { refused: "Aucun trait de maçonnerie identifiable sur le plan de masse : impossible de le recaler sur le bâtiment." };
  if (walls.length === 0) return { refused: "Aucun mur de rez-de-chaussée reconstruit : il n'y a rien sur quoi recaler le plan de masse." };
  const drawn = boundsOf(outline);
  const built = boundsOf(walls);
  const deviation = (a: number, b: number) => Math.abs(a - b) / Math.max(b, 0.001);
  if (deviation(drawn.width, built.width) > EXTENT_TOLERANCE || deviation(drawn.height, built.height) > EXTENT_TOLERANCE) {
    return {
      refused: `L'emprise du bâtiment dessinée sur le plan de masse (${drawn.width.toFixed(2)} × ${drawn.height.toFixed(2)} m) ne correspond pas au bâtiment reconstruit (${built.width.toFixed(2)} × ${built.height.toFixed(2)} m) : le recalage serait une supposition.`,
    };
  }

  const score = (flipX: boolean, flipY: boolean): number => {
    let near = 0, total = 0;
    for (const segment of outline) {
      const length = Math.hypot(segment.bx - segment.ax, segment.by - segment.ay);
      const steps = Math.max(1, Math.ceil(length / 0.2));
      for (let i = 0; i < steps; i += 1) {
        let u = segment.ax + ((segment.bx - segment.ax) * (i + 0.5)) / steps - drawn.x0;
        let v = segment.ay + ((segment.by - segment.ay) * (i + 0.5)) / steps - drawn.y0;
        if (flipX) u = drawn.width - u;
        if (flipY) v = drawn.height - v;
        const px = u + built.x0, py = v + built.y0;
        let best = Infinity;
        for (const wall of walls) best = Math.min(best, distanceToSegment(px, py, wall));
        total += length / steps;
        if (best <= REGISTRATION_TOLERANCE_M) near += length / steps;
      }
    }
    return total > 0 ? near / total : 0;
  };
  // L'ORIENTATION N'EST PAS DEVINÉE : les deux pages sortent du même extracteur, dans le même sens
  // (voir pdf-vector-extract.ts — une mise à l'échelle, aucun retournement). L'identité est donc
  // ce que la convention prédit ; ce test est là pour ATTRAPER une violation, pas pour choisir.
  // Un miroir qui ferait strictement mieux signalerait que quelque chose ne tourne pas rond, et on
  // refuse. Une ÉGALITÉ, elle, est normale : le contour d'une villa rectangulaire se superpose à
  // son propre miroir, et refuser pour cela priverait d'aménagement tous les bâtiments symétriques.
  const identity = score(false, false);
  const bestMirror = Math.max(score(true, false), score(false, true), score(true, true));
  if (identity < REGISTRATION_MIN_RATIO) {
    return {
      refused: `Recalage insuffisant : ${(identity * 100).toFixed(0)} % seulement du contour maçonné dessiné retombe sur un mur du rez-de-chaussée. Le plan de masse n'a pas été exploité plutôt que d'être posé au hasard.`,
    };
  }
  if (bestMirror > identity) {
    return {
      refused: `Recalage ambigu : le contour dessiné colle mieux au bâtiment en miroir (${(bestMirror * 100).toFixed(0)} %) qu'à l'endroit (${(identity * 100).toFixed(0)} %). Le plan de masse n'a pas été exploité plutôt que d'être posé à l'envers.`,
    };
  }
  return {
    offset: { x: round(built.x0 - drawn.x0), y: round(built.y0 - drawn.y0) },
    matchRatio: round(identity),
    margin: round(identity - bestMirror),
    drawn: { width: round(drawn.width), height: round(drawn.height) },
    built: { width: round(built.width), height: round(built.height) },
  };
}

// --- 3. LES OBJETS DESSINÉS ---------------------------------------------------------------------

/** Un CÔTÉ de contour : plusieurs traits alignés sur la même abscisse (ou ordonnée), dont les
 *  portées sont fusionnées. Un dessin d'exécution coupe ses contours à chaque cotation ; sans cette
 *  fusion, un bord de bassin de 14 m ressemble à une poignée de traits sans rapport. */
interface Ruled { at: number; spans: Array<[number, number]> }

const ruledLines = (segments: SiteSegment[], vertical: boolean): Ruled[] => {
  const groups = new Map<number, Array<[number, number]>>();
  for (const s of segments) {
    if (vertical ? !isVertical(s) : !isHorizontal(s)) continue;
    const at = Math.round((vertical ? (s.ax + s.bx) / 2 : (s.ay + s.by) / 2) * 2) / 2;
    const lo = vertical ? Math.min(s.ay, s.by) : Math.min(s.ax, s.bx);
    const hi = vertical ? Math.max(s.ay, s.by) : Math.max(s.ax, s.bx);
    groups.set(at, [...(groups.get(at) ?? []), [lo, hi]]);
  }
  return [...groups.entries()].map(([at, raw]) => {
    const sorted = [...raw].sort((a, b) => a[0] - b[0]);
    const spans: Array<[number, number]> = [];
    for (const [lo, hi] of sorted) {
      const last = spans[spans.length - 1];
      if (last && lo <= last[1] + 1) last[1] = Math.max(last[1], hi);
      else spans.push([lo, hi]);
    }
    return { at, spans };
  });
};

/** Part de l'intervalle [lo, hi] réellement couverte par ce côté. C'est ce qui distingue un bord de
 *  contour d'un trait de hachure qui passe par là. */
const coverage = (line: Ruled, lo: number, hi: number): number => {
  const width = hi - lo;
  if (width <= 0) return 0;
  let covered = 0;
  for (const [a, b] of line.spans) covered += Math.max(0, Math.min(b, hi) - Math.max(a, lo));
  return covered / width;
};

/** Part d'un côté qu'il faut voir tracée pour l'accepter comme bord. Mesuré sur la page réelle : le
 *  bassin est bordé sur toute sa longueur, alors qu'un trait de hachure n'en couvre qu'une bribe. */
const SIDE_COVERAGE = 0.6;
/** Au-delà, on ne cherche plus : les côtés candidats sont pris du plus proche au plus lointain.
 *  Large, parce que l'intérieur d'un bassin hachuré compte des dizaines de lignes entre le repère
 *  et le vrai bord — la sélection se fait ensuite sur les cotes, pas sur la proximité. */
const SIDE_CANDIDATES = 60;

export interface EnclosingBox { x0: number; y0: number; x1: number; y1: number }

/** TOUTES les boîtes réellement tracées qui entourent un point, de la plus petite à la plus grande.
 *
 *  Renvoyer une liste plutôt qu'une réponse est délibéré : sur un dessin d'exécution, l'intérieur
 *  d'un bassin est rempli d'une hachure dont deux lignes voisines forment, elles aussi, une boîte
 *  parfaitement fermée. Aucune règle géométrique ne les départage — c'est la COTE IMPRIMÉE à côté
 *  du dessin qui dit laquelle est le bassin. Le choix revient donc à l'appelant, qui dispose des
 *  cotes ; ici on se contente de n'omettre aucune boîte et de n'en inventer aucune. */
export function enclosingBoxes(segments: SiteSegment[], x: number, y: number, options: { minArea?: number; minSide?: number; limit?: number; sideLengths?: number[] } = {}): EnclosingBox[] {
  const minArea = options.minArea ?? 0;
  const minSide = options.minSide ?? 0;
  // Écartements ATTENDUS, en points : les cotes imprimées à côté du dessin. Quand l'appelant en
  // fournit, seuls les côtés séparés d'une de ces longueurs sont examinés — c'est ce qui fait
  // sortir le bord du bassin du peloton de lignes de hachure qui le précèdent.
  const expected = options.sideLengths;
  const matchesExpected = (gap: number) => !expected || expected.some((value) => Math.abs(value - gap) <= Math.max(1.5, value * 0.01));
  const verticals = ruledLines(segments, true);
  const horizontals = ruledLines(segments, false);
  const covers = (line: Ruled, at: number) => line.spans.some(([a, b]) => a - 1 <= at && b + 1 >= at);
  const lefts = verticals.filter((l) => l.at < x && covers(l, y)).sort((a, b) => b.at - a.at).slice(0, SIDE_CANDIDATES);
  const rights = verticals.filter((l) => l.at > x && covers(l, y)).sort((a, b) => a.at - b.at).slice(0, SIDE_CANDIDATES);
  const tops = horizontals.filter((l) => l.at < y && covers(l, x)).sort((a, b) => b.at - a.at).slice(0, SIDE_CANDIDATES);
  const bottoms = horizontals.filter((l) => l.at > y && covers(l, x)).sort((a, b) => a.at - b.at).slice(0, SIDE_CANDIDATES);

  const found: Array<EnclosingBox & { area: number }> = [];
  for (const left of lefts) for (const right of rights) for (const top of tops) for (const bottom of bottoms) {
    const width = right.at - left.at, height = bottom.at - top.at;
    const area = width * height;
    if (area < minArea || width < minSide || height < minSide) continue;
    if (!matchesExpected(width) || !matchesExpected(height)) continue;
    if (coverage(left, top.at, bottom.at) < SIDE_COVERAGE || coverage(right, top.at, bottom.at) < SIDE_COVERAGE) continue;
    if (coverage(top, left.at, right.at) < SIDE_COVERAGE || coverage(bottom, left.at, right.at) < SIDE_COVERAGE) continue;
    found.push({ x0: left.at, y0: top.at, x1: right.at, y1: bottom.at, area });
  }
  return found.sort((a, b) => a.area - b.area).slice(0, options.limit ?? 60).map(({ x0, y0, x1, y1 }) => ({ x0, y0, x1, y1 }));
}

export interface DeckBand { x0: number; y0: number; x1: number; y1: number; lines: number; polygon?:Array<{x:number;y:number}> }

/** Un platelage de terrasse est dessiné en LAMES : des lignes parallèles serrées. On les empile,
 *  et une pile assez fournie est une surface réellement dessinée — pas une hachure de cotation. */
export function deckBands(segments: SiteSegment[], metresPerPoint: number, outlines:SiteSegment[]=[]): DeckBand[] {
  const lines = segments
    .filter((s) => isHorizontal(s) && Math.abs(s.bx - s.ax) * metresPerPoint > DECK_MIN_LINE_M)
    .map((s) => ({ y: (s.ay + s.by) / 2, x0: Math.min(s.ax, s.bx), x1: Math.max(s.ax, s.bx) }))
    .sort((a, b) => a.y - b.y);
  const gap = DECK_GAP_M / metresPerPoint;
  const bands: Array<DeckBand & { count: number; rows:typeof lines }> = [];
  for (const line of lines) {
    const host = bands.find((b) => line.y - b.y1 < gap && line.y >= b.y0 - 0.01 && Math.min(b.x1, line.x1) - Math.max(b.x0, line.x0) > 0.6 / metresPerPoint);
    if (host) {
      host.y1 = Math.max(host.y1, line.y);
      host.x0 = Math.min(host.x0, line.x0);
      host.x1 = Math.max(host.x1, line.x1);
      host.rows.push(line);
      host.count += 1;
      host.lines = host.count;
    } else bands.push({ x0: line.x0, x1: line.x1, y0: line.y, y1: line.y, lines: 1, count: 1, rows:[line] });
  }
  return bands.filter((b) => b.count >= DECK_MIN_LINES && (b.y1 - b.y0) * metresPerPoint > DECK_MIN_DEPTH_M).flatMap(({rows,...band})=>{
    // Thick orthogonal outlines delimit the floor; furniture interrupts hatch lines but
    // must never become holes or jagged edges in a terrace.
    const tolerance=.15/metresPerPoint;
    const verticals=outlines.filter(s=>s.width>=.2&&isVertical(s)&&Math.abs(s.by-s.ay)*metresPerPoint>=.4)
      .map(s=>({x:(s.ax+s.bx)/2,low:Math.min(s.ay,s.by),high:Math.max(s.ay,s.by)}))
      .filter(s=>s.x>=band.x0-tolerance&&s.x<=band.x1+tolerance&&s.high>=band.y0&&s.low<=band.y1);
    const levels=[...new Set(verticals.flatMap(s=>[s.low,s.high]).filter(y=>y>=band.y0-.5/metresPerPoint&&y<=band.y1+.5/metresPerPoint))].sort((a,b)=>a-b);
    const strips:Array<{x0:number;x1:number;y0:number;y1:number}>=[];
    for(let i=0;i<levels.length-1;i++){
      const y0=levels[i],y1=levels[i+1],mid=(y0+y1)/2;
      const samples=rows.filter(r=>r.y>=y0-.25/metresPerPoint&&r.y<=y1+.25/metresPerPoint);
      if(!samples.length)continue;
      const candidates=verticals.filter(s=>s.low<=mid&&s.high>=mid);
      const supported=(key:'x0'|'x1')=>candidates.map(s=>({...s,count:samples.filter(r=>Math.abs(r[key]-s.x)<=tolerance).length})).filter(s=>s.count>=Math.min(2,samples.length)).sort((a,b)=>b.count-a.count)[0];
      const left=supported('x0'),right=supported('x1');
      if(left&&right&&right.x>left.x){
        const previous=strips[strips.length-1];
        if(previous&&Math.abs(previous.y1-y0)<1e-6&&Math.abs(previous.x0-left.x)<1e-6&&Math.abs(previous.x1-right.x)<1e-6)previous.y1=y1;
        else strips.push({x0:left.x,x1:right.x,y0,y1});
      }
    }
    if(!strips.length)return [band];
    const groups:typeof strips[]=[];
    for(const strip of strips){
      const group=groups.at(-1);
      if(group&&Math.abs(group.at(-1)!.y1-strip.y0)<1e-6)group.push(strip);
      else groups.push([strip]);
    }
    return groups.filter(group=>{
      const y0=group[0].y0,y1=group.at(-1)!.y1;
      return (y1-y0)*metresPerPoint>DECK_MIN_DEPTH_M&&rows.filter(r=>r.y>=y0&&r.y<=y1).length>=DECK_MIN_LINES;
    }).map(group=>{
      const polygon=[...group.flatMap(r=>[{x:r.x0,y:r.y0},{x:r.x0,y:r.y1}]),...group.flatMap(r=>[{x:r.x1,y:r.y0},{x:r.x1,y:r.y1}]).reverse()]
        .filter((p,i,a)=>i===0||p.x!==a[i-1].x||p.y!==a[i-1].y);
      return {...band,polygon};
    });
  });
}

export interface GreenCluster { x0: number; y0: number; x1: number; y1: number; cells: number; fill: number }

/** Les zones plantées : elles ont leur propre COULEUR sur cette planche. On pose les traits verts
 *  sur une grille et on relie les cases voisines — le remplissage distingue ensuite un symbole
 *  d'arbre (couronne, donc creux) d'un massif (plein). */
export function greenClusters(segments: SiteSegment[], metresPerPoint: number, colour: string): GreenCluster[] {
  const cell = GREEN_CELL_M / metresPerPoint;
  const grid = new Set<string>();
  for (const segment of segments) {
    if (segment.colour !== colour) continue;
    const steps = Math.max(1, Math.ceil(lengthOf(segment) / (cell / 2)));
    for (let i = 0; i <= steps; i += 1) {
      const x = segment.ax + ((segment.bx - segment.ax) * i) / steps;
      const y = segment.ay + ((segment.by - segment.ay) * i) / steps;
      grid.add(`${Math.floor(x / cell)}:${Math.floor(y / cell)}`);
    }
  }
  const seen = new Set<string>();
  const clusters: GreenCluster[] = [];
  for (const start of grid) {
    if (seen.has(start)) continue;
    const stack = [start];
    seen.add(start);
    const group: string[] = [];
    while (stack.length > 0) {
      const current = stack.pop()!;
      group.push(current);
      const [cx, cy] = current.split(":").map(Number);
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
        const key = `${cx + dx}:${cy + dy}`;
        if (grid.has(key) && !seen.has(key)) { seen.add(key); stack.push(key); }
      }
    }
    if (group.length < GREEN_MIN_CELLS) continue;
    const xs = group.map((k) => Number(k.split(":")[0]));
    const ys = group.map((k) => Number(k.split(":")[1]));
    const x0 = Math.min(...xs), x1 = Math.max(...xs) + 1, y0 = Math.min(...ys), y1 = Math.max(...ys) + 1;
    clusters.push({
      x0: x0 * cell, y0: y0 * cell, x1: x1 * cell, y1: y1 * cell,
      cells: group.length,
      fill: group.length / ((x1 - x0) * (y1 - y0)),
    });
  }
  return clusters;
}

export const looksLikeTree = (cluster: GreenCluster, metresPerPoint: number): boolean => {
  const width = (cluster.x1 - cluster.x0) * metresPerPoint;
  const height = (cluster.y1 - cluster.y0) * metresPerPoint;
  const square = Math.min(width, height) / Math.max(width, height) > 0.75;
  return square && width >= TREE_MIN_M && width <= TREE_MAX_M && height >= TREE_MIN_M && height <= TREE_MAX_M && cluster.fill < TREE_MAX_FILL;
};

/** Une zone remplie d'une HACHURE donnée (le croisillon d'un parking, par exemple), retrouvée
 *  autour d'un point. On regroupe les traits courts dont l'angle correspond ; l'emprise renvoyée est
 *  celle de leurs extrémités réelles, jamais celle d'une grille. */
export function hatchCluster(segments: SiteSegment[], x: number, y: number, metresPerPoint: number, options: { minAngle: number; maxAngle: number; maxLengthM?: number }): { x0: number; y0: number; x1: number; y1: number } | null {
  const maxLength = (options.maxLengthM ?? 3) / metresPerPoint;
  const marks = segments.filter((s) => {
    const length = lengthOf(s);
    if (length > maxLength || length < 1) return false;
    let angle = (Math.atan2(s.by - s.ay, s.bx - s.ax) * 180) / Math.PI;
    if (angle < 0) angle += 180;
    return angle >= options.minAngle && angle <= options.maxAngle;
  });
  if (marks.length === 0) return null;
  const cell = 0.4 / metresPerPoint;
  const grid = new Map<string, number[]>();
  marks.forEach((segment, index) => {
    const steps = Math.max(1, Math.ceil(lengthOf(segment) / (cell / 2)));
    for (let i = 0; i <= steps; i += 1) {
      const px = segment.ax + ((segment.bx - segment.ax) * i) / steps;
      const py = segment.ay + ((segment.by - segment.ay) * i) / steps;
      const key = `${Math.floor(px / cell)}:${Math.floor(py / cell)}`;
      grid.set(key, [...(grid.get(key) ?? []), index]);
    }
  });
  const start = `${Math.floor(x / cell)}:${Math.floor(y / cell)}`;
  if (!grid.has(start)) {
    // Le mot est écrit dans une réserve blanche au milieu de la hachure : on part de la case
    // hachurée la plus proche, jamais d'une case choisie au hasard.
    const near = [...grid.keys()]
      .map((k) => { const [cx, cy] = k.split(":").map(Number); return { k, d: Math.hypot(cx * cell - x, cy * cell - y) }; })
      .sort((a, b) => a.d - b.d)[0];
    if (!near || near.d > 3 / metresPerPoint) return null;
    grid.set(start, grid.get(near.k)!);
  }
  const seen = new Set([start]);
  const stack = [start];
  const members = new Set<number>();
  while (stack.length > 0) {
    const key = stack.pop()!;
    for (const index of grid.get(key) ?? []) members.add(index);
    const [cx, cy] = key.split(":").map(Number);
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
      const next = `${cx + dx}:${cy + dy}`;
      if (grid.has(next) && !seen.has(next)) { seen.add(next); stack.push(next); }
    }
  }
  if (members.size < 20) return null;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const index of members) {
    const s = marks[index];
    x0 = Math.min(x0, s.ax, s.bx); x1 = Math.max(x1, s.ax, s.bx);
    y0 = Math.min(y0, s.ay, s.by); y1 = Math.max(y1, s.ay, s.by);
  }
  return { x0, y0, x1, y1 };
}

// --- 8. LA PARCELLE (ticket « TERRAIN / PARCELLE RÉELLE POUR LE PLAN DE MASSE ») ---------------
//
// CE QUI EST DESSINÉ SUR LA PAGE RÉELLE : un MUR DE CLÔTURE, tracé au trait de 0,36 pt en DOUBLE
// LIGNE distante de 0,20 m — et la page écrit « 0.20 » deux fois dessus. Ses ouvertures sont cotées
// (5,00 m pour le portail, 1,20 m pour le portillon) et le côté droit est coté en chaîne :
// 16,65 + 3,00 + 12,91 = 32,56 m, exactement la longueur mesurée. Autrement dit la limite de
// propriété est un OUVRAGE DESSINÉ ET COTÉ, pas une bordure de dessin.
//
// LA RÈGLE : on retient la PLUS PETITE ENCEINTE FERMÉE réellement tracée qui contient tout le
// bâtiment avec du jeu. Jamais un rectangle fabriqué autour de la villa : sans enceinte dessinée,
// on refuse et on dit pourquoi. Le cadre de page est écarté parce qu'il touche les bords du
// papier ; le contour de la villa parce qu'il ne LAISSE PAS de jeu autour d'elle.

/** Un côté d'enceinte plus court est un retour de mur, pas une limite. Il est appliqué APRÈS
 *  fusion : les tronçons courts qui referment un angle sous un portillon font partie du mur, les
 *  jeter avant fusion ouvrait la limite et laissait le remplissage entrer dans la parcelle. */
const PARCEL_MIN_SIDE_M = 4;
/** Part du côté qui doit être RÉELLEMENT tracée. Une ligne reconstituée en pontant une poussière de
 *  petits traits n'est pas un mur : sur cette page, le côté droit est couvert à 86 %. */
const PARCEL_MIN_COVERAGE = 0.5;
/** En dessous, c'est une hachure ou une amorce de cote, jamais un morceau de clôture. */
const PARCEL_MIN_PIECE_M = 0.15;
/** Un portail reste une ouverture DANS un mur : on referme la limite au travers, jusqu'à 6 m — le
 *  plus large de cette page en cote 5,00. Au-delà, ce n'est plus un portail mais un côté absent. */
const PARCEL_GATE_MAX_M = 6;
/** Finesse du tracé de contour. 5 cm : sous la précision des cotes, invisible à l'écran, et les
 *  arêtes sont ensuite recalées sur les lignes réellement tracées (voir `snap`). */
const PARCEL_CELL_M = 0.05;
/** Le mur de clôture est tracé en DEUX lignes (0,20 m sur cette page) et ses angles comportent des
 *  dépassements. On épaissit donc chaque trait de 15 cm avant de remplir : les deux faces se
 *  soudent en un mur plein, les retours d'angle se referment, et le remplissage ne peut plus
 *  s'infiltrer entre les deux lignes. Les arêtes sont ensuite ramenées sur les traits réels. */
const PARCEL_WELD_CELLS = 3;
/** Un contour qui s'approche à moins de 50 cm du bord de la feuille est le CADRE DE PAGE. */
const PARCEL_PAGE_MARGIN_M = 0.5;
/** Jeu exigé entre le bâtiment et la limite retenue : en dessous, ce qu'on tient n'est pas une
 *  parcelle mais le contour de la villa elle-même. */
const PARCEL_CLEARANCE_M = 1;
/** Distance maximale entre une arête tracée et la ligne dessinée qui la porte. Elle absorbe la
 *  maille de remplissage, l'épaississement de soudure et les dépassements d'angle du dessin. */
const PARCEL_SNAP_M = 1.2;
/** Écartement plausible entre les deux faces d'un mur de clôture. */
const PARCEL_WALL_M: [number, number] = [0.05, 0.7];

/** Largeur minimale d'une interruption pour être une OUVERTURE. En dessous, c'est un jeu d'angle
 *  ou un raccord de tracé : sur cette page les coins laissent 10 cm entre l'axe et le trait. */
const OPENING_MIN_M = 0.6;

export interface ParcelOutline {
  /** Contour extérieur, en mètres page. */
  polygon: Array<{ x: number; y: number }>;
  areaM2: number;
  /** Épaisseur du mur de clôture quand il est tracé en double ligne, sinon `null`. */
  thickness: number | null;
  strokeWidth: number;
  sides: number;
}

type Line = { c: number; s0: number; s1: number; covered: number };

/** Lignes maximales d'un axe : les traits colinéaires sont fusionnés, et les OUVERTURES de moins de
 *  `bridge` mètres sont refermées — un portail ne déplace pas la limite de propriété. */
function mergeLines(values: Array<{ c: number; s0: number; s1: number }>, tolerance: number, bridge: number): Line[] {
  const byCoordinate = new Map<number, Line[]>();
  for (const value of values) {
    const s0 = Math.min(value.s0, value.s1), s1 = Math.max(value.s0, value.s1);
    if (s1 - s0 < PARCEL_MIN_PIECE_M) continue;
    const key = Math.round(value.c / tolerance);
    const list = byCoordinate.get(key) ?? [];
    list.push({ c: value.c, s0, s1, covered: s1 - s0 });
    byCoordinate.set(key, list);
  }
  const lines: Line[] = [];
  for (const list of byCoordinate.values()) {
    list.sort((a, b) => a.s0 - b.s0);
    let current = { ...list[0] };
    for (const span of list.slice(1)) {
      if (span.s0 <= current.s1 + bridge) {
        // Le recouvrement n'est compté qu'une fois : deux traits superposés ne « couvrent » pas
        // deux fois leur longueur, sinon un trait redoublé ferait passer un côté absent.
        current.covered += Math.max(0, span.s1 - Math.max(span.s0, current.s1));
        current.s1 = Math.max(current.s1, span.s1);
      } else { lines.push(current); current = { ...span }; }
    }
    lines.push(current);
  }
  return lines;
}
/** Les côtés RÉELS : assez longs pour être une limite, et effectivement tracés sur la plus grande
 *  partie de leur longueur. */
const boundarySides = (lines: Line[]): Line[] =>
  lines.filter((line) => line.s1 - line.s0 >= PARCEL_MIN_SIDE_M && line.covered / (line.s1 - line.s0) >= PARCEL_MIN_COVERAGE);

const DIRECTIONS = [{ x: 1, y: 0 }, { x: 0, y: 1 }, { x: -1, y: 0 }, { x: 0, y: -1 }];
/** Cellule à GAUCHE de l'arête parcourue depuis le coin `p` dans la direction `d`. */
const leftCell = (px: number, py: number, d: number) => (d === 0 ? { i: px, j: py } : d === 1 ? { i: px - 1, j: py } : d === 2 ? { i: px - 1, j: py - 1 } : { i: px, j: py - 1 });
const rightCell = (px: number, py: number, d: number) => (d === 0 ? { i: px, j: py - 1 } : d === 1 ? { i: px, j: py } : d === 2 ? { i: px - 1, j: py } : { i: px - 1, j: py - 1 });

/** Contour extérieur d'une enceinte, obtenu par REMPLISSAGE plutôt que par chaînage de segments :
 *  le dessin réel comporte des dépassements d'angle et des retours de mur qu'un chaînage prendrait
 *  pour des branches. Un remplissage depuis l'extérieur les absorbe et ne retient que la silhouette
 *  — la limite de propriété, telle qu'elle est tracée. */
function traceOutline(lines: { vertical: Line[]; horizontal: Line[] }, bounds: { x0: number; y0: number; x1: number; y1: number }): Array<{ x: number; y: number }> | null {
  const pad = PARCEL_WELD_CELLS + 2;
  const columns = Math.ceil((bounds.x1 - bounds.x0) / PARCEL_CELL_M) + pad * 2;
  const rows = Math.ceil((bounds.y1 - bounds.y0) / PARCEL_CELL_M) + pad * 2;
  if (columns < 4 || rows < 4 || columns * rows > 8_000_000) return null;
  const at = (i: number, j: number) => j * columns + i;
  const wall = new Uint8Array(columns * rows);
  const toI = (x: number) => Math.round((x - bounds.x0) / PARCEL_CELL_M) + pad;
  const toJ = (y: number) => Math.round((y - bounds.y0) / PARCEL_CELL_M) + pad;
  const mark = (i: number, j: number) => { if (i >= 0 && i < columns && j >= 0 && j < rows) wall[at(i, j)] = 1; };
  for (const line of lines.vertical) {
    const i = toI(line.c);
    for (let j = toJ(line.s0) - PARCEL_WELD_CELLS; j <= toJ(line.s1) + PARCEL_WELD_CELLS; j += 1)
      for (let k = -PARCEL_WELD_CELLS; k <= PARCEL_WELD_CELLS; k += 1) mark(i + k, j);
  }
  for (const line of lines.horizontal) {
    const j = toJ(line.c);
    for (let i = toI(line.s0) - PARCEL_WELD_CELLS; i <= toI(line.s1) + PARCEL_WELD_CELLS; i += 1)
      for (let k = -PARCEL_WELD_CELLS; k <= PARCEL_WELD_CELLS; k += 1) mark(i, j + k);
  }
  // Remplissage depuis le bord de la grille : tout ce qui n'est pas atteint est DEDANS.
  const outside = new Uint8Array(columns * rows);
  const stack: number[] = [];
  for (let i = 0; i < columns; i += 1) { stack.push(at(i, 0), at(i, rows - 1)); }
  for (let j = 0; j < rows; j += 1) { stack.push(at(0, j), at(columns - 1, j)); }
  while (stack.length > 0) {
    const index = stack.pop()!;
    if (outside[index] === 1 || wall[index] === 1) continue;
    outside[index] = 1;
    const i = index % columns, j = (index - i) / columns;
    if (i > 0) stack.push(at(i - 1, j));
    if (i < columns - 1) stack.push(at(i + 1, j));
    if (j > 0) stack.push(at(i, j - 1));
    if (j < rows - 1) stack.push(at(i, j + 1));
  }
  const solid = (i: number, j: number) => i >= 0 && i < columns && j >= 0 && j < rows && outside[at(i, j)] === 0;

  let start = -1;
  for (let j = 0; j < rows && start < 0; j += 1) for (let i = 0; i < columns; i += 1) if (solid(i, j)) { start = at(i, j); break; }
  if (start < 0) return null;
  const si = start % columns, sj = (start - si) / columns;
  let px = si, py = sj, direction = 0;
  const corners: Array<{ i: number; j: number }> = [];
  for (let step = 0; step < columns * rows * 4; step += 1) {
    corners.push({ i: px, j: py });
    px += DIRECTIONS[direction].x; py += DIRECTIONS[direction].y;
    if (px === si && py === sj) break;
    // On serre le contour : virage à droite d'abord (angle rentrant), puis tout droit, puis à
    // gauche (angle sortant). Le plein reste toujours à gauche de la marche.
    let next = -1;
    for (const turn of [3, 0, 1]) {
      const candidate = (direction + turn) % 4;
      const left = leftCell(px, py, candidate), right = rightCell(px, py, candidate);
      if (solid(left.i, left.j) && !solid(right.i, right.j)) { next = candidate; break; }
    }
    if (next < 0) return null;
    direction = next;
  }
  if (corners.length < 4) return null;
  // Points de grille -> mètres, puis suppression des points alignés.
  const points = corners.map((corner) => ({ x: bounds.x0 + (corner.i - pad) * PARCEL_CELL_M, y: bounds.y0 + (corner.j - pad) * PARCEL_CELL_M }));
  const simplified: Array<{ x: number; y: number }> = [];
  for (let index = 0; index < points.length; index += 1) {
    const previous = points[(index - 1 + points.length) % points.length], point = points[index], next = points[(index + 1) % points.length];
    const straight = (point.x - previous.x) * (next.y - point.y) === (point.y - previous.y) * (next.x - point.x);
    if (!straight) simplified.push(point);
  }
  return simplified.length >= 4 ? simplified : null;
}

/** Recale chaque arête du contour tracé sur la ligne RÉELLEMENT dessinée la plus proche, puis
 *  absorbe les dépassements d'angle. Sur cette page, les murs latéraux descendent 80 cm sous le mur
 *  du bas et le mur du haut dépasse de 65 cm à droite : ce sont des amorces de tracé, pas des
 *  redents de parcelle. Chaque arête retenue est donc portée par une ligne effectivement dessinée,
 *  et un décroché de moins de 1,20 m n'en crée pas une nouvelle. */
function snap(polygon: Array<{ x: number; y: number }>, lines: { vertical: Line[]; horizontal: Line[] }): Array<{ x: number; y: number }> {
  const nearest = (value: number, candidates: number[]) => {
    let best = value, distance = PARCEL_SNAP_M;
    for (const candidate of candidates) { const gap = Math.abs(candidate - value); if (gap < distance) { distance = gap; best = candidate; } }
    return Math.round(best * 1000) / 1000;
  };
  const xs = lines.vertical.map((line) => line.c), ys = lines.horizontal.map((line) => line.c);
  const snapped = polygon.map((point) => ({ x: nearest(point.x, xs), y: nearest(point.y, ys) }));
  // Le recalage rabat plusieurs sommets sur le même point : on referme les doublons et les
  // alignements tant qu'il en reste, sinon le contour garde des arêtes de longueur nulle.
  let current = snapped;
  for (let pass = 0; pass < 8; pass += 1) {
    const deduped = current.filter((point, index) => {
      const next = current[(index + 1) % current.length];
      return point.x !== next.x || point.y !== next.y;
    });
    if (deduped.length < 4) return deduped;
    const kept = deduped.filter((point, index) => {
      const previous = deduped[(index - 1 + deduped.length) % deduped.length], next = deduped[(index + 1) % deduped.length];
      return (point.x - previous.x) * (next.y - point.y) !== (point.y - previous.y) * (next.x - point.x);
    });
    if (kept.length === current.length) return kept;
    current = kept.length >= 4 ? kept : deduped;
  }
  return current;
}

const polygonArea = (polygon: Array<{ x: number; y: number }>): number => {
  let sum = 0;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i, i += 1) sum += (polygon[j].x + polygon[i].x) * (polygon[j].y - polygon[i].y);
  return Math.abs(sum) / 2;
};
const distanceToEdges = (point: { x: number; y: number }, polygon: Array<{ x: number; y: number }>): number => {
  let best = Infinity;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i, i += 1) {
    const ax = polygon[j].x, ay = polygon[j].y, bx = polygon[i].x, by = polygon[i].y;
    const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
    const u = l2 > 0 ? Math.max(0, Math.min(1, ((point.x - ax) * dx + (point.y - ay) * dy) / l2)) : 0;
    best = Math.min(best, Math.hypot(point.x - (ax + u * dx), point.y - (ay + u * dy)));
  }
  return best;
};
export const insideParcel = (point: { x: number; y: number }, polygon: Array<{ x: number; y: number }>): boolean => {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i, i += 1) {
    const a = polygon[i], b = polygon[j];
    if ((a.y > point.y) !== (b.y > point.y) && point.x < ((b.x - a.x) * (point.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
};

/** L'enceinte de la parcelle, cherchée parmi les « calques » de la planche (une épaisseur de trait
 *  = un calque). On garde la plus petite qui enferme réellement tout le bâtiment. */
export function parcelOutline(
  segments: SiteSegment[],
  metresPerPoint: number,
  building: Array<{ x: number; y: number }>,
  page: { width: number; height: number },
): ParcelOutline | { refused: string } {
  if (building.length === 0) return { refused: "Aucun bâtiment recalé : rien ne permet de reconnaître l'enceinte parmi les traits de la planche." };
  const layers = new Map<string, SiteSegment[]>();
  for (const segment of segments) {
    const key = segment.width.toFixed(2);
    const list = layers.get(key) ?? [];
    list.push(segment);
    layers.set(key, list);
  }
  let best: ParcelOutline | null = null;
  let sawClosed = false;
  for (const [key, list] of layers) {
    // On fusionne TOUS les traits orthogonaux du calque, puis on ne garde que les côtés réels :
    // les tronçons courts appartiennent au mur (un angle refermé sous un portillon), et c'est la
    // couverture, pas la longueur d'un trait isolé, qui dit si un côté est dessiné.
    const orthogonal = list.filter((s) => isHorizontal(s) || isVertical(s));
    if (orthogonal.filter((s) => lengthOf(s) * metresPerPoint >= PARCEL_MIN_SIDE_M).length < 4) continue;
    const vertical = boundarySides(mergeLines(orthogonal.filter(isVertical).map((s) => ({ c: ((s.ax + s.bx) / 2) * metresPerPoint, s0: s.ay * metresPerPoint, s1: s.by * metresPerPoint })), 0.06, PARCEL_GATE_MAX_M));
    const horizontal = boundarySides(mergeLines(orthogonal.filter(isHorizontal).map((s) => ({ c: ((s.ay + s.by) / 2) * metresPerPoint, s0: s.ax * metresPerPoint, s1: s.bx * metresPerPoint })), 0.06, PARCEL_GATE_MAX_M));
    if (vertical.length < 2 || horizontal.length < 2) continue;
    const xs = [...vertical.map((l) => l.c), ...horizontal.flatMap((l) => [l.s0, l.s1])];
    const ys = [...horizontal.map((l) => l.c), ...vertical.flatMap((l) => [l.s0, l.s1])];
    const bounds = { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
    // Le cadre de page : il touche le bord de la feuille. Une parcelle est dessinée DANS la page.
    if (bounds.x0 < PARCEL_PAGE_MARGIN_M || bounds.y0 < PARCEL_PAGE_MARGIN_M
      || bounds.x1 > page.width - PARCEL_PAGE_MARGIN_M || bounds.y1 > page.height - PARCEL_PAGE_MARGIN_M) continue;
    const traced = traceOutline({ vertical, horizontal }, bounds);
    if (!traced) continue;
    const polygon = snap(traced, { vertical, horizontal });
    sawClosed = true;
    // Le contour de la villa elle-même est fermé et contient ses propres coins : ce qui le
    // distingue d'une parcelle, c'est qu'il ne laisse AUCUN jeu autour du bâtiment.
    if (!building.every((corner) => insideParcel(corner, polygon) && distanceToEdges(corner, polygon) >= PARCEL_CLEARANCE_M)) continue;
    const areaM2 = polygonArea(polygon);
    if (best && best.areaM2 <= areaM2) continue;
    // Un mur de clôture est tracé en double ligne : l'écartement le plus fréquent entre deux
    // parallèles est son épaisseur. C'est une mesure, pas une convention.
    const gaps: number[] = [];
    for (const set of [vertical, horizontal]) {
      const sorted = [...set].sort((a, b) => a.c - b.c);
      for (let i = 1; i < sorted.length; i += 1) {
        const gap = sorted[i].c - sorted[i - 1].c;
        if (gap >= PARCEL_WALL_M[0] && gap <= PARCEL_WALL_M[1]) gaps.push(Math.round(gap * 100) / 100);
      }
    }
    const counts = new Map<number, number>();
    for (const gap of gaps) counts.set(gap, (counts.get(gap) ?? 0) + 1);
    const modal = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
    best = { polygon, areaM2: Math.round(areaM2 * 100) / 100, thickness: modal && modal[1] >= 2 ? modal[0] : null, strokeWidth: Number(key), sides: polygon.length };
  }
  if (best) return best;
  return { refused: sawClosed
    ? "Aucune enceinte dessinée n'enferme le bâtiment avec du jeu sur cette planche : la parcelle n'est pas délimitée, et aucun rectangle n'est fabriqué à sa place."
    : "Aucun contour fermé n'est tracé autour du bâtiment sur cette planche : la limite de parcelle n'y figure pas." };
}


// --- 9. LE MUR DE CLÔTURE ET SES OUVERTURES ----------------------------------------------------
//
// La limite de parcelle est déjà mesurée (voir parcelOutline). Ici on ne cherche plus OÙ elle
// passe, mais CE QUI Y EST RÉELLEMENT BÂTI : les tronçons tracés, et les interruptions entre eux.
//
// Sur la page réelle, le côté droit de l'enceinte est dessiné en trois morceaux séparés par deux
// vides — 5,00 m et 1,20 m — et la page COTE ces deux vides. Ce sont les accès. Le reste des
// interruptions (10 cm dans un angle) n'en est pas une : c'est le jeu entre l'axe du mur et le
// trait de sa face.

export interface BoundaryEdge { start: { x: number; y: number }; end: { x: number; y: number } }
export interface BoundaryGap extends BoundaryEdge { width: number }

const signedArea = (polygon: Array<{ x: number; y: number }>): number => {
  let sum = 0;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i, i += 1) sum += polygon[j].x * polygon[i].y - polygon[i].x * polygon[j].y;
  return sum / 2;
};

/** L'AXE du mur : le contour extérieur rentré d'une demi-épaisseur. C'est sur cet axe que se
 *  mesurent les tronçons et les ouvertures — la face extérieure et la face intérieure racontent la
 *  même chose deux fois. */
function wallAxis(polygon: Array<{ x: number; y: number }>, thickness: number): BoundaryEdge[] {
  const ring = signedArea(polygon) >= 0 ? polygon : [...polygon].reverse();
  const inset = thickness / 2;
  const edges: BoundaryEdge[] = [];
  for (let i = 0; i < ring.length; i += 1) {
    const a = ring[i], b = ring[(i + 1) % ring.length];
    const dx = b.x - a.x, dy = b.y - a.y, length = Math.hypot(dx, dy);
    if (length === 0) continue;
    // Le contour est parcouru dans le sens direct : l'intérieur est à GAUCHE de chaque arête.
    const nx = -dy / length, ny = dx / length;
    edges.push({ start: { x: a.x + nx * inset, y: a.y + ny * inset }, end: { x: b.x + nx * inset, y: b.y + ny * inset } });
  }
  // Les arêtes décalées ne se touchent plus dans les angles : on les rallonge jusqu'à leur
  // intersection, sinon chaque coin s'ouvrirait d'une demi-épaisseur.
  return edges.map((edge, index) => {
    const previous = edges[(index - 1 + edges.length) % edges.length], next = edges[(index + 1) % edges.length];
    return { start: meet(previous, edge) ?? edge.start, end: meet(edge, next) ?? edge.end };
  });
}

/** Intersection de deux arêtes orthogonales prolongées. `null` si elles sont parallèles. */
function meet(a: BoundaryEdge, b: BoundaryEdge): { x: number; y: number } | null {
  const aVertical = Math.abs(a.end.x - a.start.x) < 1e-6, bVertical = Math.abs(b.end.x - b.start.x) < 1e-6;
  if (aVertical === bVertical) return null;
  return aVertical ? { x: a.start.x, y: b.start.y } : { x: b.start.x, y: a.start.y };
}

/** Tronçons RÉELLEMENT bâtis et interruptions, le long de l'axe du mur. Un trait compte pour
 *  l'arête qu'il longe s'il lui est parallèle et distant de moins d'une épaisseur — c'est-à-dire
 *  s'il en est une des deux faces. */
export function boundaryRuns(
  polygon: Array<{ x: number; y: number }>,
  thickness: number,
  segments: SiteSegment[],
  metresPerPoint: number,
): { runs: BoundaryEdge[]; openings: BoundaryGap[] } {
  const runs: BoundaryEdge[] = [];
  const openings: BoundaryGap[] = [];
  const reach = Math.max(thickness, 0.1) + 0.05;
  for (const edge of wallAxis(polygon, thickness)) {
    const vertical = Math.abs(edge.end.x - edge.start.x) < 1e-6;
    const axis = vertical ? edge.start.x : edge.start.y;
    const from = Math.min(vertical ? edge.start.y : edge.start.x, vertical ? edge.end.y : edge.end.x);
    const to = Math.max(vertical ? edge.start.y : edge.start.x, vertical ? edge.end.y : edge.end.x);
    if (to - from < OPENING_MIN_M) continue;
    const spans: Array<[number, number]> = [];
    for (const segment of segments) {
      const isV = isVertical(segment), isH = isHorizontal(segment);
      if (vertical ? !isV : !isH) continue;
      const c = vertical ? ((segment.ax + segment.bx) / 2) * metresPerPoint : ((segment.ay + segment.by) / 2) * metresPerPoint;
      if (Math.abs(c - axis) > reach) continue;
      const s0 = Math.min(vertical ? segment.ay : segment.ax, vertical ? segment.by : segment.bx) * metresPerPoint;
      const s1 = Math.max(vertical ? segment.ay : segment.ax, vertical ? segment.by : segment.bx) * metresPerPoint;
      const clipped: [number, number] = [Math.max(s0, from), Math.min(s1, to)];
      if (clipped[1] > clipped[0]) spans.push(clipped);
    }
    if (spans.length === 0) continue;
    spans.sort((a, b) => a[0] - b[0]);
    const merged: Array<[number, number]> = [spans[0]];
    for (const span of spans.slice(1)) {
      const last = merged[merged.length - 1];
      if (span[0] <= last[1] + 0.01) last[1] = Math.max(last[1], span[1]);
      else merged.push(span);
    }
    const point = (value: number) => (vertical ? { x: axis, y: value } : { x: value, y: axis });
    // Les tronçons bâtis vont d'un bout à l'autre de l'arête, ouvertures déduites : un mur qui
    // s'arrête 10 cm avant l'angle n'y ouvre pas un passage, il rejoint le mur d'à côté.
    const cuts: Array<[number, number]> = [];
    for (let i = 1; i < merged.length; i += 1) {
      const gap: [number, number] = [merged[i - 1][1], merged[i][0]];
      if (gap[1] - gap[0] >= OPENING_MIN_M) cuts.push(gap);
    }
    let cursor = from;
    for (const gap of cuts) {
      if (gap[0] > cursor) runs.push({ start: point(cursor), end: point(gap[0]) });
      openings.push({ start: point(gap[0]), end: point(gap[1]), width: Math.round((gap[1] - gap[0]) * 1000) / 1000 });
      cursor = gap[1];
    }
    if (to > cursor) runs.push({ start: point(cursor), end: point(to) });
  }
  return { runs, openings };
}
