// CONTRAINTES SÉMANTIQUES → GÉOMÉTRIE CANONIQUE (mission « SÉMANTIQUE CORRECTE MAIS CANONICAL
// ARCHITECTURE FAUSSE »).
//
// La compréhension d'une planche de FAÇADE donne une SÉQUENCE horizontale : des ouvertures
// dessinées, séparées par des pleins. Ces pleins sont de deux natures, que le document distingue
// LUI-MÊME par leurs proportions relatives : le MUREREAU entre deux vantaux d'une même baie (fin :
// quelques centièmes de la largeur d'ouverture) et le TRUMEAU de maçonnerie entre deux baies
// distinctes (large comme une ouverture ou plus). La classification est RELATIVE À LA PLANCHE —
// la médiane des ouvertures de la rangée, jamais un seuil global.
//
// La séquence CONTRAINT ensuite le canonique : une ouverture du plan qui recouvre un trumeau
// projeté a FUSIONNÉ des baies distinctes — elle est scindée aux trumeaux, chaque morceau garde
// sa fiche et sa preuve. Une rangée qui ne s'apparie à aucune ligne du plan ne contraint rien :
// l'absence de preuve n'est pas une preuve d'absence.
import type { UnderstandingCandidate } from "./raster-understanding.ts";

export interface FacadeRow {
  /** Baies distinctes (ouvertures jointes par leurs méréaux), normalisées. */
  bays: Array<[number, number]>;
  /** Trumeaux entre baies distinctes, normalisés. */
  piers: Array<[number, number]>;
  extent: [number, number];
  door: boolean;
}

const xSpan = (candidate: UnderstandingCandidate): [number, number] => {
  const xs = candidate.polygon.map((point) => point.x);
  return [Math.min(...xs), Math.max(...xs)];
};

/** Rangées d'élévations d'une planche de façades : les ouvertures dont les bandes verticales se
 *  recouvrent appartiennent à la même élévation. Une planche en porte souvent quatre. */
export function facadeRowsOf(openings: UnderstandingCandidate[]): FacadeRow[] {
  const withSpans = openings
    .map((candidate) => {
      const ys = candidate.polygon.map((point) => point.y);
      return { candidate, x: xSpan(candidate), y: [Math.min(...ys), Math.max(...ys)] as [number, number] };
    })
    .sort((first, second) => first.y[0] - second.y[0]);
  const rows: Array<Array<{ candidate: UnderstandingCandidate; x: [number, number]; y: [number, number] }>> = [];
  for (const entry of withSpans) {
    const row = rows.find((candidates) => candidates.some((other) => entry.y[0] < other.y[1] && other.y[0] < entry.y[1]));
    if (row) row.push(entry);
    else rows.push([entry]);
  }
  return rows.map((row) => {
    const sorted = [...row].sort((first, second) => first.x[0] - second.x[0]);
    const widths = sorted.map((entry) => entry.x[1] - entry.x[0]).sort((first, second) => first - second);
    const median = widths[widths.length >> 1] || 0.05;
    const bays: Array<[number, number]> = [];
    const piers: Array<[number, number]> = [];
    let current: [number, number] = [sorted[0].x[0], sorted[0].x[1]];
    for (const entry of sorted.slice(1)) {
      const gap = entry.x[0] - current[1];
      // MUREREAU : plus fin que l'ouverture médiane — deux vantaux d'une même baie. TRUMEAU :
      // au moins aussi large — deux baies distinctes séparées par de la maçonnerie.
      if (gap < median) current[1] = Math.max(current[1], entry.x[1]);
      else { piers.push([current[1], entry.x[0]]); bays.push(current); current = [entry.x[0], entry.x[1]]; }
    }
    bays.push(current);
    return { bays, piers, extent: [sorted[0].x[0], sorted[sorted.length - 1].x[1]] as [number, number], door: sorted.some((entry) => /porte|entr/i.test(entry.candidate.type)) };
  }).filter((row) => row.bays.length > 0);
}

export interface LineOpenings {
  lineKey: string;
  lineLo: number;
  lineHi: number;
  windows: Array<{ id: string; lo: number; hi: number }>;
}

