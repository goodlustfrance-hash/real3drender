// RÉCUPÉRATION DES CLOISONS : CE QUE L'ENCRE A FAIT PERDRE, LA FONCTION LE RETROUVE.
//
// LE DÉFAUT
//
//   `isNeutralInk` (pdf-vector-walls.ts) écarte toute encre dont les canaux s'écartent de plus de
//   0x10 : un rouge « #c50000 » a un écart de 197, il n'est donc JAMAIS examiné. Sur la planche
//   Nighty Nine, les encres rouges portent près de 600 segments longs — et c'est précisément là que
//   vit une partie de la distribution intérieure. Ces cloisons n'étaient pas « ambiguës » : elles
//   n'étaient pas extraites du tout, et aucun parcours de confirmation ne pouvait donc les rattraper.
//
//   La règle de neutralité n'est pas fausse pour autant : elle protège contre une planche de
//   végétation ou de réseaux prise pour de la maçonnerie. On ne la supprime donc pas — on cesse de
//   lui faire dire le dernier mot. Elle redevient ce qu'elle aurait toujours dû être : un INDICE.
//
// CE QUE FAIT CE MODULE
//
//   Une passe ADDITIVE, après l'extraction principale, sur les traits qu'elle n'a pas consommés.
//   Elle ne modifie ni ne rejoue la passe existante : ce qui marchait continue de marcher à
//   l'identique, et rien de ce qu'elle a produit n'est touché.
//
//   Un candidat n'est retenu que sur des critères de FONCTION ARCHITECTURALE, jamais sur sa
//   couleur : se raccorde-t-il au gros œuvre ? sépare-t-il deux espaces que le dossier nomme
//   séparément ? a-t-il l'épaisseur d'une cloison ? Chaque cloison acceptée porte la raison qui l'a
//   fait accepter, chaque candidat écarté la raison qui l'a fait écarter.
//
// LA CONTRADICTION QUI SERT DE PREUVE (§3)
//
//   Le dossier nomme ses pièces. Si deux noms de pièces documentés tombent dans un même espace
//   OUVERT — c'est-à-dire qu'on peut aller de l'un à l'autre en ligne droite sans traverser un seul
//   mur extrait —, alors une séparation manque, nécessairement. Ce n'est pas une supposition : le
//   dossier affirme deux pièces là où la reconstruction n'en montre qu'une. On va donc chercher,
//   parmi les traits rejetés, celui qui coupe cette ligne.
//
//   Les surfaces des pièces ne servent JAMAIS à fabriquer de la géométrie. Seuls les NOMS servent,
//   et seulement à prouver qu'il manque quelque chose.
import type { Coordinate } from "../../types/index.ts";
import {
  MAX_PARTITION_THICKNESS_M, MIN_WALL_THICKNESS_M, MIN_WALL_LENGTH_M, PARTITION_JOIN_M,
  type ExtractedWall, type VectorSegment,
} from "./pdf-vector-walls.ts";

/** Raisons d'ACCEPTER. Vocabulaire fermé : une cloison sans raison n'existe pas. */
export type PartitionReason =
  | "connects_structural_walls"
  | "separates_labeled_spaces"
  | "closes_room_boundary"
  | "consistent_partition_thickness";

/** Raisons d'ÉCARTER. Fermé également : un candidat perdu sans motif est un élément omis en
 *  silence, ce que le produit s'interdit. */
export type PartitionRejectionReason =
  | "furniture_like"
  | "tile_grid"
  | "annotation"
  | "isolated_detail"
  | "no_structural_connectivity"
  | "already_extracted";

export interface RecoveredPartition {
  start: Coordinate;
  end: Coordinate;
  /** Épaisseur MESURÉE entre les deux faces, en mètres — jamais une valeur d'usage. */
  thickness: number;
  /** Encre du trait. Conservée pour la traçabilité, jamais utilisée pour décider. */
  colour: string;
  reasons: PartitionReason[];
}

