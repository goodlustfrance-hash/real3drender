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
  MAX_PARTITION_THICKNESS_M, MAX_WALL_THICKNESS_M, MIN_WALL_THICKNESS_M, MIN_WALL_LENGTH_M, PARTITION_JOIN_M,
  enclosedRoomsFromWalls, VECTOR_CLOSURE,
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

/** POURQUOI UN ESPACE DOCUMENTÉ N'EST PAS REPRÉSENTÉ (§9). Vocabulaire fermé : « non détecté »
 *  n'en fait pas partie — ce n'est pas une raison, c'est un constat. */
export type SpaceGapReason =
  /** Aucun trait du dessin ne passe entre ce nom et celui qui partage son espace. */
  | "boundary_not_found"
  /** Des traits existent le long de la séparation, mais aucun ne referme l'espace. */
  | "ambiguous_partition"
  /** Le nom est posé HORS de l'emprise dessinée : il ne décrit pas un espace de ce plan. */
  | "exterior_space"
  /** Le nom est dans l'emprise du plan, mais aucun espace clos ne le contient. La reconstruction ne
   *  referme rien là — soit l'espace est ouvert par nature (terrasse, porche, auvent), soit une
   *  limite manque. La géométrie seule ne permet pas de trancher entre les deux, et ce module ne
   *  tranche donc pas : il dit ce qu'il sait. */
  | "unresolved_geometry";

/** CE QUE LE DOSSIER NOMME, ET CE QUE LA RECONSTRUCTION EN MONTRE. Une ligne par nom de pièce lu
 *  sur la planche : dans quel espace clos il tombe, et — s'il n'y est pas seul — pourquoi. */
export interface DocumentedSpace {
  label: string;
  point: Coordinate;
  /** Niveau où ce nom est écrit. Absent sur les fiches d'avant le relevé par niveau : la position
   *  suffit alors à trancher, un nom ne tombant que dans les pièces d'un seul niveau. */
  levelId?: string;
  /** Espace clos qui contient ce nom, `null` quand il n'y en a aucun. */
  spaceId: string | null;
  /** Vrai quand ce nom est SEUL dans son espace : la pièce est réellement représentée. */
  represented: boolean;
  /** Les autres noms qui partagent le même espace clos. */
  sharedWith: string[];
  reason: SpaceGapReason | null;
}

/** LES TROIS SORTS D'UN CANDIDAT DE CLOISON (§2 du ticket « corrections assistées »).
 *
 *  Jusqu'ici il n'y en avait que deux : retenu, ou écarté. Or entre « prouvé » et « bruit » il
 *  existe une troisième situation, et c'est la plus fréquente sur une planche réelle : un trait
 *  BIEN DESSINÉ, raccordé au gros œuvre, à l'épaisseur d'une cloison, qui passe entre deux pièces
 *  que le dossier nomme séparément — mais qui ne referme pas l'espace à lui seul. Le refuser en
 *  silence, c'est jeter la meilleure information qu'on ait. Le poser d'office, c'est inventer.
 *  On le PROPOSE. */
export type PartitionStatus = "AUTO_ACCEPTED" | "USER_CONFIRMATION_REQUIRED" | "REJECTED";

/** UNE SÉPARATION PROPOSÉE À LA CONFIRMATION. Elle ne porte que de la géométrie RÉELLEMENT
 *  DESSINÉE : `source` est le trait tel qu'il figure dans le PDF, `start`/`end` ce même trait une
 *  fois raccordé aux ouvrages qu'il rejoint. Rien n'est inventé entre deux étiquettes. */
export interface PartitionSuggestion {
  /** Signature GÉOMÉTRIQUE, pas un rang : une décision doit survivre à une reconstruction qui
   *  renumérote tout. Deux imports du même dossier donnent la même signature. */
  id: string;
  start: Coordinate;
  end: Coordinate;
  thickness: number;
  colour: string;
  /** Le trait source, avant raccordement — c'est lui qu'on montre à l'utilisateur (§4). */
  source: { start: Coordinate; end: Coordinate };
  /** Les deux espaces documentés que cette séparation distinguerait. Les noms viennent des
   *  étiquettes du dossier, jamais d'une liste écrite dans le code. */
  separates: [string, string];
  status: "USER_CONFIRMATION_REQUIRED";
  /** Preuves réunies, dans le vocabulaire fermé des raisons d'accepter. */
  evidence: PartitionReason[];
}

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

/** LES ÉTAPES DU PIPELINE, dans l'ordre. Chaque candidat porte la dernière qu'il a ATTEINTE : une
 *  cloison qui disparaît se lit donc « rejetée à l'étape X par la fonction Y, motif Z », jamais
 *  « écartée en amont ». C'est la seule façon de corriger la RÈGLE responsable plutôt que d'ajouter
 *  un seuil de plus. */
export type PartitionStage =
  | "primitive"
  | "merge"
  | "tile_filter"
  | "annotation_filter"
  | "face_pairing"
  | "documented_gap"
  | "axis_length"
  | "connectivity"
  | "accepted";

export const PARTITION_STAGES: PartitionStage[] = [
  "primitive", "merge", "tile_filter", "annotation_filter", "face_pairing", "documented_gap", "axis_length", "connectivity", "accepted",
];

/** Le parcours d'UN candidat, de la primitive PDF à la cloison canonique — ou à l'endroit exact où
 *  il est mort. */
export interface CandidateJourney {
  start: Coordinate;
  end: Coordinate;
  colour: string;
  length: number;
  /** Dernière étape atteinte. */
  stage: PartitionStage;
  /** Fonction qui l'a écarté. `null` quand il est retenu. */
  rejectedIn: string | null;
  reason: PartitionRejectionReason | null;
  /** La mesure qui a tranché, en clair — « écart 0,31 m hors bornes [0,07 ; 0,15] ». */
  detail: string;
}

