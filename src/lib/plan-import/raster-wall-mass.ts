// LA MASSE DE MURS D'UN PLAN IMAGE (ticket « FIDÉLITÉ AU PLAN SOURCE »).
//
// Un plan d'architecte dessine ses murs comme des BANDES : pleines (noir, couleur), hachurées
// (poché) ou cernées. Un trait fin — cote, mobilier, trame de carrelage, arc de porte, filigrane —
// n'en est pas une. Ce module lit ces bandes directement dans les pixels, sans aucun modèle :
//
//   1. ENCRE — tout ce qui est sombre, et les couleurs franches (une cloison rouge est un mur) ;
//      le gris pâle d'un filigrane ou d'une trame reste du fond.
//   2. HACHURES — les cellules de fond ENFERMÉES et ÉTROITES (entre deux traits de poché, dans un
//      contre-poinçon) sont remplies : un mur hachuré redevient une bande pleine. Une pièce, un
//      évier, une dalle de carrelage sont trop larges pour l'être.
//   3. MASSE — chaque pixel mesure son épaisseur et sa longueur dans 4 directions. Une bande de
//      mur a une épaisseur constructive (5-60 cm) et s'étend au moins 2,5 fois plus loin qu'elle
//      n'est épaisse : un chiffre, une lettre, un trait isolé n'y satisfont pas.
//   4. BANDES — chaque composante devient un mur (axe principal, épaisseur médiane) ; les murs
//      colinéaires se recousent, et un vide entre deux tronçons n'est une OUVERTURE que si le
//      dessin le prouve : arc de battant, lignes de vitrage, ou simple passage étroit.
//   5. BÂTIMENT — les murs se raccordent à leurs voisins ; ce qui ne touche pas le bâtiment
//      (logo, flèche du nord, lettre isolée) est écarté.
//
// Tous les seuils sont en MÈTRES : ils valent pour tout plan dont l'échelle est connue.
import type { Coordinate } from "../../types";
import { obliqueStrokes } from "./raster-oblique-strokes.ts";
import { enclosedShapes } from "./raster-round-tables.ts";

/** Sous cette luminance, un pixel est de l'encre. Mesuré sur un plan réel : filigrane 210-219,
 *  trame de terrasse 170-190, hachures d'isolant 140-150, traits 0-60. */
export const WALL_INK_LUMINANCE = 170;
/** Une couleur franche et assez soutenue est de l'encre, quelle que soit sa luminance. */
const SATURATED_SPREAD = 80, SATURATED_FLOOR = 110;
/** Largeur moyenne maximale d'une cellule de fond remplie : l'écart entre deux traits de poché. */
export const HATCH_CELL_WIDTH_M = 0.09;
const HATCH_CELL_EXTENT_M = 12;
const HATCH_SHORT_EXTENT_M = 0.85;
const HATCH_TINY_EXTENT_M = 0.2;
/** Étendue maximale d'une case de repère écrit dans un mur. */
const FRAMED_CELL_EXTENT_M = 0.9;
/** Un bout de mur arrêté à moins de 60 cm d'un autre, sans baie prouvée, le rejoint dans son axe. */
const JUNCTION_MAX_SNAP_M = 0.6;
/** Sous cette longueur de murs pleins ou hachurés, le plan dessine ses murs en double trait vide. */
const OUTLINED_CONVENTION_M = 15;
/** Part minimale de la longueur d'une bande où la matière est pleine : sinon, deux traits voisins. */
const SOLID_SHARE = 0.5;
const OUTLINED_WALL_MIN_M = 0.1;
const OUTLINED_WALL_MAX_M = 0.35;
/** UNE CLOISON FINE EN DOUBLE TRAIT (carreau de plâtre, plaque sur ossature : 5 à 10 cm) a une âme
 *  de quelques centimètres. Elle n'est lue que LONGUE et DÉGAGÉE des deux côtés : c'est ce qui la
 *  distingue d'un dormant de fenêtre, d'un plan de vasque ou d'un vantail de porte. */
const THIN_PARTITION_MIN_M = 0.03;
const THIN_PARTITION_MIN_LENGTH_M = 1.3;
/** Vide que la cloison doit avoir de part et d'autre, au-delà de ses deux traits : plus que l'âme du
 *  mur le plus épais (35 cm), pour qu'aucune lame entre deux traits d'un mur ne passe pour elle. */
const THIN_PARTITION_CLEAR_M = 0.4;
const THIN_PARTITION_CLEAR_SHARE = 0.6;
const CLOSING_M = 0.03;
export const MASS_MIN_THICKNESS_M = 0.05;
export const MASS_MAX_THICKNESS_M = 0.6;
export const MASS_MIN_LENGTH_M = 0.45;
/** Un mur est plus long qu'épais : au moins 2,5 fois. */
const ELONGATION = 2.5;
/** Un TRUMEAU (bout de mur d'angle, pile entre deux baies) est court : il n'est lu que pour porter
 *  une baie ou prolonger un mur, jamais seul. */
const STUB_MIN_LENGTH_M = 0.15;
const STUB_ELONGATION = 1.0;
const OBLIQUE_ELONGATION = 3.5;
/** Une bande presque orthogonale sur un plan redressé EST orthogonale. */
const ORTHOGONAL_SNAP_DEG = 6;
/** Une rupture d'épaisseur de plus de 35 % sépare deux ouvrages : un trumeau et le vitrage voisin. */
const THICKNESS_BREAK = 0.35;
const MAX_ANGLE_DEG = 4;
export const MIN_OPENING_WIDTH_M = 0.55;
export const MAX_OPENING_WIDTH_M = 4.5;
/** Un vide SANS battant ni vitrage n'est lu comme passage que jusqu'à cette largeur. */
const MAX_BARE_PASSAGE_M = 1.4;
/** Un battant dessiné couvre au plus une porte à deux vantaux. */
const MAX_SWING_WIDTH_M = 1.9;
const JUNCTION_REACH_M = 0.15;
const CLUSTER_REACH_M = 0.2;
const BUILDING_REACH_M = 1.0;
/** Un tronçon plus fin que 70 % de ses voisins colinéaires, logé dans leur vide, est une menuiserie. */
const JOINERY_RATIO = 0.7;
const GLAZING_COVERAGE = 0.7;
/** Un vantail mesure de 50 cm à 1,20 m ; au-delà de 1 m de vide, deux vantaux sont aussi possibles. */
const MIN_LEAF_M = 0.5;
const MAX_SINGLE_LEAF_M = 1.2;
const MIN_DOUBLE_LEAF_M = 1.0;
/** Netteté minimale d'un battant (moyenne de l'arc, du vantail et de la continuité du tracé). Une
 *  courbe voisine vue en miroir, un fragment de lettre, n'en réunissent jamais les deux tiers. */
const SWING_MIN_SCORE = 0.62;
/** En DEÇÀ, un symbole de battant reste RÉEL (arc continu, secteur vide) mais son rattachement au
 *  mur n'est pas prouvé : la baie est annoncée à CONFIRMER, jamais tue. Un sanitaire voisin ou un
 *  miroir de courbe échoue la forme stricte ET cette marge. */
const SWING_AMBIGUOUS_SCORE = 0.45;
/** Sur un vide plus long qu'une porte double, le battant n'est cherché que contre le jambage. */
const SWING_WINDOW_M = 1.3;
/** Un trait fin et droit bien plus long qu'une porte n'appartient à aucun symbole de porte : c'est
 *  une cote, un axe, une ligne de rappel — et il traverse souvent le secteur d'un battant. Le bord
 *  d'une baignoire ou d'un lit, plus court, reste : il dit que ce secteur n'est pas vide. */
const LONG_STROKE_M = 2.2;
/** Longueur minimale de la cloison qu'un passage nu prolonge. */
const BARE_PASSAGE_WALL_M = 1.5;
/** Pas de la grille de preuves transmise au contrôle de fidélité. */
export const EVIDENCE_CELL_M = 0.05;
/** Longueur minimale d'un trait oblique rendu : une marche d'escalier étroit. */
const OBLIQUE_STROKE_MIN_M = 0.5;
const OBLIQUE_STROKE_MAX_THICKNESS_M = 0.09;
/** Diamètres d'une table ronde, à l'échelle de LECTURE (voir pdf-vector-plan.ts) : large, car cette
 *  échelle peut être fausse de moitié ; les diamètres rendus sont filtrés à l'échelle du plan. */
const ROUND_TABLE_MIN_M = 0.3, ROUND_TABLE_MAX_M = 2.4;
const SEAT_CELL_MIN_M = 0.15, SEAT_CELL_MAX_M = 0.8;

export interface MassWall { start: Coordinate; end: Coordinate; thickness: number }
export type OpeningEvidenceKind = "swing" | "double-swing" | "glazing" | "gap" | "swing-ambiguous";
export interface MassOpening { hostIndex: number; position: Coordinate; width: number; evidence: OpeningEvidenceKind }

/** CE QUE L'IMAGE MONTRE, en mètres, indépendamment de toute interprétation : la grille des pixels
 *  de masse de murs et les ouvertures prouvées. C'est contre elle qu'une reconstruction — lue par
 *  ce module ou proposée par un modèle — est jugée (voir source-fidelity.ts). */
export interface RasterEvidence {
  cellM: number;
  cols: number;
  rows: number;
  /** 1 = cellule couverte par la masse de murs du bâtiment. */
  wall: Uint8Array;
  /** `direction` : axe unitaire du mur hôte ; `thickness` : son épaisseur, en mètres. Ils permettent
   *  de refermer la baie pour mesurer l'emprise, comme le mur qu'elle interrompt. */
  openings: Array<{ position: Coordinate; width: number; evidence: OpeningEvidenceKind; direction?: Coordinate; thickness?: number }>;
}

export interface WallMassReading {
  metresPerPixel: number;
  walls: MassWall[];
  openings: MassOpening[];
  /** Les tables rondes dessinées, en mètres, et les petites cellules fermées de la taille d'une
   *  assise — des sièges quand elles touchent une table (voir raster-round-tables.ts). */
  roundTables?: Array<{ position: Coordinate; diameter: number }>;
  seatCells?: Array<{ position: Coordinate; size: number }>;
  /** Les traits fins OBLIQUES du dessin, en mètres (voir raster-oblique-strokes.ts) : ce ne sont pas
   *  des murs. La lecture des escaliers y cherche les marches d'un escalier tournant. */
  obliqueStrokes?: Array<{ start: Coordinate; end: Coordinate }>;
  evidence: RasterEvidence;
  dropped: { isolated: number; joinery: number };
}

// --- Masques ------------------------------------------------------------------------------------

/** L'encre NOIRE seule : sans les couleurs franches des cotes et des annotations. */
export function darkInkMask(pixels: ArrayLike<number>, width: number, height: number, channels = 4): Uint8Array {
  const mask = new Uint8Array(width * height);
  for (let i = 0; i < width * height; i += 1) {
    const k = i * channels, r = pixels[k], g = pixels[k + 1], b = pixels[k + 2];
    mask[i] = 0.299 * r + 0.587 * g + 0.114 * b < WALL_INK_LUMINANCE && Math.max(r, g, b) - Math.min(r, g, b) <= SATURATED_SPREAD ? 1 : 0;
  }
  return mask;
}

export function inkMask(pixels: ArrayLike<number>, width: number, height: number, channels = 4): Uint8Array {
  const mask = new Uint8Array(width * height);
  for (let i = 0; i < width * height; i += 1) {
    const k = i * channels, r = pixels[k], g = pixels[k + 1], b = pixels[k + 2];
    const max = Math.max(r, g, b), min = Math.min(r, g, b);
    mask[i] = 0.299 * r + 0.587 * g + 0.114 * b < WALL_INK_LUMINANCE || (max - min > SATURATED_SPREAD && min < SATURATED_FLOOR) ? 1 : 0;
  }
  return mask;
}

/** Remplit les cellules de fond enfermées dont la largeur moyenne (surface / étendue) reste sous
 *  celle d'un intervalle de hachure. Une cellule qui touche le bord de l'image n'est jamais remplie. */
