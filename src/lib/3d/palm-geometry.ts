// LE PALMIER, CONSTRUIT PLUTÔT QUE TÉLÉCHARGÉ
// (ticket « PALMIERS PREMIUM + VÉGÉTATION EXTÉRIEURE HAUT DE GAMME »).
//
// Ce module produit la géométrie d'un palmier : un stipe à écailles losangées et une couronne de
// palmes pennées, foliole par foliole. Il ne dessine rien lui-même et n'importe pas Three : il rend
// des tableaux typés (sommets, normales, couleurs, indices), ce qui le rend mesurable et testable
// hors navigateur — c'est la seule façon de PROUVER un budget de triangles plutôt que de l'affirmer.
//
// POURQUOI PAS UN glTF. Le modèle d'arbre précédent (arbre carquois, Poly Haven) pèse 8,9 Mo pour
// 150 124 triangles par sujet : onze sujets, c'est 1,65 million de triangles et 22 appels de dessin
// pour de la végétation d'arrière-plan. Un modèle de palmier de qualité équivalente coûterait le
// même ordre de grandeur, sans niveau de détail ni instanciation. Une géométrie construite ici
// coûte ZÉRO octet téléchargé, se partage entre les onze sujets (instanciation) et se décline en
// trois finesses. C'est la seule voie qui améliore l'image ET la charge en même temps.
//
// ESPACE NORMALISÉ. Le palmier est construit à HAUTEUR 1 et à RAYON DE COURONNE exactement
// PALM_CROWN_RATIO. Poser un sujet revient alors à une seule échelle uniforme : `scale = hauteur`.
// Sur le plan de masse de la Villa Mimoun, le symbole d'arbre est un CERCLE dont on connaît le
// diamètre (4,55 m ou 4,90 m) et dont on tire la hauteur (1,5 × l'envergure, règle inchangée) : le
// rapport rayon/hauteur vaut donc 1/3, et la couronne construite ici tombe SUR le cercle dessiné —
// au jeu de taille près (± 8 %) que l'on s'autorise volontairement d'un sujet à l'autre, et qui
// s'applique à l'arbre entier. Le modèle glTF précédent, lui, mesurait 1,18 m de large pour 2,72 m
// de haut : mis à la hauteur voulue, il n'occupait que les DEUX TIERS du cercle relevé, si bien que
// l'arbre affiché était sensiblement plus étroit que l'arbre dessiné.
//
// AUCUNE ESPÈCE N'EST AFFIRMÉE. Le dossier ne nomme aucune essence (voir site-vegetation.ts) : la
// silhouette construite est celle d'un palmier générique, et c'est le libellé « Palmier /
// végétation haute » qui est affiché — jamais un nom d'espèce.

/** Les trois finesses. « near » sert de près, « far » au-delà d'une soixantaine de mètres, où
 *  compter les folioles ne se voit plus mais se paie encore. */
export type PalmDetail = "near" | "medium" | "far";

/** Nombre de silhouettes distinctes. Trois suffisent à casser l'effet de clonage sur onze sujets ;
 *  au-delà, chaque variante ajoute un lot de géométrie sur le GPU sans se voir davantage. */
export const PALM_VARIANTS = 3;

/** Rayon de la couronne rapporté à la hauteur totale. Voir l'en-tête : c'est ce qui fait coïncider
 *  la couronne avec le cercle du plan de masse. */
export const PALM_CROWN_RATIO = 1 / 3;