export interface PartitionRecovery {
  recovered: RecoveredPartition[];
  rejected: RejectedCandidate[];
  /** Paires de noms de pièces qui, APRÈS récupération, restent dans un même espace ouvert : le
   *  dossier les distingue, la reconstruction non. C'est ce qui doit partir au parcours assisté
   *  plutôt que d'être passé sous silence. */
  unresolvedLabelPairs: Array<[string, string]>;
  /** Le parcours de CHAQUE candidat, étape par étape (§2). Sert au diagnostic et aux tests : une
   *  cloison qui n'arrive pas au bout doit pouvoir être nommée avec sa cause. */
  journeys: CandidateJourney[];
  /** Séparations PLAUSIBLES mais pas prouvées, à faire confirmer (§1-§3). Ordonnées : la plus
   *  probante d'abord. Volontairement PEU NOMBREUSES — quatre bonnes questions valent mieux que
   *  cinquante segments à trier. */
  suggestions: PartitionSuggestion[];
  /** Les noms de pièces lus DANS le bâtiment, avec leur position en mètres. Ils ne fabriquent
   *  aucune géométrie : ils servent à vérifier ce qui a été reconstruit (voir
   *  diagnoseDocumentedSpaces). */
  spaceLabels: Array<{ text: string; point: Coordinate }>;
  /** Combien de candidats ont atteint chaque étape. */
  stageCounts: Record<PartitionStage, number>;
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
/** Combien de traits au plus sont ESSAYÉS pour résoudre une contradiction du dossier. Chaque essai
 *  relance le calcul des espaces clos ; au-delà, c'est que le dessin ne tranche pas, et la question
 *  revient à l'utilisateur. Ce n'est pas un critère de sélection — seulement une borne de calcul. */
const MAX_GAP_CANDIDATES = 8;
/** Combien de séparations au plus sont proposées à la confirmation. Une correction assistée n'a de
 *  valeur que si elle reste courte : au-delà, l'utilisateur ne trie plus, il abandonne. */
const MAX_SUGGESTIONS = 6;

/** UNE CLOISON SUIT LA TRAME DU BÂTIMENT (§5 : ne pas proposer de bruit).
 *
 *  Le piège mesuré sur la planche : une ligne de FAÎTAGE. Elle est bien dessinée, elle se raccorde
 *  au gros œuvre par ses deux abouts, elle passe entre « Chambre 2 » et « Chambre 3 » — elle réunit
 *  donc toutes les preuves qu'on sait vérifier, et elle est pourtant une arête de toiture, pas une
 *  cloison. La proposer, c'est poser une mauvaise question ; l'accepter faisait perdre une pièce.
 *
 *  Ce qui la trahit n'est ni sa longueur ni son angle en degrés, mais le fait qu'AUCUNE MAÇONNERIE
 *  du plan ne va dans cette direction. Une cloison intérieure, elle, suit la trame que le bâtiment
 *  emploie déjà. La règle se lit donc sur le dessin lui-même : la direction du candidat doit être
 *  celle d'un mur MESURÉ au moins aussi long que lui. Aucune valeur n'est écrite ici — le seuil est
 *  le candidat lui-même, et un plan aux murs obliques valide ses propres obliques. */
function followsStructuralGrid(
  start: Coordinate, end: Coordinate,
  walls: Array<{ start: Coordinate; end: Coordinate }>,
): boolean {
  const length = len(start, end);
  if (length === 0) return false;
  const ux = (end.x - start.x) / length, uy = (end.y - start.y) / length;
  return walls.some((wall) => {
    const wallLength = len(wall.start, wall.end);
    if (wallLength < length) return false;
    const vx = (wall.end.x - wall.start.x) / wallLength, vy = (wall.end.y - wall.start.y) / wallLength;
    return Math.abs(ux * vy - uy * vx) <= COLLINEAR_SIN;
  });
}

/** Signature géométrique d'une séparation, au centimètre. Indépendante du sens de parcours : le
 *  même ouvrage lu à l'endroit ou à l'envers donne la même signature. */
export function suggestionSignature(start: Coordinate, end: Coordinate): string {
  const at = (point: Coordinate) => `${Math.round(point.x * 100)},${Math.round(point.y * 100)}`;
  return [at(start), at(end)].sort().join("|");
}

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

/** UN TRAIT, ET LES PLUMES QUI L'ONT TRACÉ.
 *
 *  Une planche d'architecte repasse ses traits : sur celle-ci, 391 positions sont dessinées DEUX
 *  FOIS ou plus, dans des encres voisines mais distinctes (« #b20000 » puis « #c50000 » : 187 fois).
 *  Tant qu'un trait ne portait qu'UNE encre, le même trait revenait deux fois dans la liste, et deux
 *  dégâts s'ensuivaient : ses deux copies passaient pour deux cloisons parallèles et gonflaient le
 *  comptage de calepinage jusqu'à faire écarter de vrais refends ; et la règle « les deux faces d'un
 *  ouvrage viennent de la même plume » ne s'appliquait plus, puisque la face gardée pouvait être la
 *  copie rouge sombre quand sa jumelle était restée rouge vif.
 *
 *  Un trait repassé reste UN trait : c'est une identité géométrique, pas une question de couleur. */
interface Polyline { start: Coordinate; end: Coordinate; inks: string[]; length: number }

/** Deux traits sont LE MÊME trait repassé quand leurs abouts coïncident. La tolérance est celle du
 *  dessin (2 cm), donc très en dessous de la plus fine cloison (7 cm) : deux FACES d'un ouvrage ne
 *  peuvent jamais être confondues avec un trait repassé. */
const DUPLICATE_M = 0.02;

const sameInk = (a: Polyline, b: Polyline): boolean => a.inks.some((ink) => b.inks.includes(ink));
const unionInks = (a: Polyline, b: Polyline): string[] => [...new Set([...a.inks, ...b.inks])];

/** Fond les traits REPASSÉS — même position, encres différentes — en un seul, qui porte toutes les
 *  plumes. Sans cela, la même ligne comptait plusieurs fois dans tout ce qui suit. */
function fuseDuplicates(input: Polyline[]): Polyline[] {
  const out: Polyline[] = [];
  for (const line of input) {
    const twin = out.find((kept) =>
      (len(kept.start, line.start) <= DUPLICATE_M && len(kept.end, line.end) <= DUPLICATE_M) ||
      (len(kept.start, line.end) <= DUPLICATE_M && len(kept.end, line.start) <= DUPLICATE_M));
    if (twin) twin.inks = unionInks(twin, line);
    else out.push({ ...line, inks: [...line.inks] });
  }
  return out;
}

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
        if (!sameInk(current, other)) continue;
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
        current = { start: best[0], end: best[1], inks: unionInks(current, other), length: bestLength };
        taken.add(j);
        grew = true;
      }
    }
    out.push(current);
  }
  return out;
}

