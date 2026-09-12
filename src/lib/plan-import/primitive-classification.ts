// CLASSIFICATION SÉMANTIQUE DES PRIMITIVES, AVANT TOUT APPARIEMENT DE FACES DE MUR
// (mission « RASTER → primitives → classification → candidats structurels → topologie →
// métrique → murs canoniques »).
//
// LE PROBLÈME, ET IL EST GÉNÉRIQUE. Un plan d'exécution ne dessine pas que de la maçonnerie : il
// dessine des lits, des canapés, des plans de travail, des appareils sanitaires, des chaînes de
// cotes, des lignes d'axe, des calepinages, un cartouche. Sur une planche VECTORIELLE, la plume
// trie tout cela pour nous. Sur un SCAN, il n'y a plus de plume : tous ces traits ont la même
// épaisseur, et une paire de bords de lit s'apparie exactement comme les deux nus d'un mur. Le
// moteur appariait donc TOUT, et le mobilier finissait par dominer la lecture (mesuré sur Villa
// Oasis : 3 190 m de faces appariées sur un bâtiment de 34 × 20 m, histogramme d'épaisseurs
// PLAT de 7 à 62 cm — c'est-à-dire aucune épaisseur de maçonnerie reconnaissable).
//
// CE QUI TRANCHE, ET POURQUOI C'EST ARCHITECTURAL. Entre les deux nus d'un mur, il y a de la
// MAÇONNERIE : le dessinateur n'y dessine rien (ou un pochè uniforme). Entre les deux bords d'un
// lit, d'une baignoire, d'un plan de travail, il dessine le meuble — oreillers, robinetterie,
// plaques, tiroirs. La CAVITÉ D'UN MUR EST VIDE ; celle d'un meuble est pleine. Mesuré sur Villa
// Oasis : la distribution d'occupation de cavité est franchement BIMODALE — 776 m à cavité vide,
// 1 417 m à cavité pleine. Une fois le tri fait, les épaisseurs redeviennent des MODES (21, 18,
// 24 cm de maçonnerie ; 9 à 12 cm de cloison) au lieu d'un plateau.
//
// UNE LIGNE D'AXE N'EST PAS UN MUR, et ce qui le dit est aussi topologique : une perpendiculaire
// s'ABOUTE sur une face de maçonnerie, elle ne la TRAVERSE jamais. Une ligne d'axe, une ligne de
// rappel, un trait de construction est traversé de part en part, des dizaines de fois.
//
// AUCUN SEUIL DE DOSSIER. Les constantes de ce module sont des faits de dessin (une cavité est
// vide ou pleine ; une perpendiculaire aboute ou traverse ; un calepinage a un pas régulier), pas
// des valeurs calées sur une planche. Ce module ne connaît aucun projet.
//
// CE QU'IL NE FAIT PAS : il ne crée aucune primitive, n'en déplace aucune, et n'invente aucune
// dimension. Il ÉTIQUETTE ce que la vectorisation a lu, et dit pourquoi. Les classes écartées ne
// sont pas détruites : elles restent disponibles en preuve, et une ambiguïté structurante reste
// une ambiguïté — voir `requiresUserResolution`.
import {
  ANGLE_TOLERANCE_DEG, COLLINEAR_TOLERANCE_M, MAX_WALL_THICKNESS_M, MIN_WALL_THICKNESS_M,
  MAX_PARTITION_THICKNESS_M, PATTERN_MIN_LINES, PATTERN_PITCH_MAX_M,
  PATTERN_EXTENT_TOLERANCE, PATTERN_EXTENT_TOLERANCE_M,
  type VectorSegment,
} from "./pdf-vector-walls.ts";

/** Les classes de la planche. `unknown` n'est pas un échec : c'est l'absence de preuve, et elle
 *  laisse la primitive participer à l'appariement — ne rien savoir ne justifie pas d'écarter. */
export type PrimitiveClass =
  | "masonry" | "partition" | "opening"
  | "furniture" | "sanitary" | "kitchen"
  | "dimensions" | "annotations" | "hatch"
  | "exterior" | "pool" | "unknown";

/** LES CLASSES QUI NE PARTICIPENT PAS À L'APPARIEMENT PRINCIPAL DES FACES DE MUR. C'est la règle
 *  de la mission, et elle est écrite ici une seule fois pour que rien ne puisse la contourner. */
export const NON_STRUCTURAL_CLASSES: ReadonlySet<PrimitiveClass> = new Set<PrimitiveClass>([
  "furniture", "sanitary", "kitchen", "dimensions", "annotations", "hatch", "exterior", "pool",
]);