export function fillEnclosedNarrowCells(mask: Uint8Array, width: number, height: number, metresPerPixel: number, options: { outlined?: boolean } = {}): Uint8Array {
  const filled = Uint8Array.from(mask);
  const cellWidth = HATCH_CELL_WIDTH_M / metresPerPixel, extentMax = HATCH_CELL_EXTENT_M / metresPerPixel;
  const limit = Math.ceil(extentMax * cellWidth * 2);
  const seen = new Uint8Array(width * height);
  const stack = new Int32Array(width * height);
  const members = new Int32Array(limit + 1);
  /** Cases blanches compactes, candidates à être un repère écrit DANS un mur (voir plus bas). */
  const framedCandidates: Array<{ members: number[]; minX: number; maxX: number; minY: number; maxY: number }> = [];
  for (let start = 0; start < width * height; start += 1) {
    if (mask[start] || seen[start]) continue;
    let top = 0, count = 0, total = 0, tooBig = false, border = false;
    let minX = width, maxX = 0, minY = height, maxY = 0;
    stack[top++] = start; seen[start] = 1;
    while (top > 0) {
      const i = stack[--top];
      total += 1;
      if (!tooBig) { if (count < limit) members[count++] = i; else tooBig = true; }
      const x = i % width, y = (i - x) / width;
      if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y;
      if (x === 0 || y === 0 || x === width - 1 || y === height - 1) border = true;
      if (x > 0 && !seen[i - 1] && !mask[i - 1]) { seen[i - 1] = 1; stack[top++] = i - 1; }
      if (x < width - 1 && !seen[i + 1] && !mask[i + 1]) { seen[i + 1] = 1; stack[top++] = i + 1; }
      if (y > 0 && !seen[i - width] && !mask[i - width]) { seen[i - width] = 1; stack[top++] = i - width; }
      if (y < height - 1 && !seen[i + width] && !mask[i + width]) { seen[i + width] = 1; stack[top++] = i + width; }
    }
    if (border) continue;
    if (tooBig) {
      // UN MUR EN DOUBLE TRAIT PLUS LONG QUE 12 M — un pignon aveugle, un mur mitoyen, un refend
      // d'immeuble. Son âme dépasse la taille d'une cellule de hachure et n'était pas lue : le mur
      // le plus long du bâtiment manquait. Une bande droite de la largeur d'un mur, presque pleine
      // dans son rectangle, n'est rien d'autre, quelle que soit sa longueur.
      if (!options.outlined) continue;
      const boxWidth = maxX - minX + 1, boxHeight = maxY - minY + 1;
      const narrow = Math.min(boxWidth, boxHeight), long = Math.max(boxWidth, boxHeight);
      if (total < boxWidth * boxHeight * 0.8 || long < narrow * 3 || narrow < OUTLINED_WALL_MIN_M / metresPerPixel || narrow > OUTLINED_WALL_MAX_M / metresPerPixel) continue;
      for (let y = minY; y <= maxY; y += 1) for (let x = minX; x <= maxX; x += 1) if (seen[y * width + x] && !mask[y * width + x]) filled[y * width + x] = 1;
      continue;
    }
    const extent = Math.hypot(maxX - minX + 1, maxY - minY + 1);
    const cellMean = count / extent;
    // DEUX FAMILLES DE CELLULES : l'intervalle COURT et oblique d'une hachure (moins de 85 cm, moins
    // de 9 cm de large), et l'âme LONGUE d'un mur dessiné en double trait (large de 10 à 35 cm) — lue
    // seulement sur un plan qui ne remplit pas ses murs. Entre les deux, une âme longue et fine — plan
    // de vasque, rebord de baignoire, dormant — n'est pas un mur.
    const tiny = extent <= HATCH_TINY_EXTENT_M / metresPerPixel && cellMean <= cellWidth;
    // Une âme de mur en double trait est une bande DROITE : son rectangle englobant est presque
    // plein, elle est au moins trois fois plus longue que large, et pas plus large qu'un mur courant.
    // Les vides irréguliers entre traits pointillés, diagonales de cote et croix de placard ne le sont pas.
    const boxWidth = maxX - minX + 1, boxHeight = maxY - minY + 1;
    const narrow = Math.min(boxWidth, boxHeight), long = Math.max(boxWidth, boxHeight);
    const outlinedWall = count >= boxWidth * boxHeight * 0.8 && long >= narrow * 3
      && narrow >= OUTLINED_WALL_MIN_M / metresPerPixel && narrow <= OUTLINED_WALL_MAX_M / metresPerPixel && extent <= extentMax;
    // Une hachure est OBLIQUE : son rectangle englobant est peu rempli. Une âme droite et fine
    // (rebord de baignoire, plan de vasque) remplit le sien : ce n'est pas une hachure.
    // ... et DROITE : ses pixels s'écartent à peine de son axe. L'anneau d'une vasque, la courbe
    // d'une baignoire sont aussi des cellules fines, mais courbes : leur dispersion les trahit.
    const straight = () => {
      let mx = 0, my = 0;
      for (let m = 0; m < count; m += 1) { mx += members[m] % width; my += Math.floor(members[m] / width); }
      mx /= count; my /= count;
      let cxx = 0, cyy = 0, cxy = 0;
      for (let m = 0; m < count; m += 1) { const x = (members[m] % width) - mx, y = Math.floor(members[m] / width) - my; cxx += x * x; cyy += y * y; cxy += x * y; }
      cxx /= count; cyy /= count; cxy /= count;
      const minor = (cxx + cyy) / 2 - Math.sqrt(((cxx - cyy) / 2) ** 2 + cxy * cxy);
      return Math.sqrt(Math.max(0, minor)) <= cellWidth / 2;
    };
    const hatch = tiny || (extent <= HATCH_SHORT_EXTENT_M / metresPerPixel && cellMean <= cellWidth && count <= boxWidth * boxHeight * 0.6 && straight());
    // LA CLOISON FINE : même bande droite, mais d'âme plus étroite qu'un mur. Sur un plan au trait,
    // ce sont elles qui séparent les pièces ; sans elles, le logement n'était qu'une seule pièce
    // entre ses murs extérieurs. Chaque point de sa longueur doit voir du vide de part et d'autre.
    const thinPartition = () => {
      if (count < boxWidth * boxHeight * 0.8 || narrow < Math.max(2, THIN_PARTITION_MIN_M / metresPerPixel) || narrow >= OUTLINED_WALL_MIN_M / metresPerPixel) return false;
      if (long < THIN_PARTITION_MIN_LENGTH_M / metresPerPixel || extent > extentMax) return false;
      const horizontal = boxWidth >= boxHeight;
      const clear = Math.ceil(THIN_PARTITION_CLEAR_M / metresPerPixel), pen = Math.max(3, Math.ceil(0.03 / metresPerPixel));
      const inked = (along: number, across: number) => {
        const x = horizontal ? along : across, y = horizontal ? across : along;
        return x < 0 || y < 0 || x >= width || y >= height ? true : mask[y * width + x] === 1;
      };
      // Depuis le bord de l'âme : le trait de face (quelques pixels), puis du vide sur toute la portée.
      const side = (along: number, from: number, step: number) => {
        let across = from, line = 0;
        while (inked(along, across) && line <= pen) { across += step; line += 1; }
        if (line === 0 || line > pen) return false;
        for (let run = 0; run < clear; run += 1) if (inked(along, across + run * step)) return false;
        return true;
      };
      const first = horizontal ? minX : minY, last = horizontal ? maxX : maxY;
      const low = horizontal ? minY : minX, high = horizontal ? maxY : maxX;
      let free = 0;
      for (let along = first; along <= last; along += 1) if (side(along, low - 1, -1) && side(along, high + 1, 1)) free += 1;
      return free >= (last - first + 1) * THIN_PARTITION_CLEAR_SHARE;
    };
    if (!hatch && !(options.outlined && (outlinedWall || thinPartition()))) {
      if (extent <= FRAMED_CELL_EXTENT_M / metresPerPixel) framedCandidates.push({ members: Array.from(members.subarray(0, count)), minX, maxX, minY, maxY });
      continue;
    }
    for (let m = 0; m < count; m += 1) filled[members[m]] = 1;
  }
  // UNE CASE BLANCHE CADRÉE PAR LE MUR. Un repère écrit dans l'épaisseur d'un mur (« 30 ») découpe
  // une case vide dans le poché ; l'OCR ne le lit pas toujours (texte tourné). Une case compacte dont
  // les DEUX flancs opposés sont de la matière de mur, juste au-delà de ses bords, est rendue au
  // mur. Un évier dans un plan de travail, un mot dans une pièce ont des flancs vides : ils restent.
  // Le cadre se juge LE LONG du mur : la case d'un repère est bordée de poché à gauche et à droite
  // (mur horizontal) ; au-dessus et en dessous, il n'y a que les deux nus du mur, puis le dehors.
  // Chaque rangée de la case doit trouver de la matière au-delà de son propre bord, des deux côtés.
  const reach = Math.max(4, Math.round(0.05 / metresPerPixel));
  const maxAcross = MASS_MAX_THICKNESS_M / metresPerPixel, minSide = 0.1 / metresPerPixel;
  // LE CADRE EST DE LA MATIÈRE DE MUR, pas un trait : au-delà du bord de la case, la bande de
  // flanc doit être presque pleine. Une vasque, un WC, une lettre sont bordés d'un trait fin puis
  // de vide — ils ne sont jamais rendus au mur.
  const wallMaterial = (x0: number, x1: number, y0: number, y1: number) => {
    let hits = 0, total = 0;
    for (let y = Math.max(0, y0); y <= Math.min(height - 1, y1); y += 1) for (let x = Math.max(0, x0); x <= Math.min(width - 1, x1); x += 1) { total += 1; hits += filled[y * width + x]; }
    return total > 0 && hits / total >= 0.85;
  };
  for (const cell of framedCandidates) {
    const cellWidth = cell.maxX - cell.minX + 1, cellHeight = cell.maxY - cell.minY + 1;
    // Une case de repère est COMPACTE et occupe l'épaisseur du mur ; la lame d'air entre deux traits
    // de vitrage est une longue fente de quelques centimètres : elle n'est pas rendue au mur.
    if (Math.min(cellWidth, cellHeight) < minSide || Math.max(cellWidth, cellHeight) > 4 * Math.min(cellWidth, cellHeight)) continue;
    let rows = 0, columns = 0;
    for (let y = cell.minY; y <= cell.maxY; y += 1) if (wallMaterial(cell.minX - reach, cell.minX - 2, y, y) && wallMaterial(cell.maxX + 2, cell.maxX + reach, y, y)) rows += 1;
    for (let x = cell.minX; x <= cell.maxX; x += 1) if (wallMaterial(x, x, cell.minY - reach, cell.minY - 2) && wallMaterial(x, x, cell.maxY + 2, cell.maxY + reach)) columns += 1;
    const inHorizontalWall = cellHeight <= maxAcross && rows / cellHeight >= 0.8;
    const inVerticalWall = cellWidth <= maxAcross && columns / cellWidth >= 0.8;
    if (inHorizontalWall || inVerticalWall) for (const index of cell.members) filled[index] = 1;
  }
  return filled;
}

/** Dilatation ou érosion par une fenêtre carrée, séparable. */
function boxMorphology(source: Uint8Array, width: number, height: number, radius: number, dilate: boolean): Uint8Array {
  const pass = (input: Uint8Array, horizontal: boolean) => {
    const output = new Uint8Array(width * height);
    const lines = horizontal ? height : width, length = horizontal ? width : height;
    for (let line = 0; line < lines; line += 1) {
      let count = 0;
      const at = (p: number) => horizontal ? input[line * width + p] : input[p * width + line];
      for (let p = -radius; p < length; p += 1) {
        if (p + radius < length) count += at(p + radius);
        if (p - radius - 1 >= 0) count -= at(p - radius - 1);
        if (p < 0) continue;
        const span = Math.min(length - 1, p + radius) - Math.max(0, p - radius) + 1;
        const value = dilate ? (count > 0 ? 1 : 0) : (count === span ? 1 : 0);
        if (horizontal) output[line * width + p] = value; else output[p * width + line] = value;
      }
    }
    return output;
  };
  return pass(pass(source, true), false);
}

const DIRECTIONS = [
  { dx: 1, dy: 0, angle: 0 },
  { dx: 1, dy: 1, angle: 45 },
  { dx: 0, dy: 1, angle: 90 },
  { dx: 1, dy: -1, angle: 135 },
] as const;
const perpendicular = (index: number) => (index + 2) % 4;

/** Longueur (en pas) du run de pixels allumés qui passe par chaque pixel, dans une direction. */
function runLengths(mask: Uint8Array, width: number, height: number, dx: number, dy: number): Uint16Array {
  const output = new Uint16Array(width * height);
  const buffer = new Int32Array(Math.max(width, height) + 1);
  const walk = (sx: number, sy: number) => {
    let x = sx, y = sy, size = 0;
    const flush = () => { const value = Math.min(size, 65535); for (let k = 0; k < size; k += 1) output[buffer[k]] = value; size = 0; };
    while (x >= 0 && y >= 0 && x < width && y < height) {
      const i = y * width + x;
      if (mask[i]) buffer[size++] = i; else flush();
      x += dx; y += dy;
    }
    flush();
  };
  if (dy === 0) for (let y = 0; y < height; y += 1) walk(0, y);
  else if (dx === 0) for (let x = 0; x < width; x += 1) walk(x, 0);
  else if (dy === 1) { for (let x = 0; x < width; x += 1) walk(x, 0); for (let y = 1; y < height; y += 1) walk(0, y); }
  else { for (let x = 0; x < width; x += 1) walk(x, height - 1); for (let y = 0; y < height - 1; y += 1) walk(0, y); }
  return output;
}

// --- Bandes -------------------------------------------------------------------------------------

/** Un mur en PIXELS : axe unitaire, intervalle le long de l'axe, épaisseur. */
interface Band { a: Coordinate; b: Coordinate; t: number; joinery?: boolean }

const median = (values: number[]) => { const sorted = [...values].sort((p, q) => p - q); return sorted[sorted.length >> 1]; };
/** Un mur porte seul ; un trumeau ne vaut que raccordé. */
const isStub = (band: Band, metresPerPixel: number) => Math.hypot(band.b.x - band.a.x, band.b.y - band.a.y) < Math.max(MASS_MIN_LENGTH_M / metresPerPixel, ELONGATION * band.t);

const sub = (p: Coordinate, q: Coordinate) => ({ x: p.x - q.x, y: p.y - q.y });
const add = (p: Coordinate, q: Coordinate) => ({ x: p.x + q.x, y: p.y + q.y });
const scale = (p: Coordinate, k: number) => ({ x: p.x * k, y: p.y * k });
const dot = (p: Coordinate, q: Coordinate) => p.x * q.x + p.y * q.y;
export const MAX_WALL_BANDS = 1000;
/** L'image porte trop de traits pour que ses murs y soient mesurés (voir readWallMass). */
export class CrowdedDrawingError extends Error {
  readonly bands: number;
  constructor(bands: number) { super("CROWDED_DRAWING"); this.name = "CrowdedDrawingError"; this.bands = bands; }
}

const lengthOf = (band: Band) => Math.hypot(band.b.x - band.a.x, band.b.y - band.a.y);
const unitOf = (band: Band) => { const length = lengthOf(band) || 1; return { x: (band.b.x - band.a.x) / length, y: (band.b.y - band.a.y) / length }; };
const normalOf = (band: Band) => { const u = unitOf(band); return { x: -u.y, y: u.x }; };
const angleOf = (band: Band) => ((Math.atan2(band.b.y - band.a.y, band.b.x - band.a.x) * 180) / Math.PI + 180) % 180;
const angleGap = (first: number, second: number) => { const gap = Math.abs(first - second) % 180; return Math.min(gap, 180 - gap); };