export interface PalmGeometryData {
  /** x, y, z par sommet. y vers le haut, origine au pied du stipe, hauteur totale = 1. */
  positions: Float32Array;
  normals: Float32Array;
  /** Couleurs par sommet, en espace LINÉAIRE — c'est ce qu'attend un attribut `color` de Three.
   *  Elles remplacent des textures : rien à télécharger, et une seule matière pour tout l'arbre. */
  colors: Float32Array;
  indices: Uint16Array | Uint32Array;
  triangles: number;
  vertices: number;
  /** Rayon horizontal réellement atteint par la couronne. Il vaut PALM_CROWN_RATIO à la finesse de
   *  référence ; une finesse réduite reste à 2 % près, ce qui interdit tout saut de taille visible
   *  au moment où le sujet change de niveau de détail. */
  crownRadius: number;
  /** Hauteur réellement atteinte. Elle vaut 1 à la finesse de référence. */
  height: number;
  /** Diamètre du stipe au pied, mesuré sur le maillage — contrôlable par un test. */
  trunkDiameter: number;
}

// --- Petite algèbre ---------------------------------------------------------------------------

type Vec3 = [number, number, number];
const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const scale = (a: Vec3, k: number): Vec3 => [a[0] * k, a[1] * k, a[2] * k];
const addScaled = (a: Vec3, b: Vec3, k: number): Vec3 => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a: Vec3): Vec3 => { const length = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / length, a[1] / length, a[2] / length]; };
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

/** sRGB → linéaire. Une couleur écrite en hexadécimal est une couleur d'écran ; l'éclairage, lui,
 *  travaille en linéaire. Sans cette conversion, tout le feuillage ressort délavé. */
const channel = (value: number) => (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
function rgb(hex: string): Vec3 {
  const value = Number.parseInt(hex.slice(1), 16);
  return [channel(((value >> 16) & 255) / 255), channel(((value >> 8) & 255) / 255), channel((value & 255) / 255)];
}
const blend = (a: Vec3, b: Vec3, t: number): Vec3 => [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)];

/** Hachage entier : le seul « aléatoire » du module, et il est reproductible. Deux ouvertures du
 *  Studio doivent donner exactement le même arbre. */
function hash01(seed: number): number {
  let value = Math.imul(seed ^ 0x9e3779b9, 0x85ebca6b) >>> 0;
  value ^= value >>> 13;
  value = Math.imul(value, 0xc2b2ae35) >>> 0;
  value ^= value >>> 16;
  return value / 4294967296;
}

// --- Les trois silhouettes --------------------------------------------------------------------

interface PalmShape {
  /** Nombre de palmes. Il ne change PAS d'un niveau de détail à l'autre : c'est la silhouette. */
  fronds: number;
  /** Hauteur du stipe nu, avant la couronne, en fraction de la hauteur totale. */
  trunkTop: number;
  /** Dévers en tête. Un stipe rigoureusement vertical se voit tout de suite comme un tuyau. */
  lean: [number, number];
  baseRadius: number;
  topRadius: number;
  /** Décalage de la spirale phyllotaxique : deux sujets voisins ne présentent pas la même palme. */
  phase: number;
  /** Inclinaison de la palme la plus jeune (radians au-dessus de l'horizontale). */
  rise: number;
  /** Recourbement de la palme la plus âgée, en radians parcourus sur sa longueur. */
  droop: number;
}

const SHAPES: PalmShape[] = [
  // Sujet dressé, couronne dense : la silhouette d'entrée de propriété.
  { fronds: 17, trunkTop: 0.66, lean: [0.018, -0.010], baseRadius: 0.0262, topRadius: 0.0212, phase: 0.0, rise: 1.30, droop: 1.85 },
  // Sujet plus haut de stipe, couronne plus ouverte et plus retombante.
  { fronds: 14, trunkTop: 0.71, lean: [-0.026, 0.014], baseRadius: 0.0244, topRadius: 0.0192, phase: 1.7, rise: 1.16, droop: 2.15 },
  // Sujet trapu, couronne large et jeune : casse l'alignement des deux autres.
  { fronds: 19, trunkTop: 0.60, lean: [0.009, 0.024], baseRadius: 0.0272, topRadius: 0.0222, phase: 3.1, rise: 1.38, droop: 1.70 },
];