/** Une PRIMITIVE : un bord continu lu sur la planche, en MÈTRES, avec sa classe et ses preuves. */
export interface PlanPrimitive {
  axis: "h" | "v";
  /** Position sur l'axe fixe, et étendue le long de l'axe libre — en mètres. */
  fixed: number; lo: number; hi: number;
  /** Indices (base zéro) des traits sources dont cette primitive est faite. */
  sourceSegmentIndices: number[];
  classification: PrimitiveClass;
  /** Preuves NOMMÉES de la décision, dans l'ordre où elles ont compté. Jamais vide. */
  evidence: string[];
  /** Meilleure épaisseur appariée à cavité vide, quand il en existe une — en mètres. */
  pairedThickness?: number;
}

export interface PrimitiveClassification {
  primitives: PlanPrimitive[];
  /** Les traits qui participent à l'appariement principal : les primitives structurelles, et
   *  celles dont on ne sait rien. Même forme et même repère que l'entrée. */
  structural: VectorSegment[];
  /** Ce qui a été écarté, par classe, en longueur de primitive (mètres) — pour le rapport. */
  excluded: Array<{ classification: PrimitiveClass; count: number; lengthM: number }>;
  /** Les MODES d'épaisseur que la planche s'est révélée porter, du plus au moins couvert. Une
   *  planche de maçonnerie a des gammes d'épaisseur ; un plateau plat n'en est pas une. */
  thicknessModes: Array<{ thicknessM: number; lengthM: number }>;
  /** AMBIGUÏTÉ STRUCTURANTE : une primitive longue dont la nature reste indécidable, et qui
   *  change le bâtiment selon la réponse. Rendue à l'utilisateur, jamais tranchée en silence. */
  requiresUserResolution: Array<{ axis: "h" | "v"; fixed: number; lo: number; hi: number; reason: string }>;
}

/** UNE CAVITÉ EST TRAVERSÉE quand l'encre en franchit la majeure partie. Un about de cloison qui
 *  mord de deux centimètres sur le nu d'un mur ne traverse rien ; le dessin d'un matelas, si. */
const CAVITY_CROSSING_SHARE = 0.6;
/** Marge morte le long de chaque nu : la vectorisation d'un scan pose ses bords à quelques
 *  millimètres près, et un about perpendiculaire affleure toujours un peu. */
const CAVITY_FACE_MARGIN_M = 0.02;
/** Part du recouvrement au-delà de laquelle la cavité n'est plus dite vide. Une baie laisse ses
 *  deux tableaux dans la cavité de son mur — quelques pourcents d'une portée de plusieurs mètres. */
const CAVITY_EMPTY_MAX = 0.25;
/** Recouvrement minimal de deux nus pour qu'ils décrivent le même ouvrage. Même valeur que
 *  MIN_PAIR_OVERLAP côté appariement : c'est la même idée, lue un cran plus tôt. */
const PAIR_OVERLAP_SHARE = 0.5;
/** En dessous, deux bords ne décrivent pas un ouvrage : c'est un croisement de traits. */
const PAIR_MIN_OVERLAP_M = 0.25;
/** UNE PERPENDICULAIRE QUI TRAVERSE dépasse de part et d'autre de plus qu'aucun mur n'est épais :
 *  ce n'est donc pas un about, c'est une traversée. */
const TRAVERSAL_CLEARANCE_M = MAX_WALL_THICKNESS_M;
/** Nombre de traversées au-delà duquel une primitive est une ligne d'axe ou de rappel. Une face
 *  de maçonnerie en subit zéro par construction ; on laisse largement de quoi se tromper. */
const TRAVERSALS_FOR_AXIS_LINE = 4;
/** Une ligne d'axe COURT : sous cette longueur, une traversée est un accident de vectorisation
 *  (deux cloisons colinéaires fondues), pas un trait de construction. */
const AXIS_LINE_MIN_LENGTH_M = 2;
/** Côté d'une cellule de densité d'encre, en mètres. Assez fin pour que le cartouche se sépare du
 *  dessin, assez gros pour qu'une pièce ne se découpe pas. */
const DENSITY_CELL_M = 0.75;
/** Une primitive longue et indécidable change le bâtiment : elle se dit, elle ne se tranche pas. */
const AMBIGUOUS_MIN_LENGTH_M = 3;
/** Interruption qu'un mur peut reprendre par-dessus : une porte, une baie, un jour de plume. */
const MAX_INTERRUPTION_M = 1.6;
/** Écart admis entre l'épaisseur d'un mur et celle du morceau qui le reprend. Un même ouvrage se
 *  dessine à la même cote ; le centimètre et demi de jeu est celui de la vectorisation. */
