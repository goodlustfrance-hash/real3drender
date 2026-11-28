// RECALAGE HORIZONTAL DE DEUX NIVEAUX (ticket « RECALAGE RDC / ÉTAGE EXACT — VILLA MIMOUN »).
//
// CE QUI NE MARCHAIT PAS, ET POURQUOI. Deux planches d'un dossier n'ont pas la même origine : le
// plan de l'étage peut être dessiné à plusieurs mètres de celui du rez-de-chaussée sur sa propre
// page. Il faut donc les recaler. La première méthode retenue superposait les CENTRES DES EMPRISES
// des murs — ce qui n'est juste que si les deux niveaux ont la même emprise. Sur la Villa Mimoun ils
// ne l'ont pas : le rez-de-chaussée mesure 32,8 m de large (la planche porte le groupement), l'étage
// 16,4 m. Les centres ne désignent alors pas le même point du bâtiment, et le décalage résiduel
// mesuré était de 3,3 m — un étage posé de travers sur son rez-de-chaussée. Le même escalier, lu sur
// les deux planches, se retrouvait à 3,3 m de lui-même.
//
// CE QUI MARCHE. Un bâtiment se recale sur ce qui lui est COMMUN : ses axes constructifs. Les murs
// porteurs, les refends et les façades se superposent d'un niveau à l'autre — c'est ce qui les tient
// debout. Ce module cherche donc la translation qui fait coïncider le plus de matière possible entre
// les axes de murs des deux niveaux.
//
// POURQUOI DEUX PROBLÈMES À UNE DIMENSION, ET NON UN À DEUX. Les murs mesurés sont orthogonaux (le
// lecteur vectoriel n'apparie que des faces parallèles horizontales ou verticales, voir
// pdf-vector-walls.ts). Un mur vertical ne dit RIEN sur y : il contraint uniquement x. Séparer les
// deux axes n'est donc pas une approximation, c'est la structure exacte du problème — et cela donne
// deux ancrages INDÉPENDANTS plutôt qu'un ajustement global où une bonne correspondance en x
// pourrait compenser une mauvaise en y.
//
// CE QUE CE MODULE NE FAIT PAS. Il ne déplace aucun mur individuellement, ne change aucune longueur,
// aucune épaisseur, aucune topologie, et ne remet aucun niveau à l'échelle. Il produit UNE
// translation par niveau — une transformation rigide, la seule que la géométrie autorise. La
// rotation n'est pas calculée : les deux niveaux sont exprimés sur les mêmes axes orthogonaux, et
// une rotation réelle se traduirait par l'impossibilité d'apparier les axes des deux côtés à la
// fois — ce que le module DIT (il refuse et se replie) au lieu de la deviner.
//
// L'ESCALIER N'ENTRE PAS DANS LE CALCUL. Il sert de contrôle indépendant : recaler sur lui serait
// choisir la translation qui donne le résultat qu'on veut voir. Voir stairRegistrationResidual.
import type { Coordinate, Stair, Wall } from "../../types";

/** Deux axes de mur sont le même axe à 5 cm près (un mur d'un niveau à l'autre n'est jamais dessiné
 *  au millimètre près sur deux planches distinctes). */
export const AXIS_MERGE_M = 0.05;
/** Tolérance d'appariement pendant la recherche. Large exprès : c'est la recherche qui doit être
 *  tolérante, et les RÉSIDUS mesurés ensuite qui disent la qualité réelle du recalage. */
export const MATCH_TOLERANCE_M = 0.15;
/** Tolérance de CONFIRMATION. Un plan au 1/100 tracé à la plume de 0,96 pt porte ses axes à ~3 cm
 *  près ; deux axes séparés de plus de 6 cm après recalage ne sont pas le même mur, et les garder
 *  dans l'ajustement fait mentir la moyenne. Ils ne sont pas cachés pour autant : `unmatched` les
 *  compte, et le résidu publié est celui des seuls axes réellement superposés. */
export const CONFIRM_TOLERANCE_M = 0.06;
/** COMPTER LES ANCRAGES NE PROUVE RIEN, et c'est le piège : cinq bouts de refend voisins prouvent
 *  moins que deux façades opposées. Ce qui compte est ce qu'ils PORTENT (MIN_COVERAGE) et ce qu'ils
 *  tiennent en ÉCARTEMENT — les ancrages retenus doivent s'étaler sur au moins 30 % de l'étendue du
 *  niveau, sinon le reste du bâtiment reste libre de pivoter ou de glisser autour d'eux. Un ancrage
 *  unique a par construction un écartement nul : il est donc refusé sans avoir à le compter. */