export function palmShape(variant: number): PalmShape {
  return SHAPES[((variant % PALM_VARIANTS) + PALM_VARIANTS) % PALM_VARIANTS];
}

// --- Réglages communs -------------------------------------------------------------------------

/** Longueur du pétiole nu, en fraction de la palme : aucune foliole ne pousse au ras du stipe. */
const PETIOLE = 0.17;
/** Longueur de la plus grande foliole, rapportée à la palme. */
const LEAFLET_RATIO = 0.205;
/** Angle du pli en V d'une palme pennée — ce qui l'empêche d'être une planche plate. */
const LEAFLET_FOLD = 0.46;
/** Les folioles ne sont pas perpendiculaires au rachis : elles pointent vers la pointe. */
const LEAFLET_RAKE = 0.62;
/** Nombre de nœuds du rachis selon la finesse (il commande le nombre de folioles). */
const RACHIS_NODES: Record<PalmDetail, number> = { near: 22, medium: 12, far: 7 };
/** Découpe du stipe : côtés × anneaux. */
const TRUNK_SIDES: Record<PalmDetail, number> = { near: 16, medium: 10, far: 6 };
const TRUNK_RINGS: Record<PalmDetail, number> = { near: 30, medium: 14, far: 5 };
/** Relief du stipe : losanges laissés par les bases de palmes coupées. Amplitude en fraction du
 *  rayon — au-delà, le stipe devient une pomme de pin. */
const SCAR_AMPLITUDE = 0.13;
const SCAR_AROUND = 8;
const SCAR_ALONG = 15;

const BARK_GROOVE = rgb("#584735");
const BARK_RIDGE = rgb("#9b8b71");
const BARK_CROWN = rgb("#7c7d51");
const RACHIS_COLOUR = rgb("#8a8f52");
const LEAF_BASE = rgb("#405c28");
const LEAF_TIP = rgb("#7fa04c");
const LEAF_OLD = rgb("#8a8b41");

// --- Le squelette de la couronne ---------------------------------------------------------------

interface FrondNode { p: Vec3; tangent: Vec3; t: number; leaflet: number }
/** Une foliole, calculée UNE fois. Elle sert et à mesurer la couronne et à la construire : les deux
 *  ne peuvent donc pas diverger, et le calage sur le cercle du plan est exact et non approché. */
interface Leaflet { root: Vec3; rootNext: Vec3; tipA: Vec3; tipB: Vec3; sign: number }
interface Frond { nodes: FrondNode[]; leaflets: Leaflet[]; side: Vec3; age: number; index: number }

/** Profil de longueur des folioles le long du rachis. Il monte vite — une palme est garnie dès la
 *  sortie du pétiole — se tient sur presque toute la longueur, puis s'effile sur le dernier quart.
 *  Un profil symétrique en cloche laissait au contraire un long rachis nu qui faisait fouet. */
function leafletProfile(u: number): number {
  if (u <= 0 || u >= 1) return 0;
  return (1 - (1 - u) ** 2.2) ** 0.5 * (1 - u ** 3.2) ** 0.45;
}

const trunkSpine = (shape: PalmShape, t: number): Vec3 =>
  [shape.lean[0] * t ** 1.7, shape.trunkTop * t, shape.lean[1] * t ** 1.7];

/**
 * Les palmes, en courbes plutôt qu'en triangles. Le même squelette sert à MESURER la couronne
 * (pour la caler sur le cercle du plan) et à la construire : les deux ne peuvent donc pas diverger.
 */