/** TOLÉRANCE DE RACCORDEMENT À UN MUR, dérivée de l'ouvrage rencontré (§3) : la face dessinée d'une
 *  cloison s'arrête sur la FACE du mur qu'elle rejoint, alors que l'axe canonique doit atteindre son
 *  AXE. L'écart vaut donc au plus la demi-épaisseur de ce mur, plus la tolérance de raccordement
 *  déjà en vigueur. Dérivée, jamais choisie pour une planche particulière. */
function snapReach(wallThickness: number | undefined): number {
  return (wallThickness ?? MAX_WALL_THICKNESS_M) / 2 + JOIN_M;
}

interface Anchor { start: Coordinate; end: Coordinate; thickness?: number }

/** Point d'intersection de deux DROITES portées par deux segments, ou `null` si elles sont
 *  parallèles. Sert à poser l'about d'une cloison exactement sur l'axe du mur qu'elle rejoint. */
function lineIntersection(a1: Coordinate, a2: Coordinate, b1: Coordinate, b2: Coordinate): Coordinate | null {
  const ax = a2.x - a1.x, ay = a2.y - a1.y, bx = b2.x - b1.x, by = b2.y - b1.y;
  const denominator = ax * by - ay * bx;
  if (Math.abs(denominator) < 1e-9) return null;
  const t = ((b1.x - a1.x) * by - (b1.y - a1.y) * bx) / denominator;
  return { x: a1.x + ax * t, y: a1.y + ay * t };
}

/** RACCORDE L'AXE D'UNE CLOISON AUX OUVRAGES QU'ELLE REJOINT (§3, §4).
 *
 *  Une cloison intérieure n'a aucune raison de finir exactement sur l'axe du mur qu'elle rejoint :
 *  ses deux faces s'arrêtent sur la FACE de ce mur, et l'about dessiné manque donc l'axe d'une
 *  demi-épaisseur. Symétriquement, deux faces de longueurs inégales donnent un axe qui DÉPASSE
 *  l'ouvrage. Dans les deux cas l'about est faux de quelques centimètres — et c'est assez pour que
 *  le graphe ne se ferme pas, donc pour qu'aucune pièce ne soit détectée.
 *
 *  On pose donc chaque about SUR l'axe de l'ouvrage rencontré, en T comme en L, en allongeant ou en
 *  raccourcissant selon le cas. Aucun about n'est déplacé s'il ne rencontre rien : on ne fabrique
 *  pas un raccordement qui n'existe pas. Pure. */
function snapAxis(axis: [Coordinate, Coordinate], anchors: Anchor[]): [Coordinate, Coordinate] {
  const [a, b] = axis;
  const snapEnd = (point: Coordinate, other: Coordinate): Coordinate => {
    let best: Coordinate | null = null, bestDistance = Infinity;
    for (const anchor of anchors) {
      const reach = snapReach(anchor.thickness);
      if (distanceToSegment(point, anchor.start, anchor.end) > reach) continue;
      const hit = lineIntersection(a, b, anchor.start, anchor.end);
      if (!hit) continue;
      const moved = len(point, hit);
      // On ne se raccorde qu'à portée, et jamais en traversant la cloison de part en part : un
      // about ne saute pas par-dessus l'autre extrémité.
      if (moved > reach || moved >= len(point, other)) continue;
      if (moved < bestDistance) { bestDistance = moved; best = hit; }
    }
    return best ?? point;
  };
  return [snapEnd(a, b), snapEnd(b, a)];
}

interface FaceBand {
  axis: [Coordinate, Coordinate];
  thickness: number;
  colour: string;
  /** Rang des deux faces dans la liste d'entrée : sert à dire QUELLES primitives ont formé la
   *  cloison, et lesquelles sont restées célibataires. */
  faces: [number, number];
}

/** Deux polylignes parallèles, en regard, écartées d'une épaisseur de cloison : les deux faces d'un
 *  même ouvrage. C'est la signature d'un mur, et elle ne dépend d'aucune couleur. */
function pairFaces(lines: Polyline[]): FaceBand[] {
  const bands: FaceBand[] = [];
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
      // « MÊME PLUME » se lit sur l'ENSEMBLE des encres du trait, pas sur une seule : un trait
      // repassé en porte plusieurs, et n'a pas cessé pour autant d'être la face de son ouvrage.
      if (!sameInk(a, b)) continue;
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
      const b0 = Math.min(project(b.start), project(b.end)), b1 = Math.max(project(b.start), project(b.end));
      const overlap = Math.min(a.length, b1) - Math.max(0, b0);
      if (overlap < MIN_PARTITION_LENGTH_M) continue;
      // L'AXE PREND L'ÉTENDUE ARCHITECTURALE RÉELLE : l'UNION des deux faces, pas leur seule partie
      // commune (§4). Les deux faces d'un ouvrage sont rarement de même longueur — l'une s'arrête au
      // droit d'un jambage, l'autre file jusqu'au mur. Bornée au recouvrement, la cloison était
      // AMPUTÉE de ce débord : son about n'atteignait plus le mur qu'elle rejoint, le graphe ne se
      // fermait pas, et la pièce qu'elle délimite n'existait pas. L'about est ensuite POSÉ sur l'axe
      // de l'ouvrage rencontré par snapAxis, ce qui corrige aussi bien le manque que le dépassement.
      const from = Math.min(0, b0);
      const to = Math.max(a.length, b1);
      const half = gap / 2;
      // Normale unitaire, orientée du côté de la seconde face : l'axe passe entre les deux.
      const side = Math.sign((b.start.x - a.start.x) * uy - (b.start.y - a.start.y) * ux) || 1;
      const nx = uy * side * half, ny = -ux * side * half;
      const at = (distance: number): Coordinate => ({ x: a.start.x + ux * distance + nx, y: a.start.y + uy * distance + ny });
      bands.push({ axis: [at(from), at(to)], thickness: gap, colour: unionInks(a, b)[0], faces: [i, j] });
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
  // UN NOM NE COMMENCE NI NE FINIT PAR UN MOT DE LIAISON. « PAR UN », « DE LA », « A DETERMINER »
  // sont des morceaux d'une note (« cuisine à déterminer par un cuisiniste ») dont la lecture n'a
  // gardé que deux mots : pris pour un nom, ils baptisaient la pièce « PAR UN ». Ce n'est pas une
  // liste de pièces : ce sont les articles et prépositions de la langue, qui n'ouvrent ni ne
  // ferment jamais un nom (« Salle de bains » en contient un, au milieu).
  const words = trimmed.toLowerCase().split(/\s+/);
  if (OPENING_LINKS.has(words[0]) || (words.length > 1 && CLOSING_LINKS.has(words[words.length - 1]))) return false;
  return /[A-Za-zÀ-ÖØ-öø-ÿ]{3,}/.test(trimmed);
}