const RESUMED_THICKNESS_TOLERANCE_M = 0.03;

const angleOf = (segment: { ax: number; ay: number; bx: number; by: number }) =>
  (Math.atan2(segment.by - segment.ay, segment.bx - segment.ax) * 180 / Math.PI + 180) % 180;

/** Les BORDS CONTINUS d'une planche, par axe : les traits colinéaires se fondent en un seul bord.
 *  Même règle que `mergeRuns` côté appariement — c'est le même objet, nommé un cran plus tôt. */
function primitivesOf(segments: VectorSegment[], metresPerPoint: number, gap: number): PlanPrimitive[] {
  const primitives: PlanPrimitive[] = [];
  for (const axis of ["h", "v"] as const) {
    const buckets = new Map<number, Array<{ lo: number; hi: number; fixed: number; index: number }>>();
    segments.forEach((segment, index) => {
      const metric = { ax: segment.ax * metresPerPoint, ay: segment.ay * metresPerPoint, bx: segment.bx * metresPerPoint, by: segment.by * metresPerPoint };
      const angle = angleOf(metric);
      const oriented = axis === "h"
        ? angle < ANGLE_TOLERANCE_DEG || angle > 180 - ANGLE_TOLERANCE_DEG
        : Math.abs(angle - 90) < ANGLE_TOLERANCE_DEG;
      if (!oriented) return;
      const fixed = axis === "h" ? (metric.ay + metric.by) / 2 : (metric.ax + metric.bx) / 2;
      const lo = axis === "h" ? Math.min(metric.ax, metric.bx) : Math.min(metric.ay, metric.by);
      const hi = axis === "h" ? Math.max(metric.ax, metric.bx) : Math.max(metric.ay, metric.by);
      if (hi - lo <= 0) return;
      const key = Math.round(fixed / COLLINEAR_TOLERANCE_M);
      const entry = buckets.get(key) ?? [];
      entry.push({ lo, hi, fixed, index });
      buckets.set(key, entry);
    });
    for (const spans of buckets.values()) {
      spans.sort((first, second) => first.lo - second.lo);
      let lo = spans[0].lo, hi = spans[0].hi, sources = [spans[0]];
      // LA POSITION EXACTE, PAS LA MAILLE DE FUSION. Les bords se regroupent sur une maille de
      // 1,5 cm, mais une épaisseur de mur lue au centimètre près n'a pas à être arrondie à cette
      // maille : c'est elle qu'on compare aux gammes de la planche. Moyenne pondérée par la
      // longueur — le long morceau d'un bord dit mieux où il passe que son bout de 2 cm.
      const flush = () => {
        const weight = sources.reduce((total, span) => total + (span.hi - span.lo), 0);
        const fixed = weight > 0
          ? sources.reduce((total, span) => total + span.fixed * (span.hi - span.lo), 0) / weight
          : sources[0].fixed;
        primitives.push({ axis, fixed, lo, hi, sourceSegmentIndices: sources.map((span) => span.index), classification: "unknown", evidence: [] });
      };
      for (const span of spans.slice(1)) {
        if (span.lo <= hi + gap) { hi = Math.max(hi, span.hi); sources.push(span); continue; }
        flush();
        lo = span.lo; hi = span.hi; sources = [span];
      }
      flush();
    }
  }
  return primitives;
}

const lengthOf = (primitive: PlanPrimitive) => primitive.hi - primitive.lo;

/** Index par axe et position : les tests de cavité et de traversée ne regardent que le voisinage. */
function indexOf(primitives: PlanPrimitive[]) {
  const byAxis = { h: [] as PlanPrimitive[], v: [] as PlanPrimitive[] };
  for (const primitive of primitives) byAxis[primitive.axis].push(primitive);
  byAxis.h.sort((first, second) => first.fixed - second.fixed);
  byAxis.v.sort((first, second) => first.fixed - second.fixed);
  return byAxis;
}

/** LA CAVITÉ EST-ELLE VIDE ? Fraction du recouvrement des deux nus où de l'encre FRANCHIT
 *  l'entre-deux. Une perpendiculaire ne compte que si elle en traverse la majeure partie ; un
 *  bord parallèle couché dedans compte toujours — un mur n'a pas de troisième nu. */