export interface FacadeConstraint {
  lineKey: string;
  iou: number;
  /** Trumeaux projetés dans le repère de la ligne, en mètres. */
  piers: Array<[number, number]>;
  bays: Array<[number, number]>;
}

/** Projette une rangée sur une ligne du plan (alignement proportionnel de l'étendue des baies sur
 *  l'étendue de la ligne) et mesure le recouvrement (IoU) des baies avec les ouvertures mesurées. */
function projectRow(row: FacadeRow, line: LineOpenings): { iou: number; bays: Array<[number, number]>; piers: Array<[number, number]> } {
  const span = row.extent[1] - row.extent[0];
  if (span <= 0) return { iou: 0, bays: [], piers: [] };
  const toLine = (x: number) => line.lineLo + ((x - row.extent[0]) / span) * (line.lineHi - line.lineLo);
  const bays = row.bays.map(([x0, x1]) => [toLine(x0), toLine(x1)] as [number, number]);
  const piers = row.piers.map(([x0, x1]) => [toLine(x0), toLine(x1)] as [number, number]);
  const inter = (a: [number, number], b: [number, number]) => Math.max(0, Math.min(a[1], b[1]) - Math.max(a[0], b[0]));
  let intersection = 0;
  for (const window of line.windows) for (const bay of bays) intersection += inter([window.lo, window.hi], bay);
  const windowsArea = line.windows.reduce((total, window) => total + (window.hi - window.lo), 0);
  const baysArea = bays.reduce((total, bay) => total + (bay[1] - bay[0]), 0);
  const union = windowsArea + baysArea - intersection;
  return { iou: union > 0 ? intersection / union : 0, bays, piers };
}

/** Pour chaque ligne du plan, la meilleure rangée de façade — assez recouverte pour contraindre
 *  (un IoU faible n'est pas une preuve d'appariement, c'est une absence de preuve). Une rangée
 *  sans TRUMEAU ne porte aucune alternation : elle ne peut rien contraindre, et sa baie unique
 * recouvre trivialement toute ligne — elle est écartée de la candidature. */
export function matchFacadeConstraints(rows: FacadeRow[], lines: LineOpenings[]): FacadeConstraint[] {
  const constraints: FacadeConstraint[] = [];
  for (const line of lines) {
    if (line.windows.length === 0) continue;
    let best: FacadeConstraint | null = null;
    for (const row of rows.filter((candidate) => candidate.piers.length > 0)) {
      const { iou, bays, piers } = projectRow(row, line);
      if (!best || iou > best.iou) best = { lineKey: line.lineKey, iou, bays, piers };
    }
    if (best && best.iou >= 0.3) constraints.push(best);
  }
  return constraints;
}

/** Scinde une ouverture aux trumeaux projetés qu'elle recouvre : les morceaux sont les baies
 *  DISTINCTES que la façade dessine. Un morceau plus étroit qu'un tiers de baie projetée n'est pas
 *  une baie — c'est un résidu de découpe, il redevient mur. */
export function splitAtPiers(window: { lo: number; hi: number }, piers: Array<[number, number]>, bayWidthMedian: number): Array<[number, number]> {
  const cutting = piers.filter(([p0, p1]) => p0 > window.lo + 0.05 && p1 < window.hi - 0.05 && p1 > p0);
  if (cutting.length === 0) return [[window.lo, window.hi]];
  const pieces: Array<[number, number]> = [];
  let cursor = window.lo;
  for (const [p0, p1] of cutting.sort((first, second) => first[0] - second[0])) {
    if (p0 - cursor >= bayWidthMedian / 3) pieces.push([cursor, p0]);
    cursor = Math.max(cursor, p1);
  }
  if (window.hi - cursor >= bayWidthMedian / 3) pieces.push([cursor, window.hi]);
  // Une pièce survivante suffit : l'autre côté est redevenu mur. AUCUNE pièce (le trumeau
  // recouvre toute l'ouverture lue) : le plan et la façade se contredisent — l'ouverture lue
  // reste telle quelle, sa résolution appartient à l'utilisateur, pas à un effacement silencieux.
  return pieces.length >= 1 ? pieces : [[window.lo, window.hi]];
}