/** Prépositions, conjonctions et articles indéfinis : aucun nom ne commence par eux. L'article
 *  défini, lui, ouvre de vrais noms (« Le Bar », « La Terrasse ») : il n'est refusé qu'en fin. */
const OPENING_LINKS = new Set(["par", "pour", "de", "du", "des", "d", "à", "a", "au", "aux", "et", "ou", "avec", "sans", "un", "une", "of", "and", "to", "by", "with", "for", "y", "con", "und", "per"]);
const CLOSING_LINKS = new Set([...OPENING_LINKS, "en", "sur", "le", "la", "les", "l", "the", "el", "los", "las", "der", "die", "das", "il"]);

/** Les deux points tombent-ils dans DEUX espaces clos différents ? C'est la question que pose
 *  vraiment une séparation : « ce trait sépare-t-il ces deux pièces ? ». On la pose au moteur
 *  d'espaces clos du produit — le même que celui de l'import —, jamais à une heuristique de forme.
 *  Deux points hors de tout espace clos, ou dans le même, valent « non séparés ». */
function separatedSpaces(a: Coordinate, b: Coordinate, walls: Array<{ start: Coordinate; end: Coordinate; thickness?: number }>): boolean {
  const rooms = enclosedRoomsFromWalls(walls, "level-0", "m", VECTOR_CLOSURE);
  const roomOf = (point: Coordinate): string | null => {
    for (const room of rooms) if (room.polygon.length >= 3 && pointInPolygon(point, room.polygon)) return room.id;
    return null;
  };
  const first = roomOf(a), second = roomOf(b);
  return first !== null && second !== null && first !== second;
}