function cavityOccupancy(first: PlanPrimitive, second: PlanPrimitive, index: ReturnType<typeof indexOf>): number {
  const lo = Math.max(first.lo, second.lo), hi = Math.min(first.hi, second.hi);
  if (hi - lo <= 0) return 1;
  const near = Math.min(first.fixed, second.fixed), far = Math.max(first.fixed, second.fixed);
  const inner0 = near + CAVITY_FACE_MARGIN_M, inner1 = far - CAVITY_FACE_MARGIN_M;
  if (inner1 <= inner0) return 0;
  const needed = (inner1 - inner0) * CAVITY_CROSSING_SHARE;
  const crossing = index[first.axis === "h" ? "v" : "h"].filter((other) =>
    other.fixed >= lo && other.fixed <= hi
    && Math.min(other.hi, inner1) - Math.max(other.lo, inner0) >= needed);
  const inside = index[first.axis].filter((other) =>
    other !== first && other !== second
    && other.fixed > inner0 && other.fixed < inner1
    && other.hi > lo && other.lo < hi);
  if (crossing.length === 0 && inside.length === 0) return 0;
  const step = Math.max(0.02, (hi - lo) / 200);
  let occupied = 0, samples = 0;
  for (let at = lo; at <= hi; at += step) {
    samples += 1;
    if (crossing.some((other) => Math.abs(other.fixed - at) <= step)
      || inside.some((other) => other.lo <= at && other.hi >= at)) occupied += 1;
  }
  return samples > 0 ? occupied / samples : 0;
}

/** LA MEILLEURE ÉPAISSEUR APPARIÉE À CAVITÉ VIDE d'une primitive, et le recouvrement qui la porte.
 *  C'est la preuve qu'elle se comporte comme un NU DE MUR : un bord de lit n'en a aucune. */
function wallFaceEvidence(primitive: PlanPrimitive, index: ReturnType<typeof indexOf>): { thicknessM: number; overlapM: number } | null {
  const siblings = index[primitive.axis];
  let best: { thicknessM: number; overlapM: number } | null = null;
  for (const other of siblings) {
    if (other === primitive) continue;
    const distance = Math.abs(other.fixed - primitive.fixed);
    if (distance < MIN_WALL_THICKNESS_M || distance > MAX_WALL_THICKNESS_M) continue;
    const overlap = Math.min(other.hi, primitive.hi) - Math.max(other.lo, primitive.lo);
    const shortest = Math.min(lengthOf(other), lengthOf(primitive));
    if (overlap < PAIR_MIN_OVERLAP_M || overlap < shortest * PAIR_OVERLAP_SHARE) continue;
    if (cavityOccupancy(primitive, other, index) > CAVITY_EMPTY_MAX) continue;
    if (!best || overlap > best.overlapM) best = { thicknessM: distance, overlapM: overlap };
  }
  return best;
}

/** COMBIEN DE FOIS CETTE PRIMITIVE EST-ELLE TRAVERSÉE ? Une perpendiculaire qui passe DANS son
 *  intérieur en dépassant franchement des deux côtés ne s'aboute pas : elle traverse. */
function traversals(primitive: PlanPrimitive, index: ReturnType<typeof indexOf>): number {
  const perpendicular = index[primitive.axis === "h" ? "v" : "h"];
  let count = 0;
  for (const other of perpendicular) {
    if (other.fixed <= primitive.lo + TRAVERSAL_CLEARANCE_M || other.fixed >= primitive.hi - TRAVERSAL_CLEARANCE_M) continue;
    if (other.lo > primitive.fixed - TRAVERSAL_CLEARANCE_M || other.hi < primitive.fixed + TRAVERSAL_CLEARANCE_M) continue;
    count += 1;
  }
  return count;
}

/** LES FAMILLES DE CALEPINAGE. Même définition que `fillPatternIds` côté murs, appliquée aux
 *  primitives un cran plus tôt : ce qui fait un motif de remplissage n'est pas d'être parallèle et
 *  régulier — deux façades qui se font face le sont aussi — c'est d'avoir LA MÊME ÉTENDUE. Un
 *  carrelage, un bardage, une échelle de nez de marches couvrent tous la même bande, d'un bout à
 *  l'autre, et ils sont au moins PATTERN_MIN_LINES à le faire, à un entraxe moyen serré.
 *
 *  Exiger seulement un recouvrement et un pas régulier ne suffit pas : sur une planche qui porte
 *  un millier de bords parallèles, trouver cinq lignes à pas constant est une coïncidence, pas un
 *  motif — mesuré, la règle lâche emportait les longues façades de Villa Oasis (22 à 30 m). */