export interface RejectedCandidate {
  start: Coordinate;
  end: Coordinate;
  colour: string;
  reason: PartitionRejectionReason;
}

export interface PartitionRecovery {
  recovered: RecoveredPartition[];
  rejected: RejectedCandidate[];
  /** Paires de noms de pièces qui, APRÈS récupération, restent dans un même espace ouvert : le
   *  dossier les distingue, la reconstruction non. C'est ce qui doit partir au parcours assisté
   *  plutôt que d'être passé sous silence. */
  unresolvedLabelPairs: Array<[string, string]>;
}

// --- SEUILS, TOUS REPRIS DE L'EXISTANT OU JUSTIFIÉS ICI -------------------------------------------
//
// Aucun n'est propre à Nighty Nine : ce sont des ordres de grandeur de bâtiment, et le module doit
// fonctionner tel quel sur une autre planche vectorielle.

/** Longueur minimale d'une cloison. En dessous, ce n'est pas une séparation d'espace : c'est un
 *  tableau de porte, un jambage ou un détail. */
const MIN_PARTITION_LENGTH_M = 0.6;
/** Un trait déjà expliqué par un mur extrait ne redevient pas un candidat. */
const ALREADY_EXTRACTED_M = 0.12;
/** Colinéarité : sinus de l'angle entre deux traits. ~1,7°, la tolérance d'un dessin. */
const COLLINEAR_SIN = 0.03;
/** Écart LATÉRAL admis pour que deux traits parallèles soient sur la MÊME ligne. Doit rester bien
 *  en dessous de la plus fine cloison (MIN_WALL_THICKNESS_M = 7 cm), sans quoi les deux faces d'un
 *  ouvrage seraient prises pour un seul trait. */
const COLLINEAR_OFFSET_M = 0.03;
/** Deux traits se touchent s'ils sont à moins de cela l'un de l'autre — même valeur que le
 *  raccordement de cloison déjà en vigueur. */
const JOIN_M = PARTITION_JOIN_M;
/** Un calepinage se reconnaît à sa RÉPÉTITION : plusieurs parallèles régulièrement espacés de moins
 *  qu'une cloison ne peut l'être. */
const TILE_REPEAT_MIN = 4;
/** Garde d'arrondi sur les bornes d'épaisseur : un millimètre, soit bien moins que l'écart entre
 *  deux épaisseurs d'ouvrage réelles. */
const THICKNESS_EPSILON_M = 0.001;
/** Un texte à moins de cela d'un trait court en fait une annotation, pas une cloison. */
const ANNOTATION_NEAR_M = 0.35;

const len = (a: Coordinate, b: Coordinate): number => Math.hypot(b.x - a.x, b.y - a.y);

function distanceToSegment(p: Coordinate, a: Coordinate, b: Coordinate): number {
  const dx = b.x - a.x, dy = b.y - a.y;
  const squared = dx * dx + dy * dy;
  if (squared === 0) return len(p, a);
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / squared));
  return len(p, { x: a.x + t * dx, y: a.y + t * dy });
}

/** Les deux segments se croisent-ils réellement (intersection propre) ? Sert à deux choses : savoir
 *  si une ligne entre deux étiquettes traverse un mur, et si un candidat coupe cette ligne. */