function pointInPolygon(point: Coordinate, polygon: Coordinate[]): boolean {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i, i += 1) {
    const p = polygon[i], q = polygon[j];
    if ((p.y > point.y) !== (q.y > point.y) && point.x < ((q.x - p.x) * (point.y - p.y)) / (q.y - p.y) + p.x) inside = !inside;
  }
  return inside;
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

  const rejected: RejectedCandidate[] = [];
  const recovered: RecoveredPartition[] = [];

  // JOURNAL DE BORD (§2). Chaque candidat y entre à la première étape et n'en ressort qu'accepté ou
  // motivé. Un candidat perdu sans ligne au journal est un défaut du module, pas un candidat écarté.
  const journeys: CandidateJourney[] = [];
  type Traced = { start: Coordinate; end: Coordinate; length: number; inks?: string[]; colour?: string };
  const inkOf = (line: Traced): string => line.colour ?? line.inks?.[0] ?? "";
  const note = (line: Traced, stage: PartitionStage, rejectedIn: string | null, reason: PartitionRejectionReason | null, detail: string) => {
    journeys.push({ start: line.start, end: line.end, colour: inkOf(line), length: line.length, stage, rejectedIn, reason, detail });
  };
  const drop = (line: Traced, stage: PartitionStage, rejectedIn: string, reason: PartitionRejectionReason, detail: string) => {
    rejected.push({ start: line.start, end: line.end, colour: inkOf(line), reason });
    note(line, stage, rejectedIn, reason, detail);
  };

  // Traits candidats : ceux qu'aucun mur extrait n'explique déjà.
  const raw: Polyline[] = [];
  for (const segment of input.segments) {
    const start = { x: segment.ax * scale, y: segment.ay * scale };
    const end = { x: segment.bx * scale, y: segment.by * scale };
    const length = len(start, end);
    if (length < MIN_WALL_LENGTH_M) continue;
    const explained = walls.some((wall) =>
      distanceToSegment(start, wall.start, wall.end) <= ALREADY_EXTRACTED_M &&
      distanceToSegment(end, wall.start, wall.end) <= ALREADY_EXTRACTED_M);
    if (explained) {
      drop({ start, end, colour: segment.colour, length }, "primitive", "recoverPartitions/déjà extrait", "already_extracted",
        `le trait suit un mur déjà mesuré à moins de ${ALREADY_EXTRACTED_M} m`);
      continue;
    }
    raw.push({ start, end, inks: [segment.colour], length });
  }

  // LES TRAITS REPASSÉS SONT FONDUS AVANT TOUT LE RESTE : ils faussaient à la fois le comptage de
  // calepinage et l'appariement des faces (voir fuseDuplicates).
  const lines = mergeCollinear(fuseDuplicates(raw)).filter((line) => {
    if (line.length >= MIN_PARTITION_LENGTH_M) return true;
    drop(line, "merge", "mergeCollinear", "isolated_detail",
      `${line.length.toFixed(2)} m après regroupement, en dessous de ${MIN_PARTITION_LENGTH_M} m`);
    return false;
  });

  // CALEPINAGE : une famille de parallèles régulièrement espacés de moins qu'une cloison. Écartée
  // AVANT l'appariement de faces, sinon deux lames voisines formeraient une fausse cloison fine.
  const tiled = new Map<number, number>();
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
    if (siblings.length >= TILE_REPEAT_MIN) tiled.set(i, siblings.length);
  }
  const survivors = lines.filter((line, index) => {
    const siblings = tiled.get(index);
    if (siblings === undefined) return true;
    drop(line, "tile_filter", "recoverPartitions/calepinage", "tile_grid",
      `${siblings} parallèles à moins de ${MAX_PARTITION_THICKNESS_M} m : une trame, pas un ouvrage`);
    return false;
  });

  // ANNOTATION : un trait court collé à un texte est un trait de rappel, pas un ouvrage.
  const notAnnotations = survivors.filter((line) => {
    const near = input.texts.some((entry) =>
      distanceToSegment({ x: entry.x * scale, y: entry.y * scale }, line.start, line.end) <= ANNOTATION_NEAR_M);
    if (near && line.length < MIN_PARTITION_LENGTH_M * 2) {
      drop(line, "annotation_filter", "recoverPartitions/annotation", "annotation",
        `texte à moins de ${ANNOTATION_NEAR_M} m d'un trait de ${line.length.toFixed(2)} m`);
      return false;
    }
    return true;
  });

  // APPARIEMENT DES FACES. Un mur se dessine à deux faces parallèles ; un trait seul n'en est pas
  // un. Les traits restés célibataires ne disparaissent pas en silence pour autant : ils sortent
  // avec un motif, comme tous les autres écartés.
  const bands = pairFaces(notAnnotations);
  const pairedFaces = new Set<number>();
  for (const band of bands) { pairedFaces.add(band.faces[0]); pairedFaces.add(band.faces[1]); }
  const singles = notAnnotations.filter((_line, index) => !pairedFaces.has(index));

  // LA CONTRADICTION DU DOSSIER GUIDE UNE SECONDE LECTURE (§8-A).
  //
  // Toutes les cloisons ne sont pas dessinées à deux faces : à petite échelle, une séparation
  // légère se trace d'un seul trait. Sans jumelle, ce trait sort « isolated_detail » — et deux
  // pièces que le dossier NOMME séparément restent alors dans le même espace.
  //
  // Quand le dossier se contredit ainsi, on retourne chercher, PARMI LES TRAITS RÉELLEMENT
  // DESSINÉS, celui qui coupe la ligne entre les deux noms. On n'invente aucune ligne entre deux
  // étiquettes : sans trait, il ne se passe rien, et la contradiction part au parcours assisté.
  //
  // Le choix entre plusieurs traits candidats ne se fait par AUCUN seuil : il se fait par
  // comparaison. Une séparation entre deux pièces voisines bute sur la structure ; un axe de
  // cotation ou une ligne de repère TRAVERSE le bâtiment de part en part. On retient donc le
  // candidat qui traverse le moins d'ouvrages déjà mesurés, puis le plus court — et seulement s'il
  // se raccorde par ses DEUX abouts après raccordement.
  const gapPartitions: FaceBand[] = [];
  const suggestions: PartitionSuggestion[] = [];
  if (contradictions.length > 0 && singles.length > 0) {
    // Épaisseur MESURÉE sur cette planche : la médiane des cloisons appariées, sinon le mur le plus
    // fin qu'on y ait mesuré. Jamais une valeur d'usage.
    const measured = bands.map((band) => band.thickness).sort((a, b) => a - b);
    const wallThicknesses = input.walls.map((wall) => wall.thickness).filter((value): value is number => typeof value === "number" && value > 0).sort((a, b) => a - b);
    const partitionThickness = measured.length > 0 ? measured[Math.floor(measured.length / 2)]
      : wallThicknesses.length > 0 ? wallThicknesses[0]
      : MIN_WALL_THICKNESS_M;

    const pairedAxes = bands.map((band) => {
      const axis = snapAxis(band.axis, walls);
      return { start: axis[0], end: axis[1], thickness: band.thickness };
    });
    /** Les traits RÉELLEMENT DESSINÉS qui passent entre deux noms de pièces, classés du plus
     *  probant au moins probant. Cette liste sert deux fois : à retenir d'office ce qui se prouve,
     *  et — c'est le sujet de ce ticket — à PROPOSER ce qui ne se prouve pas tout seul. */
    const rank = (pair: { a: { point: Coordinate }; b: { point: Coordinate } }, taken: ReadonlySet<number>) => singles
      .map((line, index) => ({ line, index }))
      .filter((item) => !taken.has(item.index) && crosses(pair.a.point, pair.b.point, item.line.start, item.line.end))
      .map((item) => {
        const axis = snapAxis([item.line.start, item.line.end], walls);
        const attached = axis.filter((point) => walls.some((wall) => distanceToSegment(point, wall.start, wall.end) <= JOIN_M)).length;
        const through = walls.filter((wall) => crosses(axis[0], axis[1], wall.start, wall.end)).length;
        return { ...item, axis, attached, through, length: len(axis[0], axis[1]) };
      })
      // AU MOINS UN ABOUT SUR LA STRUCTURE. Retenir d'office exige les DEUX (voir plus haut) ;
      // pour une question posée à l'utilisateur, un seul suffit — c'est précisément le cas d'une
      // cloison dont le dessin s'arrête au droit d'un passage, et que personne d'autre que
      // l'utilisateur ne peut trancher. Un candidat rattaché à RIEN reste écarté : c'est du
      // mobilier ou un détail local, et le proposer ferait perdre son temps.
      .filter((item) => item.attached >= 1)
      // Une séparation entre deux pièces voisines bute sur la structure ; un axe de cotation ou une
      // ligne de faîtage TRAVERSE le bâtiment. Le moins traversant d'abord, puis le plus court.
      .sort((first, second) => first.through - second.through || first.length - second.length);

    const taken = new Set<number>();
    let open = contradictions.slice();
    let progressed = true;
    while (progressed && open.length > 0) {
      progressed = false;
      for (const pair of open) {
        const ranked = rank(pair, taken);
        // LA PREUVE EST DANS LE RÉSULTAT, PAS DANS LA FORME DU TRAIT.
        //
        // Couper la ligne qui joint deux étiquettes ne prouve rien : une ligne de faîtage oblique la
        // coupe aussi. Mesuré sur la planche, c'est exactement ce qui s'est produit — une oblique de
        // 5,65 m a été retenue entre « Chambre 2 » et « Chambre 3 », et la maison a PERDU une pièce.
        //
        // On vérifie donc la seule chose qui était affirmée : une fois ce trait posé, les deux noms
        // tombent-ils dans DEUX espaces clos différents ? Un trait qui ne referme rien n'est pas une
        // séparation, quelle que soit sa longueur et quel que soit son angle. Aucun candidat ne
        // passe cette vérification : la contradiction part alors au parcours assisté (§8-B), ce qui
        // est le résultat honnête — et non une cloison plausible posée d'office.
        // Le modèle sur lequel on vérifie doit contenir CE QU'ON A DÉJÀ TROUVÉ : les cloisons
        // appariées par leurs deux faces en font partie. Vérifiée sur la seule maçonnerie, la
        // séparation la plus réelle paraît ne rien refermer, faute des cloisons qui l'entourent.
        const established = [...walls, ...pairedAxes, ...gapPartitions.map((band) => ({ start: band.axis[0], end: band.axis[1], thickness: band.thickness }))];
        const best = ranked.slice(0, MAX_GAP_CANDIDATES).find((item) =>
          separatedSpaces(pair.a.point, pair.b.point, [...established, { start: item.axis[0], end: item.axis[1], thickness: partitionThickness }]));
        if (!best) continue;
        taken.add(best.index);
        gapPartitions.push({ axis: best.axis as [Coordinate, Coordinate], thickness: partitionThickness, colour: best.line.inks[0], faces: [best.index, best.index] });
        progressed = true;
      }
      // Une séparation retenue peut en résoudre plusieurs : on relit les contradictions restantes.
      const settled = [...walls, ...pairedAxes, ...gapPartitions.map((band) => ({ start: band.axis[0], end: band.axis[1] }))];
      open = open.filter((pair) => openBetween(pair.a.point, pair.b.point, settled));
    }

    // CE QUI RESTE OUVERT DEVIENT UNE QUESTION, PAS UN SILENCE (§1).
    //
    // Aucun candidat n'a refermé l'espace à lui seul — mais certains ont réuni de vraies preuves :
    // un trait présent dans le document, raccordé au gros œuvre par ses deux abouts, à l'épaisseur
    // d'une cloison, passant entre deux pièces que le dossier nomme séparément. C'est exactement
    // la situation où il faut DEMANDER plutôt que trancher.
    //
    // Une seule suggestion par contradiction, la mieux classée : proposer les six variantes d'un
    // même mur, c'est rendre la question insoluble.
    for (const pair of open) {
      if (suggestions.length >= MAX_SUGGESTIONS) break;
      const best = rank(pair, taken).find((item) => followsStructuralGrid(item.axis[0], item.axis[1], walls));
      if (!best) continue;
      const [start, end] = best.axis;
      const id = suggestionSignature(start, end);
      if (suggestions.some((item) => item.id === id)) continue;
      taken.add(best.index);
      suggestions.push({
        id, start, end, thickness: partitionThickness, colour: best.line.inks[0],
        source: { start: best.line.start, end: best.line.end },
        separates: [pair.a.text, pair.b.text],
        status: "USER_CONFIRMATION_REQUIRED",
        evidence: ["separates_labeled_spaces", "connects_structural_walls", "consistent_partition_thickness"],
      });
    }
  }
  const rescued = new Set(gapPartitions.map((band) => band.faces[0]));
  singles.forEach((line, index) => {
    if (rescued.has(index)) return;
    drop(line, "face_pairing", "pairFaces", "isolated_detail",
      `aucune face jumelle parallèle entre ${MIN_WALL_THICKNESS_M} et ${MAX_PARTITION_THICKNESS_M} m`);
  });

  // RACCORDEMENT ET ACCEPTATION, PAR POINT FIXE (§3).
  //
  // Une cloison peut buter sur une AUTRE cloison récupérée — un refend qui rejoint un refend, cas
  // banal d'une distribution intérieure. Examinés une seule fois dans l'ordre d'apparition, les
  // candidats dépendaient donc de cet ordre : celui qui s'appuyait sur une cloison pas encore
  // acceptée était refusé, et ne redevenait jamais candidat. On répète donc la passe tant qu'elle
  // accepte quelque chose de nouveau : le résultat ne dépend plus de l'ordre de lecture du PDF.
  const pending = [...bands, ...gapPartitions].map((band) => {
    const snapped = snapAxis(band.axis, walls);
    return { ...band, axis: snapped as [Coordinate, Coordinate] };
  }).filter((band) => {
    if (len(band.axis[0], band.axis[1]) >= MIN_PARTITION_LENGTH_M) return true;
    // L'AXE LUI-MÊME doit mesurer une cloison. Deux faces qui ne se recouvrent que sur trente
    // centimètres produisent un axe de trente centimètres : ce n'est pas une séparation d'espace,
    // c'est un tableau de porte. Constaté sur la planche, où une « cloison » de 0,30 m est sortie.
    drop({ start: band.axis[0], end: band.axis[1], colour: band.colour, length: len(band.axis[0], band.axis[1]) },
      "axis_length", "recoverPartitions/longueur d'axe", "isolated_detail",
      `axe de ${len(band.axis[0], band.axis[1]).toFixed(2)} m, en dessous de ${MIN_PARTITION_LENGTH_M} m`);
    return false;
  });

  // UN OUVRAGE DÉJÀ MODÉLISÉ NE SE RÉCUPÈRE PAS DEUX FOIS.
  //
  // Mesuré sur deux dossiers, et les deux disent la même chose. Sans ce contrôle, la planche Mimoun
  // passe de 11 à 27 cloisons « récupérées » et PERD une pièce (15 → 14) : les axes en trop
  // redoublent une maçonnerie déjà mesurée, et la seconde bande referme l'espace voisin. Nighty
  // Nine gagne de son côté deux séparations, mais par accident — des axes redondants y tenaient
  // compagnie à des cloisons fines que le tri topologique aval prend pour du mobilier.
  //
  // On tranche donc sur la règle, pas sur le score d'une planche : un ouvrage ne se compte qu'une
  // fois. Mimoun redevient rigoureusement identique à son état d'avant, Nighty Nine gagne quand
  // même une pièce, et les séparations qui manquent encore partent au parcours assisté — qui sait
  // désormais les poser (voir architecture/room-topology.ts).

  /** UN AXE QUI TOMBE DANS LE CORPS D'UN MUR DÉJÀ MESURÉ EST CE MUR.
   *  Le contrôle « déjà extrait » du début porte sur les PRIMITIVES : il compare des traits bruts à
   *  un mur. Il ne peut rien dire de l'AXE, qui n'existe qu'après appariement des faces et
   *  raccordement. Le critère est l'appartenance au corps du mur — pas le voisinage : une cloison
   *  posée contre une maçonnerie épaisse, mais en dehors d'elle, est un autre ouvrage. */
  const duplicatesExisting = (axis: [Coordinate, Coordinate]): boolean => {
    const [a, b] = axis;
    const length = len(a, b);
    if (length === 0) return true;
    const ux = (b.x - a.x) / length, uy = (b.y - a.y) / length;
    return input.walls.some((wall) => {
      const wallLength = len(wall.start, wall.end);
      if (wallLength === 0) return false;
      const vx = (wall.end.x - wall.start.x) / wallLength, vy = (wall.end.y - wall.start.y) / wallLength;
      if (Math.abs(ux * vy - uy * vx) > COLLINEAR_SIN) return false;
      if (Math.abs((wall.start.x - a.x) * uy - (wall.start.y - a.y) * ux) > (wall.thickness ?? MIN_WALL_THICKNESS_M) / 2) return false;
      const project = (point: Coordinate) => (point.x - a.x) * ux + (point.y - a.y) * uy;
      const from = Math.min(project(wall.start), project(wall.end));
      const to = Math.max(project(wall.start), project(wall.end));
      return Math.min(length, to) - Math.max(0, from) > 0;
    });
  };

  const accepted = new Set<number>();
  let grew = true;
  while (grew) {
    grew = false;
    for (let index = 0; index < pending.length; index += 1) {
      if (accepted.has(index)) continue;
      const band = pending[index];
      const reasons: PartitionReason[] = ["consistent_partition_thickness"];
      // Un about se raccorde au gros œuvre ou à une cloison DÉJÀ retenue — jamais à une cloison
      // encore en examen, sans quoi deux meubles se valideraient l'un l'autre.
      const anchors: Anchor[] = [...walls, ...[...accepted].map((other) => ({ start: pending[other].axis[0], end: pending[other].axis[1], thickness: pending[other].thickness }))];
      const axis = snapAxis(band.axis, anchors);
      const [start, end] = axis;
      if (duplicatesExisting(axis as [Coordinate, Coordinate])) continue;

      // RACCORDEMENT AU GROS ŒUVRE : c'est le critère qui sépare une cloison d'un meuble. Un meuble
      // ne se raccorde à rien ; une cloison bute sur un mur, ou sur une autre cloison déjà retenue.
      // En T comme en L : la mesure est une distance POINT→SEGMENT, jamais about→about. Un ouvrage
      // qui TRAVERSE un mur compte aussi comme raccordé — c'est le cas d'un refend qui file d'une
      // façade à l'autre en croisant une cloison au passage.
      const attached = [start, end].filter((point) => anchors.some((wall) => distanceToSegment(point, wall.start, wall.end) <= JOIN_M)).length;
      const crossing = anchors.some((wall) => crosses(start, end, wall.start, wall.end));
      if (attached === 0 && !crossing) continue;   // peut-être raccordable à un tour suivant
      if (attached === 2 || (attached === 1 && crossing)) reasons.push("connects_structural_walls");

      // SÉPARATION D'ESPACES NOMMÉS : la contradiction du dossier, résolue par ce trait précisément.
      const separates = contradictions.some((pair) => crosses(pair.a.point, pair.b.point, start, end));
      if (separates) reasons.push("separates_labeled_spaces");

      // Rattaché par UN seul bout, ne traversant rien et ne séparant rien de documenté : c'est le
      // profil d'un meuble adossé à un mur. On le laisse au parcours assisté plutôt que d'inventer
      // une cloison là où le dossier ne montre qu'un plan de travail.
      if (attached < 2 && !crossing && !separates) continue;
      if (attached === 2 && separates) reasons.push("closes_room_boundary");

      accepted.add(index);
      pending[index] = { ...band, axis: axis as [Coordinate, Coordinate] };
      recovered.push({ start, end, thickness: band.thickness, colour: band.colour, reasons });
      grew = true;
    }
  }

  // Ce qui n'a jamais été accepté, même après le point fixe : motivé, comme tout le reste.
  pending.forEach((band, index) => {
    if (accepted.has(index)) return;
    const line = { start: band.axis[0], end: band.axis[1], colour: band.colour, length: len(band.axis[0], band.axis[1]) };
    const anchors: Anchor[] = [...walls, ...[...accepted].map((other) => ({ start: pending[other].axis[0], end: pending[other].axis[1], thickness: pending[other].thickness }))];
    const attached = [band.axis[0], band.axis[1]].filter((point) => anchors.some((wall) => distanceToSegment(point, wall.start, wall.end) <= JOIN_M)).length;
    if (attached === 0) {
      drop(line, "connectivity", "recoverPartitions/raccordement", "no_structural_connectivity",
        `aucun about à moins de ${JOIN_M} m d'un ouvrage, et aucun croisement`);
    } else {
      drop(line, "connectivity", "recoverPartitions/raccordement", "furniture_like",
        `raccordé par ${attached} about sur 2, ne traverse rien et ne sépare aucun espace nommé`);
    }
  });

  for (const band of pending.filter((_band, index) => accepted.has(index))) {
    note({ start: band.axis[0], end: band.axis[1], colour: band.colour, length: len(band.axis[0], band.axis[1]) }, "accepted", null, null, "retenue comme cloison");
  }

  // DEUX PAIRES DE FACES PEUVENT DÉSIGNER LE MÊME OUVRAGE. Après raccordement, deux appariements
  // voisins tombent parfois sur le même axe — le mur sortait alors deux fois. Un ouvrage compté
  // deux fois est un ouvrage faux, même s'il est au bon endroit.
  const unique: RecoveredPartition[] = [];
  for (const partition of recovered) {
    const twin = unique.find((kept) =>
      (len(kept.start, partition.start) <= DUPLICATE_M && len(kept.end, partition.end) <= DUPLICATE_M) ||
      (len(kept.start, partition.end) <= DUPLICATE_M && len(kept.end, partition.start) <= DUPLICATE_M));
    if (!twin) unique.push(partition);
  }
  recovered.length = 0;
  recovered.push(...unique);

  // Ce qui reste contradictoire APRÈS récupération : le dossier le dit, la 3D ne le montre pas.
  const withRecovered = [...walls, ...recovered.map((item) => ({ start: item.start, end: item.end }))];
  const unresolvedLabelPairs: Array<[string, string]> = [];
  for (const pair of contradictions) {
    if (openBetween(pair.a.point, pair.b.point, withRecovered)) unresolvedLabelPairs.push([pair.a.text, pair.b.text]);
  }

  const stageCounts = Object.fromEntries(PARTITION_STAGES.map((stage) => [stage, 0])) as Record<PartitionStage, number>;
  for (const journey of journeys) {
    // Un candidat compte pour TOUTES les étapes qu'il a franchies, la sienne comprise : « combien
    // sont arrivés jusqu'à l'appariement » se lit alors directement.
    for (const stage of PARTITION_STAGES) {
      stageCounts[stage] += 1;
      if (stage === journey.stage) break;
    }
  }

  return { recovered, rejected, unresolvedLabelPairs, journeys, suggestions, spaceLabels: labels.map((entry) => ({ text: entry.text, point: entry.point })), stageCounts };
}