export const MIN_SPREAD = 0.3;
/** …et ces axes doivent porter au moins un quart de la longueur de murs du niveau à recaler.
 *  Trois refends secondaires ne recalent pas un étage. */
export const MIN_COVERAGE = 0.25;
/** Un axe ne devient un ANCRAGE que s'il porte au moins un mètre de mur. En dessous, c'est un bout
 *  de retour de cloison : il y en a partout, ils tombent en face de n'importe quoi, et ils feraient
 *  passer pour « prouvé » un recalage qui ne l'est pas. */
export const MIN_ANCHOR_WEIGHT_M = 1;
/** Deux translations séparées de moins de 50 cm décrivent le même recalage ; au-delà, ce sont deux
 *  hypothèses concurrentes, et la meilleure doit l'emporter nettement. */
export const DISTINCT_OFFSET_M = 0.5;
export const AMBIGUITY_MARGIN = 1.15;

export interface RegistrationAxis { at: number; weight: number; }
export interface AnchorMatch { reference: number; moving: number; residual: number; weight: number; }
export interface AxisRegistration {
  offset: number;
  matches: AnchorMatch[];
  /** Écart moyen pondéré et écart maximal, APRÈS recalage : la qualité réellement obtenue. */
  residualMean: number;
  residualMax: number;
  /** Part de la longueur de murs du niveau recalé qui a trouvé un axe en face. */
  coverage: number;
  /** Rapport entre le meilleur score et la meilleure hypothèse concurrente. */
  margin: number;
  /** Axes du niveau recalé restés sans mur en face — dits, jamais tus. */
  unmatched: number;
  /** Écartement des ancrages retenus, rapporté à l'étendue du niveau. */
  spread: number;
}

export interface LevelRegistration {
  offset: Coordinate;
  /** `sheet` : un axe prouvé par les murs, l'autre lu sur la PLANCHE CAD commune (voir registerLevel).
   *  `markers` : un axe fixé par un TRAIT DE COUPE que les deux plans portent (voir registerLevel). */
  method: "axes" | "bounds" | "sheet" | "markers";
  /** Pourquoi le recalage par axes n'a pas pu être retenu, le cas échéant. */
  reason?: string;
  x: AxisRegistration | null;
  y: AxisRegistration | null;
}

const isVertical = (wall: Wall) => Math.abs(wall.start.x - wall.end.x) < 0.01;
const isHorizontal = (wall: Wall) => Math.abs(wall.start.y - wall.end.y) < 0.01;
const wallLength = (wall: Wall) => Math.hypot(wall.end.x - wall.start.x, wall.end.y - wall.start.y);

/**
 * Les AXES CONSTRUCTIFS d'un niveau dans une direction : la position de chaque mur perpendiculaire
 * à cet axe, pondérée par sa longueur. Un long mur de façade pèse plus qu'un bout de refend — ce
 * qui est exactement ce qu'on veut : c'est la façade qui tient le bâtiment en place.
 */
export function wallAxes(walls: Wall[], direction: "x" | "y"): RegistrationAxis[] {
  const raw = walls
    .filter((wall) => (direction === "x" ? isVertical(wall) : isHorizontal(wall)))
    .map((wall) => ({ at: direction === "x" ? (wall.start.x + wall.end.x) / 2 : (wall.start.y + wall.end.y) / 2, weight: wallLength(wall) }))
    .filter((axis) => axis.weight > 0)
    .sort((first, second) => first.at - second.at);
  const merged: RegistrationAxis[] = [];
  for (const axis of raw) {
    const last = merged[merged.length - 1];
    if (last && Math.abs(axis.at - last.at) <= AXIS_MERGE_M) {
      // Position pondérée : deux tronçons du même axe ne le déplacent pas vers le plus court.
      last.at = (last.at * last.weight + axis.at * axis.weight) / (last.weight + axis.weight);
      last.weight += axis.weight;
      continue;
    }
    merged.push({ ...axis });
  }
  return merged;
}