function crosses(a1: Coordinate, a2: Coordinate, b1: Coordinate, b2: Coordinate): boolean {
  const d = (p: Coordinate, q: Coordinate, r: Coordinate) => (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
  const d1 = d(b1, b2, a1), d2 = d(b1, b2, a2), d3 = d(a1, a2, b1), d4 = d(a1, a2, b2);
  return ((d1 > 0) !== (d2 > 0)) && ((d3 > 0) !== (d4 > 0));
}

interface Polyline { start: Coordinate; end: Coordinate; colour: string; length: number }

/** Fond les traits colinéaires et contigus de MÊME encre en polylignes : un mur dessiné en douze
 *  coups de plume reste un mur. */
function mergeCollinear(input: Polyline[]): Polyline[] {
  const out: Polyline[] = [];
  const taken = new Set<number>();
  for (let i = 0; i < input.length; i += 1) {
    if (taken.has(i)) continue;
    let current = input[i];
    taken.add(i);
    let grew = true;
    while (grew) {
      grew = false;
      for (let j = 0; j < input.length; j += 1) {
        if (taken.has(j)) continue;
        const other = input[j];
        if (other.colour !== current.colour) continue;
        const ux = (current.end.x - current.start.x) / current.length;
        const uy = (current.end.y - current.start.y) / current.length;
        const vx = (other.end.x - other.start.x) / other.length;
        const vy = (other.end.y - other.start.y) / other.length;
        if (Math.abs(ux * vy - uy * vx) > COLLINEAR_SIN) continue;
        // PARALLÈLE N'EST PAS COLINÉAIRE, et la distinction décide de tout ici. Les deux faces
        // d'une cloison de 10 cm sont parallèles ET leurs extrémités sont à moins de 25 cm l'une de
        // l'autre : sans ce contrôle, elles étaient FONDUES en un seul trait, et la paire qui prouve
        // le mur était détruite avant d'avoir pu être appariée. C'est ce qui faisait disparaître
        // toute la distribution en encre rouge, dont les faces sortent pourtant par paires
        // (3,90 / 3,90 · 3,76 / 3,76 · 3,10 / 3,10 m) sur la planche mesurée.
        const offLine = Math.max(
          Math.abs((other.start.x - current.start.x) * uy - (other.start.y - current.start.y) * ux),
          Math.abs((other.end.x - current.start.x) * uy - (other.end.y - current.start.y) * ux),
        );
        if (offLine > COLLINEAR_OFFSET_M) continue;
        const touching = [current.start, current.end].some((p) => [other.start, other.end].some((q) => len(p, q) <= JOIN_M));
        if (!touching) continue;
        const points = [current.start, current.end, other.start, other.end];
        let best: [Coordinate, Coordinate] = [points[0], points[1]];
        let bestLength = -1;
        for (const p of points) for (const q of points) { const d = len(p, q); if (d > bestLength) { bestLength = d; best = [p, q]; } }
        current = { start: best[0], end: best[1], colour: current.colour, length: bestLength };
        taken.add(j);
        grew = true;
      }
    }
    out.push(current);
  }
  return out;
}

/** Deux polylignes parallèles, en regard, écartées d'une épaisseur de cloison : les deux faces d'un
 *  même ouvrage. C'est la signature d'un mur, et elle ne dépend d'aucune couleur. */
function pairFaces(lines: Polyline[]): Array<{ axis: [Coordinate, Coordinate]; thickness: number; colour: string }> {
  const bands: Array<{ axis: [Coordinate, Coordinate]; thickness: number; colour: string }> = [];
  const used = new Set<number>();
  for (let i = 0; i < lines.length; i += 1) {
    if (used.has(i)) continue;
    const a = lines[i];
    const ux = (a.end.x - a.start.x) / a.length, uy = (a.end.y - a.start.y) / a.length;
    for (let j = i + 1; j < lines.length; j += 1) {
      if (used.has(j)) continue;
      const b = lines[j];
      // MÊME PLUME POUR LES DEUX FACES. La couleur ne DÉCIDE toujours rien — aucune encre n'est
      // acceptée ni refusée pour ce qu'elle est — mais un ouvrage se dessine d'un seul trait de
      // plume, et apparier deux encres différentes laissait un trait gris voisin consommer la face
      // d'une cloison rouge avant que sa vraie jumelle ne soit examinée. Constaté sur la planche :
      // les faces rouges sortent par paires (3,90/3,90 · 3,76/3,76) et n'étaient jamais appariées.
      if (b.colour !== a.colour) continue;
      const vx = (b.end.x - b.start.x) / b.length, vy = (b.end.y - b.start.y) / b.length;
      if (Math.abs(ux * vy - uy * vx) > COLLINEAR_SIN) continue;
      // ÉCART PERPENDICULAIRE, pas distance au segment. Les deux faces d'un ouvrage ont rarement la
      // même longueur : l'une déborde l'autre. Mesurée au segment, la distance depuis un point qui
      // dépasse vaut √(épaisseur² + débord²) — une cloison de 7 cm dont une face dépasse de 30 cm
      // ressortait à 31 cm et sortait des bornes d'épaisseur. Pour deux parallèles, la seule mesure
      // qui a un sens est la distance à la DROITE porteuse.
      const gap = Math.abs((b.start.x - a.start.x) * uy - (b.start.y - a.start.y) * ux);
      // TOLÉRANCE D'UN MILLIMÈTRE SUR LA BORNE BASSE, et elle n'est pas cosmétique : la
      // distribution en encre rouge de la planche mesurée fait EXACTEMENT 7 cm, soit la valeur de
      // MIN_WALL_THICKNESS_M. Mesurée en points puis convertie, elle ressort à 0,069999… et tombait
      // du mauvais côté d'une comparaison stricte. Une cloison de doublage de 7 cm est un ouvrage
      // courant : la refuser sur un arrondi flottant faisait disparaître toute une distribution.
      if (gap < MIN_WALL_THICKNESS_M - THICKNESS_EPSILON_M || gap > MAX_PARTITION_THICKNESS_M) continue;
      // En regard, et pas simplement parallèles à l'autre bout de la planche : leurs projections
      // doivent se recouvrir sur une longueur utile.
      const project = (p: Coordinate) => (p.x - a.start.x) * ux + (p.y - a.start.y) * uy;
      const overlap = Math.min(a.length, Math.max(project(b.start), project(b.end))) - Math.max(0, Math.min(project(b.start), project(b.end)));
      if (overlap < MIN_PARTITION_LENGTH_M) continue;
      // L'AXE EST BORNÉ AU RECOUVREMENT, pas à la moyenne des extrémités. Les deux faces d'un
      // ouvrage ont rarement la même longueur : moyenner des extrémités décalées produit un axe qui
      // DÉPASSE l'ouvrage réel des deux côtés — il ne bute alors plus sur les murs qu'il rejoint, et
      // la cloison est refusée faute de raccordement. On prend donc l'intervalle commun aux deux
      // faces, projeté sur la direction de l'ouvrage, et on le décale d'une demi-épaisseur.
      const from = Math.max(0, Math.min(project(b.start), project(b.end)));
      const to = Math.min(a.length, Math.max(project(b.start), project(b.end)));
      const half = gap / 2;
      // Normale unitaire, orientée du côté de la seconde face : l'axe passe entre les deux.
      const side = Math.sign((b.start.x - a.start.x) * uy - (b.start.y - a.start.y) * ux) || 1;
      const nx = uy * side * half, ny = -ux * side * half;
      const at = (distance: number): Coordinate => ({ x: a.start.x + ux * distance + nx, y: a.start.y + uy * distance + ny });
      bands.push({ axis: [at(from), at(to)], thickness: gap, colour: a.colour });
      used.add(i); used.add(j);
      break;
    }
  }
  return bands;
}

/** Longueur maximale d'un nom de pièce. « Salle de bain » tient, « Document interdit à la
 *  reproduction… » non : au-delà, c'est une phrase, donc un cartouche ou une mention légale. */
const MAX_SPACE_LABEL_CHARS = 24;

/** Un nom de pièce : du texte court, pas une cote ni une mention de cartouche. Générique — AUCUNE
 *  liste de pièces n'est écrite ici, le moteur doit fonctionner tel quel sur une autre planche (§7).
 *
 *  Les exclusions viennent de ce qu'on a RÉELLEMENT lu sur une planche d'architecte : le cartouche
 *  porte des adresses, des téléphones, des courriels, des mentions de droits et des échelles. Aucun
 *  n'est un nom de pièce, et tous se reconnaissent à leur ponctuation ou à leur longueur. */
export function looksLikeSpaceLabel(text: string): boolean {
  const trimmed = text.trim();
  if (trimmed.length < 3 || trimmed.length > MAX_SPACE_LABEL_CHARS) return false;
  if (/^\d/.test(trimmed)) return false;
  if (/m²|m2|^[\d.,\s×x+-]+$/i.test(trimmed)) return false;
  // UNE COTE N'EST PAS UN NOM DE PIÈCE. Une planche d'architecte pose, DANS ses pièces, des
  // annotations chiffrées : « HSP 2.50 » (hauteur sous plafond), « All 0.90 vr » (allège),
  // « Bar Ht fini 1.17 », « -0.07 sol brut ». Prises pour des noms de pièces, elles inventaient des
  // contradictions entre deux mesures posées dans la MÊME pièce. Le discriminant est le nombre
  // DÉCIMAL : une mesure en porte un, « Chambre 1 » ou « Chambre 2 » n'en portent pas.
  if (/\d+[.,]\d/.test(trimmed)) return false;
  // Deux-points, arobase, adresse web, symbole de droits, téléphone : vocabulaire de cartouche.
  if (/[:@©®]|www\.|\bhttp|\d{2}[ .]\d{2}[ .]\d{2}/i.test(trimmed)) return false;
  // UN NOM DE PIÈCE COMMENCE PAR UNE MAJUSCULE. « Cuisine », « Sdb », « Hall d'entrée »,
  // « Chambre 2 » — toutes les planches le font. Un mot entièrement en minuscules est un morceau de
  // phrase que l'extraction de texte a coupé (« isolante », « ème » relevés sur celle-ci), et deux
  // morceaux de phrase posés dans deux pièces inventaient une contradiction qui n'existe pas.
  if (trimmed === trimmed.toLowerCase()) return false;
  return /[A-Za-zÀ-ÖØ-öø-ÿ]{3,}/.test(trimmed);
}

/** Peut-on aller d'un point à l'autre en ligne droite sans traverser un seul mur ? Si oui, les deux
 *  étiquettes sont dans le MÊME espace ouvert. */
function openBetween(a: Coordinate, b: Coordinate, walls: Array<{ start: Coordinate; end: Coordinate }>): boolean {
  return !walls.some((wall) => crosses(a, b, wall.start, wall.end));
}

export function recoverPartitions(input: {
  /** Tous les traits de la page, en POINTS. */
  segments: VectorSegment[];
  /** Murs déjà extraits, en mètres. */
  walls: ExtractedWall[];
  /** Textes de la page, en POINTS. */
  texts: Array<{ text: string; x: number; y: number }>;
  metresPerPoint: number;
}): PartitionRecovery {
  const scale = input.metresPerPoint;
  const walls = input.walls.map((wall) => ({ start: wall.start, end: wall.end }));

  // UN NOM DE PIÈCE EST DANS LE BÂTIMENT. C'est le critère qui écarte le cartouche, les mentions
  // légales et le bloc d'adresse — tous posés À CÔTÉ du plan, jamais dedans. Générique et
  // indiscutable : l'enveloppe est celle des murs qu'on vient d'extraire.
  const xs = walls.flatMap((wall) => [wall.start.x, wall.end.x]);
  const ys = walls.flatMap((wall) => [wall.start.y, wall.end.y]);
  const inside = xs.length > 0
    ? { minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys) }
    : null;
  const withinEnvelope = (point: Coordinate): boolean =>
    inside !== null && point.x >= inside.minX && point.x <= inside.maxX && point.y >= inside.minY && point.y <= inside.maxY;

  const labels = input.texts
    .filter((entry) => looksLikeSpaceLabel(entry.text))
    .map((entry) => ({ text: entry.text.trim(), point: { x: entry.x * scale, y: entry.y * scale } }))
    .filter((entry) => withinEnvelope(entry.point));

  // Les paires de pièces que le dossier distingue mais que la reconstruction laisse ensemble.
  const contradictions: Array<{ a: typeof labels[number]; b: typeof labels[number] }> = [];
  for (let i = 0; i < labels.length; i += 1) {
    for (let j = i + 1; j < labels.length; j += 1) {
      if (labels[i].text.toLowerCase() === labels[j].text.toLowerCase()) continue;
      if (openBetween(labels[i].point, labels[j].point, walls)) contradictions.push({ a: labels[i], b: labels[j] });
    }
  }

  // Traits candidats : ceux qu'aucun mur extrait n'explique déjà.
  const rejected: RejectedCandidate[] = [];
  const raw: Polyline[] = [];
  for (const segment of input.segments) {
    const start = { x: segment.ax * scale, y: segment.ay * scale };
    const end = { x: segment.bx * scale, y: segment.by * scale };
    const length = len(start, end);
    if (length < MIN_WALL_LENGTH_M) continue;
    const explained = walls.some((wall) =>
      distanceToSegment(start, wall.start, wall.end) <= ALREADY_EXTRACTED_M &&
      distanceToSegment(end, wall.start, wall.end) <= ALREADY_EXTRACTED_M);
    if (explained) { rejected.push({ start, end, colour: segment.colour, reason: "already_extracted" }); continue; }
    raw.push({ start, end, colour: segment.colour, length });
  }

  const lines = mergeCollinear(raw).filter((line) => {
    if (line.length >= MIN_PARTITION_LENGTH_M) return true;
    rejected.push({ start: line.start, end: line.end, colour: line.colour, reason: "isolated_detail" });
    return false;
  });

  // CALEPINAGE : une famille de parallèles régulièrement espacés de moins qu'une cloison. Écartée
  // AVANT l'appariement de faces, sinon deux lames voisines formeraient une fausse cloison fine.
  const tiled = new Set<number>();
  for (let i = 0; i < lines.length; i += 1) {
    const a = lines[i];
    const ux = (a.end.x - a.start.x) / a.length, uy = (a.end.y - a.start.y) / a.length;
    const siblings = lines.filter((b, j) => {
      if (j === i) return false;
      const vx = (b.end.x - b.start.x) / b.length, vy = (b.end.y - b.start.y) / b.length;
      if (Math.abs(ux * vy - uy * vx) > COLLINEAR_SIN) return false;
      // Fenêtre de comptage : l'épaisseur d'une cloison. Un ouvrage réel n'a qu'UNE face jumelle
      // dans cette fenêtre ; un calepinage en a plusieurs, c'est toute la différence. Comptée plus
      // étroit (à la seule épaisseur minimale), une trame de 5 cm ne montrait que deux voisines et
      // passait pour de la maçonnerie.
      const gap = distanceToSegment(b.start, a.start, a.end);
      return gap > 0 && gap <= MAX_PARTITION_THICKNESS_M;
    });
    if (siblings.length >= TILE_REPEAT_MIN) tiled.add(i);
  }
  const survivors = lines.filter((line, index) => {
    if (!tiled.has(index)) return true;
    rejected.push({ start: line.start, end: line.end, colour: line.colour, reason: "tile_grid" });
    return false;
  });

  // ANNOTATION : un trait court collé à un texte est un trait de rappel, pas un ouvrage.
  const notAnnotations = survivors.filter((line) => {
    const near = input.texts.some((entry) =>
      distanceToSegment({ x: entry.x * scale, y: entry.y * scale }, line.start, line.end) <= ANNOTATION_NEAR_M);
    if (near && line.length < MIN_PARTITION_LENGTH_M * 2) {
      rejected.push({ start: line.start, end: line.end, colour: line.colour, reason: "annotation" });
      return false;
    }
    return true;
  });

  // APPARIEMENT DES FACES. Un mur se dessine à deux faces parallèles ; un trait seul n'en est pas
  // un. Les traits restés célibataires ne disparaissent pas en silence pour autant : ils sortent
  // avec un motif, comme tous les autres écartés.
  const bands = pairFaces(notAnnotations);
  const banded = new Set<string>();
  for (const band of bands) banded.add(`${band.axis[0].x},${band.axis[0].y}`);
  for (const line of notAnnotations) {
    const paired = bands.some((band) =>
      distanceToSegment(line.start, band.axis[0], band.axis[1]) <= MAX_PARTITION_THICKNESS_M &&
      distanceToSegment(line.end, band.axis[0], band.axis[1]) <= MAX_PARTITION_THICKNESS_M);
    if (!paired) rejected.push({ start: line.start, end: line.end, colour: line.colour, reason: "isolated_detail" });
  }

  const recovered: RecoveredPartition[] = [];
  for (const band of bands) {
    const [start, end] = band.axis;
    // L'AXE LUI-MÊME doit mesurer une cloison. Deux faces qui ne se recouvrent que sur trente
    // centimètres produisent un axe de trente centimètres : ce n'est pas une séparation d'espace,
    // c'est un tableau de porte. Constaté sur la planche, où une « cloison » de 0,30 m est sortie.
    if (len(start, end) < MIN_PARTITION_LENGTH_M) {
      rejected.push({ start, end, colour: band.colour, reason: "isolated_detail" });
      continue;
    }
    const reasons: PartitionReason[] = ["consistent_partition_thickness"];

    // RACCORDEMENT AU GROS ŒUVRE : c'est le critère qui sépare une cloison d'un meuble. Un meuble
    // ne se raccorde à rien ; une cloison bute sur un mur, ou sur une autre cloison déjà retenue.
    const anchors = [...walls, ...recovered.map((item) => ({ start: item.start, end: item.end }))];
    const attached = [start, end].filter((point) => anchors.some((wall) => distanceToSegment(point, wall.start, wall.end) <= JOIN_M)).length;
    if (attached === 0) {
      rejected.push({ start, end, colour: band.colour, reason: "no_structural_connectivity" });
      continue;
    }
    if (attached === 2) reasons.push("connects_structural_walls");

    // SÉPARATION D'ESPACES NOMMÉS : la contradiction du dossier, résolue par ce trait précisément.
    const separates = contradictions.some((pair) => crosses(pair.a.point, pair.b.point, start, end));
    if (separates) reasons.push("separates_labeled_spaces");

    // Rattaché par UN seul bout et ne séparant rien de documenté : c'est le profil d'un meuble
    // adossé à un mur. On l'écarte — mieux vaut le laisser au parcours assisté que d'inventer une
    // cloison là où le dossier ne montre qu'un plan de travail.
    if (attached < 2 && !separates) {
      rejected.push({ start, end, colour: band.colour, reason: "furniture_like" });
      continue;
    }
    if (attached === 2 && separates) reasons.push("closes_room_boundary");
    recovered.push({ start, end, thickness: band.thickness, colour: band.colour, reasons });
  }

  // Ce qui reste contradictoire APRÈS récupération : le dossier le dit, la 3D ne le montre pas.
  const withRecovered = [...walls, ...recovered.map((item) => ({ start: item.start, end: item.end }))];
  const unresolvedLabelPairs: Array<[string, string]> = [];
  for (const pair of contradictions) {
    if (openBetween(pair.a.point, pair.b.point, withRecovered)) unresolvedLabelPairs.push([pair.a.text, pair.b.text]);
  }

  return { recovered, rejected, unresolvedLabelPairs };
}