function crown(shape: PalmShape, length: number, nodes: number): Frond[] {
  const top = trunkSpine(shape, 1);
  const fronds: Frond[] = [];
  for (let index = 0; index < shape.fronds; index += 1) {
    // Spirale d'or : c'est la disposition réelle des palmes, et elle évite l'étoile régulière.
    const azimuth = shape.phase + index * 2.39996323;
    const age = shape.fronds > 1 ? index / (shape.fronds - 1) : 0;
    const outward: Vec3 = [Math.cos(azimuth), 0, Math.sin(azimuth)];
    const side: Vec3 = [-Math.sin(azimuth), 0, Math.cos(azimuth)];
    // Les jeunes palmes sortent plus haut et plus droit ; les vieilles, plus bas et retombantes.
    const start: Vec3 = [
      top[0] + outward[0] * shape.topRadius * 0.75,
      top[1] - 0.012 + 0.055 * (1 - age),
      top[2] + outward[2] * shape.topRadius * 0.75,
    ];
    const rise = mix(shape.rise, 0.16, age ** 0.85);
    const droop = mix(shape.droop * 0.55, shape.droop, age);
    // Léger gauchissement latéral : une palme n'est pas contenue dans un plan vertical parfait.
    const sway = (hash01(index * 7 + shape.fronds) - 0.5) * 0.16;
    const path: FrondNode[] = [];
    let point = start;
    path.push({ p: point, tangent: norm([outward[0] * Math.cos(rise), Math.sin(rise), outward[2] * Math.cos(rise)]), t: 0, leaflet: 0 });
    const step = length / nodes;
    for (let k = 1; k <= nodes; k += 1) {
      const t = k / nodes;
      const angle = rise - droop * t ** 1.35;
      const previous = point;
      point = [
        previous[0] + step * (Math.cos(angle) * outward[0] + sway * side[0] * t),
        previous[1] + step * Math.sin(angle),
        previous[2] + step * (Math.cos(angle) * outward[2] + sway * side[2] * t),
      ];
      const tangent = norm(sub(point, previous));
      path[k - 1].tangent = tangent;
      path.push({ p: point, tangent, t, leaflet: 0 });
    }
    for (const node of path) node.leaflet = leafletProfile((node.t - PETIOLE) / (1 - PETIOLE)) * LEAFLET_RATIO * length;
    fronds.push({ nodes: path, leaflets: cutLeaflets(path, side, index), side, age, index });
  }
  return fronds;
}

/** Les folioles d'une palme, deux par segment de rachis. Le pli en V et la longueur varient d'un
 *  rang à l'autre : sans cela, les folioles forment un peigne, et c'est le peigne qui trahit
 *  immédiatement une palme dessinée par une machine. */
function cutLeaflets(path: FrondNode[], side: Vec3, frond: number): Leaflet[] {
  const leaflets: Leaflet[] = [];
  for (let k = 0; k < path.length - 1; k += 1) {
    const node = path[k], next = path[k + 1];
    if (node.leaflet <= 0 && next.leaflet <= 0) continue;
    for (const sign of [1, -1]) {
      const fold = LEAFLET_FOLD + (hash01(frond * 131 + k * 7 + (sign > 0 ? 1 : 2)) - 0.5) * 0.34;
      const span = ((node.leaflet + next.leaflet) / 2) * mix(0.88, 1.12, hash01(frond * 977 + k * 13 + (sign > 0 ? 3 : 5)));
      const direction = leafletDirection(node, side, sign, fold);
      const root = addScaled(node.p, side, sign * rachisHalfWidth(node.t));
      const rootNext = addScaled(next.p, side, sign * rachisHalfWidth(next.t));
      // La foliole s'effile : sa pointe n'est pas un segment mais presque un point.
      const apex = addScaled(scale([root[0] + rootNext[0], root[1] + rootNext[1], root[2] + rootNext[2]], 0.5), direction, span);
      leaflets.push({ root, rootNext, tipA: addScaled(apex, node.tangent, -span * 0.055), tipB: addScaled(apex, node.tangent, span * 0.055), sign });
    }
  }
  return leaflets;
}

/** Demi-largeur du rachis : un ruban étroit qui s'affine vers la pointe. */
const rachisHalfWidth = (t: number) => mix(0.0105, 0.0016, t);