function hatchFamilies(primitives: PlanPrimitive[]): Set<PlanPrimitive> {
  const combed = new Set<PlanPrimitive>();
  for (const axis of ["h", "v"] as const) {
    const lines = primitives.filter((primitive) => primitive.axis === axis).sort((first, second) => first.fixed - second.fixed);
    const families: PlanPrimitive[][] = [];
    for (const line of lines) {
      const tolerance = Math.min(PATTERN_EXTENT_TOLERANCE_M, lengthOf(line) * PATTERN_EXTENT_TOLERANCE);
      const family = families.find(([first]) => Math.abs(first.lo - line.lo) <= tolerance && Math.abs(first.hi - line.hi) <= tolerance);
      if (family) family.push(line); else families.push([line]);
    }
    for (const family of families) {
      if (family.length < PATTERN_MIN_LINES) continue;
      // L'entraxe MOYEN : ce qui compte est la densité de la trame, pas la régularité de chaque pas.
      const pitch = (family[family.length - 1].fixed - family[0].fixed) / (family.length - 1);
      if (pitch <= 0 || pitch > PATTERN_PITCH_MAX_M) continue;
      for (const line of family) combed.add(line);
    }
  }
  return combed;
}

/** LE DESSIN, ET CE QUI N'EN EST PAS. Un cartouche, une légende, un tableau de nomenclature sont
 *  de l'encre DENSE mais SÉPARÉE du plan par du blanc. Calculé SANS les lignes d'axe, qui pontent
 *  tout.
 *
 *  CE QUI DÉSIGNE LE DESSIN EST SON ÉTENDUE, PAS SON POIDS D'ENCRE — même argument que le choix
 *  de la couche de maçonnerie dans `buildVectorGeometry` : le bâtiment COUVRE la planche, un
 *  cartouche et un amas de mobilier restent locaux. Peser l'encre fait gagner l'amas le plus
 *  fourni : un lit et sa literie portent plus de traits, donc plus de mètres, que les deux nus du
 *  mur qui les entoure. À étendue égale, l'encre départage. */
function drawingComponent(primitives: PlanPrimitive[]): Set<PlanPrimitive> {
  if (primitives.length === 0) return new Set();
  const xs = primitives.flatMap((primitive) => (primitive.axis === "h" ? [primitive.lo, primitive.hi] : [primitive.fixed]));
  const ys = primitives.flatMap((primitive) => (primitive.axis === "v" ? [primitive.lo, primitive.hi] : [primitive.fixed]));
  const minX = Math.min(...xs), minY = Math.min(...ys);
  const cols = Math.max(1, Math.ceil((Math.max(...xs) - minX) / DENSITY_CELL_M) + 1);
  const rows = Math.max(1, Math.ceil((Math.max(...ys) - minY) / DENSITY_CELL_M) + 1);
  const owners = new Map<number, PlanPrimitive[]>();
  const cellsOf = (primitive: PlanPrimitive): number[] => {
    const cells: number[] = [];
    const steps = Math.ceil(lengthOf(primitive) / DENSITY_CELL_M) + 1;
    for (let step = 0; step <= steps; step += 1) {
      const at = primitive.lo + (lengthOf(primitive) * step) / steps;
      const x = primitive.axis === "h" ? at : primitive.fixed;
      const y = primitive.axis === "h" ? primitive.fixed : at;
      const column = Math.min(cols - 1, Math.max(0, Math.floor((x - minX) / DENSITY_CELL_M)));
      const row = Math.min(rows - 1, Math.max(0, Math.floor((y - minY) / DENSITY_CELL_M)));
      const cell = row * cols + column;
      if (!cells.includes(cell)) cells.push(cell);
    }
    return cells;
  };
  const occupied = new Set<number>();
  for (const primitive of primitives) {
    for (const cell of cellsOf(primitive)) {
      occupied.add(cell);
      const entry = owners.get(cell) ?? [];
      entry.push(primitive);
      owners.set(cell, entry);
    }
  }
  const seen = new Set<number>();
  let best: { cells: Set<number>; length: number; spread: number } | null = null;
  for (const start of occupied) {
    if (seen.has(start)) continue;
    const stack = [start];
    seen.add(start);
    const group = new Set<number>();
    while (stack.length > 0) {
      const cell = stack.pop()!;
      group.add(cell);
      const column = cell % cols, row = (cell - column) / cols;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        const nx = column + dx, ny = row + dy;
        if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue;
        const next = ny * cols + nx;
        if (occupied.has(next) && !seen.has(next)) { seen.add(next); stack.push(next); }
      }
    }
    const members = new Set<PlanPrimitive>();
    for (const cell of group) for (const primitive of owners.get(cell) ?? []) members.add(primitive);
    const columns = [...group].map((cell) => cell % cols);
    const groupRows = [...group].map((cell) => (cell - (cell % cols)) / cols);
    const spread = (Math.max(...columns) - Math.min(...columns) + 1) * (Math.max(...groupRows) - Math.min(...groupRows) + 1);
    const length = [...members].reduce((total, primitive) => total + lengthOf(primitive), 0);
    if (!best || spread > best.spread || (spread === best.spread && length > best.length)) best = { cells: group, length, spread };
  }
  const kept = new Set<PlanPrimitive>();
  if (!best) return kept;
  for (const cell of best.cells) for (const primitive of owners.get(cell) ?? []) kept.add(primitive);
  return kept;
}