/**
 * Les appariements pour une translation donnée, UN POUR UN. Le premier jet appariait chaque axe de
 * l'étage à l'axe de référence le plus proche, indépendamment : deux murs de l'étage distants de
 * 17 cm se retrouvaient tous les deux collés au même mur du rez-de-chaussée, comptés deux fois, et
 * tiraient l'ajustement aux moindres carrés vers une valeur qu'aucun des deux ne vérifiait. Un mur
 * ne peut être superposé qu'à un seul mur : on apparie donc les paires les plus serrées d'abord, et
 * chaque axe n'est utilisé qu'une fois.
 */
function scoreOffset(reference: RegistrationAxis[], moving: RegistrationAxis[], offset: number, tolerance: number): { score: number; matches: AnchorMatch[] } {
  const pairs: AnchorMatch[] = [];
  for (const axis of moving) {
    for (const target of reference) {
      const residual = target.at - (axis.at + offset);
      if (Math.abs(residual) > tolerance) continue;
      // Le poids d'un appariement est la matière COMMUNE aux deux niveaux : un mur de 8 m en face
      // d'un bout de 1 m ne vaut qu'un mètre de preuve.
      pairs.push({ reference: target.at, moving: axis.at, residual, weight: Math.min(target.weight, axis.weight) });
    }
  }
  pairs.sort((first, second) => Math.abs(first.residual) - Math.abs(second.residual));
  const usedReference = new Set<number>();
  const usedMoving = new Set<number>();
  const matches: AnchorMatch[] = [];
  let score = 0;
  for (const pair of pairs) {
    if (usedReference.has(pair.reference) || usedMoving.has(pair.moving)) continue;
    usedReference.add(pair.reference);
    usedMoving.add(pair.moving);
    matches.push(pair);
    score += pair.weight;
  }
  return { score, matches };
}

/**
 * La translation, sur UN axe, qui fait coïncider le plus de matière. Recherche exhaustive sur les
 * translations candidates — chaque paire d'axes en propose une —, puis ajustement aux moindres
 * carrés sur les axes appariés. La recherche exhaustive évite le piège d'un ajustement itératif
 * parti du mauvais côté : sur ce dossier, la bonne réponse est à 3,4 m de l'ancienne.
 */
export function registerAxis(allReference: RegistrationAxis[], allMoving: RegistrationAxis[], tolerance = MATCH_TOLERANCE_M): AxisRegistration | null {
  const reference = allReference.filter((axis) => axis.weight >= MIN_ANCHOR_WEIGHT_M);
  const moving = allMoving.filter((axis) => axis.weight >= MIN_ANCHOR_WEIGHT_M);
  if (reference.length === 0 || moving.length === 0) return null;
  const candidates = new Set<number>();
  for (const target of reference) for (const axis of moving) candidates.add(target.at - axis.at);

  let bestOffset = 0;
  let bestScore = -1;
  const ranked: Array<{ offset: number; score: number }> = [];
  for (const offset of candidates) {
    const { score } = scoreOffset(reference, moving, offset, tolerance);
    ranked.push({ offset, score });
    if (score > bestScore) { bestScore = score; bestOffset = offset; }
  }
  if (bestScore <= 0) return null;

  // MOINDRES CARRÉS SUR LES SEULS AXES CONFIRMÉS. La recherche donne le bon voisinage, mais sa
  // réponse est exactement calée sur UNE paire de murs (une translation candidate est une
  // différence d'axes) ; l'ajustement la remplace par le consensus de tous les murs qui se
  // superposent vraiment. Les axes restés à plus de 6 cm n'entrent pas dans le calcul : ce ne sont
  // pas les mêmes murs, et les garder tirerait la translation vers une valeur qu'aucun mur ne
  // vérifie. Deux passes suffisent — la seconde ne fait que récupérer les axes qui entrent dans la
  // tolérance grâce à la première.
  let offset = bestOffset;
  for (let pass = 0; pass < 2; pass += 1) {
    const { matches } = scoreOffset(reference, moving, offset, CONFIRM_TOLERANCE_M);
    const total = matches.reduce((sum, match) => sum + match.weight, 0);
    if (total === 0) break;
    offset += matches.reduce((sum, match) => sum + match.weight * match.residual, 0) / total;
  }
  const { matches } = scoreOffset(reference, moving, offset, CONFIRM_TOLERANCE_M);
  if (matches.length === 0) return null;

  // LA MEILLEURE HYPOTHÈSE CONCURRENTE, à condition qu'elle soit vraiment différente : deux
  // translations distantes de 5 cm sont la même translation, pas une ambiguïté. Comparée à la même
  // tolérance que les rivales — mesurer le retenu au décimètre près et ses concurrentes au
  // centimètre ferait paraître ambigu un recalage qui ne l'est pas.
  // Comparée AU RÉSULTAT DE LA RECHERCHE, pas à la valeur affinée ensuite : l'ambiguïté est une
  // propriété de la recherche (« deux positions du bâtiment expliquent-elles les murs aussi bien ? »),
  // et les concurrentes sont chacune à leur optimum. Mesurer le retenu après affinage et à une
  // tolérance plus serrée que ses rivales le faisait passer pour ambigu alors qu'il l'emporte de 33 %.
  const rival = ranked
    .filter((entry) => Math.abs(entry.offset - bestOffset) > DISTINCT_OFFSET_M)
    .reduce((best, entry) => (entry.score > best ? entry.score : best), 0);

  // La couverture se mesure sur TOUS les murs du niveau, pas seulement sur ceux retenus comme
  // ancrages : « 47 % des murs de l'étage ont trouvé leur mur en face » doit rester une phrase vraie.
  const movingTotal = allMoving.reduce((sum, axis) => sum + axis.weight, 0);
  const extent = allMoving.length > 1 ? Math.max(...allMoving.map((axis) => axis.at)) - Math.min(...allMoving.map((axis) => axis.at)) : 0;
  const total = matches.reduce((sum, match) => sum + match.weight, 0);
  return {
    offset: Math.round(offset * 1000) / 1000,
    matches,
    residualMean: Math.round((matches.reduce((sum, match) => sum + match.weight * Math.abs(match.residual), 0) / total) * 1000) / 1000,
    residualMax: Math.round(Math.max(...matches.map((match) => Math.abs(match.residual))) * 1000) / 1000,
    coverage: Math.round((total / movingTotal) * 1000) / 1000,
    margin: rival > 0 ? Math.round((bestScore / rival) * 100) / 100 : Infinity,
    unmatched: moving.length - matches.length,
    spread: Math.round((extent > 0 ? (Math.max(...matches.map((match) => match.moving)) - Math.min(...matches.map((match) => match.moving))) / extent : 0) * 1000) / 1000,
  };
}