/** Direction d'une foliole : écartée sur le côté, inclinée vers la pointe, relevée par le pli en V. */
function leafletDirection(node: FrondNode, side: Vec3, sign: number, fold: number): Vec3 {
  const lateral = scale(side, sign);
  const flat = norm(addScaled(scale(lateral, Math.cos(LEAFLET_RAKE)), node.tangent, Math.sin(LEAFLET_RAKE)));
  const up = norm(cross(lateral, node.tangent));
  return norm(addScaled(scale(flat, Math.cos(fold)), up, Math.sin(fold)));
}

/** Encombrement de la couronne : exactement ce qui sera dessiné à la finesse de référence, folioles
 *  comprises — sommet par sommet, pas une enveloppe approchée. */
function crownExtent(shape: PalmShape, length: number): { radius: number; height: number } {
  let radius = shape.baseRadius;
  let height = trunkSpine(shape, 1)[1];
  const swallow = (point: Vec3) => {
    radius = Math.max(radius, Math.hypot(point[0], point[2]));
    height = Math.max(height, point[1]);
  };
  for (const frond of crown(shape, length, RACHIS_NODES.near)) {
    for (const node of frond.nodes) swallow(node.p);
    for (const leaflet of frond.leaflets) { swallow(leaflet.tipA); swallow(leaflet.tipB); }
  }
  return { radius, height };
}

/**
 * Longueur de palme telle que rayon / hauteur = PALM_CROWN_RATIO. Les deux grandeurs croissent avec
 * la longueur, mais le rayon plus vite : l'écart change donc de signe une seule fois, et une
 * dichotomie le trouve exactement. C'est ce calage qui fait tomber la couronne sur le cercle du
 * plan de masse au lieu de l'approcher.
 */
function solveFrondLength(shape: PalmShape): number {
  let low = 0.08, high = 1.4;
  for (let step = 0; step < 40; step += 1) {
    const middle = (low + high) / 2;
    const extent = crownExtent(shape, middle);
    if (extent.radius / extent.height < PALM_CROWN_RATIO) low = middle; else high = middle;
  }
  return (low + high) / 2;
}

const lengthCache = new Map<number, number>();
function frondLength(variant: number): number {
  const key = ((variant % PALM_VARIANTS) + PALM_VARIANTS) % PALM_VARIANTS;
  const known = lengthCache.get(key);
  if (known !== undefined) return known;
  const solved = solveFrondLength(palmShape(key));
  lengthCache.set(key, solved);
  return solved;
}

// --- Assemblage -------------------------------------------------------------------------------

class MeshBuilder {
  readonly positions: number[] = [];
  readonly colors: number[] = [];
  readonly indices: number[] = [];
  vertex(point: Vec3, colour: Vec3): number {
    const index = this.positions.length / 3;
    this.positions.push(point[0], point[1], point[2]);
    this.colors.push(colour[0], colour[1], colour[2]);
    return index;
  }
  triangle(a: number, b: number, c: number) { this.indices.push(a, b, c); }
  quad(a: number, b: number, c: number, d: number) { this.triangle(a, b, c); this.triangle(a, c, d); }
}

/** Le stipe : un tube à section régulière dont le rayon est modulé par le réseau de losanges que
 *  laissent les bases de palmes coupées. C'est ce relief — et non une texture — qui distingue un
 *  stipe de palmier d'un cylindre marron. */