/** Composantes de masse → bandes. */
function massBands(bestDirection: Uint8Array, bestAlong: Uint16Array, bestThick: Uint16Array, width: number, height: number, metresPerPixel: number): Band[] {
  const bands: Band[] = [];
  const seen = new Uint8Array(width * height);
  const stack = new Int32Array(width * height);
  const minLength = STUB_MIN_LENGTH_M / metresPerPixel;
  for (let start = 0; start < width * height; start += 1) {
    if (!bestAlong[start] || seen[start]) continue;
    const direction = bestDirection[start];
    const members: number[] = [];
    let top = 0;
    stack[top++] = start; seen[start] = 1;
    while (top > 0) {
      const i = stack[--top];
      members.push(i);
      const x = i % width, y = (i - x) / width;
      for (let oy = -1; oy <= 1; oy += 1) for (let ox = -1; ox <= 1; ox += 1) {
        const nx = x + ox, ny = y + oy;
        if ((ox === 0 && oy === 0) || nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
        const n = ny * width + nx;
        if (seen[n] || !bestAlong[n] || bestDirection[n] !== direction) continue;
        seen[n] = 1; stack[top++] = n;
      }
    }
    if (members.length < minLength) continue;
    let mx = 0, my = 0;
    for (const i of members) { mx += i % width; my += (i - (i % width)) / width; }
    mx /= members.length; my /= members.length;
    let cxx = 0, cyy = 0, cxy = 0;
    for (const i of members) { const x = (i % width) - mx, y = (i - (i % width)) / width - my; cxx += x * x; cyy += y * y; cxy += x * y; }
    let angle = (0.5 * Math.atan2(2 * cxy, cxx - cyy) * 180) / Math.PI;
    const expected = DIRECTIONS[direction].angle;
    if (angleGap(angle, expected) > 25) angle = expected;
    // UN TRONÇON À PEINE PLUS LONG QU'ÉPAIS n'a pas d'axe principal fiable : les pixels de l'angle
    // voisin suffisent à le pencher de dix degrés (mesuré : trumeau de porte de garage lu à 10°,
    // puis écarté comme « mur oblique »). Son orientation est alors celle où il a été mesuré.
    const spread = Math.sqrt(((cxx - cyy) / 2) ** 2 + cxy * cxy);
    const major = (cxx + cyy) / 2 + spread, minor = Math.max((cxx + cyy) / 2 - spread, 1e-9);
    if (Math.sqrt(major / minor) < 3) angle = expected;
    if ((expected === 0 || expected === 90) && angleGap(angle, expected) <= ORTHOGONAL_SNAP_DEG) angle = expected;
    const radians = (angle * Math.PI) / 180;
    const u = { x: Math.cos(radians), y: Math.sin(radians) }, n = { x: -u.y, y: u.x };
    const perpendicularStep = Math.hypot(DIRECTIONS[perpendicular(direction)].dx, DIRECTIONS[perpendicular(direction)].dy);
    const slant = Math.cos((angleGap(angle, expected) * Math.PI) / 180);
    // LA COMPOSANTE EST DÉCOUPÉE LE LONG DE SON AXE, par tranches de 2 px : un trumeau hachuré de
    // 30 cm et le vitrage de 6 cm qui le prolonge se touchent, mais ne sont pas le même ouvrage.
    const bins = new Map<number, { across: number[]; thick: number[] }>();
    for (const i of members) {
      const p = { x: (i % width) - mx, y: (i - (i % width)) / width - my };
      const key = Math.floor(dot(p, u) / 2);
      const entry = bins.get(key) ?? { across: [], thick: [] };
      entry.across.push(dot(p, n)); entry.thick.push(bestThick[i] * perpendicularStep * slant);
      bins.set(key, entry);
    }
    let run: { first: number; last: number; thick: number[]; across: number[]; tSum: number; offSum: number; count: number } | null = null;
    const close = () => {
      if (!run) return;
      const t = median(run.thick), offset = median(run.across);
      const lo = run.first * 2, hi = (run.last + 1) * 2;
      if (hi - lo >= minLength && hi - lo >= STUB_ELONGATION * t) {
        const centre = add({ x: mx, y: my }, scale(n, offset));
        bands.push({ a: add(centre, scale(u, lo)), b: add(centre, scale(u, hi)), t });
      }
      run = null;
    };
    for (const key of [...bins.keys()].sort((p, q) => p - q)) {
      const entry = bins.get(key)!;
      const t = median(entry.thick), offset = median(entry.across);
      if (run) {
        const runT = run.tSum / run.count, runOffset = run.offSum / run.count;
        const reliable = entry.thick.length >= Math.max(2, runT * 0.6);
        const broken = key - run.last > 3 || (reliable && (Math.abs(t - runT) > THICKNESS_BREAK * runT || Math.abs(offset - runOffset) > Math.max(runT / 2, 2)));
        if (broken) close();
      }
      if (!run) run = { first: key, last: key, thick: [], across: [], tSum: 0, offSum: 0, count: 0 };
      run.last = key;
      run.thick.push(...entry.thick); run.across.push(...entry.across);
      run.tSum += t; run.offSum += offset; run.count += 1;
    }
    close();
  }
  return bands;
}

/** Deux bandes sur une même ligne : même direction, décalage sous la demi-épaisseur. */
function collinear(first: Band, second: Band): boolean {
  if (angleGap(angleOf(first), angleOf(second)) > MAX_ANGLE_DEG) return false;
  const n = normalOf(first);
  const reach = Math.max(first.t, second.t) / 2 + 1;
  return Math.abs(dot(sub(second.a, first.a), n)) <= reach && Math.abs(dot(sub(second.b, first.a), n)) <= reach;
}

/** Intervalle de `band` projeté sur l'axe de `reference`. */
function interval(reference: Band, band: Band): [number, number] {
  const u = unitOf(reference);
  const p = dot(sub(band.a, reference.a), u), q = dot(sub(band.b, reference.a), u);
  return [Math.min(p, q), Math.max(p, q)];
}

/** Une seule bande couvrant les deux, sur l'axe de la plus longue. */
function fuse(first: Band, second: Band): Band {
  const [host, other] = lengthOf(first) >= lengthOf(second) ? [first, second] : [second, first];
  const u = unitOf(host), n = normalOf(host);
  const [lo1, hi1] = interval(host, host), [lo2, hi2] = interval(host, other);
  const weightHost = lengthOf(host), weightOther = lengthOf(other);
  const shift = (dot(sub(other.a, host.a), n) + dot(sub(other.b, host.a), n)) / 2;
  const offset = (shift * weightOther) / (weightHost + weightOther);
  const origin = add(host.a, scale(n, offset));
  return { a: add(origin, scale(u, Math.min(lo1, lo2))), b: add(origin, scale(u, Math.max(hi1, hi2))), t: (host.t * weightHost + other.t * weightOther) / (weightHost + weightOther) };
}

/** Intersection des deux segments (paramètres dans [0,1] sur chacun), sinon null. */
function crossing(p: Coordinate, q: Coordinate, band: Band): boolean {
  const r = sub(q, p), s = sub(band.b, band.a);
  const denominator = r.x * s.y - r.y * s.x;
  if (Math.abs(denominator) < 1e-9) return false;
  const w = sub(band.a, p);
  const t = (w.x * s.y - w.y * s.x) / denominator, v = (w.x * r.y - w.y * r.x) / denominator;
  return t > 0 && t < 1 && v >= -0.02 && v <= 1.02;
}

function inkNear(ink: Uint8Array, width: number, height: number, point: Coordinate, radius: number): boolean {
  const cx = Math.round(point.x), cy = Math.round(point.y);
  for (let y = cy - radius; y <= cy + radius; y += 1) for (let x = cx - radius; x <= cx + radius; x += 1) {
    if (x >= 0 && y >= 0 && x < width && y < height && ink[y * width + x]) return true;
  }
  return false;
}

/** UN BATTANT DE PORTE, tel qu'un plan le dessine : un quart de cercle FIN dont le rayon est la
 *  largeur de la baie, un secteur VIDE dessous, et souvent le vantail ouvert, droit, perpendiculaire
 *  au mur. Un sanitaire ou une baignoire dessinent aussi des courbes, mais pleines de traits : le
 *  secteur vide les écarte. Rend le meilleur score (0-1) sur les deux charnières et les deux côtés. */
/** Un battant lu : sa charnière, l'extrémité de son vantail fermé, et la netteté du symbole (0-1). */
interface SwingSymbol { score: number; hinge: Coordinate; closed: Coordinate }
/** Cherche un battant dans le vide [from, to] du mur (épaisseur `thickness`). `hingeAtFrom` : la
 *  charnière est du côté de `from` (un des deux vantaux d'une porte double). `minScore` : seuil de
 *  netteté (strict par défaut ; abaissé pour un symbole réel à rattachement ambigu). */
type SwingReader = (from: Coordinate, to: Coordinate, thickness: number, hingeAtFrom?: boolean, minScore?: number) => SwingSymbol | null;

/** LE LECTEUR DE BATTANTS d'une image. Les JAMBAGES LUS NE SONT PAS TOUJOURS CEUX DU DESSIN : un
 *  talon de 7 cm n'est pas une bande de mur, et le vide mesuré court alors jusqu'au mur suivant
 *  (mesuré : 10 à 50 cm de trop). La charnière et le rayon du vantail sont donc CHERCHÉS dans le
 *  vide, au pas de 3 cm, et la porte prend la largeur de son vantail, pas celle du vide.
 *
 *  Chercher partout exige une forme stricte, qu'un sanitaire ou un placard n'imitent pas :
 *   - un ARC continu, au rayon du vantail, sur tout le quart de cercle ;
 *   - un ANNEAU vide juste en dedans et en dehors de l'arc — une vasque, une baignoire, les
 *     diagonales d'un placard y passent ;
 *   - un SECTEUR vide sous l'arc ;
 *   - le VANTAIL ouvert, droit, perpendiculaire au mur (ou, à défaut, un arc presque parfait :
 *     un vantail n'est pas toujours tracé en entier). */
function swingReader(symbols: Uint8Array, mass: Uint16Array, width: number, height: number, metresPerPixel: number): SwingReader {
  const near = [symbols, boxMorphology(symbols, width, height, 1, true), boxMorphology(symbols, width, height, 2, true), boxMorphology(symbols, width, height, 3, true)];
  // UN VANTAIL EST UN TRAIT FIN : le flanc plein d'un placard ou d'une gaine, perpendiculaire au mur
  // comme lui, n'en est pas un.
  const thin = new Uint8Array(width * height);
  for (let i = 0; i < width * height; i += 1) thin[i] = symbols[i] && !mass[i] ? 1 : 0;
  const leafInk = boxMorphology(thin, width, height, 2, true);
  const inked = (mask: Uint8Array, point: Coordinate) => {
    const x = Math.round(point.x), y = Math.round(point.y);
    return x >= 0 && y >= 0 && x < width && y < height && mask[y * width + x] === 1;
  };
  const step = Math.max(2, Math.round(0.03 / metresPerPixel));
  const minLeaf = MIN_LEAF_M / metresPerPixel, maxLeaf = MAX_SINGLE_LEAF_M / metresPerPixel;
  const quarter = (count: number, first: number, of: number) => Array.from({ length: count }, (_, k) => ((k + first) / of) * (Math.PI / 2));
  const ARC = quarter(13, 2, 16), FINE = quarter(23, 1, 24), RING = quarter(11, 3, 16), SECTOR = [3, 5, 7, 9, 11, 13].map((k) => (k / 16) * (Math.PI / 2));
  // SECTEUR ASSOUPI : le milieu du quartier, loin du mur que l'arc longe (une petite porte bat
  // contre son mur : les phis bas touchent la maçonnerie, pas le symbole) et du vantail.
  const SECTOR_LENIENT = [5, 7, 9, 11].map((k) => (k / 16) * (Math.PI / 2));
  return (from, to, thickness, hingeAtFrom = false, minScore = SWING_MIN_SCORE) => {
    const span = Math.hypot(to.x - from.x, to.y - from.y);
    if (span < minLeaf * 0.9) return null;
    // MODE ASSOUPI : la forme stricte n'a rien donné, le symbole reste à chercher — arc pâle,
    // vantail interrompu, mur en double trait dont le vide mesure moins que le vantail. Les portes
    // de forme s'élargissent (pas seulement le seuil final) : ce qui en sort n'est jamais annoncé
    // seul — il porte « à confirmer » chez l'appelant.
    const lenient = minScore < SWING_MIN_SCORE;
    // En mode assoupli, le VANTAIL devient la preuve : une ligne droite perpendiculaire au mur,
    // longue de la largeur d'une porte. Une courbe sanitaire ou un meuble rond n'en a pas — c'est
    // lui qui distingue un battant imparfaitement dessiné d'une vasque.
    const arcMissesAllowed = lenient ? 4 : 3, fineFloor = lenient ? 0.55 : 0.7, ringCeil = lenient ? 0.25 : 0.15, sectorCeil = lenient ? 0.25 : 0.15, leafFloor = lenient ? 0.8 : 0.5;
    // Et le RAYON peut dépasser le vide : la porte dessinée de 60 cm d'un mur en double trait n'y
    // laisse que 45 cm mesurés — le vantail, lui, garde sa largeur (marge en PIXELS, comme le rayon).
    const radiusSlack = lenient ? 0.3 / metresPerPixel : 0;
    const u = { x: (to.x - from.x) / span, y: (to.y - from.y) / span }, n = { x: -u.y, y: u.x };
    let best: SwingSymbol | null = null;
    const ends: Array<readonly [Coordinate, Coordinate]> = hingeAtFrom ? [[from, u]] : [[from, u], [to, scale(u, -1)]];
    for (const [end, toward] of ends) {
      for (let shift = -0.1 * span; shift <= 0.3 * span; shift += step) {
        const hinge = add(end, scale(toward, shift));
        // Le rayon part du plus petit vantail plausible — 42 cm en mode assoupli : une porte de
        // WC étroite bat contre son mur et son arc mesure ce que le dessin donne, pas le minimum
        // conventionnel d'une porte de passage.
        const radiusFloor = lenient ? Math.min(minLeaf, 0.42 / metresPerPixel) : minLeaf;
        for (let radius = Math.max(radiusFloor, span * 0.5); radius <= Math.min(maxLeaf, span * 1.1 + radiusSlack - shift); radius += step) {
          for (const side of [1, -1]) {
            const pivot = add(hinge, scale(n, (side * thickness) / 2));
            const at = (phi: number, reach: number) => add(pivot, add(scale(toward, Math.cos(phi) * radius * reach), scale(n, side * Math.sin(phi) * radius * reach)));
            let misses = 0;
            for (const phi of ARC) if (!inked(near[3], at(phi, 1)) && ++misses > arcMissesAllowed) break;
            if (misses > arcMissesAllowed) continue;
            let fine = 0;
            for (const phi of FINE) if (inked(near[2], at(phi, 1))) fine += 1;
            if (fine / FINE.length < fineFloor) continue;
            let ring = 0;
            for (const reach of [0.86, 1.14]) for (const phi of RING) if (inked(near[0], at(phi, reach))) ring += 1;
            if (ring / (2 * RING.length) > ringCeil) continue;
            let inside = 0;
            const sectorPhis = lenient ? SECTOR_LENIENT : SECTOR, sectorReaches = lenient ? [0.3, 0.55, 0.8] : [0.25, 0.45, 0.65, 0.8];
            for (const reach of sectorReaches) for (const phi of sectorPhis) if (inked(near[1], at(phi, reach))) inside += 1;
            if (inside / (sectorReaches.length * sectorPhis.length) > sectorCeil) continue;
            let leaf = 0, leafTotal = 0;
            for (let s = 0.15; s <= 0.9; s += 0.05) { leafTotal += 1; if (inked(leafInk, add(pivot, scale(n, side * radius * s)))) leaf += 1; }
            const arc = 1 - misses / ARC.length;
            // Assoupli : le vantail est EXIGÉ — ou une continuité d'arc presque parfaite (un arc
            // franc au milieu vide, sans anneau, n'est pas une vasque : c'est un battant pâle).
            // Strict : le compromis historique arc-contre-vantail tient.
            if (lenient ? leaf / leafTotal < leafFloor && fine / FINE.length < 0.8 : leaf / leafTotal < leafFloor && arc < 0.9) continue;
            const score = (arc + leaf / leafTotal + fine / FINE.length) / 3;
            if (score < minScore) continue;
            if (!best || score > best.score) best = { score, hinge, closed: add(hinge, scale(toward, radius)) };
          }
        }
      }
    }
    return best;
  };
}

/** Des lignes continues tendues à travers le vide, dans l'épaisseur du mur : un vitrage. */
function glazingEvidence(ink: Uint8Array, width: number, height: number, from: Coordinate, to: Coordinate, thickness: number, penMargin = 1): boolean {
  const span = Math.hypot(to.x - from.x, to.y - from.y);
  if (span < 6) return false;
  const u = { x: (to.x - from.x) / span, y: (to.y - from.y) / span }, n = { x: -u.y, y: u.x };
  const rows: number[] = [];
  for (let offset = -thickness / 2 - penMargin; offset <= thickness / 2 + penMargin; offset += 1) {
    let hits = 0, total = 0;
    for (let s = 3; s <= span - 3; s += 2) {
      total += 1;
      const point = add(add(from, scale(u, s)), scale(n, offset));
      if (inkNear(ink, width, height, point, 0)) hits += 1;
    }
    if (total > 0 && hits / total >= GLAZING_COVERAGE) rows.push(offset);
  }
  let clusters = 0;
  for (let k = 0; k < rows.length; k += 1) if (k === 0 || rows[k] - rows[k - 1] > 2) clusters += 1;
  return clusters >= 2;
}

/** L'ENCRE DES SYMBOLES : l'encre du dessin sans les traits fins, droits et plus longs qu'une porte.
 *  Une ligne de cote qui traverse le secteur d'un battant n'en fait pas un sanitaire ; un battant,
 *  lui, est une courbe et un vantail court : il reste entier. La masse de murs n'est pas touchée. */
function symbolInk(ink: Uint8Array, mass: Uint16Array, width: number, height: number, metresPerPixel: number): Uint8Array {
  const thin = new Uint8Array(width * height);
  for (let i = 0; i < width * height; i += 1) thin[i] = ink[i] && !mass[i] ? 1 : 0;
  const limit = LONG_STROKE_M / metresPerPixel;
  const symbols = Uint8Array.from(ink);
  for (const [dx, dy] of [[1, 0], [0, 1]] as const) {
    const runs = runLengths(thin, width, height, dx, dy);
    for (let i = 0; i < width * height; i += 1) if (runs[i] >= limit) symbols[i] = 0;
  }
  return symbols;
}

/** Distance d'un point à l'axe d'une bande, et sa position le long de cet axe. */
function pointToBand(point: Coordinate, band: Band): { distance: number; along: number } {
  const u = unitOf(band), length = lengthOf(band);
  const along = dot(sub(point, band.a), u);
  const q = add(band.a, scale(u, Math.max(0, Math.min(length, along))));
  return { distance: Math.hypot(point.x - q.x, point.y - q.y), along };
}

interface PendingOpening { host: Band; centre: Coordinate; width: number; evidence: OpeningEvidenceKind }

/** Recoud les tronçons colinéaires, et lit une ouverture dans chaque vide que le dessin prouve. */
function stitch(bands: Band[], ink: Uint8Array, swing: SwingReader, width: number, height: number, metresPerPixel: number, maxGlazedOpening = MAX_OPENING_WIDTH_M, penMargin = 1): { bands: Band[]; openings: PendingOpening[]; joinery: number } {
  let current = bands.slice();
  const openings: PendingOpening[] = [];
  let joinery = 0;
  const minOpening = MIN_OPENING_WIDTH_M / metresPerPixel, maxOpening = maxGlazedOpening / metresPerPixel;
  const bare = MAX_BARE_PASSAGE_M / metresPerPixel, swingWidth = MAX_SWING_WIDTH_M / metresPerPixel;
  for (let changed = true; changed;) {
    changed = false;
    current.sort((p, q) => lengthOf(q) - lengthOf(p));
    outer: for (let i = 0; i < current.length; i += 1) {
      const host = current[i];
      const u = unitOf(host);
      const [hostLo, hostHi] = interval(host, host);
      // Le voisin colinéaire le plus proche de chaque extrémité, à épaisseur comparable.
      for (const forward of [true, false]) {
        let best: { index: number; gap: number } | null = null;
        for (let j = 0; j < current.length; j += 1) {
          if (j === i) continue;
          const other = current[j];
          if (!collinear(host, other) || Math.min(host.t, other.t) / Math.max(host.t, other.t) < 0.6) continue;
          const [lo, hi] = interval(host, other);
          const gap = forward ? lo - hostHi : hostLo - hi;
          if (gap < -Math.min(lengthOf(other), lengthOf(host)) * 0.5 || gap > maxOpening) continue;
          if (!best || gap < best.gap) best = { index: j, gap };
        }
        if (!best) continue;
        const other = current[best.index];
        const [lo, hi] = interval(host, other);
        const from = add(host.a, scale(u, forward ? hostHi : hi));
        const to = add(host.a, scale(u, forward ? lo : hostLo));
        // TROP ÉTROIT POUR UNE BAIE : c'est le même mur, interrompu par un repère écrit dans son
        // épaisseur (« 30 »), un poteau ou le raccord d'une cloison en T.
        // SAUF SI UN BATTANT Y EST DESSINÉ : la largeur du vide n'est pas celle de la porte. Sur un
        // mur en double trait lu au nu des faces, un jambage raccourci par l'épaisseur de plume, la
        // baie de 60 cm dessinée ne laisse que 45 cm de vide mesuré — la refermer en mur plein
        // faisait disparaître la porte en silence (mesuré : porte de WC d'un plan réel, 0,48 m de
        // vide pour un battant franc). Le SYMBOLE dit la porte : elle est lue à la largeur de son
        // vantail, jamais au metre du vide.
        if (best.gap < minOpening) {
          const narrowThickness = (host.t + other.t) / 2;
          const strict = best.gap <= swingWidth ? swing(from, to, narrowThickness) : null;
          const ambiguous = !strict && best.gap <= swingWidth ? swing(from, to, narrowThickness, false, SWING_AMBIGUOUS_SCORE) : null;
          if (!strict && !ambiguous) {
            const fused = fuse(host, other);
            current[i] = fused;
            current.splice(best.index, 1);
            // Les baies déjà lues sur l'un des deux tronçons restent portées par le mur recousu : sans
            // ce report, la première porte d'un mur percé de plusieurs portes perdait son mur hôte.
            for (const opening of openings) if (opening.host === host || opening.host === other) opening.host = fused;
            changed = true;
            break outer;
          }
          const merged = fuse(host, other);
          current = current.filter((_band, k) => k !== i && k !== best!.index);
          current.push(merged);
          for (const opening of openings) if (opening.host === host || opening.host === other) opening.host = merged;
          const symbol = strict ?? ambiguous!;
          openings.push({ host: merged, centre: scale(add(symbol.hinge, symbol.closed), 0.5), width: Math.hypot(symbol.closed.x - symbol.hinge.x, symbol.closed.y - symbol.hinge.y), evidence: strict ? "swing" : "swing-ambiguous" });
          changed = true;
          break outer;
        }
        // Un mur qui TRAVERSE le vide le ferme : ce n'est pas une baie. Un trumeau ne ferme rien.
        const crossed = current.some((band, k) => k !== i && k !== best!.index && !isStub(band, metresPerPixel) && angleGap(angleOf(host), angleOf(band)) >= 20
          && crossing(add(from, scale(u, band.t / 2 + 2)), add(to, scale(u, -(band.t / 2 + 2))), band));
        if (crossed) continue;
        // Tronçons FINS logés dans le vide : la menuiserie qui le ferme, pas un mur.
        const inner = current.filter((band, k) => k !== i && k !== best!.index && collinear(host, band) && band.t < JOINERY_RATIO * Math.min(host.t, other.t)
          && (() => { const [a, b] = interval(host, band); return a >= Math.min(dot(sub(from, host.a), u), dot(sub(to, host.a), u)) - host.t && b <= Math.max(dot(sub(from, host.a), u), dot(sub(to, host.a), u)) + host.t; })());
        const thickness = (host.t + other.t) / 2;
        // Deux vantaux se lisent avant un seul : sinon la moitié d'une porte double passerait pour une porte.
        const middle = scale(add(from, to), 0.5);
        const leaves = best.gap >= MIN_DOUBLE_LEAF_M / metresPerPixel && best.gap <= swingWidth ? [swing(from, middle, thickness, true), swing(to, middle, thickness, true)] : [];
        const pair = leaves[0] && leaves[1] ? [leaves[0], leaves[1]] as const : null;
        const leaf = !pair && best.gap <= swingWidth ? swing(from, to, thickness) : null;
        const evidence: OpeningEvidenceKind | null = pair ? "double-swing" : leaf ? "swing"
          : inner.length > 0 || glazingEvidence(ink, width, height, from, to, thickness, penMargin) ? "glazing"
            : best.gap <= bare ? "gap" : null;
        if (!evidence) continue;
        const merged = fuse(host, other);
        for (const band of inner) band.joinery = true;
        joinery += inner.length;
        current = current.filter((band, k) => k !== i && k !== best!.index && !band.joinery);
        current.push(merged);
        // Une porte prend la largeur de ses vantaux, pas celle du vide que la masse a laissé.
        const [openFrom, openTo] = pair ? [pair[0].hinge, pair[1].hinge] : leaf ? [leaf.hinge, leaf.closed] : [from, to];
        openings.push({ host: merged, centre: scale(add(openFrom, openTo), 0.5), width: Math.hypot(openTo.x - openFrom.x, openTo.y - openFrom.y), evidence });
        // Les ouvertures déjà lues sur les deux tronçons suivent la bande recousue.
        for (const opening of openings) if (opening.host === host || opening.host === other) opening.host = merged;
        changed = true;
        break outer;
      }
    }
  }
  // Un tronçon colinéaire logé dans l'épaisseur d'un mur plus épais qui le couvre n'est pas un
  // second mur : c'est un morceau du même (isolant seul autour d'un repère, bord de poché).
  const absorbed = new Set<Band>();
  for (const band of current) {
    const [lo, hi] = interval(band, band);
    const host = current.find((candidate) => candidate !== band && !absorbed.has(candidate) && candidate.t >= band.t && collinear(candidate, band)
      && (() => { const [a, b] = interval(candidate, band), [c, d] = interval(candidate, candidate); return a >= c - candidate.t / 2 && b <= d + candidate.t / 2; })());
    if (host && hi - lo <= lengthOf(host) + host.t) absorbed.add(band);
  }
  for (const opening of openings) if (absorbed.has(opening.host)) opening.host = current.find((band) => !absorbed.has(band) && collinear(band, opening.host)) ?? opening.host;
  return { bands: current.filter((band) => !absorbed.has(band)), openings, joinery };
}

/** Chaque extrémité rejoint l'axe du mur qu'elle touche : angle, T ou croix. Et une extrémité qui
 *  s'arrête devant un mur en laissant une baie PROUVÉE (battant, vitrage) la referme en ouverture. */
function connect(bands: Band[], openings: PendingOpening[], ink: Uint8Array, swing: SwingReader, width: number, height: number, metresPerPixel: number): void {
  const reach = JUNCTION_REACH_M / metresPerPixel, minOpening = MIN_OPENING_WIDTH_M / metresPerPixel, maxOpening = MAX_OPENING_WIDTH_M / metresPerPixel;
  for (const band of bands) {
    // Un TRUMEAU ne s'étend pas vers un mur lointain et ne prouve aucune baie : un fragment de
    // lettre, prolongé d'un mètre jusqu'à la cloison voisine, inventait un mur et une porte.
    const stub = isStub(band, metresPerPixel);
    for (const end of ["a", "b"] as const) {
      const point = band[end];
      const outward = end === "b" ? unitOf(band) : scale(unitOf(band), -1);
      let best: { point: Coordinate; distance: number; other: Band } | null = null;
      for (const other of bands) {
        if (other === band || angleGap(angleOf(band), angleOf(other)) < 20) continue;
        const r = outward, s = sub(other.b, other.a);
        const denominator = r.x * s.y - r.y * s.x;
        if (Math.abs(denominator) < 1e-9) continue;
        const w = sub(other.a, point);
        const along = (w.x * s.y - w.y * s.x) / denominator;
        const onOther = (w.x * r.y - w.y * r.x) / denominator;
        const otherLength = lengthOf(other);
        const slack = (band.t / 2 + reach) / Math.max(otherLength, 1);
        if (onOther < -slack || onOther > 1 + slack) continue;
        const limit = other.t / 2 + band.t / 2 + reach;
        if (along < -limit || along > maxOpening + other.t / 2) continue;
        if (!best || Math.abs(along) < Math.abs(best.distance)) best = { point: add(point, scale(r, along)), distance: along, other };
      }
      if (!best) continue;
      const limit = best.other.t / 2 + band.t / 2 + reach;
      if (best.distance <= limit) { band[end] = best.point; continue; }
      if (stub) continue;
      const face = add(best.point, scale(outward, -best.other.t / 2));
      const gap = dot(sub(face, point), outward);
      if (gap < minOpening) { if (best.distance <= JUNCTION_MAX_SNAP_M / metresPerPixel) band[end] = best.point; continue; }
      const leaf = gap <= MAX_SWING_WIDTH_M / metresPerPixel ? swing(point, face, band.t) : null;
      const evidence: OpeningEvidenceKind | null = leaf ? "swing" : glazingEvidence(ink, width, height, point, face, band.t) ? "glazing" : null;
      // Sans baie prouvée, un écart court est un raccord que la masse n'a pas tracé jusqu'au bout :
      // le mur rejoint son voisin DANS SON AXE, plutôt que d'être tordu plus tard vers lui.
      if (!evidence) { if (best.distance <= JUNCTION_MAX_SNAP_M / metresPerPixel) band[end] = best.point; continue; }
      openings.push(leaf
        ? { host: band, centre: scale(add(leaf.hinge, leaf.closed), 0.5), width: Math.hypot(leaf.closed.x - leaf.hinge.x, leaf.closed.y - leaf.hinge.y), evidence }
        : { host: band, centre: scale(add(point, face), 0.5), width: gap, evidence });
      band[end] = best.point;
    }
  }
}

/** `from`/`to` : la baie lue (pour une porte, son vantail) ; `rayEnd` : le mur qui la reçoit. */
interface DoorwayCandidate { band: Band; end: Coordinate; direction: Coordinate; along: boolean; from: Coordinate; to: Coordinate; rayEnd: Coordinate; width: number; evidence: OpeningEvidenceKind; score: number; target: Band | null }
const EVIDENCE_RANK: Record<OpeningEvidenceKind, number> = { swing: 0, "double-swing": 1, glazing: 2, gap: 3, "swing-ambiguous": 4 };

/** LES BAIES QU'AUCUNE PAIRE DE MURS NE BORDE. Beaucoup de portes ne sont pas un vide entre deux
 *  tronçons d'un même mur : une porte de WC se tient entre un talon de 7 cm et la face de la
 *  cloison voisine, une porte de chambre entre l'about d'un placard et un mur perpendiculaire, une
 *  porte de garage entre un trumeau et l'angle du bâtiment. Le recousu ne les voit donc jamais, et
 *  la pièce qu'elles ferment reste ouverte.
 *
 *  Depuis chaque about de mur, un rayon part dans l'axe du mur et à l'équerre ; il franchit la
 *  matière du mur de départ (un about raccordé en T est posé dans le mur qu'il rejoint), puis
 *  mesure le vide jusqu'au prochain mur. Ce vide n'est une baie que si le dessin le prouve :
 *  battant simple ou double, vitrage tendu dans l'axe, ou passage nu court reçu dans la longueur
 *  d'un mur. Le MUR SUPPORT est alors reconstitué à travers la baie — du jambage à l'axe du mur
 *  d'en face, recousu à ses tronçons colinéaires — et la baie y est posée. */
function doorways(bands: Band[], openings: PendingOpening[], swing: SwingReader, ink: Uint8Array, filled: Uint8Array, width: number, height: number, metresPerPixel: number): Band[] {
  const px = (metres: number) => metres / metresPerPixel;
  const minOpening = px(MIN_OPENING_WIDTH_M), maxOpening = px(MAX_OPENING_WIDTH_M), maxSkip = px(MASS_MAX_THICKNESS_M), reach = px(JUNCTION_REACH_M);
  const mask = new Uint8Array(width * height);
  for (const band of bands) {
    const u = unitOf(band), n = normalOf(band), length = lengthOf(band);
    for (let s = 0; s <= length; s += 0.5) for (let o = -band.t / 2; o <= band.t / 2; o += 0.5) {
      const x = Math.round(band.a.x + u.x * s + n.x * o), y = Math.round(band.a.y + u.y * s + n.y * o);
      if (x >= 0 && y >= 0 && x < width && y < height) mask[y * width + x] = 1;
    }
  }
  const within = (p: Coordinate) => Math.round(p.x) >= 0 && Math.round(p.y) >= 0 && Math.round(p.x) < width && Math.round(p.y) < height;
  const wallAt = (p: Coordinate) => within(p) && mask[Math.round(p.y) * width + Math.round(p.x)] === 1;
  /** UN JAMBAGE à moins de 30 cm au-delà de `point` dans `direction` : un BLOC de matière (pleine ou
   *  hachurée), même un talon de 7 × 14 cm qu'aucune bande ne décrit. Un bloc occupe une bonne part
   *  de l'épaisseur du mur en travers, sur au moins trois tranches de suite ; un trait fin qui
   *  croise le passage n'en tient qu'une. Il est cherché de part et d'autre de l'axe : l'about d'une
   *  bande et le talon dessiné ne sont pas toujours alignés au pixel près. */
  const jambBeyond = (point: Coordinate, direction: Coordinate, thickness: number) => {
    const side = { x: -direction.y, y: direction.x }, across = Math.round(thickness + 3), needed = Math.max(4, Math.round(thickness * 0.5));
    let solidSlices = 0;
    for (let s = 0; s <= px(0.3); s += 1) {
      let run = 0, longest = 0;
      for (let o = -across; o <= across; o += 1) {
        const probe = add(add(point, scale(direction, s)), scale(side, o));
        if (within(probe) && filled[Math.round(probe.y) * width + Math.round(probe.x)]) { run += 1; longest = Math.max(longest, run); } else run = 0;
      }
      solidSlices = longest >= needed ? solidSlices + 1 : 0;
      if (solidSlices >= 3) return true;
    }
    return false;
  };
  const bandAt = (p: Coordinate) => {
    let best: Band | null = null, distance = Infinity;
    for (const band of bands) { const measured = pointToBand(p, band).distance; if (measured <= band.t / 2 + 1.5 && measured < distance) { best = band; distance = measured; } }
    return best;
  };

  const candidates: DoorwayCandidate[] = [];
  for (const band of bands) {
    const stub = isStub(band, metresPerPixel);
    const u = unitOf(band), n = normalOf(band);
    for (const end of ["a", "b"] as const) {
      const point = band[end], opposite = end === "a" ? band.b : band.a;
      // Un bout de trait isolé ne porte aucune baie : son autre extrémité doit tenir à un mur.
      const anchored = bands.some((other) => other !== band && pointToBand(opposite, other).distance <= other.t / 2 + band.t / 2 + reach);
      if (stub && !anchored) continue;
      const outward = end === "b" ? u : scale(u, -1);
      for (const [direction, along] of [[outward, true], [n, false], [scale(n, -1), false]] as const) {
        // À l'équerre, la baie s'appuie sur l'about d'un VRAI mur : un trumeau isolé peut n'être
        // qu'un fragment de lettre grasse, qui verrait l'arc d'une porte voisine en miroir.
        if (!along && stub) continue;
        let s = 0;
        while (s <= maxSkip && wallAt(add(point, scale(direction, s)))) s += 1;
        if (s > maxSkip) continue;
        const s0 = s;
        // L'ENCRE DU SYMBOLE AU MILIEU DU PASSAGE : le talon d'une charnière, le départ d'un arc
        // dessiné dans la baie — un petit bloc de matière qu'une bande de mur décrit, mais qui ne
        // reçoit aucune baie. Ce n'est pas lui, le mur d'en face : le rayon le FRANCHIT, et la
        // preuve du battant se cherche sur TOUT le passage, de jambage à jambage (mesuré : une
        // porte de chambre perdue derrière un bloc de 21 × 14 cm lu comme trumeau, vide mesuré
        // 0,41 m au lieu de 0,68 m). S'il n'y a rien au-delà, le fragment referme le vide comme
        // avant : rien n'est inventé.
        let firstFragment = -1, skipped = 0;
        let hit = false;
        while (s - s0 <= maxOpening && within(add(point, scale(direction, s)))) {
          const probe = add(point, scale(direction, s));
          if (!wallAt(probe)) { s += 1; continue; }
          const fragment = bandAt(probe);
          if (fragment && isStub(fragment, metresPerPixel) && skipped < 3) {
            if (firstFragment < 0) firstFragment = s;
            skipped += 1;
            while (s - s0 <= maxOpening && within(add(point, scale(direction, s))) && bandAt(add(point, scale(direction, s))) === fragment) s += 1;
            continue;
          }
          hit = true;
          break;
        }
        if (!hit && firstFragment < 0) continue;
        const closure = hit ? s : firstFragment;
        // Essais de fermeture du vide : le mur plein au-delà des fragments d'abord, puis — sans
        // preuve — le premier fragment, qui est la lecture d'avant. Sur un passage FRANCHI, seul un
        // SYMBOLE (battant, vitrage) prouve la baie : un passage nu ne se prolonge pas par-dessus
        // l'encre du symbole qu'il a traversée.
        for (const [end, crossed] of (hit && firstFragment >= 0 ? [[closure, true], [firstFragment, false]] : [[closure, false]]) as Array<[number, boolean]>) {
          const span = end - s0;
          if (span < minOpening) continue;
          // Un vide qui LONGE un mur n'est pas une baie : ses deux flancs sont dégagés.
          const side = { x: -direction.y, y: direction.x }, offset = Math.max(2, band.t / 2);
          let blocked = 0, samples = 0;
          for (let k = s0 + 2; k < end - 2; k += 2) for (const sign of [1, -1]) { samples += 1; if (wallAt(add(add(point, scale(direction, k)), scale(side, sign * offset)))) blocked += 1; }
          if (samples > 0 && blocked / samples > 0.2) continue;
          const from = add(point, scale(direction, s0)), to = add(point, scale(direction, end)), middle = scale(add(from, to), 0.5);
          const target = bandAt(add(to, scale(direction, 1)));
          let evidence: OpeningEvidenceKind | null = null;
          let opening = { from, to }, score = 0;
          // Sur un vide plus long qu'une porte double, le battant est cherché contre le jambage de départ.
          const single = swing(from, span <= px(MAX_SWING_WIDTH_M) ? to : add(from, scale(direction, px(SWING_WINDOW_M))), band.t);
          // Relu au seuil assoupli si la forme stricte n'a rien donné : un symbole réel mais imparfait
          // (arc pâle, vantail interrompu) reste une baie à confirmer. Capturé ici, hors des
          // rétrécissements de `framed` plus bas.
          const relaxed = single ?? swing(from, span <= px(MAX_SWING_WIDTH_M) ? to : add(from, scale(direction, px(SWING_WINDOW_M))), band.t, false, SWING_AMBIGUOUS_SCORE);
          const leaves = span >= px(MIN_DOUBLE_LEAF_M) && span <= px(MAX_SWING_WIDTH_M) ? [swing(from, middle, band.t, true), swing(to, middle, band.t, true)] : [];
          // UN QUART DE CERCLE EST SYMÉTRIQUE : le vantail ouvert et la baie fermée s'échangent. La
          // baie est celle qui se tient ENTRE DEUX JAMBAGES — de la matière de mur derrière la
          // charnière et au-delà du vantail fermé ; le vantail ouvert, lui, finit dans la pièce.
          const framed = (symbol: SwingSymbol | null): symbol is SwingSymbol => {
            if (!symbol) return false;
            const length = Math.hypot(symbol.closed.x - symbol.hinge.x, symbol.closed.y - symbol.hinge.y) || 1;
            const toward = { x: (symbol.closed.x - symbol.hinge.x) / length, y: (symbol.closed.y - symbol.hinge.y) / length };
            return jambBeyond(symbol.closed, toward, band.t) && jambBeyond(symbol.hinge, scale(toward, -1), band.t);
          };
          const doubleFramed = (left: SwingSymbol | null, right: SwingSymbol | null) => !!left && !!right
            && jambBeyond(left.hinge, scale(direction, -1), band.t) && jambBeyond(right.hinge, direction, band.t);
          if (leaves[0] && leaves[1] && doubleFramed(leaves[0], leaves[1]) && (!framed(single) || (leaves[0].score + leaves[1].score) / 2 >= single.score)) {
            evidence = "double-swing"; opening = { from: leaves[0].hinge, to: leaves[1].hinge }; score = (leaves[0].score + leaves[1].score) / 2;
          } else if (framed(single)) {
            evidence = "swing"; opening = { from: single.hinge, to: single.closed }; score = single.score;
          } else if (along && glazingEvidence(ink, width, height, from, to, band.t)) evidence = "glazing";
          else if (relaxed) {
            // LE SYMBOLE EST RÉEL, LE RATTACHEMENT NE L'EST PAS : un battant franc dont les jambages
            // ne se prouvent pas (un seul côté exploitable, angle mal raccordé) reste une baie À
            // CONFIRMER — jamais un silence.
            evidence = "swing-ambiguous"; opening = { from: relaxed.hinge, to: relaxed.closed }; score = relaxed.score;
          } else if (!crossed && along && s0 <= 2 && !stub && anchored && span <= px(MAX_BARE_PASSAGE_M) && lengthOf(band) >= Math.max(px(BARE_PASSAGE_WALL_M), 2 * span)
            && target && !isStub(target, metresPerPixel) && angleGap(angleOf(target), angleOf(band)) >= 20) {
            // Un passage nu prolonge une VRAIE cloison, deux fois plus longue que lui : l'about d'un
            // placard ou d'un meuble face à un couloir n'en ouvre aucun. Et il est reçu dans la
            // LONGUEUR du mur d'en face : un comptoir arrêté contre l'extrémité d'une cloison non plus.
            const at = pointToBand(to, target).along, margin = Math.max(target.t, px(0.15));
            if (at >= margin && at <= lengthOf(target) - margin) evidence = "gap";
          }
          if (evidence) { candidates.push({ band, end: point, direction, along, from: opening.from, to: opening.to, rayEnd: to, width: Math.hypot(opening.to.x - opening.from.x, opening.to.y - opening.from.y), evidence, score, target }); break; }
        }
      }
    }
  }

  candidates.sort((first, second) => EVIDENCE_RANK[first.evidence] - EVIDENCE_RANK[second.evidence] || second.score - first.score || first.width - second.width);
  let current = bands.slice();
  const replaced = new Map<Band, Band>();
  const resolve = (band: Band) => { let resolved = band; while (replaced.has(resolved)) resolved = replaced.get(resolved)!; return resolved; };
  /** DEUX LECTURES DU MÊME SYMBOLE : parallèles, qui se recouvrent le long de leur axe, à moins de
   *  `across` l'une de l'autre. Un battant se voit depuis ses deux jambages, et un rayon parallèle
   *  voisin croise encore son arc : il n'est retenu qu'une fois, là où il est le plus net. */
  const sameSymbol = (centre: Coordinate, direction: Coordinate, span: number, other: Coordinate, otherDirection: Coordinate, otherSpan: number, across: number) => {
    if (Math.abs(dot(direction, otherDirection)) < Math.cos((20 * Math.PI) / 180)) return false;
    const offset = sub(other, centre);
    return Math.abs(dot(offset, direction)) < (span + otherSpan) / 2 && Math.abs(offset.x * -direction.y + offset.y * direction.x) < across;
  };
  const accepted: Array<{ centre: Coordinate; direction: Coordinate; width: number }> = [];
  for (const candidate of candidates) {
    const centre = scale(add(candidate.from, candidate.to), 0.5);
    if (accepted.some((other) => sameSymbol(centre, candidate.direction, candidate.width, other.centre, other.direction, other.width, Math.max(candidate.width, other.width) * 0.75))) continue;
    if (accepted.some((other) => Math.hypot(other.centre.x - centre.x, other.centre.y - centre.y) < Math.max(0.45, Math.min(candidate.width, other.width) * 0.5))) continue;
    accepted.push({ centre, direction: candidate.direction, width: candidate.width });
    // Une baie déjà lue sur ce mur par le recousu, sans son symbole, est PRÉCISÉE par lui. Deux
    // lectures perpendiculaires du même arc (recousu dans l'axe, rayon à l'équerre) ne font
    // QU'UNE seule baie : le rapprochement se fait aussi à la position, pas seulement à l'axe.
    const known = openings.find((opening) => sameSymbol(centre, candidate.direction, candidate.width, opening.centre, unitOf(opening.host), opening.width, Math.max(opening.host.t, px(0.15)))
      || Math.hypot(opening.centre.x - centre.x, opening.centre.y - centre.y) < Math.max(0.45, Math.min(candidate.width, opening.width) * 0.5));
    if (known) {
      if (EVIDENCE_RANK[candidate.evidence] < EVIDENCE_RANK[known.evidence]) Object.assign(known, { evidence: candidate.evidence, centre, width: candidate.width });
      continue;
    }
    const host = resolve(candidate.band);
    // Le mur support court du jambage au mur qui reçoit la baie ; une porte lue contre son jambage,
    // loin de tout mur en face, ne prolonge le mur que jusqu'au bout de son vantail. Le vantail peut
    // être lu dans l'un ou l'autre sens (charnière côté départ ou côté arrivée) : c'est son bout le
    // plus LOIN sur le rayon qui compte, sinon le mur s'arrêterait au milieu de sa propre porte.
    const reach = (point: Coordinate) => dot(sub(point, candidate.end), candidate.direction);
    const far = reach(candidate.from) >= reach(candidate.to) ? candidate.from : candidate.to;
    const received = Math.hypot(candidate.rayEnd.x - far.x, candidate.rayEnd.y - far.y) <= Math.max(host.t, px(0.25));
    let end = received ? candidate.rayEnd : add(far, scale(candidate.direction, host.t / 2));
    if (received && candidate.target) {
      const target = resolve(candidate.target), r = candidate.direction, s = sub(target.b, target.a);
      const denominator = r.x * s.y - r.y * s.x;
      if (Math.abs(denominator) > 1e-9) {
        const w = sub(target.a, candidate.rayEnd), along = (w.x * s.y - w.y * s.x) / denominator;
        if (along >= 0 && along <= target.t) end = add(candidate.rayEnd, scale(r, along));
      }
    }
    let support: Band = { a: candidate.end, b: end, t: host.t };
    if (candidate.evidence === "swing-ambiguous") {
      // UNE BAIE À CONFIRMER EXIGE AU MOINS UN JAMBAGE : de la matière de mur derrière une
      // extrémité du battant (le cas « un seul côté exploitable »). Sans aucun, ce n'est pas un
      // rattachement ambigu mais une courbe de meuble ou de sanitaire — écartée.
      const width = Math.hypot(candidate.to.x - candidate.from.x, candidate.to.y - candidate.from.y) || 1;
      const toward = { x: (candidate.to.x - candidate.from.x) / width, y: (candidate.to.y - candidate.from.y) / width };
      if (!jambBeyond(candidate.from, scale(toward, -1), host.t) && !jambBeyond(candidate.to, toward, host.t)) continue;
      // À L'ÉQUERRE, elle ne pose AUCUN mur : un support perpendiculaire neuf, bâti sur un
      // rattachement non prouvé, restructurait les pièces voisines (mesuré : la salle de bains
      // disparaissait). Dans l'AXE du mur, le support n'étend que la ligne déjà dessinée — la
      // cloison que la porte interrompt continue d'exister, comme pour une baie prouvée.
      if (!candidate.along) {
        openings.push({ host, centre, width: candidate.width, evidence: candidate.evidence });
        continue;
      }
    }
    const merged = new Set<Band>();
    if (candidate.along) { support = fuse(host, support); merged.add(host); }
    for (let changed = true; changed;) {
      changed = false;
      for (const band of current) {
        if (merged.has(band) || !collinear(support, band) || Math.min(band.t, support.t) / Math.max(band.t, support.t) < 0.6) continue;
        const [lo, hi] = interval(support, band), [first, last] = interval(support, support);
        if (lo > last + support.t || hi < first - support.t) continue;
        support = fuse(support, band); merged.add(band); changed = true;
      }
    }
    current = current.filter((band) => !merged.has(band));
    current.push(support);
    for (const band of merged) replaced.set(band, support);
    for (const opening of openings) if (merged.has(opening.host)) opening.host = support;
    openings.push({ host: support, centre, width: candidate.width, evidence: candidate.evidence });
  }
  return current;
}

/** Distance minimale entre deux segments. */
function segmentDistance(first: Band, second: Band): number {
  const toSegment = (p: Coordinate, band: Band) => {
    const d = sub(band.b, band.a), lengthSq = dot(d, d);
    const t = lengthSq === 0 ? 0 : Math.max(0, Math.min(1, dot(sub(p, band.a), d) / lengthSq));
    const q = add(band.a, scale(d, t));
    return Math.hypot(p.x - q.x, p.y - q.y);
  };
  const p = sub(first.b, first.a), q = sub(second.b, second.a);
  const denominator = p.x * q.y - p.y * q.x;
  if (Math.abs(denominator) > 1e-9) {
    const w = sub(second.a, first.a);
    const t = (w.x * q.y - w.y * q.x) / denominator, v = (w.x * p.y - w.y * p.x) / denominator;
    if (t >= 0 && t <= 1 && v >= 0 && v <= 1) return 0;
  }
  return Math.min(toSegment(first.a, second), toSegment(first.b, second), toSegment(second.a, first), toSegment(second.b, first));
}

/** Le bâtiment : l'ensemble de murs raccordés le plus long, et ce qui lui est comparable et voisin. */
function mainBuilding(bands: Band[], metresPerPixel: number): Band[] {
  const parent = bands.map((_, index) => index);
  const find = (index: number): number => (parent[index] === index ? index : (parent[index] = find(parent[index])));
  // Deux MURS voisins à moins d'un mètre appartiennent au même bâtiment : un mur arrêté au tableau
  // d'une porte se trouve à une baie de son angle. Un TRUMEAU, lui, doit toucher : c'est la
  // forme que prennent aussi les lettres et les fragments de mobilier.
  const reach = CLUSTER_REACH_M / metresPerPixel, wallReach = BUILDING_REACH_M / metresPerPixel;
  const stub = bands.map((band) => isStub(band, metresPerPixel));
  for (let i = 0; i < bands.length; i += 1) for (let j = i + 1; j < bands.length; j += 1) {
    const allowed = Math.max(bands[i].t, bands[j].t) / 2 + (stub[i] || stub[j] ? reach : wallReach);
    if (segmentDistance(bands[i], bands[j]) <= allowed) parent[find(i)] = find(j);
  }
  const groups = new Map<number, Band[]>();
  bands.forEach((band, index) => groups.set(find(index), [...(groups.get(find(index)) ?? []), band]));
  const measured = [...groups.values()].map((members) => ({ members, length: members.reduce((total, band) => total + lengthOf(band), 0) }))
    .sort((first, second) => second.length - first.length);
  if (measured.length === 0) return [];
  const main = measured[0];
  const box = (members: Band[]) => {
    const xs = members.flatMap((band) => [band.a.x, band.b.x]), ys = members.flatMap((band) => [band.a.y, band.b.y]);
    return { minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys) };
  };
  const mainBox = box(main.members);
  const margin = 2 / metresPerPixel, beside = MAX_OPENING_WIDTH_M / 2 / metresPerPixel + 0.25 / metresPerPixel, wallLength = 1 / metresPerPixel;
  return measured.filter((group, index) => {
    if (index === 0) return true;
    const other = box(group.members);
    // UN MUR SÉPARÉ DU RESTE PAR UNE BAIE D'ANGLE reste un mur du bâtiment : un pignon entre deux
    // fenêtres posées contre ses angles ne touche aucun voisin. Il se tient à moins d'une baie du
    // corps principal et en couvre la profondeur sur au moins la moitié de sa propre étendue. Ce
    // qui ne le fait pas — logo, flèche du nord, lettre de coupe — n'est retenu que s'il pèse autant
    // qu'un corps de bâtiment.
    const near = other.minX >= mainBox.minX - beside && other.maxX <= mainBox.maxX + beside && other.minY >= mainBox.minY - beside && other.maxY <= mainBox.maxY + beside;
    const overlapX = Math.min(other.maxX, mainBox.maxX) - Math.max(other.minX, mainBox.minX), overlapY = Math.min(other.maxY, mainBox.maxY) - Math.max(other.minY, mainBox.minY);
    const alongside = overlapX >= (other.maxX - other.minX) * 0.5 || overlapY >= (other.maxY - other.minY) * 0.5;
    if (near && alongside && group.members.some((band) => !isStub(band, metresPerPixel) && lengthOf(band) >= wallLength)) return true;
    if (group.length < main.length * 0.15) return false;
    return other.minX <= mainBox.maxX + margin && other.maxX >= mainBox.minX - margin && other.minY <= mainBox.maxY + margin && other.maxY >= mainBox.minY - margin;
  }).flatMap((group) => group.members);
}