/** LE MOT ÉCRIT SUR LA PIÈCE. « S.D.B », « W.C », « Cuisine » : le dessinateur nomme ce qu'il
 *  dessine, et un bord de meuble écarté dans une pièce ainsi nommée peut être dit pour ce qu'il
 *  est. C'est une PRÉCISION du refus, jamais sa cause : la cause reste la cavité pleine. */
const SANITARY_WORDS = /^(s\.?d\.?b|w\.?\.?c|salle\s*d.?eau|douche|bain|sanitaire|lavabo)/i;
const KITCHEN_WORDS = /^(cuisine|kitchen|office|cellier|plan\s*de\s*travail)/i;

function namedRoomOf(primitive: PlanPrimitive, texts: Array<{ text: string; x: number; y: number }>): PrimitiveClass | null {
  const x = primitive.axis === "h" ? (primitive.lo + primitive.hi) / 2 : primitive.fixed;
  const y = primitive.axis === "h" ? primitive.fixed : (primitive.lo + primitive.hi) / 2;
  let best: { distance: number; classification: PrimitiveClass } | null = null;
  for (const entry of texts) {
    const word = entry.text.trim();
    const classification: PrimitiveClass | null = SANITARY_WORDS.test(word) ? "sanitary" : KITCHEN_WORDS.test(word) ? "kitchen" : null;
    if (!classification) continue;
    const distance = Math.hypot(entry.x - x, entry.y - y);
    // Le mot est écrit DANS sa pièce : au-delà d'une pièce de distance, il en nomme une autre.
    if (distance > 2.5) continue;
    if (!best || distance < best.distance) best = { distance, classification };
  }
  return best?.classification ?? null;
}

/** LES MODES D'ÉPAISSEUR de la planche : les gammes de maçonnerie qu'elle porte réellement, du
 *  plus au moins couvert. Une planche de maçonnerie en a quelques-unes ; un plateau plat de 7 à
 *  62 cm n'en est pas une — c'est la signature d'un appariement qui a tout pris. */
function thicknessModesOf(primitives: PlanPrimitive[]): Array<{ thicknessM: number; lengthM: number }> {
  const bins = new Map<number, number>();
  for (const primitive of primitives) {
    if (primitive.pairedThickness === undefined) continue;
    const bin = Math.round(primitive.pairedThickness * 100);
    bins.set(bin, (bins.get(bin) ?? 0) + lengthOf(primitive));
  }
  return [...bins]
    .sort((first, second) => second[1] - first[1])
    .map(([bin, lengthM]) => ({ thicknessM: bin / 100, lengthM: Math.round(lengthM * 10) / 10 }));
}

/** CLASSE LES PRIMITIVES D'UNE PLANCHE, puis rend les traits qui participent à l'appariement.
 *
 *  `texts` est facultatif et en MÈTRES, dans le même repère que les primitives : il ne sert qu'à
 *  NOMMER un refus déjà décidé (sanitaire, cuisine), jamais à le décider. */