function buildTrunk(builder: MeshBuilder, shape: PalmShape, detail: PalmDetail) {
  const sides = TRUNK_SIDES[detail];
  const rings = TRUNK_RINGS[detail];
  const relief = detail !== "far";
  const rows: number[][] = [];
  for (let ring = 0; ring <= rings; ring += 1) {
    const t = ring / rings;
    const centre = trunkSpine(shape, t);
    // Empattement : un stipe s'évase au pied, là où il rejoint le sol.
    const flare = 1 + 0.28 * Math.exp(-t / 0.055);
    const radius = mix(shape.baseRadius, shape.topRadius, t) * flare;
    const row: number[] = [];
    for (let step = 0; step <= sides; step += 1) {
      const angle = (step / sides) * Math.PI * 2;
      const turn = step / sides;
      // Deux familles de spires croisées : leur produit dessine des losanges en relief.
      const first = (turn * SCAR_AROUND + t * SCAR_ALONG) % 1;
      const second = (SCAR_AROUND - turn * SCAR_AROUND + t * SCAR_ALONG) % 1;
      const bump = relief ? (1 - Math.abs(2 * first - 1)) * (1 - Math.abs(2 * second - 1)) : 0.45;
      const modulated = radius * (1 + SCAR_AMPLITUDE * (bump - 0.45)) * (t > 0.94 ? 1 + (t - 0.94) * 2.2 : 1);
      const point: Vec3 = [centre[0] + Math.cos(angle) * modulated, centre[1], centre[2] + Math.sin(angle) * modulated];
      const bark = blend(BARK_GROOVE, BARK_RIDGE, relief ? bump : 0.5);
      row.push(builder.vertex(point, blend(bark, BARK_CROWN, Math.max(0, t - 0.86) / 0.14)));
    }
    rows.push(row);
  }
  for (let ring = 0; ring < rings; ring += 1) {
    for (let step = 0; step < sides; step += 1) {
      builder.quad(rows[ring][step], rows[ring][step + 1], rows[ring + 1][step + 1], rows[ring + 1][step]);
    }
  }
}

/** Une palme, foliole par foliole. Au niveau « far », les folioles cèdent la place à un limbe plein
 *  qui suit exactement le même contour : la silhouette ne change pas, seul le nombre de triangles. */
function buildFrond(builder: MeshBuilder, frond: Frond, detail: PalmDetail) {
  const nodes = frond.nodes;
  const tint = blend(LEAF_BASE, LEAF_OLD, frond.age * 0.45);
  const tipTint = blend(LEAF_TIP, LEAF_OLD, frond.age * 0.55);
  const rachisTint = blend(RACHIS_COLOUR, LEAF_OLD, frond.age * 0.4);

  // Le rachis : un ruban étroit qui porte les folioles et reste visible entre elles.
  const left: number[] = [], right: number[] = [];
  for (const node of nodes) {
    const half = rachisHalfWidth(node.t);
    left.push(builder.vertex(addScaled(node.p, frond.side, half), rachisTint));
    right.push(builder.vertex(addScaled(node.p, frond.side, -half), rachisTint));
  }
  for (let k = 0; k < nodes.length - 1; k += 1) builder.quad(left[k], left[k + 1], right[k + 1], right[k]);

  if (detail === "far") {
    // Limbe plein : deux bandes qui joignent le rachis à la pointe des folioles.
    for (const sign of [1, -1]) {
      const outer: number[] = [];
      const inner: number[] = [];
      for (const node of nodes) {
        inner.push(builder.vertex(addScaled(node.p, frond.side, sign * rachisHalfWidth(node.t)), tint));
        outer.push(builder.vertex(addScaled(node.p, leafletDirection(node, frond.side, sign, LEAFLET_FOLD * 0.7), node.leaflet), blend(tint, tipTint, 0.7)));
      }
      for (let k = 0; k < nodes.length - 1; k += 1) {
        if (nodes[k].leaflet <= 0 && nodes[k + 1].leaflet <= 0) continue;
        if (sign > 0) builder.quad(inner[k], inner[k + 1], outer[k + 1], outer[k]);
        else builder.quad(inner[k], outer[k], outer[k + 1], inner[k + 1]);
      }
    }
    return;
  }

  for (const leaflet of frond.leaflets) {
    const a = builder.vertex(leaflet.root, tint);
    const b = builder.vertex(leaflet.rootNext, tint);
    const c = builder.vertex(leaflet.tipB, tipTint);
    const d = builder.vertex(leaflet.tipA, tipTint);
    if (leaflet.sign > 0) builder.quad(a, b, c, d); else builder.quad(a, d, c, b);
  }
}