/** LES BANDES DE MUR TELLES QUE L'IMAGE LES DESSINE, avant tout recousu : c'est la vue de contrôle
 *  « traits/murs détectés », en mètres. */
export function detectWallBands(pixels: ArrayLike<number>, width: number, height: number, metresPerPixel: number, channels = 4, textBoxes: TextBox[] = []): MassWall[] {
  const { raw } = massOf(pixels, width, height, metresPerPixel, channels, textBoxes);
  const metres = (point: Coordinate) => ({ x: point.x * metresPerPixel, y: point.y * metresPerPixel });
  return raw.map((band) => ({ start: metres(band.a), end: metres(band.b), thickness: band.t * metresPerPixel }));
}

/** Les masques intermédiaires (encre, hachures remplies, masse retenue) : pour les vues de contrôle. */
export function massOf(pixels: ArrayLike<number>, width: number, height: number, metresPerPixel: number, channels = 4, textBoxes: TextBox[] = []) {
  const ink = inkMask(pixels, width, height, channels);
  // LA CONVENTION DU DESSIN D'ABORD : un plan qui remplit ou hache ses murs n'a pas d'âmes vides à
  // remplir — les rectangles creux y sont des appuis de fenêtre, des meubles. Seul un plan qui ne
  // porte presque aucun mur plein est relu comme dessiné en double trait.
  const solidFilled = fillWrittenLabels(fillEnclosedNarrowCells(ink, width, height, metresPerPixel), width, height, textBoxes, metresPerPixel);
  const solid = massFrom(ink, solidFilled, width, height, metresPerPixel);
  const solidLength = solid.raw.filter((band) => !isStub(band, metresPerPixel)).reduce((total, band) => total + lengthOf(band), 0) * metresPerPixel;
  if (solidLength >= OUTLINED_CONVENTION_M) return { ink, filled: solidFilled, ...solid };
  const outlinedFilled = fillWrittenLabels(fillEnclosedNarrowCells(ink, width, height, metresPerPixel, { outlined: true }), width, height, textBoxes, metresPerPixel);
  return { ink, filled: outlinedFilled, ...massFrom(ink, outlinedFilled, width, height, metresPerPixel) };
}