/** §9 — CE QUE CHAQUE NOM DE PIÈCE EST DEVENU, ET POURQUOI.
 *
 *  Elle se calcule sur les pièces FINALES du plan, jamais sur un état intermédiaire : entre la
 *  récupération des cloisons et le plan livré, la chaîne écarte encore des traits non porteurs et
 *  referme les espaces autrement. Diagnostiquée trop tôt, une pièce bien reconstruite était
 *  annoncée « espace extérieur » — un diagnostic faux est pire que pas de diagnostic.
 *
 *  Aucune géométrie n'est inventée ici : on regarde seulement dans quel espace tombe chaque nom.
 *  Pure. */
export function diagnoseDocumentedSpaces(
  labels: Array<{ text: string; point: Coordinate }>,
  rooms: Array<{ id: string; polygon?: Coordinate[] }>,
  journeys: CandidateJourney[] = [],
  /** Emprise dessinée du plan, en mètres. Elle sépare « hors du plan » de « dans le plan, mais non
   *  refermé » — deux situations que « espace extérieur » confondait, au point d'annoncer une
   *  chambre comme extérieure. */
  extent?: { minX: number; maxX: number; minY: number; maxY: number },
): DocumentedSpace[] {
  const spaceOf = (point: Coordinate): string | null => {
    for (const room of rooms) if (room.polygon && room.polygon.length >= 3 && pointInPolygon(point, room.polygon)) return room.id;
    return null;
  };
  const placed = labels.map((label) => ({ label, spaceId: spaceOf(label.point) }));
  return placed.map((entry) => {
    const sharedWith = placed
      .filter((other) => other !== entry && other.spaceId !== null && other.spaceId === entry.spaceId)
      .map((other) => other.label.text);
    const base = { label: entry.label.text, point: entry.label.point, sharedWith };
    if (entry.spaceId === null) {
      // Aucun espace clos ne contient ce nom. Reste à dire s'il est HORS du plan, ou dedans sans
      // que rien ne s'y referme. Confondre les deux revenait à annoncer « espace extérieur » sur une
      // chambre parfaitement intérieure — un diagnostic faux, donc pire qu'aucun diagnostic.
      const outside = extent !== undefined && (
        entry.label.point.x < extent.minX || entry.label.point.x > extent.maxX ||
        entry.label.point.y < extent.minY || entry.label.point.y > extent.maxY);
      return { ...base, spaceId: null, represented: false, reason: outside ? "exterior_space" as const : "unresolved_geometry" as const };
    }
    if (sharedWith.length === 0) return { ...base, spaceId: entry.spaceId, represented: true, reason: null };
    // Il partage son espace : reste à dire si le dessin porte une séparation qu'on n'a pas su
    // fermer, ou s'il n'en porte aucune.
    const roommate = placed.find((other) => other !== entry && other.spaceId === entry.spaceId)!;
    const candidates = journeys.filter((journey) => journey.rejectedIn !== null && crosses(entry.label.point, roommate.label.point, journey.start, journey.end));
    return {
      ...base, spaceId: entry.spaceId, represented: false,
      reason: candidates.length > 0 ? "ambiguous_partition" as const : "boundary_not_found" as const,
    };
  });
}