/** Normales lissées par accumulation des normales de faces. Le stipe partage ses sommets d'un
 *  quadrilatère à l'autre et ressort donc lisse (le relief se lit dans l'ombrage) ; chaque foliole a
 *  ses propres sommets et reste facettée, ce qui est exactement ce qu'on veut d'une feuille. */
function computeNormals(positions: Float32Array, indices: ArrayLike<number>): Float32Array {
  const normals = new Float32Array(positions.length);
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i] * 3, b = indices[i + 1] * 3, c = indices[i + 2] * 3;
    const ux = positions[b] - positions[a], uy = positions[b + 1] - positions[a + 1], uz = positions[b + 2] - positions[a + 2];
    const vx = positions[c] - positions[a], vy = positions[c + 1] - positions[a + 1], vz = positions[c + 2] - positions[a + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    for (const offset of [a, b, c]) { normals[offset] += nx; normals[offset + 1] += ny; normals[offset + 2] += nz; }
  }
  for (let i = 0; i < normals.length; i += 3) {
    const length = Math.hypot(normals[i], normals[i + 1], normals[i + 2]);
    if (length > 0) { normals[i] /= length; normals[i + 1] /= length; normals[i + 2] /= length; }
    else normals[i + 1] = 1;
  }
  return normals;
}

const cache = new Map<string, PalmGeometryData>();

/**
 * La géométrie d'un palmier, à hauteur 1. Le résultat est mis en cache : les onze sujets de la
 * Villa Mimoun partagent trois variantes, donc au plus neuf géométries pour tout le jardin — c'est
 * ce partage, avec l'instanciation, qui tient le budget d'appels de dessin.
 */
export function buildPalm(variant: number, detail: PalmDetail): PalmGeometryData {
  const key = `${((variant % PALM_VARIANTS) + PALM_VARIANTS) % PALM_VARIANTS}:${detail}`;
  const known = cache.get(key);
  if (known) return known;

  const shape = palmShape(variant);
  const length = frondLength(variant);
  const builder = new MeshBuilder();
  buildTrunk(builder, shape, detail);
  for (const frond of crown(shape, length, RACHIS_NODES[detail])) buildFrond(builder, frond, detail);

  // Mise à l'échelle finale : la hauteur totale vaut 1, quelle que soit la variante, si bien qu'un
  // sujet se pose avec `scale = hauteur en mètres` et rien d'autre.
  const extent = crownExtent(shape, length);
  const factor = 1 / extent.height;
  const positions = new Float32Array(builder.positions.length);
  for (let i = 0; i < positions.length; i += 1) positions[i] = builder.positions[i] * factor;

  const vertices = positions.length / 3;
  const indices = vertices > 65535 ? new Uint32Array(builder.indices) : new Uint16Array(builder.indices);
  // Les cotes annoncées sont MESURÉES sur le maillage produit, jamais reprises des réglages : c'est
  // la seule façon qu'un contrôle de gabarit porte sur ce qui est réellement affiché.
  let crownRadius = 0, top = 0, trunkRadius = 0;
  for (let i = 0; i < positions.length; i += 3) {
    const distance = Math.hypot(positions[i], positions[i + 2]);
    crownRadius = Math.max(crownRadius, distance);
    top = Math.max(top, positions[i + 1]);
    if (positions[i + 1] < 0.02) trunkRadius = Math.max(trunkRadius, distance);
  }
  const data: PalmGeometryData = {
    positions,
    normals: computeNormals(positions, indices),
    colors: new Float32Array(builder.colors),
    indices,
    triangles: indices.length / 3,
    vertices,
    crownRadius,
    height: top,
    trunkDiameter: trunkRadius * 2,
  };
  cache.set(key, data);
  return data;
}