export interface TextBox { x0: number; y0: number; x1: number; y1: number }

/** UN REPÈRE ÉCRIT DANS L'ÉPAISSEUR D'UN MUR (« 30 », « 32 ») découpe une case blanche dans le poché,
 *  et le mur semble interrompu là où il ne l'est pas. Une boîte de texte dont les DEUX grands côtés
 *  longent de la matière de mur est rendue au mur ; un mot posé dans une pièce, bordé de vide, ne
 *  l'est jamais. Le texte vient de l'OCR : c'est une lecture, pas une supposition. */
function fillWrittenLabels(filled: Uint8Array, width: number, height: number, boxes: TextBox[], metresPerPixel: number): Uint8Array {
  if (boxes.length === 0) return filled;
  const result = Uint8Array.from(filled);
  const margin = Math.max(2, Math.round(0.05 / metresPerPixel));
  for (const box of boxes) {
    if ((box.y1 - box.y0) * metresPerPixel > 0.4 || (box.x1 - box.x0) * metresPerPixel > 0.8) continue;
    const x0 = Math.max(0, Math.floor(box.x0) - margin), x1 = Math.min(width - 1, Math.ceil(box.x1) + margin);
    const y0 = Math.max(0, Math.floor(box.y0) - margin), y1 = Math.min(height - 1, Math.ceil(box.y1) + margin);
    const share = (points: Array<[number, number]>) => points.length === 0 ? 0 : points.filter(([x, y]) => filled[y * width + x]).length / points.length;
    const row = (y: number) => Array.from({ length: x1 - x0 + 1 }, (_, k) => [x0 + k, y] as [number, number]);
    const column = (x: number) => Array.from({ length: y1 - y0 + 1 }, (_, k) => [x, y0 + k] as [number, number]);
    const alongHorizontalWall = share(row(y0)) >= 0.7 && share(row(y1)) >= 0.7;
    const alongVerticalWall = share(column(x0)) >= 0.7 && share(column(x1)) >= 0.7;
    if (!alongHorizontalWall && !alongVerticalWall) continue;
    for (let y = y0; y <= y1; y += 1) result.fill(1, y * width + x0, y * width + x1 + 1);
  }
  return result;
}