export function classifyPlanPrimitives(input: {
  segments: VectorSegment[];
  metresPerPoint: number;
  gap?: number;
  texts?: Array<{ text: string; x: number; y: number }>;
}): PrimitiveClassification {
  const gap = input.gap ?? COLLINEAR_TOLERANCE_M;
  const primitives = primitivesOf(input.segments, input.metresPerPoint, gap);
  const texts = input.texts ?? [];
  const requiresUserResolution: PrimitiveClassification["requiresUserResolution"] = [];
  if (primitives.length === 0) {
    return { primitives, structural: input.segments, excluded: [], thicknessModes: [], requiresUserResolution };
  }
  const index = indexOf(primitives);

  // 1. LIGNES D'AXE ET DE RAPPEL : traversées de part en part. Elles se décident d'abord, parce
  //    qu'elles PONTENT le cartouche et le dessin, et fausseraient la composante d'encre.
  for (const primitive of primitives) {
    if (lengthOf(primitive) < AXIS_LINE_MIN_LENGTH_M) continue;
    const crossed = traversals(primitive, index);
    if (crossed < TRAVERSALS_FOR_AXIS_LINE) continue;
    primitive.classification = "annotations";
    primitive.evidence.push(`traversée ${crossed} fois de part en part : ligne d'axe ou de rappel, pas un nu de maçonnerie`);
  }

  // 2. HORS DESSIN : cartouche, légende, tableau, marge — de l'encre dense que du blanc sépare du
  //    plan. Calculé sur les primitives qui restent, lignes d'axe exclues.
  const drawing = drawingComponent(primitives.filter((primitive) => primitive.classification === "unknown"));
  if (drawing.size > 0) {
    for (const primitive of primitives) {
      if (primitive.classification !== "unknown" || drawing.has(primitive)) continue;
      primitive.classification = "exterior";
      primitive.evidence.push("hors de la composante d'encre du dessin : cartouche, légende ou marge");
    }
  }

  // 3. CALEPINAGE : famille parallèle à pas régulier.
  for (const primitive of hatchFamilies(primitives.filter((primitive) => primitive.classification === "unknown"))) {
    primitive.classification = "hatch";
    primitive.evidence.push(`famille parallèle à pas régulier (≥ ${PATTERN_MIN_LINES} lignes) : motif de remplissage`);
  }

  // 4. LA CAVITÉ. C'est la preuve centrale : une primitive qui s'apparie à cavité VIDE se comporte
  //    comme un nu de mur ; celle dont TOUTES les cavités sont pleines dessine un ouvrage — un
  //    lit, une baignoire, un plan de travail — et n'a rien à faire dans l'appariement des murs.
  for (const primitive of primitives) {
    if (primitive.classification !== "unknown") continue;
    const face = wallFaceEvidence(primitive, index);
    if (face) {
      primitive.pairedThickness = Math.round(face.thicknessM * 1000) / 1000;
      primitive.classification = face.thicknessM <= MAX_PARTITION_THICKNESS_M ? "partition" : "masonry";
      primitive.evidence.push(`nu apparié à ${(face.thicknessM * 100).toFixed(0)} cm sur ${face.overlapM.toFixed(2)} m, cavité vide`);
      continue;
    }
    // Aucune cavité vide. Avant de conclure au mobilier, la CONTINUITÉ : un jambage de baie, un
    // retour de tableau, un bout de mur coupé par le seuil du scan prolonge un nu déjà prouvé.
    primitive.classification = "furniture";
    primitive.evidence.push("aucun appariement à cavité vide : l'entre-deux-bords porte du dessin, pas de la maçonnerie");
    const named = namedRoomOf(primitive, texts);
    if (named) {
      primitive.classification = named;
      primitive.evidence.push(named === "sanitary" ? "tracé dans une pièce nommée salle d'eau / W.C" : "tracé dans une pièce nommée cuisine / cellier");
    }
  }

  // 5. CONTINUITÉ : un bord écarté qui PROLONGE un nu prouvé est de la maçonnerie interrompue —
  //    par une porte, par le seuil du scan. L'encre existe, la ligne existe : rien n'est inventé,
  //    un morceau est rendu.
  //
  //    MAIS UN MUR INTERROMPU REPREND AVEC SON ÉPAISSEUR. C'est ce qui distingue le morceau de
  //    maçonnerie qui reprend après une porte du bord de meuble qui se trouve aligné avec un mur :
  //    le premier a, lui aussi, un second nu à la MÊME distance ; le second n'en a pas — c'est
  //    précisément pour cela qu'il a été écarté. Sans cette exigence, l'alignement seul suffisait,
  //    et tout un dortoir de lits rentrait dans la maçonnerie par la porte de la chambre voisine
  //    (mesuré sur Villa Oasis : les cinq chambres meublées revenaient en bloc).
  const proven = () => primitives.filter((primitive) => primitive.classification === "masonry" || primitive.classification === "partition");
  /** Le bord a-t-il un SECOND NU à l'épaisseur de l'ouvrage qu'il prolonge ? */
  const resumesThickness = (primitive: PlanPrimitive, thickness: number): boolean =>
    index[primitive.axis].some((other) => {
      if (other === primitive) return false;
      if (Math.abs(Math.abs(other.fixed - primitive.fixed) - thickness) > RESUMED_THICKNESS_TOLERANCE_M) return false;
      const overlap = Math.min(other.hi, primitive.hi) - Math.max(other.lo, primitive.lo);
      return overlap >= Math.min(lengthOf(other), lengthOf(primitive)) * PAIR_OVERLAP_SHARE;
    });
  for (let round = 0; round < 3; round += 1) {
    const anchors = indexOf(proven());
    let restored = 0;
    for (const primitive of primitives) {
      if (primitive.classification !== "furniture") continue;
      const anchor = anchors[primitive.axis].find((candidate) =>
        candidate.pairedThickness !== undefined
        && Math.abs(candidate.fixed - primitive.fixed) <= COLLINEAR_TOLERANCE_M * 4
        && (primitive.lo - candidate.hi > 0 ? primitive.lo - candidate.hi : candidate.lo - primitive.hi) <= MAX_INTERRUPTION_M
        && Math.max(primitive.lo - candidate.hi, candidate.lo - primitive.hi) > -COLLINEAR_TOLERANCE_M
        && resumesThickness(primitive, candidate.pairedThickness));
      if (!anchor) continue;
      primitive.classification = "masonry";
      primitive.pairedThickness = anchor.pairedThickness;
      primitive.evidence.push(`prolonge un nu prouvé sur la même ligne d'axe et reprend son épaisseur de ${((anchor.pairedThickness ?? 0) * 100).toFixed(0)} cm : maçonnerie interrompue`);
      restored += 1;
    }
    if (restored === 0) break;
  }

  // 6. CE QUI RESTE INDÉCIDABLE ET STRUCTURANT SE DIT. Une primitive longue écartée alors qu'elle
  //    borde le périmètre du dessin change l'enveloppe : l'utilisateur tranche, pas le moteur.
  const structuralSet = proven();
  if (structuralSet.length > 0) {
    const xs = structuralSet.flatMap((primitive) => (primitive.axis === "h" ? [primitive.lo, primitive.hi] : [primitive.fixed]));
    const ys = structuralSet.flatMap((primitive) => (primitive.axis === "v" ? [primitive.lo, primitive.hi] : [primitive.fixed]));
    const envelope = { minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys) };
    for (const primitive of primitives) {
      if (primitive.classification !== "furniture" || lengthOf(primitive) < AMBIGUOUS_MIN_LENGTH_M) continue;
      const x = primitive.axis === "h" ? (primitive.lo + primitive.hi) / 2 : primitive.fixed;
      const y = primitive.axis === "h" ? primitive.fixed : (primitive.lo + primitive.hi) / 2;
      const outside = x < envelope.minX || x > envelope.maxX || y < envelope.minY || y > envelope.maxY;
      if (!outside) continue;
      requiresUserResolution.push({
        axis: primitive.axis, fixed: Math.round(primitive.fixed * 1000) / 1000,
        lo: Math.round(primitive.lo * 1000) / 1000, hi: Math.round(primitive.hi * 1000) / 1000,
        reason: `bord de ${lengthOf(primitive).toFixed(2)} m hors de l'enveloppe mesurée, sans appariement à cavité vide : mur de clôture, limite de terrain ou trait de repérage ?`,
      });
    }
  }

  // LES TRAITS QUI PARTICIPENT : les primitives structurelles, plus celles dont on ne sait rien.
  const keptIndices = new Set<number>();
  for (const primitive of primitives) {
    if (NON_STRUCTURAL_CLASSES.has(primitive.classification)) continue;
    for (const index of primitive.sourceSegmentIndices) keptIndices.add(index);
  }
  // UN TRAIT NON ORTHOGONAL N'A PAS DE PRIMITIVE : il n'est pas classé, donc il n'est pas écarté.
  // Sa lecture reste celle d'avant — ce module ne décide que de ce qu'il a mesuré.
  const oriented = new Set<number>();
  for (const primitive of primitives) for (const index of primitive.sourceSegmentIndices) oriented.add(index);
  const structural = input.segments.filter((_, index) => keptIndices.has(index) || !oriented.has(index));

  const byClass = new Map<PrimitiveClass, { count: number; lengthM: number }>();
  for (const primitive of primitives) {
    if (!NON_STRUCTURAL_CLASSES.has(primitive.classification)) continue;
    const entry = byClass.get(primitive.classification) ?? { count: 0, lengthM: 0 };
    entry.count += 1; entry.lengthM += lengthOf(primitive);
    byClass.set(primitive.classification, entry);
  }
  return {
    primitives,
    structural,
    excluded: [...byClass].map(([classification, entry]) => ({ classification, count: entry.count, lengthM: Math.round(entry.lengthM * 10) / 10 }))
      .sort((first, second) => second.lengthM - first.lengthM),
    thicknessModes: thicknessModesOf(primitives),
    requiresUserResolution,
  };
}