/** REMET À JOUR LES FICHES D'ESPACES APRÈS UNE CORRECTION.
 *
 *  Le diagnostic de l'import ne vaut que pour l'import. Dès qu'une séparation est confirmée ou un
 *  mur posé, il devient faux : une pièce peut être devenue représentée sans que la fiche le dise.
 *  Laisser la fiche figée, c'est annoncer un manque qui n'existe plus — exactement le reproche sans
 *  issue que ce produit s'interdit.
 *
 *  Les RAISONS, elles, ne se recalculent pas : elles viennent des traits candidats examinés à
 *  l'import, et ces candidats ne sont pas conservés dans le plan. Une raison précise déjà établie
 *  est donc reprise telle quelle tant que l'espace reste fusionné — la remplacer par une raison plus
 *  vague serait perdre de l'information, pas la rafraîchir. Pure. */
export function refreshDocumentedSpaces(
  previous: DocumentedSpace[],
  rooms: Array<{ id: string; polygon?: Coordinate[] }>,
  extent?: { minX: number; maxX: number; minY: number; maxY: number },
): DocumentedSpace[] {
  const fresh = diagnoseDocumentedSpaces(previous.map((space) => ({ text: space.label, point: space.point })), rooms, [], extent);
  return fresh.map((space) => {
    if (space.represented) return space;
    const before = previous.find((item) => item.label === space.label);
    // « boundary_not_found » veut dire « aucun trait candidat » : sans les candidats sous la main, on
    // ne peut pas le PROUVER à nouveau. Si l'import avait vu un trait, il en avait bien vu un.
    if (space.reason === "boundary_not_found" && before?.reason === "ambiguous_partition") {
      return { ...space, reason: "ambiguous_partition" as const };
    }
    return space;
  });
}