/** Part de la longueur d'une bande où sa matière est pleine. Une bande FINE (moins de 12 cm) doit
 *  être encrée presque entièrement à chaque pas : une cloison fine est pleine, deux traits de
 *  meuble à 5 cm l'un de l'autre ne le sont qu'à moitié. */
function solidity(band: Band, filled: Uint8Array, width: number, height: number, metresPerPixel: number): number {
  const length = lengthOf(band), u = unitOf(band), n = normalOf(band), half = Math.max(1, band.t / 2 - 1);
  const required = band.t * metresPerPixel < 0.12 ? 0.85 : 0.55;
  let solidSteps = 0, steps = 0;
  for (let s = 0; s <= length; s += 2) {
    let hits = 0, total = 0;
    for (let o = -half; o <= half; o += 1) {
      const point = add(add(band.a, scale(u, s)), scale(n, o));
      const x = Math.round(point.x), y = Math.round(point.y);
      if (x < 0 || y < 0 || x >= width || y >= height) continue;
      total += 1;
      if (filled[y * width + x]) hits += 1;
    }
    steps += 1;
    if (total > 0 && hits / total >= required) solidSteps += 1;
  }
  return steps === 0 ? 0 : solidSteps / steps;
}

function massFrom(ink: Uint8Array, filled: Uint8Array, width: number, height: number, metresPerPixel: number) {
  const radius = Math.max(1, Math.round(CLOSING_M / metresPerPixel / 2));
  const closed = boxMorphology(boxMorphology(filled, width, height, radius, true), width, height, radius, false);
  const minThick = MASS_MIN_THICKNESS_M / metresPerPixel, maxThick = MASS_MAX_THICKNESS_M / metresPerPixel, stubLength = STUB_MIN_LENGTH_M / metresPerPixel;
  const bestAlong = new Uint16Array(width * height), bestThick = new Uint16Array(width * height), bestDirection = new Uint8Array(width * height);
  const bestScore = new Float32Array(width * height);
  for (let index = 0; index < 4; index += 1) {
    const direction = DIRECTIONS[index], across = DIRECTIONS[perpendicular(index)];
    const acrossStep = Math.hypot(across.dx, across.dy), alongStep = Math.hypot(direction.dx, direction.dy);
    const thick = runLengths(closed, width, height, across.dx, across.dy);
    const candidate = new Uint8Array(width * height);
    for (let i = 0; i < width * height; i += 1) {
      const t = thick[i] * acrossStep;
      candidate[i] = closed[i] && t >= minThick && t <= maxThick ? 1 : 0;
    }
    const along = runLengths(candidate, width, height, direction.dx, direction.dy);
    for (let i = 0; i < width * height; i += 1) {
      if (!candidate[i]) continue;
      const length = along[i] * alongStep, t = thick[i] * acrossStep;
      if (length < stubLength || length < STUB_ELONGATION * t || length <= bestScore[i]) continue;
      bestScore[i] = length; bestAlong[i] = along[i]; bestThick[i] = thick[i]; bestDirection[i] = index;
    }
  }
  // Deux traits fins rapprochés que la fermeture a soudés (meuble, rebord, cote contre un mur) ne
  // sont pleins nulle part : la bande n'est pas un mur.
  // Un mur OBLIQUE est plein sur sa longueur : une diagonale née d'un angle de mur et d'un trait de
  // cote qui le croise ne l'est qu'à moitié.
  // L'angle plein d'un mur en L n'est pas un mur oblique : il s'étire en diagonale sur à peine deux
  // épaisseurs. Un vrai mur biais est bien plus long qu'épais.
  const raw = massBands(bestDirection, bestAlong, bestThick, width, height, metresPerPixel).filter((band) => {
    const orthogonal = angleGap(angleOf(band), 0) <= 1 || angleGap(angleOf(band), 90) <= 1;
    if (!orthogonal && lengthOf(band) < OBLIQUE_ELONGATION * band.t) return false;
    return solidity(band, filled, width, height, metresPerPixel) >= (orthogonal ? SOLID_SHARE : 0.8);
  });
  void ink;
  return { raw, bestAlong };
}