const boundsCentre = (walls: Wall[]): Coordinate | null => {
  if (walls.length === 0) return null;
  const xs = walls.flatMap((wall) => [wall.start.x, wall.end.x]);
  const ys = walls.flatMap((wall) => [wall.start.y, wall.end.y]);
  return { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2 };
};

/** Un recalage n'est retenu que s'il est PROUVÉ : assez d'axes appariés, assez de matière, et une
 *  réponse nettement meilleure que la suivante. */
function accepted(registration: AxisRegistration | null): boolean {
  return registration !== null && registration.spread >= MIN_SPREAD
    && registration.coverage >= MIN_COVERAGE && registration.margin >= AMBIGUITY_MARGIN;
}

/**
 * Recale `moving` sur `reference`. Les deux listes sont les murs des deux niveaux, dans leurs
 * coordonnées propres. Le résultat est la translation à appliquer aux entités de `moving`.
 *
 * Repli : quand les axes ne prouvent rien (niveaux sans mur commun, plan trop pauvre), on retombe
 * sur la superposition des centres d'emprise — l'ancien comportement — avec sa raison écrite. Mieux
 * vaut l'approximation connue, annoncée, qu'un recalage inventé.
 */
export function registerLevel(reference: Wall[], moving: Wall[], sheet: { x?: number; y?: number } = {}, markers: { x?: number; y?: number } = {}): LevelRegistration {
  const x = registerAxis(wallAxes(reference, "x"), wallAxes(moving, "x"));
  const y = registerAxis(wallAxes(reference, "y"), wallAxes(moving, "y"));
  // LE TRAIT DE COUPE EST LE MÊME SUR TOUS LES NIVEAUX. La coupe « A–A » tranche le bâtiment selon
  // un seul plan vertical : son trait tombe au même endroit sur chaque plan d'étage. Quand les deux
  // niveaux le portent, l'axe qu'il fixe n'est plus à deviner — et c'est précisément le cas que les
  // murs ne tranchent pas : un étage réduit ou un sous-sol partiel partagent trop peu de murs avec
  // le rez-de-chaussée (mesuré : un étage posé 27,8 m à côté de sa trémie, une couverture de 24 %
  // rejetée alors que son décalage était le bon à 2 cm). L'autre axe reste celui des murs s'ils le
  // prouvent, sinon celui que l'appelant propose (`sheet`), sinon les centres d'emprise.
  if (markers.x !== undefined || markers.y !== undefined) {
    const target = boundsCentre(reference), own = boundsCentre(moving);
    const ox = markers.x ?? (accepted(x) ? (x as AxisRegistration).offset : sheet.x);
    const oy = markers.y ?? (accepted(y) ? (y as AxisRegistration).offset : sheet.y);
    const fixed = [markers.x !== undefined ? "x" : null, markers.y !== undefined ? "y" : null].filter((axis): axis is string => axis !== null).join(" et ");
    const loose = [ox === undefined ? "x" : null, oy === undefined ? "y" : null].filter((axis): axis is string => axis !== null);
    return {
      offset: { x: ox ?? (target && own ? target.x - own.x : 0), y: oy ?? (target && own ? target.y - own.y : 0) },
      method: "markers",
      reason: `${fixed} fixé par le trait de coupe commun aux deux plans${loose.length ? ` ; ${loose.join(" et ")} sur les centres d'emprise, faute de preuve` : ""}`,
      x, y,
    };
  }
  if (accepted(x) && accepted(y)) {
    return { offset: { x: (x as AxisRegistration).offset, y: (y as AxisRegistration).offset }, method: "axes", x, y };
  }
  const why = (axis: "x" | "y", registration: AxisRegistration | null) => {
    if (!registration) return `aucun axe ${axis} appariable`;
    if (registration.matches.length < 2) return `un seul axe ${axis} apparié`;
    if (registration.spread < MIN_SPREAD) return `ancrages ${axis} groupés sur ${Math.round(registration.spread * 100)} % du niveau`;
    if (registration.coverage < MIN_COVERAGE) return `axes ${axis} ne couvrant que ${Math.round(registration.coverage * 100)} % des murs`;
    return `recalage ${axis} ambigu (marge ${registration.margin})`;
  };
  // DEUX NIVEAUX D'UNE MÊME PLANCHE CAD. Un sous-sol et son rez-de-chaussée partagent peu de murs
  // horizontaux : l'axe y reste ambigu alors que x est prouvé — et le repli sur les centres
  // d'emprise jetait les DEUX (mesuré : un sous-sol posé 3 m à côté de sa rampe). Quand l'appelant
  // sait que les deux dessins sont disposés sur la même ligne (ou la même colonne) de la planche,
  // l'axe ambigu prend cette position de planche, et l'axe prouvé reste celui des murs.
  const proven = accepted(x) || accepted(y);
  if (proven && (accepted(x) || sheet.x !== undefined) && (accepted(y) || sheet.y !== undefined)) {
    return {
      offset: { x: accepted(x) ? (x as AxisRegistration).offset : sheet.x as number, y: accepted(y) ? (y as AxisRegistration).offset : sheet.y as number },
      method: "sheet",
      reason: accepted(x) ? `${why("y", y)} : y lu sur la planche commune, x prouvé par les murs` : `${why("x", x)} : x lu sur la planche commune, y prouvé par les murs`,
      x, y,
    };
  }
  const target = boundsCentre(reference);
  const own = boundsCentre(moving);
  const reasons = [accepted(x) ? null : why("x", x), accepted(y) ? null : why("y", y)].filter((entry): entry is string => entry !== null);
  return {
    offset: target && own ? { x: target.x - own.x, y: target.y - own.y } : { x: 0, y: 0 },
    method: "bounds",
    reason: reasons.join(" ; "),
    x, y,
  };
}

/**
 * CONTRÔLE INDÉPENDANT, jamais une entrée du calcul : de combien les deux lectures d'un même
 * escalier restent-elles séparées une fois le recalage appliqué ? Le même ouvrage dessiné sur les
 * deux planches doit se superposer à lui-même. Il n'entre dans aucune étape ci-dessus, précisément
 * pour que cette vérification veuille dire quelque chose.
 */
export function stairRegistrationResidual(reference: Stair[], moving: Stair[], offset: Coordinate): number | null {
  let best: number | null = null;
  for (const own of reference) {
    for (const other of moving) {
      if (own.stepCount !== undefined && own.stepCount !== other.stepCount) continue;
      const gap = Math.hypot(own.position.x - (other.position.x + offset.x), own.position.y - (other.position.y + offset.y));
      if (best === null || gap < best) best = gap;
    }
  }
  return best === null ? null : Math.round(best * 1000) / 1000;
}