/** UNE BAIE VITRÉE DANS UN MUR CONTINU. Beaucoup de plans prolongent le nu extérieur du mur à
 *  travers la fenêtre : la masse y paraît continue, et la baie disparaîtrait dans le mur. Ce qui la
 *  trahit est la MATIÈRE : un mur est plein ou hachuré (plein une fois ses hachures remplies), une
 *  baie n'est que quelques traits de vitrage. Une portion creuse, encadrée de mur plein des deux
 *  côtés et tendue de vitrage, est une baie ; un mur creux de bout en bout (double trait) n'en est pas. */
function glazedSpans(band: Band, filled: Uint8Array, ink: Uint8Array, width: number, height: number, metresPerPixel: number): Array<{ from: Coordinate; to: Coordinate }> {
  const length = lengthOf(band), u = unitOf(band), n = normalOf(band);
  const half = band.t / 2 - 1;
  if (half < 2) return [];
  const step = 2;
  const hollow: boolean[] = [];
  for (let s = 0; s <= length; s += step) {
    let hits = 0, total = 0;
    for (let o = -half; o <= half; o += 1) {
      const point = add(add(band.a, scale(u, s)), scale(n, o));
      const x = Math.round(point.x), y = Math.round(point.y);
      if (x < 0 || y < 0 || x >= width || y >= height) continue;
      total += 1;
      if (filled[y * width + x]) hits += 1;
    }
    hollow.push(total > 0 && hits / total < 0.55);
  }
  const spans: Array<{ from: Coordinate; to: Coordinate }> = [];
  const minRun = MIN_OPENING_WIDTH_M / metresPerPixel / step, maxRun = MAX_OPENING_WIDTH_M / metresPerPixel / step;
  const solidSide = Math.max(band.t, 0.2 / metresPerPixel) / step;
  for (let k = 0; k < hollow.length;) {
    if (!hollow[k]) { k += 1; continue; }
    let end = k;
    while (end + 1 < hollow.length && hollow[end + 1]) end += 1;
    const run = end - k + 1;
    const before = hollow.slice(Math.max(0, k - solidSide), k), after = hollow.slice(end + 1, end + 1 + solidSide);
    const framed = k >= solidSide && end + solidSide < hollow.length && before.every((value) => !value) && after.every((value) => !value);
    if (run >= minRun && run <= maxRun && framed) {
      const from = add(band.a, scale(u, k * step)), to = add(band.a, scale(u, end * step));
      if (glazingEvidence(ink, width, height, from, to, band.t)) spans.push({ from, to });
    }
    k = end + 1;
  }
  return spans;
}

/** Lecture complète d'un plan image dont l'échelle est connue (mètres par pixel). */
export interface WallMassOptions {
  channels?: number;
  /** Independently proven masonry fill. Keep the original pixels for swing/glazing symbols. */
  masonryPixels?: Uint8ClampedArray;
  /** Boîtes des textes lus (en pixels). Un repère « 83x204 » écrit dans le secteur d'une porte
   *  n'est pas un trait du dessin : il est ignoré par la lecture des symboles, jamais par les murs. */
  textBoxes?: Array<{ x0: number; y0: number; x1: number; y1: number }>;
  /** Boîtes des MOTS lus avec assurance (en pixels) : une bande qui tient dans l'une d'elles est ce
   *  mot écrit, pas un mur (voir writtenBands). */
  wordBoxes?: TextBox[];
  onStage?: (stage: "stitched" | "connected" | "doorways", walls: MassWall[]) => void;
}

/** UNE LIGNE DE TEXTE N'EST PAS UN MUR. Une mention répétée le long d'un espace (« COULOIR VOISINS —
 *  COULOIR VOISINS — … »), une note en petites capitales, deviennent après fermeture des bandes
 *  de l'épaisseur d'une cloison, une par mot, bien alignées : elles étaient recousues en un mur,
 *  avec une « baie » à chaque espace entre deux mots (mesuré sur un rez-de-chaussée : cinq faux
 *  murs, dont un de 9 m en travers d'un couloir).
 *
 *  LA PREUVE EST L'OCR, pas une forme. Trois cas, du plus sûr au plus déduit :
 *   1. une bande qui tient tout entière dans la boîte d'un mot LU (trois lettres au moins, lues
 *      avec assurance) est ce mot ;
 *   2. une bande de la taille d'un mot, posée sur la ligne d'un mot lu et juste à côté de lui, est
 *      le mot voisin que l'OCR n'a pas lu ;
 *   3. de proche en proche, les bandes de la taille d'un mot sur le même axe sont la suite de la
 *      ligne.
 *  Les cas 2 et 3 ne valent que pour une bande FLOTTANTE : un mot ne touche aucun mur, un trumeau
 *  ou un about de cloison en touche un. Un mur qui traverse la boîte d'un mot, plus long ou plus
 *  épais qu'elle, n'est jamais concerné.
 *
 *  ET LE TEXTE QUE L'OCR N'A PAS LU (trop petit, tourné, collé à un trait) ? Il garde une forme
 *  que rien de construit n'a : TROIS bandes au moins de la taille d'un mot, alignées, flottantes,
 *  de même hauteur, et dont l'encre s'interrompt — la matière d'un mur, pleine, hachurée ou
 *  cernée, se suit d'un bout à l'autre le long de son axe ; celle d'un mot casse entre deux
 *  lettres. Une file de trumeaux pleins, elle, n'est pas concernée. */
const WORD_BAND_MAX_ELONGATION = 15;
/** Entre deux mots d'une même ligne : une espace, un tiret, quelques lettres non lues. */
const WORD_LINE_REACH = 10;
/** Hauteur maximale d'un texte courant, à l'échelle du plan (3 mm au 1/100). */
const MAX_TEXT_HEIGHT_M = 0.3;
const MIN_UNREAD_LINE_WORDS = 3;

/** Part de la longueur de la bande que couvre son plus long fil d'encre continu, le long de l'axe. */
function inkContinuity(band: Band, ink: Uint8Array, width: number, height: number): number {
  const length = lengthOf(band);
  if (length < 3) return 1;
  const u = unitOf(band), n = normalOf(band), half = Math.max(0, Math.floor(band.t / 2));
  const inked = (along: number, offset: number) => {
    const x = Math.round(band.a.x + u.x * along + n.x * offset), y = Math.round(band.a.y + u.y * along + n.y * offset);
    return x >= 0 && y >= 0 && x < width && y < height && ink[y * width + x] === 1;
  };
  let longest = 0;
  for (let offset = -half; offset <= half && longest < length * 0.9; offset += 1) {
    let run = 0;
    // Un trait fin dérive d'un pixel sur un plan à peine penché : le fil se suit sur trois rangs.
    for (let along = 0; along <= length; along += 1) {
      run = inked(along, offset) || inked(along, offset - 1) || inked(along, offset + 1) ? run + 1 : 0;
      if (run > longest) longest = run;
    }
  }
  return longest / length;
}

function writtenBands(bands: Band[], words: TextBox[], ink: Uint8Array, width: number, height: number, metresPerPixel: number): Set<Band> {
  const written = new Set<Band>();
  const horizontalOf = (band: Band) => Math.abs(band.b.x - band.a.x) >= Math.abs(band.b.y - band.a.y);
  const wordSized = (band: Band) => lengthOf(band) <= band.t * WORD_BAND_MAX_ELONGATION;
  // Une bande FLOTTE quand aucune bande d'une autre direction ne la touche.
  const floating = (band: Band) => !bands.some((other) => {
    if (other === band || collinear(band, other)) return false;
    const reach = (band.t + other.t) / 2 + 2;
    return [band.a, band.b].some((point) => { const { distance, along } = pointToBand(point, other); return distance <= reach && along >= -reach && along <= lengthOf(other) + reach; })
      || [other.a, other.b].some((point) => { const { distance, along } = pointToBand(point, band); return distance <= reach && along >= -reach && along <= lengthOf(band) + reach; });
  });
  for (const band of bands) {
    const length = lengthOf(band), mid = { x: (band.a.x + band.b.x) / 2, y: (band.a.y + band.b.y) / 2 };
    const horizontal = horizontalOf(band);
    for (const box of words) {
      const boxHorizontal = box.x1 - box.x0 >= box.y1 - box.y0;
      const long = horizontal ? box.x1 - box.x0 : box.y1 - box.y0, short = horizontal ? box.y1 - box.y0 : box.x1 - box.x0;
      // 1. Dans la boîte du mot.
      if (mid.x >= box.x0 - 2 && mid.x <= box.x1 + 2 && mid.y >= box.y0 - 2 && mid.y <= box.y1 + 2 && length <= long + band.t * 2 && band.t <= short + 3) { written.add(band); break; }
      // 2. Sur la ligne du mot, juste à côté.
      if (boxHorizontal !== horizontal || !wordSized(band) || band.t > short + 3 || band.t < short * 0.35) continue;
      const across = horizontal ? mid.y - (box.y0 + box.y1) / 2 : mid.x - (box.x0 + box.x1) / 2;
      if (Math.abs(across) > short / 2 + 1) continue;
      const from = horizontal ? Math.min(band.a.x, band.b.x) : Math.min(band.a.y, band.b.y), to = from + length;
      const boxFrom = horizontal ? box.x0 : box.y0, boxTo = horizontal ? box.x1 : box.y1;
      const gap = from > boxTo ? from - boxTo : to < boxFrom ? boxFrom - to : 0;
      if (gap <= short * 1.5 && floating(band)) { written.add(band); break; }
    }
  }
  // LE TEXTE NON LU : les files d'au moins trois « mots » flottants à l'encre interrompue.
  const maxText = MAX_TEXT_HEIGHT_M / metresPerPixel;
  const wordLike = bands.filter((band) => !written.has(band) && band.t <= maxText && wordSized(band) && inkContinuity(band, ink, width, height) < 0.9 && floating(band));
  const seen = new Set<Band>();
  for (const start of wordLike) {
    if (seen.has(start)) continue;
    const line = [start];
    seen.add(start);
    for (let index = 0; index < line.length; index += 1) for (const other of wordLike) {
      if (seen.has(other) || Math.min(other.t, line[index].t) / Math.max(other.t, line[index].t) < 0.65 || !collinear(line[index], other)) continue;
      const [from, to] = interval(line[index], other), reach = lengthOf(line[index]);
      const gap = from > reach ? from - reach : to < 0 ? -to : 0;
      if (gap <= Math.max(other.t, line[index].t) * WORD_LINE_REACH) { line.push(other); seen.add(other); }
    }
    if (line.length >= MIN_UNREAD_LINE_WORDS) for (const band of line) written.add(band);
  }
  // 3. Le reste de la ligne, de proche en proche.
  for (let grown = written.size > 0; grown;) {
    grown = false;
    for (const band of bands) {
      if (written.has(band) || !wordSized(band)) continue;
      for (const neighbour of written) {
        if (Math.min(band.t, neighbour.t) / Math.max(band.t, neighbour.t) < 0.65 || !collinear(band, neighbour)) continue;
        const [from, to] = interval(neighbour, band), reach = lengthOf(neighbour);
        const gap = from > reach ? from - reach : to < 0 ? -to : 0;
        if (gap <= Math.max(band.t, neighbour.t) * WORD_LINE_REACH && floating(band)) { written.add(band); grown = true; break; }
      }
    }
  }
  return written;
}

export function readWallMass(pixels: ArrayLike<number>, width: number, height: number, metresPerPixel: number, options: WallMassOptions = {}): WallMassReading {
  const separateMasonry = options.masonryPixels?.length === width * height * 4;
  const { raw: everyBand, filled, ink: masonryInk, bestAlong } = massOf(separateMasonry ? options.masonryPixels! : pixels, width, height, metresPerPixel, options.channels ?? 4, options.textBoxes ?? []);
  const written = writtenBands(everyBand, options.wordBoxes ?? [], masonryInk, width, height, metresPerPixel);
  const raw = written.size === 0 ? everyBand : everyBand.filter((band) => !written.has(band));
  const drawn = separateMasonry ? inkMask(pixels, width, height, options.channels ?? 4) : masonryInk;
  if (separateMasonry) {
    // Pale orange door swings belong to the symbol layer, never to the grey masonry fill.
    for (let i = 0; i < drawn.length; i++) {
      const k = i * (options.channels ?? 4);
      if (pixels[k] - pixels[k + 2] > 18 && pixels[k] - pixels[k + 1] > 7) drawn[i] = 1;
    }
  }
  // LES « MOTS » QUI CHEVAUCHENT UN VIDE DE PORTE ne sont pas effacés : l'OCR lit souvent le
  // battant et son arc pour des chiffres (mesuré : l'arc d'une porte de WC lu « 1507 », boîte de
  // 60 × 32 cm posée sur la baie). Effacer l'encre y détruisait le symbole, et la porte disparaissait
  // en silence. Un vide entre deux abouts de murs colinéaires, de la largeur d'une baie, protège
  // son encre : le symbole, s'il y en a un, sera lu ; un vrai mot dans un vrai passage nu ne crée
  // rien sans preuve de battant.
  const doorwayVoids: Array<{ x0: number; y0: number; x1: number; y1: number }> = [];
  {
    const reach = 1.2 / metresPerPixel;
    for (let i = 0; i < raw.length; i += 1) for (let j = i + 1; j < raw.length; j += 1) {
      const first = raw[i], second = raw[j];
      if (!collinear(first, second) || Math.min(first.t, second.t) / Math.max(first.t, second.t) < 0.6) continue;
      const horizontal = Math.abs(first.b.y - first.a.y) <= Math.abs(first.b.x - first.a.x);
      const along = (band: Band) => horizontal
        ? [Math.min(band.a.x, band.b.x), Math.max(band.a.x, band.b.x)] as [number, number]
        : [Math.min(band.a.y, band.b.y), Math.max(band.a.y, band.b.y)] as [number, number];
      const [aLo, aHi] = along(first), [bLo, bHi] = along(second);
      const gap = aHi < bLo ? bLo - aHi : bHi < aLo ? aLo - bHi : -1;
      if (gap > 0.04 / metresPerPixel && gap <= reach) {
        if (horizontal) {
          const y = (first.a.y + first.b.y) / 2, half = Math.max(first.t, second.t) / 2 + 4;
          doorwayVoids.push({ x0: Math.max(aLo, bLo), y0: y - half, x1: Math.min(aHi, bHi), y1: y + half });
        } else {
          const x = (first.a.x + first.b.x) / 2, half = Math.max(first.t, second.t) / 2 + 4;
          doorwayVoids.push({ x0: x - half, y0: Math.max(aLo, bLo), x1: x + half, y1: Math.min(aHi, bHi) });
        }
      }
    }
  }
  const overlapsDoorwayVoid = (box: { x0: number; y0: number; x1: number; y1: number }) => doorwayVoids.some((door) =>
    box.x1 >= door.x0 - 6 && box.x0 <= door.x1 + 6 && box.y1 >= door.y0 - 6 && box.y0 <= door.y1 + 6);
  const ink = Uint8Array.from(drawn);
  for (const box of options.textBoxes ?? []) {
    // Une boîte plus haute que 40 cm n'est pas un mot : c'est l'OCR qui a lu du texte dans le dessin.
    if ((box.y1 - box.y0) * metresPerPixel > 0.4) continue;
    if (overlapsDoorwayVoid(box)) continue;
    for (let y = Math.max(0, Math.floor(box.y0) - 1); y < Math.min(height, Math.ceil(box.y1) + 1); y += 1) {
      for (let x = Math.max(0, Math.floor(box.x0) - 1); x < Math.min(width, Math.ceil(box.x1) + 1); x += 1) ink[y * width + x] = 0;
    }
  }
  const onStage = options.onStage;
  const swing = swingReader(symbolInk(ink, bestAlong, width, height, metresPerPixel), bestAlong, width, height, metresPerPixel);
  // TROP DE TRAITS POUR ÊTRE DES MURS. Mesuré : un plan d'appartement ou de villa donne 30 à 270
  // bandes ; la capture d'écran d'un plan d'exécution entièrement coté en donne 1 200 à 3 500 — ses
  // lignes de cote et ses chiffres. Les raccorder coûtait six minutes pour aboutir à 852 « murs » :
  // la lecture s'arrête ici, et dit pourquoi.
  if (raw.length > MAX_WALL_BANDS) throw new CrowdedDrawingError(raw.length);
  const stitched = stitch(raw, ink, swing, width, height, metresPerPixel, separateMasonry ? 10 : MAX_OPENING_WIDTH_M, separateMasonry ? 4 : 1);
  const report = (stage: "stitched" | "connected" | "doorways", bands: Band[]) => onStage?.(stage, bands.map((band) => ({ start: { x: band.a.x * metresPerPixel, y: band.a.y * metresPerPixel }, end: { x: band.b.x * metresPerPixel, y: band.b.y * metresPerPixel }, thickness: band.t * metresPerPixel })));
  report("stitched", stitched.bands);
  // Les raccords AVANT le tri du bâtiment : une bande de masse s'arrête au nu du mur qu'elle
  // rencontre (le pixel d'angle appartient aux deux directions, donc à aucune), et deux murs d'un
  // même angle paraîtraient disjoints.
  const allOpenings = stitched.openings.slice();
  connect(stitched.bands, allOpenings, ink, swing, width, height, metresPerPixel);
  report("connected", stitched.bands);
  const supported = doorways(stitched.bands, allOpenings, swing, ink, filled, width, height, metresPerPixel);
  report("doorways", supported);
  // Le bâtiment se trouve AVEC ses trumeaux (ils relient ses murs) ; un trumeau qui n'a ensuite
  // porté aucune baie ni rejoint un mur colinéaire reste un fragment : écarté. Une baie À
  // CONFIRMER ne vaut pas ce sauvetage : sinon le trait d'une lettre du cartouche, lu comme
  // battant ambigu, sauvait son propre fragment — et l'emprise du bâtiment courait jusqu'au
  // cartouche (mesuré : « Echelle 1/100 » devenu quatre murs, échelle refusée).
  const hosts = new Set(allOpenings.filter((opening) => opening.evidence !== "swing-ambiguous").map((opening) => opening.host));
  const kept = (separateMasonry ? supported : mainBuilding(supported, metresPerPixel)).filter((band) => hosts.has(band) || !isStub(band, metresPerPixel));
  const keptSet = new Set(kept);
  const openings = allOpenings.filter((opening) => keptSet.has(opening.host));
  // Les baies vitrées que la masse continue avait avalées, sur les murs retenus, sans doublon.
  for (const band of kept) {
    for (const span of glazedSpans(band, filled, ink, width, height, metresPerPixel)) {
      const centre = scale(add(span.from, span.to), 0.5), spanWidth = Math.hypot(span.to.x - span.from.x, span.to.y - span.from.y);
      if (openings.some((opening) => Math.hypot(opening.centre.x - centre.x, opening.centre.y - centre.y) < (opening.width + spanWidth) / 2)) continue;
      openings.push({ host: band, centre, width: spanWidth, evidence: "glazing" });
    }
  }
  const metres = (point: Coordinate) => ({ x: Math.round(point.x * metresPerPixel * 1000) / 1000, y: Math.round(point.y * metresPerPixel * 1000) / 1000 });
  const walls = kept.map((band) => ({ start: metres(band.a), end: metres(band.b), thickness: Math.round(band.t * metresPerPixel * 1000) / 1000 }));
  const massOpenings: MassOpening[] = openings.map((opening) => ({ hostIndex: kept.indexOf(opening.host), position: metres(opening.centre), width: Math.round(opening.width * metresPerPixel * 1000) / 1000, evidence: opening.evidence }));

  // LA GRILLE DE PREUVES : la masse de murs dessinée, dans l'emprise du bâtiment retenu (marge d'un mètre).
  const xs = kept.flatMap((band) => [band.a.x, band.b.x]), ys = kept.flatMap((band) => [band.a.y, band.b.y]);
  const cellPx = EVIDENCE_CELL_M / metresPerPixel;
  const cols = Math.ceil(width / cellPx), rows = Math.ceil(height / cellPx);
  const wall = new Uint8Array(cols * rows);
  if (kept.length > 0) {
    // Les BANDES BRUTES, telles que mesurées avant tout recousu, et seulement celles qui ont la
    // forme d'un mur : un pixel isolé de chiffre, de trame ou de mobilier n'est pas une preuve de mur,
    // et mille d'entre eux refermés ensemble inventeraient une emprise (mesuré : une terrasse entière).
    const margin = 1 / metresPerPixel;
    const minX = Math.min(...xs) - margin, maxX = Math.max(...xs) + margin, minY = Math.min(...ys) - margin, maxY = Math.max(...ys) + margin;
    // Un TRUMEAU compte comme preuve dès qu'il touche un mur dessiné : un mur percé de fenêtres et de
    // repères se lit en morceaux de 40 à 60 cm, tous des trumeaux, et les écarter effaçait de la
    // preuve des façades entières. Un fragment de lettre, isolé dans sa pièce, ne touche aucun mur.
    const walls = raw.filter((band) => !isStub(band, metresPerPixel));
    const reach = CLUSTER_REACH_M / metresPerPixel;
    // … ou dès qu'il fait PARTIE d'un mur retenu. Un sol carrelé tire un trait contre le mur tous
    // les 40 cm : la mesure d'épaisseur s'y interrompt, et le mur entier se lit en morceaux courts
    // qui ne touchent que d'autres morceaux. Le recousu en refait bien UN mur, mais la preuve, elle,
    // n'en gardait rien : la cuisine d'un plan lu à l'identique sortait de l'emprise « du dessin »,
    // et la lecture était jugée infidèle. Un morceau posé dans l'axe et l'épaisseur d'un mur retenu
    // est la matière de ce mur.
    const partOfKept = (band: Band) => kept.some((wall) => {
      if (!collinear(band, wall)) return false;
      const middle = pointToBand(scale(add(band.a, band.b), 0.5), wall);
      return middle.distance <= wall.t / 2 + 1 && middle.along >= -1 && middle.along <= lengthOf(wall) + 1;
    });
    for (const band of raw) {
      if (isStub(band, metresPerPixel) && !walls.some((other) => segmentDistance(band, other) <= Math.max(band.t, other.t) / 2 + reach) && !partOfKept(band)) continue;
      if (![band.a, band.b].every((point) => point.x >= minX && point.x <= maxX && point.y >= minY && point.y <= maxY)) continue;
      const u = unitOf(band), n = normalOf(band), length = lengthOf(band);
      for (let s = 0; s <= length; s += cellPx / 2) for (let o = -band.t / 2; o <= band.t / 2; o += cellPx / 2) {
        const point = add(add(band.a, scale(u, s)), scale(n, o));
        const cx = Math.floor(point.x / cellPx), cy = Math.floor(point.y / cellPx);
        if (cx >= 0 && cy >= 0 && cx < cols && cy < rows) wall[cy * cols + cx] = 1;
      }
    }
  }
  const furnitureShapes = enclosedShapes(darkInkMask(pixels, width, height, options.channels ?? 4), width, height, ROUND_TABLE_MIN_M / metresPerPixel, ROUND_TABLE_MAX_M / metresPerPixel, { min: SEAT_CELL_MIN_M / metresPerPixel, max: SEAT_CELL_MAX_M / metresPerPixel });
  return {
    metresPerPixel,
    walls,
    openings: massOpenings,
    evidence: {
      cellM: EVIDENCE_CELL_M, cols, rows, wall,
      openings: openings.map((opening) => {
        const u = unitOf(opening.host);
        return { position: metres(opening.centre), width: Math.round(opening.width * metresPerPixel * 1000) / 1000, evidence: opening.evidence, direction: { x: Math.round(u.x * 1000) / 1000, y: Math.round(u.y * 1000) / 1000 }, thickness: Math.round(opening.host.t * metresPerPixel * 1000) / 1000 };
      }),
    },
    dropped: { isolated: stitched.bands.length - kept.length, joinery: stitched.joinery },
    roundTables: furnitureShapes.tables.map((disc) => ({ position: metres({ x: disc.x, y: disc.y }), diameter: Math.round(disc.diameter * metresPerPixel * 1000) / 1000 })),
    seatCells: furnitureShapes.seats.map((cell) => ({ position: metres({ x: cell.x, y: cell.y }), size: Math.round(cell.size * metresPerPixel * 1000) / 1000 })),
    // Les traits fins obliques : au plus l'épaisseur d'un trait de dessin — une image agrandie pour
    // la lecture épaissit ses traits, d'où les 9 cm à l'échelle, bornés en pixels —, au moins la
    // largeur d'un petit escalier.
    obliqueStrokes: obliqueStrokes(drawn, width, height, { maxThickness: Math.max(3, Math.min(10, Math.round(OBLIQUE_STROKE_MAX_THICKNESS_M / metresPerPixel))), minLength: OBLIQUE_STROKE_MIN_M / metresPerPixel })
      .map((stroke) => ({ start: metres({ x: stroke.ax, y: stroke.ay }), end: metres({ x: stroke.bx, y: stroke.by }) })),
  };
}

/** Grille de preuves ↔ JSON compact (longueurs de plages), pour la garder avec le plan. */
export function encodeEvidence(evidence: RasterEvidence): { cellM: number; cols: number; rows: number; wallRuns: number[]; openings: RasterEvidence["openings"] } {
  const runs: number[] = [];
  let value = 0, length = 0;
  for (const cell of evidence.wall) {
    if (cell === value) { length += 1; continue; }
    runs.push(length); value = cell; length = 1;
  }
  runs.push(length);
  return { cellM: evidence.cellM, cols: evidence.cols, rows: evidence.rows, wallRuns: runs, openings: evidence.openings };
}

export function decodeEvidence(encoded: ReturnType<typeof encodeEvidence>): RasterEvidence {
  const wall = new Uint8Array(encoded.cols * encoded.rows);
  let at = 0, value = 0;
  for (const run of encoded.wallRuns) { if (value) wall.fill(1, at, at + run); at += run; value = 1 - value; }
  return { cellM: encoded.cellM, cols: encoded.cols, rows: encoded.rows, wall, openings: encoded.openings };
}
