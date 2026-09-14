// GÉOMÉTRIE XY MÉTRIQUE À PARTIR DES TRAITS D'UNE PAGE PDF (ticket « PDF VECTORIEL → GÉOMÉTRIE XY
// MÉTRIQUE RÉELLE »). Module PUR : il ne lit aucun fichier, n'appelle aucun modèle, et se teste sur
// des segments écrits à la main.
//
// CE QU'IL SAIT, ET POURQUOI ÇA MARCHE
//
// Un plan de maçonnerie n'est pas un dessin quelconque : il obéit à des conventions, et ce sont
// elles — et non une devinette — qui portent la lecture.
//
//  1. LE MUR EST LE TRAIT LE PLUS ÉPAIS. Le dessinateur réserve la plume la plus large à la
//     maçonnerie coupée. Sur les deux pages réelles du dossier Villa Mimoun, mesuré : le mobilier,
//     les axes, les cotes et la végétation sont à 0, 1, 2 et 4 ; la maçonnerie est seule à 8.
//  2. LE MUR EST UNE BANDE, PAS UNE LIGNE. Il est tracé par ses DEUX bords parallèles (avec ou sans
//     hachure entre les deux). Deux bords en vis-à-vis distants d'une épaisseur plausible, dont les
//     projections se recouvrent, forment un mur : son axe passe au milieu, son épaisseur est leur
//     écart. C'est ce qui empêche de compter un mur deux fois — et surtout ce qui donne une
//     épaisseur MESURÉE plutôt qu'estimée.
//  3. UNE OUVERTURE EST UN ENDROIT OÙ LA MAÇONNERIE N'EST PAS DESSINÉE, FERMÉ PAR SES TABLEAUX.
//     Longtemps ce module a cru qu'il suffisait de deux bandes alignées séparées par un vide : le
//     dossier réel a montré que non. Une cour plantée de 4,36 m entre deux ailes devenait une porte,
//     un mur plein dont l'appariement des bords avait échoué devenait une baie de 3,06 m, et deux
//     portes jumelles séparées d'un trumeau de 20 cm n'en faisaient qu'une de 2,11 m. Ce qui
//     distingue les trois cas est TRACÉ sur la planche : la maçonnerie absente, et le retour de
//     maçonnerie — le tableau — qui la referme sur la baie. C'est cela qu'on lit, et rien d'autre :
//     ni hauteur, ni allège, ni type, qui viendront du repérage menuiserie.
//     Corollaire : la largeur d'une ouverture n'est plus une anomalie. Une baie de 8 m existe.
//
// CE QU'IL REFUSE DE FAIRE : fermer un contour, poser une épaisseur par défaut, transformer une cote
// ou une hachure en mur. Un bord sans vis-à-vis n'est pas un mur et n'en devient pas un.
// UNE SEULE EXCEPTION, et elle est tenue par cinq preuves (voir `bayAtWallEnd`) : l'extrémité d'un
// mur peut avancer jusqu'au jambage réel d'une baie que le dessin porte — la façade sud du salon
// n'est pas un mur percé, c'est une baie de 8,43 m entre la maçonnerie et un poteau. L'axe,
// l'épaisseur et le nombre de murs, eux, ne changent jamais.
import type { Coordinate } from "../../types";

export interface VectorSegment { ax: number; ay: number; bx: number; by: number; width: number; colour: string; paint: number }

export interface ExtractedWall {
  id: string;
  start: Coordinate;
  end: Coordinate;
  /** Épaisseur MESURÉE entre les deux bords, en mètres. */
  thickness: number;
  axis: "h" | "v";
  /** Repères des baies en about qui ont fait avancer l'extrémité de ce mur jusqu'à leur jambage. */
  extendedTo?: string[];
  /** Pourquoi cette cloison a été RETENUE par la passe de récupération (partition-recovery.ts).
   *  Absent pour un mur de la passe principale : il n'a pas eu à être récupéré. */
  recoveryReasons?: string[];
}
export interface ExtractedOpening {
  id: string;
  hostWallId: string;
  /** Position le long du mur hôte, de 0 à 1. */
  positionOnWall: number;
  position: Coordinate;
  /** Largeur MESURÉE de l'interruption, en mètres. Aucune hauteur : elle ne se lit pas sur un plan. */
  width: number;
}

/** Une interruption que le dessin ne confirme PAS comme une ouverture, et la raison du refus. Elle
 *  est rendue pour être dite : un trou écarté en silence ferait croire à un oubli. */
export interface RefusedOpening {
  hostWallId: string;
  position: Coordinate;
  width: number;
  reason: string;
}

/** Un repère de menuiserie imprimé sur le plan, déjà converti en mètres. Il n'est JAMAIS utilisé
 *  pour fabriquer de la géométrie : il sert uniquement à autoriser la lecture d'une baie en about de
 *  mur, là où le dessin en porte la preuve. */
export interface PlanMarkPoint { reference: string; position: Coordinate }

/** Une cote imprimée sur le plan, déjà convertie en mètres : « 5.53 » à côté de sa baie. */
export interface PrintedDimension { value: number; position: Coordinate }

/** Une TRAVÉE DE FAÇADE mesurée : la menuiserie tendue là où aucune maçonnerie n'est dessinée. */
export interface ExtractedFacadeSpan {
  id: string;
  axis: "h" | "v";
  start: Coordinate;
  end: Coordinate;
  /** Épaisseur MESURÉE du dormant — jamais une épaisseur de maçonnerie. */
  thickness: number;
  width: number;
  reference: string;
  /** Cote de largeur imprimée à côté de la travée. */
  printedWidth: number;
}

export interface VectorPlanGeometry {
  walls: ExtractedWall[];
  /** Espaces que le DOSSIER nomme séparément et que la reconstruction laisse ensemble
   *  (voir partition-recovery.ts). Renseigné par la passe de récupération, absent sinon. */
  documentedSpaceGaps?: Array<[string, string]>;
  /** Séparations plausibles à faire confirmer (voir partition-recovery.ts). */
  partitionSuggestions?: import("./partition-recovery.ts").PartitionSuggestion[];
  /** Une fiche par nom de pièce lu sur la planche : représenté, ou non représenté AVEC SA RAISON
   *  (voir partition-recovery.ts, §9). */

  /** Travées de façade : elles ne sont PAS des murs et ne comptent pas dans `walls`. */
  facadeSpans: ExtractedFacadeSpan[];
  openings: ExtractedOpening[];
  /** Interruptions mesurées mais refusées faute de preuve — cour, terrasse, mur plein retrouvé. */
  refusedOpenings: RefusedOpening[];
  /** Emprise des murs, en mètres. */
  extent: { width: number; height: number };
  /** Longueur cumulée des murs, en mètres — sert au contrôle de vraisemblance. */
  totalWallLength: number;
  /** Épaisseur de trait retenue pour la maçonnerie, et ce qui a été écarté. `null` quand la couche
   *  retenue réunit plusieurs plumes — la planche ne dessine alors pas ses murs d'un seul trait. */
  strokeWidth: number | null;
  /** Comment la couche de maçonnerie a été désignée, en clair, pour le panneau de contrôle. */
  layerLabel: string;
  dropped: { nonOrthogonal: number; unpaired: number; thinStrokes: number };
}

// --- Seuils, tous exprimés en MÈTRES et donc indépendants de l'échelle du dessin ------------------

/** Écart d'angle admis pour considérer un trait comme horizontal ou vertical. Les hachures de poché
 *  sont à 45° : elles tombent d'elles-mêmes. */
export const ANGLE_TOLERANCE_DEG = 2;
/** Épaisseurs de mur plausibles. En dessous : un trait de mobilier ou de repérage. Au-dessus : deux
 *  murs différents que l'on apparierait à tort. */
export const MIN_WALL_THICKNESS_M = 0.07;
export const MAX_WALL_THICKNESS_M = 0.60;
/** Longueur minimale d'un morceau de mur retenu. */
export const MIN_WALL_LENGTH_M = 0.25;
/** Tolérance de colinéarité : deux bords à moins de 1,5 cm l'un de l'autre sont sur la même droite. */
export const COLLINEAR_TOLERANCE_M = 0.015;
/** Largeurs d'ouverture plausibles. En dessous de MIN_OPENING_M : une feuillure, un décrochement.
 *  MAX_OPENING_M n'est PLUS un refus : au-delà, l'ouverture doit simplement être PROUVÉE par la
 *  menuiserie dessinée en travers du vide (ticket « OUVERTURES FUSIONNÉES + GRANDES BAIES ») — une
 *  baie de 8 m existe, une cour de 8 m aussi, et seule la menuiserie tracée les distingue. */
export const MIN_OPENING_M = 0.55;
/** MAX_OPENING_M ne refuse PLUS aucune ouverture : il ne sert qu'à décider si deux bandes alignées
 *  sont le même mur percé ou deux murs distincts. La largeur d'une baie n'est plus une anomalie —
 *  une baie de 8 m existe, et c'est la menuiserie tracée qui l'atteste, pas un plafond arbitraire. */
export const MAX_OPENING_M = 4.5;
/** Tolérance de reconnaissance d'une face de mur : les bords sont retracés d'un calque à l'autre
 *  avec un décalage de l'ordre du demi-centimètre sur le dossier réel. */
export const FACE_TOLERANCE_M = 0.04;
/** LE TABLEAU. Le dessinateur ferme TOUJOURS la maçonnerie sur une baie par un retour perpendiculaire
 *  qui va d'une face à l'autre. C'est la signature d'une ouverture, et c'est ce qui la distingue de
 *  l'absence de mur : une cour plantée, une terrasse, deux murs alignés qui ne se rejoignent pas
 *  s'arrêtent sur un poteau, jamais sur un tableau. Le retour est tracé en DEUX morceaux de part et
 *  d'autre de la feuillure : on cumule donc ce qui est couvert au lieu d'exiger un trait unique. */
export const REVEAL_TOLERANCE_M = 0.15;
export const REVEAL_COVERAGE = 0.55;
/** Longueur de menuiserie qui doit être tracée, sur CHAQUE nu, à partir de l'extrémité du mur. */
export const BAY_JAMB_TRACE_M = 0.25;
/** Distance admise entre la fin de la maçonnerie et le début de la menuiserie tracée. */
export const BAY_JOIN_TOLERANCE_M = 0.12;
/** Distance à laquelle on cherche l'élément qui ferme la baie à son autre bout. */
export const BAY_END_TOLERANCE_M = 0.25;
/** Épaisseurs de DORMANT plausibles pour une travée de façade. En dessous : deux traits de mobilier.
 *  Au-dessus : ce n'est plus une menuiserie, c'est une paroi — et on ne la fabriquera pas. */
export const MIN_SPAN_THICKNESS_M = 0.04;
export const MAX_SPAN_THICKNESS_M = 0.3;
/** Recouvrement minimal des deux nus d'une travée, en fraction du plus court. */
export const MIN_SPAN_OVERLAP = 0.8;
/** Distance à laquelle la cote de largeur imprimée est cherchée, et écart admis avec la mesure. */
export const SPAN_LABEL_DISTANCE_M = 2.5;
export const SPAN_LABEL_TOLERANCE_M = 0.15;
/** Un repère de travée est imprimé SUR sa baie : plus loin, il en désigne une autre. */
export const SPAN_MARK_DISTANCE_M = 1.2;
/** Distance maximale entre une baie et le repère de menuiserie imprimé qui l'atteste. */
export const BAY_MARK_DISTANCE_M = 3;
/** Un repère déjà servi par une ouverture à cette distance ne redemande rien : son trou existe, et
 *  prolonger un mur pour lui en fabriquer un second serait exactement l'allongement opportuniste que
 *  l'exception doit s'interdire. */
export const BAY_SERVED_DISTANCE_M = 1.2;
/** Recouvrement minimal des deux bords d'un mur, en fraction du plus court. Deux traits qui ne se
 *  font face que sur un dixième de leur longueur ne sont pas les deux faces d'un même mur. */
export const MIN_PAIR_OVERLAP = 0.5;
/** LE JAMBAGE (ticket « CORRIGER P-2 / P-8 »). Entre une porte et l'angle du mur, le dessinateur
 *  laisse souvent quelques centimètres de maçonnerie : 10,6 cm pour P-8, 8,5 cm pour P-2 sur le
 *  dossier réel. C'est trop court pour être un mur — MIN_WALL_LENGTH_M le refuse à juste titre —,
 *  mais c'est bien du mur, et c'est justement ce morceau qui referme la baie. Il n'est donc admis
 *  QU'À CETTE CONDITION : prolonger, sur la même ligne et à la même épaisseur, un mur déjà établi,
 *  par-dessus un vide de largeur d'ouverture plausible. Seul, il ne produit jamais rien.
 *  En dessous de 5 cm, ce n'est plus un jambage : c'est une fin de trait. */
export const MIN_JAMB_M = 0.05;
/** Écart d'épaisseur admis entre deux tronçons du MÊME mur, de part et d'autre d'une baie. Deux
 *  morceaux qui ne font pas la même épaisseur sont deux murs, et le vide entre eux n'est pas une
 *  porte. Bien plus serré que la tolérance de jonction ordinaire : un jambage n'a droit à aucune
 *  approximation, sinon il rattacherait n'importe quel bout de mur au premier mur venu. */
export const CONTINUITY_THICKNESS_M = FACE_TOLERANCE_M;
/** LE CALEPINAGE. Un motif de remplissage — carrelage, dallage, bardage, échelle de nez de marches —
 *  se reconnaît à ce qu'un bâtiment ne fait jamais : répéter la même ligne. Cinq traits parallèles
 *  ou plus, couvrant tous la même bande, à moins d'un mètre d'entraxe moyen, sont un remplissage —
 *  jamais des refends. */
export const PATTERN_PITCH_MAX_M = 1;
export const PATTERN_MIN_LINES = 5;
/** Écart admis entre les deux bouts de deux lignes d'un même motif : elles couvrent la même bande.
 *  Relatif d'abord (une maille longue se trace au trait près), plafonné en valeur absolue pour que
 *  deux murs de 20 m ne soient jamais dits « coextensifs » à 3 m près. */
export const PATTERN_EXTENT_TOLERANCE = 0.15;
export const PATTERN_EXTENT_TOLERANCE_M = 0.5;
/** Écart d'épaisseur admis entre deux lignes d'un même motif. Mesuré : 3 mm sur une maille réelle. */
export const PATTERN_THICKNESS_TOLERANCE_M = 0.02;

/** Nombre de traits en dessous duquel une classe d'épaisseur n'est pas statistiquement une famille
 *  de dessin — un trait isolé ne définit pas la plume de la maçonnerie. */
export const MIN_STROKES_PER_CLASS = 20;

const BLACK = /^#0{3,8}$/i;
/** L'ENCRE DE LA MAÇONNERIE n'est pas toujours le noir pur. Un même plan trace ses murs en
 *  « #000000 », « #2d2d2d » et « #3b3b3b » — trois valeurs indiscernables à l'œil, que
 *  `BLACK` sépare pourtant. Le mobilier et les hachures, eux, sont nettement plus clairs
 *  (« #8f8f8f », « #ababab » sur la planche mesurée). Le seuil retient donc l'encre, pas le gris. */
const INK_CHANNEL_MAX = 0x40;
function isInk(colour: string): boolean {
  const match = /^#([0-9a-f]{6})$/i.exec(colour);
  if (!match) return BLACK.test(colour);
  const value = parseInt(match[1], 16);
  return ((value >> 16) & 0xff) <= INK_CHANNEL_MAX && ((value >> 8) & 0xff) <= INK_CHANNEL_MAX && (value & 0xff) <= INK_CHANNEL_MAX;
}
/** Distance d'un point au SEGMENT d'un mur : un about de cloison se pose au MILIEU de la face du
 *  mur qu'il rejoint (jonction en T), pas à son extrémité. */
function distanceToWall(point: Coordinate, wall: { start: Coordinate; end: Coordinate }): number {
  const dx = wall.end.x - wall.start.x, dy = wall.end.y - wall.start.y;
  const span = dx * dx + dy * dy;
  const t = span === 0 ? 0 : Math.max(0, Math.min(1, ((point.x - wall.start.x) * dx + (point.y - wall.start.y) * dy) / span));
  return Math.hypot(point.x - (wall.start.x + t * dx), point.y - (wall.start.y + t * dy));
}

/** LES LIGNES D'UN MOTIF DE REMPLISSAGE, parmi des murs déjà mesurés — voir PATTERN_MIN_LINES. */
function fillPatternIds(walls: ExtractedWall[]): Set<string> {
  const spread = (wall: ExtractedWall) => wall.axis === "h"
    ? { lo: Math.min(wall.start.x, wall.end.x), hi: Math.max(wall.start.x, wall.end.x), fixed: (wall.start.y + wall.end.y) / 2 }
    : { lo: Math.min(wall.start.y, wall.end.y), hi: Math.max(wall.start.y, wall.end.y), fixed: (wall.start.x + wall.end.x) / 2 };
  const combed = new Set<string>();
  for (const axis of ["h", "v"] as const) {
    const onAxis = walls.filter((wall) => wall.axis === axis).map((wall) => ({ wall, ...spread(wall) })).sort((first, second) => first.fixed - second.fixed);
    const families: Array<Array<(typeof onAxis)[number]>> = [];
    for (const entry of onAxis) {
      const tolerance = Math.min(PATTERN_EXTENT_TOLERANCE_M, (entry.hi - entry.lo) * PATTERN_EXTENT_TOLERANCE);
      // MÊME ÉTENDUE ET MÊME ÉPAISSEUR : une trame est régulière en tout. L'épaisseur protège la
      // maçonnerie qui BORDE un calepinage — deux façades se font face sur la même étendue que les
      // lignes qu'elles encadrent, et se feraient emporter avec elles ; elles sont plus épaisses.
      const family = families.find(([first]) => Math.abs(first.lo - entry.lo) <= tolerance
        && Math.abs(first.hi - entry.hi) <= tolerance
        && Math.abs(first.wall.thickness - entry.wall.thickness) <= PATTERN_THICKNESS_TOLERANCE_M);
      if (family) family.push(entry); else families.push([entry]);
    }
    for (const family of families) {
      if (family.length < PATTERN_MIN_LINES) continue;
      // L'entraxe MOYEN, et non chaque pas : ce qui compte est la densité de la trame, pas sa
      // régularité — l'appariement des faces n'en rend qu'une sur deux et le pas alterne.
      const pitch = (family[family.length - 1].fixed - family[0].fixed) / (family.length - 1);
      if (pitch <= 0 || pitch > PATTERN_PITCH_MAX_M) continue;
      for (const entry of family) combed.add(entry.wall.id);
    }
  }
  return combed;
}

const lengthOf = (segment: VectorSegment) => Math.hypot(segment.bx - segment.ax, segment.by - segment.ay);
const angleOf = (segment: VectorSegment) => ((Math.atan2(segment.by - segment.ay, segment.bx - segment.ax) * 180) / Math.PI + 180) % 180;

/** L'épaisseur de plume de la MAÇONNERIE : la plus épaisse des classes suffisamment représentées,
 *  parmi les traits noirs. Le noir écarte d'emblée la végétation (verte) et les repères (bleus) du
 *  dossier réel ; le seuil de représentativité écarte un trait épais isolé.
 *
 *  Cette règle est juste sur la quasi-totalité des planches : la maçonnerie est le trait le plus
 *  gras. Quand elle ne l'est pas, ce n'est pas ici qu'on le corrige — on ne peut pas le savoir sans
 *  essayer d'apparier les traits. Voir buildVectorGeometry, qui rattrape le cas mesuré où cette
 *  plume ne produit AUCUN mur. */
export function masonryStrokeWidth(segments: VectorSegment[]): number | null {
  const counts = new Map<number, number>();
  for (const segment of segments) {
    if (!BLACK.test(segment.colour)) continue;
    const key = Math.round(segment.width * 100) / 100;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const classes = [...counts.entries()].filter(([, count]) => count >= MIN_STROKES_PER_CLASS).sort((a, b) => b[0] - a[0]);
  return classes.length > 0 ? classes[0][0] : null;
}

/** Les classes de plume noire d'une planche, de la plus épaisse à la plus fine. La première est
 *  celle que retient masonryStrokeWidth ; les suivantes sont les recours, dans l'ordre. */
export function blackStrokeClasses(segments: VectorSegment[]): number[] {
  const counts = new Map<number, number>();
  for (const segment of segments) {
    if (!BLACK.test(segment.colour)) continue;
    const key = Math.round(segment.width * 100) / 100;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return [...counts.entries()].filter(([, count]) => count >= MIN_STROKES_PER_CLASS).sort((a, b) => b[0] - a[0]).map(([width]) => width);
}

/** Un bord de mur, ou un morceau de bord : sa position sur l'axe fixe, et son étendue. */
export interface Run { fixed: number; lo: number; hi: number }

/** Fusionne les traits colinéaires d'un même axe en intervalles continus. Sans cela, un bord de mur
 *  dessiné en douze petits segments (ce qui est le cas courant) produirait douze murs. `gap` est la
 *  LACUNE pontée entre deux traits consécutifs : nulle pour un PDF vectoriel (une lacune y est un
 *  choix du dessinateur), elle vaut ~12 cm pour un scan dont la compression interrompt l'encre. */
function mergeRuns(segments: VectorSegment[], axis: "h" | "v", tolerance: number, minLength: number, gap = tolerance): Run[] {
  const lines = new Map<number, { spans: Array<[number, number]>; sum: number; count: number }>();
  for (const segment of segments) {
    const fixed = axis === "h" ? (segment.ay + segment.by) / 2 : (segment.ax + segment.bx) / 2;
    const key = Math.round(fixed / tolerance);
    const a = axis === "h" ? segment.ax : segment.ay;
    const b = axis === "h" ? segment.bx : segment.by;
    const entry = lines.get(key) ?? { spans: [], sum: 0, count: 0 };
    entry.spans.push([Math.min(a, b), Math.max(a, b)]);
    entry.sum += fixed; entry.count += 1;
    lines.set(key, entry);
  }
  const runs: Run[] = [];
  for (const entry of lines.values()) {
    // La position retenue est la MOYENNE RÉELLE des traits du groupe, jamais la case de la grille
    // qui a servi à les regrouper : sans cela l'épaisseur mesurée — une différence entre deux de ces
    // positions — serait arrondie au pas de la grille, et un mur de 20 cm ressortirait à 19,5.
    const fixed = entry.sum / entry.count;
    entry.spans.sort((a, b) => a[0] - b[0]);
    let current = entry.spans[0].slice() as [number, number];
    for (const span of entry.spans.slice(1)) {
      if (span[0] <= current[1] + gap) current[1] = Math.max(current[1], span[1]);
      else { runs.push({ fixed, lo: current[0], hi: current[1] }); current = span.slice() as [number, number]; }
    }
    runs.push({ fixed, lo: current[0], hi: current[1] });
  }
  return runs.filter((run) => run.hi - run.lo >= minLength);
}

/** `jamb` : morceau trop court pour tenir lieu de mur à lui seul. Il ne survit que s'il rejoint un
 *  vrai mur au tour suivant (voir joinBands), et il est supprimé sinon. */
export interface Band { centre: number; thickness: number; lo: number; hi: number; jamb: boolean }

/**
 * Apparie les bords opposés. Chaque bord n'est utilisé qu'UNE fois : c'est ce qui garantit qu'un mur
 * n'est jamais compté deux fois, et qu'un bord de mobilier qui longerait un mur ne crée pas un
 * second mur fantôme.
 *
 * POURQUOI CE N'EST PAS UN SIMPLE « PLUS PROCHE VOISIN » (ticket « CORRIGER P-2 / P-8 »).
 *
 * La version précédente balayait les bords du plus bas au plus haut et donnait à CHACUN, à son tour,
 * le meilleur partenaire encore libre. Deux défauts, et ils se cumulent :
 *   — le premier servi n'est pas le mieux assorti, c'est seulement le premier rencontré ;
 *   — le recouvrement était rapporté au bord le PLUS COURT, si bien qu'un bout de 0,35 m entièrement
 *     couvert par une face de 3,22 m obtenait un score parfait de 1,0.
 *
 * Mesuré sur le dossier réel, page de maçonnerie du rez-de-chaussée : un jambage de 0,35 m
 * (y = 13,32) capturait la face de 3,22 m du mur voisin (y = 13,41), laquelle ne pouvait donc plus
 * s'apparier à SA face opposée — identique, 3,22 m elle aussi, à 20 cm de distance. Le mur de
 * 3,22 m se retrouvait découpé en trois tronçons de 0,35 à 1,67 m, et la porte P-2 qui s'ouvrait à
 * son extrémité disparaissait avec lui. Douze appariements de ce type sur la seule page du RDC.
 *
 * LA CORRECTION. On énumère TOUS les appariements possibles, on les classe, puis on les attribue du
 * meilleur au moins bon — un bord déjà pris ne se reprend pas. Un bout de 0,35 m ne peut donc plus
 * consommer une longue face tant qu'il existe, pour cette face, une correspondance longitudinale
 * meilleure. Le classement suit, dans cet ordre :
 *   1. le RECOUVREMENT LONGITUDINAL rapporté au bord le plus LONG — les deux faces d'un même mur
 *      sont tracées sur la même étendue, et se couvrent donc presque entièrement l'une l'autre ;
 *   2. à recouvrement égal, la PROXIMITÉ : le mur, c'est la paire de faces la plus rapprochée ;
 *      une face plus lointaine qui couvrirait aussi bien est le mur d'après, pas celui-ci ;
 *   3. puis la position, pour que deux dessins identiques donnent deux lectures identiques.
 *
 * Les refus, eux, ne bougent pas : parallélisme (les bords sont pris par axe), épaisseur
 * constructive plausible, recouvrement minimal en valeur absolue et rapporté au bord le plus court.
 */
interface FacePairing { i: number; j: number; thickness: number; lo: number; hi: number; coverage: number; jamb: boolean }

export function pairRuns(fragments: Run[], minThickness: number, maxThickness: number, minLength: number): { bands: Band[]; unpaired: number } {
  const sorted = [...fragments].sort((a, b) => a.fixed - b.fixed);
  const candidates: FacePairing[] = [];
  for (let i = 0; i < sorted.length; i += 1) {
    for (let j = i + 1; j < sorted.length; j += 1) {
      const thickness = sorted[j].fixed - sorted[i].fixed;
      if (thickness < minThickness) continue;
      // Les bords sont triés : au-delà de l'épaisseur maximale, tous les suivants le sont aussi.
      if (thickness > maxThickness) break;
      const lo = Math.max(sorted[i].lo, sorted[j].lo);
      const hi = Math.min(sorted[i].hi, sorted[j].hi);
      const overlap = hi - lo;
      if (overlap < MIN_JAMB_M) continue;
      const first = sorted[i].hi - sorted[i].lo, second = sorted[j].hi - sorted[j].lo;
      if (overlap / Math.min(first, second) < MIN_PAIR_OVERLAP) continue;
      candidates.push({ i, j, thickness, lo, hi, coverage: overlap / Math.max(first, second), jamb: overlap < minLength });
    }
  }
  // LES MURS D'ABORD, LES JAMBAGES ENSUITE — et l'ordre est ce qui empêche la correction de
  // réintroduire le défaut qu'elle corrige : un morceau de 8 cm ne peut pas se voir attribuer la
  // face d'un mur tant qu'un appariement de pleine longueur la réclame.
  candidates.sort((a, b) => Number(a.jamb) - Number(b.jamb) || b.coverage - a.coverage || a.thickness - b.thickness || a.lo - b.lo || a.hi - b.hi || a.i - b.i);

  const used = new Set<number>();
  const bands: Band[] = [];
  for (const pairing of candidates) {
    if (used.has(pairing.i) || used.has(pairing.j)) continue;
    used.add(pairing.i); used.add(pairing.j);
    bands.push({ centre: sorted[pairing.i].fixed + pairing.thickness / 2, thickness: pairing.thickness, lo: pairing.lo, hi: pairing.hi, jamb: pairing.jamb });
  }
  // Rendus dans l'ordre du dessin, et non dans celui du classement : l'identifiant d'un mur est son
  // rang, et il n'a aucune raison de dépendre de la qualité de son appariement.
  bands.sort((first, second) => first.centre - second.centre || first.lo - second.lo);
  // Le compte des bords laissés de côté ne parle que des bords assez longs pour faire un mur : c'est
  // ce qu'il a toujours voulu dire, et un morceau de jambage n'est pas un mur manqué.
  let unpaired = 0;
  for (let index = 0; index < sorted.length; index += 1) {
    if (sorted[index].hi - sorted[index].lo >= minLength && !used.has(index)) unpaired += 1;
  }
  return { bands, unpaired };
}

/** UN MUR PERCÉ RESTE UN MUR. Deux bandes alignées séparées par un vide de largeur plausible sont
 *  les deux morceaux d'un même mur, de part et d'autre d'une porte ou d'une baie : on les réunit.
 *
 *  C'est le seul modèle correct. Les laisser séparés produirait deux murs bout à bout et une
 *  ouverture qui n'appartient à aucun des deux — donc, en pratique, aucune ouverture du tout.
 *
 *  Cette fonction décide de l'EMPRISE DES MURS, et de rien d'autre : le vide qu'elle enjambe n'est
 *  pas pour autant une ouverture, et c'est `openingsOfWall` qui le dira en regardant ce qui est
 *  dessiné. C'est aussi la seule raison d'être de MAX_OPENING_M — au-delà, deux bandes alignées sont
 *  deux murs distincts, jamais un mur percé. */
export function joinBands(bands: Band[], tolerance: number): Band[] {
  const lines = new Map<number, Band[]>();
  for (const band of bands) {
    const key = Math.round(band.centre / tolerance);
    lines.set(key, [...(lines.get(key) ?? []), band]);
  }
  const joined: Band[] = [];
  for (const group of lines.values()) {
    group.sort((first, second) => first.lo - second.lo || first.thickness - second.thickness);
    const taken = new Set<number>();
    for (let index = 0; index < group.length; index += 1) {
      if (taken.has(index)) continue;
      let current: Band = { ...group[index] };
      for (let next = index + 1; next < group.length; next += 1) {
        if (taken.has(next)) continue;
        const gap = group[next].lo - current.hi;
        // UN VOISIN QUI CHEVAUCHE NE ROMPT PLUS LA CHAÎNE — et c'est la SEULE liberté prise ici.
        // Le dossier trace deux fois chaque face, à 1,7 cm d'écart : le même mur produit donc deux
        // familles de bandes qui s'entrelacent sur la même ligne. L'ancien parcours s'arrêtait au
        // premier intrus et repartait de lui, si bien que le mur vertical de la porte P-2 était
        // coupé en deux au milieu de sa propre baie. Une bande qui en recouvre une autre ne peut de
        // toute façon pas être le tronçon suivant du même mur : on la laisse à son tour de parcours.
        if (gap < 0) continue;
        // Tout le reste est inchangé : un vide trop étroit pour une ouverture n'en est pas une, un
        // vide trop large sépare deux murs, et les bandes sont triées.
        if (gap < MIN_OPENING_M || gap > MAX_OPENING_M) break;
        // Deux bandes d'épaisseurs très différentes ne sont pas le même mur percé : c'est la
        // rencontre de deux murs distincts, et le vide entre eux n'est pas une ouverture. Dès qu'un
        // JAMBAGE est en cause, l'épaisseur doit correspondre bien plus étroitement : c'est tout ce
        // qui le rattache au mur, et un morceau de 8 cm rattaché au mauvais mur l'allongerait pour
        // rien.
        const room = current.jamb || group[next].jamb ? CONTINUITY_THICKNESS_M : MAX_WALL_THICKNESS_M / 2;
        if (Math.abs(group[next].thickness - current.thickness) > room) break;
        taken.add(next);
        // Un mur reste un mur en absorbant un jambage ; deux jambages bout à bout ne font toujours
        // pas un mur, et la chaîne entière disparaîtra si elle ne rencontre jamais de maçonnerie
        // établie.
        current = { ...current, hi: group[next].hi, thickness: Math.max(current.thickness, group[next].thickness), jamb: current.jamb && group[next].jamb };
      }
      joined.push(current);
    }
  }
  // LE JAMBAGE SEUL N'EXISTE PAS. Celui qui n'a rejoint aucun mur est rendu au dessin : il n'a pas
  // la longueur d'un mur, et rien ne prouve qu'il en soit un. C'est ce qui empêche cette exception
  // de peupler le plan de bouts de maçonnerie de huit centimètres.
  return joined.filter((band) => !band.jamb);
}

type Span = [number, number];

/** Réunion d'intervalles : ce qui est RECOUVERT, une fois pour toutes. */
function union(spans: Span[]): Span[] {
  const sorted = spans.filter((span) => span[1] > span[0]).sort((a, b) => a[0] - b[0]);
  const merged: Span[] = [];
  for (const span of sorted) {
    const last = merged[merged.length - 1];
    if (last && span[0] <= last[1]) last[1] = Math.max(last[1], span[1]);
    else merged.push([span[0], span[1]]);
  }
  return merged;
}
const covered = (spans: Span[], within: Span): number =>
  union(spans).reduce((total, span) => total + Math.max(0, Math.min(span[1], within[1]) - Math.max(span[0], within[0])), 0);
/** Le complément : ce qui n'est PAS recouvert à l'intérieur d'un intervalle. */
function holes(spans: Span[], within: Span): Span[] {
  const result: Span[] = [];
  let cursor = within[0];
  for (const span of union(spans)) {
    if (span[1] <= within[0] || span[0] >= within[1]) continue;
    if (span[0] > cursor) result.push([cursor, span[0]]);
    cursor = Math.max(cursor, span[1]);
  }
  if (cursor < within[1]) result.push([cursor, within[1]]);
  return result;
}

/** Les OUVERTURES d'un mur, lues sur le dessin et sur rien d'autre.
 *
 *  UNE OUVERTURE EST UN ENDROIT OÙ LA MAÇONNERIE N'EST PAS DESSINÉE, FERMÉ PAR SES TABLEAUX.
 *
 *  Les deux moitiés de cette phrase sont indispensables, et c'est l'expérience du dossier réel qui
 *  l'a montré :
 *   - sans la première, une bande de mur pleine dont l'appariement des bords a échoué ressort en
 *     « ouverture » de 3 m alors que ses deux faces sont tracées d'un bout à l'autre ;
 *   - sans la seconde, la cour plantée entre deux ailes du bâtiment — 4,36 m sans le moindre trait —
 *     devient une porte, et capte le repère d'une menuiserie qui existe ailleurs.
 *
 *  Elle donne aussi, GRATUITEMENT, la séparation des ouvertures voisines : entre deux portes jumelles
 *  le trumeau est dessiné, donc la maçonnerie est présente, donc ce sont deux trous et non un seul.
 *  Rien n'est jamais découpé pour faire entrer une fiche : on ne lit que ce qui est tracé. */
function openingsOfWall(input: {
  band: Band;
  /** Tous les morceaux de face, y compris ceux trop courts pour faire un mur : un trumeau de 20 cm
   *  n'est pas un mur, mais il prouve que le trou s'arrête là. */
  fragments: Run[];
  /** Traits de maçonnerie perpendiculaires au mur : les tableaux. */
  reveals: VectorSegment[];
  axis: "h" | "v";
}): Array<{ span: Span; refused?: string }> {
  const { band, fragments, reveals, axis } = input;
  const faces = [band.centre - band.thickness / 2, band.centre + band.thickness / 2];
  const masonry = fragments
    .filter((run) => faces.some((face) => Math.abs(run.fixed - face) <= FACE_TOLERANCE_M))
    .map((run) => [run.lo, run.hi] as Span);
  const envelope: Span = [band.centre - band.thickness / 2, band.centre + band.thickness / 2];

  const revealAt = (at: number): boolean => {
    const spans: Span[] = [];
    for (const segment of reveals) {
      const position = axis === "h" ? (segment.ax + segment.bx) / 2 : (segment.ay + segment.by) / 2;
      if (Math.abs(position - at) > REVEAL_TOLERANCE_M) continue;
      const q0 = axis === "h" ? segment.ay : segment.ax;
      const q1 = axis === "h" ? segment.by : segment.bx;
      spans.push([Math.min(q0, q1), Math.max(q0, q1)]);
    }
    return covered(spans, envelope) >= band.thickness * REVEAL_COVERAGE;
  };

  return holes(masonry, [band.lo, band.hi])
    .filter((span) => span[1] - span[0] >= MIN_OPENING_M)
    .map((span) => {
      if (!revealAt(span[0]) || !revealAt(span[1])) {
        return { span, refused: "la maçonnerie ne se ferme pas sur un tableau aux deux extrémités : absence de mur (cour, terrasse, retrait), pas une ouverture" };
      }
      return { span };
    });
}

/** LA BAIE EN ABOUT DE MUR.
 *
 *  Sur le dossier réel, la façade sud du salon n'est pas un mur percé : la maçonnerie s'arrête, et la
 *  baie de 8,43 m continue jusqu'à un POTEAU rond. Même chose pour la porte d'entrée, dont le second
 *  jambage est le mur perpendiculaire. Ces baies existent, elles sont dessinées, elles sont cotées et
 *  repérées — mais elles ne sont l'interruption d'aucune bande, donc rien ne les voyait.
 *
 *  On admet alors que l'emprise du mur hôte aille jusqu'au jambage réel. C'est une EXCEPTION, et elle
 *  est tenue par cinq preuves qui doivent TOUTES être réunies :
 *   1. la menuiserie est tracée en travers, dans l'épaisseur du mur, à partir de son extrémité ;
 *   2. elle couvre la baie d'un bout à l'autre ;
 *   3. aucune face de maçonnerie n'est dessinée dans cet intervalle — on ne mange pas du mur ;
 *   4. la baie est refermée à son autre bout par un élément réel : poteau, mur perpendiculaire ;
 *   5. un repère de menuiserie est imprimé contre elle.
 *
 *  Rien n'est jamais prolongé pour faire correspondre une fiche : sans ces cinq preuves, le mur garde
 *  son extrémité et la fiche reste non associée. L'axe, l'épaisseur et le nombre de murs ne changent
 *  jamais — seule l'extrémité concernée avance jusqu'au jambage. */
function bayAtWallEnd(input: {
  band: Band;
  /** `+1` : au-delà de `hi`. `-1` : en deçà de `lo`. */
  direction: 1 | -1;
  fragments: Run[];
  joinery: Run[];
  perpendicular: VectorSegment[];
  local: VectorSegment[];
  marks: PlanMarkPoint[];
  axis: "h" | "v";
}): { bay?: { span: Span; reference: string }; refused?: string } {
  const { band, direction, fragments, joinery, perpendicular, local, marks, axis } = input;
  const start = direction === 1 ? band.hi : band.lo;
  const envelope: Span = [band.centre - band.thickness / 2, band.centre + band.thickness / 2];

  // 1. LA MENUISERIE REPART DES DEUX NUS DU MUR. Une baie vitrée, une porte, un châssis se dessinent
  //    par leurs deux faces, dans l'alignement exact de celles de la maçonnerie. Un axe en pointillé,
  //    une cote, un meuble qui dépasserait d'une extrémité n'en ont qu'une : c'est cette exigence qui
  //    interdit tout allongement opportuniste.
  const onFace = (face: number): Run[] => joinery.filter((run) => Math.abs(run.fixed - face) <= FACE_TOLERANCE_M);
  const faceLines = [envelope[0], envelope[1]].map(onFace);
  const traced = faceLines.every((runs) => runs.some((run) => (direction === 1
    ? run.lo <= start + BAY_JOIN_TOLERANCE_M && run.hi >= start + BAY_JAMB_TRACE_M
    : run.hi >= start - BAY_JOIN_TOLERANCE_M && run.lo <= start - BAY_JAMB_TRACE_M)));
  if (!traced) return { refused: "la menuiserie n'est pas tracée par ses deux nus, dans l'alignement de ceux du mur, au-delà de son extrémité" };

  // 2. LA BAIE S'ARRÊTE SUR UN JAMBAGE RÉEL, et c'est lui qui en donne la longueur — jamais une fiche.
  //    Poteau (il tient dans l'épaisseur du mur) ou mur perpendiculaire (il la traverse) : les deux
  //    ferment une baie, une chaîne de cotes qui traverse la feuille ne ferme rien.
  const crossings: number[] = [];
  const collect = (segments: VectorSegment[], contained: boolean) => {
    const byPosition = new Map<number, { spans: Span[]; sum: number; count: number }>();
    for (const segment of segments) {
      const position = axis === "h" ? (segment.ax + segment.bx) / 2 : (segment.ay + segment.by) / 2;
      if (direction === 1 ? position <= start + MIN_OPENING_M : position >= start - MIN_OPENING_M) continue;
      const q0 = axis === "h" ? segment.ay : segment.ax;
      const q1 = axis === "h" ? segment.by : segment.bx;
      const lo = Math.min(q0, q1), hi = Math.max(q0, q1);
      if (contained && (lo < envelope[0] - band.thickness / 2 || hi > envelope[1] + band.thickness / 2)) continue;
      const key = Math.round(position / BAY_END_TOLERANCE_M);
      const entry = byPosition.get(key) ?? { spans: [], sum: 0, count: 0 };
      entry.spans.push([lo, hi]); entry.sum += position; entry.count += 1;
      byPosition.set(key, entry);
    }
    // La position retenue est celle des traits, jamais la case qui a servi à les regrouper : sinon
    // l'extrémité du mur serait arrondie au pas de la grille.
    for (const entry of byPosition.values()) {
      if (covered(entry.spans, envelope) >= band.thickness * REVEAL_COVERAGE) crossings.push(entry.sum / entry.count);
    }
  };
  collect(perpendicular, false);
  collect(local, true);
  if (crossings.length === 0) return { refused: "aucun jambage réel — poteau ou mur perpendiculaire — ne referme la baie" };
  const far = direction === 1 ? Math.min(...crossings) : Math.max(...crossings);
  const span: Span = direction === 1 ? [start, far] : [far, start];
  const width = span[1] - span[0];
  if (width < MIN_OPENING_M) return { refused: `prolongement de ${width.toFixed(2)} m : trop court pour une ouverture` };

  // 3. AUCUNE MAÇONNERIE DESSINÉE DANS L'INTERVALLE : sinon le mur continue et on lui mangerait sa
  //    propre matière. C'est la garantie qu'on ne prend pas un mur entier pour une ouverture.
  const faces = fragments.filter((run) => [envelope[0], envelope[1]].some((face) => Math.abs(run.fixed - face) <= FACE_TOLERANCE_M));
  const inside = covered(faces.map((run) => [run.lo, run.hi] as Span), [span[0] + BAY_JOIN_TOLERANCE_M, span[1] - BAY_JOIN_TOLERANCE_M]);
  if (inside > 0.05) return { refused: `${inside.toFixed(2)} m de maçonnerie est dessinée dans l'intervalle : le mur continue, ce n'est pas une baie` };

  // 4. LE REPÈRE DE MENUISERIE EST IMPRIMÉ CONTRE LA BAIE, dans sa longueur. C'est la preuve écrite qui
  //    s'ajoute à la preuve dessinée — et elle limite l'exception aux ouvertures réellement repérées.
  const candidates = marks
    .map((item) => ({ item, along: axis === "h" ? item.position.x : item.position.y, across: axis === "h" ? item.position.y : item.position.x }))
    .filter((entry) => entry.along >= span[0] && entry.along <= span[1] && Math.abs(entry.across - band.centre) <= BAY_MARK_DISTANCE_M)
    .sort((a, b) => Math.abs(a.across - band.centre) - Math.abs(b.across - band.centre));
  return candidates.length > 0
    ? { bay: { span, reference: candidates[0].item.reference } }
    : { refused: "aucun repère de menuiserie n'est imprimé contre cette baie" };
}

/** LES TRAVÉES DE FAÇADE : la baie qui EST la façade.
 *
 *  Sur la Villa Mimoun, la ligne sud du séjour ne porte aucune maçonnerie : la baie B-2 est tendue
 *  sur 5,53 m entre un poteau et un mur de refend, B-3 sur 3,08 m. Elles sont dessinées par leurs
 *  DEUX NUS de dormant, à 9 cm l'un de l'autre, exactement comme un mur est dessiné par ses deux
 *  bords — et c'est ce qui permet de les mesurer sans rien deviner.
 *
 *  ON NE FABRIQUE PAS DE MUR POUR AUTANT. Une travée n'est pas de la maçonnerie : elle sort d'ici
 *  dans sa propre liste, elle ne compte pas dans `walls`, et rien de plein n'est posé derrière son
 *  vitrage. Ce qui la distingue d'une paire de traits quelconque — un meuble, une chaîne de cotes,
 *  le double fin d'un mur — ce sont quatre preuves qui doivent TOUTES être réunies :
 *   1. deux nus parallèles d'épaisseur de dormant, qui se recouvrent presque entièrement ;
 *   2. aucune maçonnerie dessinée sur ces deux lignes, et aucun mur qui les recouvre — sinon la
 *      « travée » n'est que le doublon fin d'un mur, ou la menuiserie d'une baie déjà percée ;
 *   3. un repère de menuiserie imprimé DANS la travée ;
 *   4. une cote de largeur imprimée à côté, égale à la longueur mesurée.
 *  La cinquième preuve — la fiche du repérage — est vérifiée en aval, là où le tableau est lu.
 *
 *  La travée doit enfin tomber dans l'emprise des murs du niveau : une menuiserie dessinée au large
 *  du bâtiment est une élévation de détail, un châssis de garage voisin, pas une façade de la villa. */
function facadeSpansOf(input: {
  joinery: Run[];
  fragments: Run[];
  bands: Band[];
  marks: PlanMarkPoint[];
  dimensions: PrintedDimension[];
  envelope: { minX: number; maxX: number; minY: number; maxY: number } | null;
  axis: "h" | "v";
  levelId: string;
}): ExtractedFacadeSpan[] {
  const { joinery, fragments, bands, marks, dimensions, envelope, axis, levelId } = input;
  const sorted = [...joinery].sort((a, b) => a.fixed - b.fixed);
  const spans: ExtractedFacadeSpan[] = [];
  const used = new Set<number>();
  for (let i = 0; i < sorted.length; i += 1) {
    if (used.has(i)) continue;
    // Le nu opposé est celui qui recouvre le PLUS le premier, jamais le premier venu : entre les
    // deux nus du dormant, une baie porte aussi les traits de ses ouvrants, plus courts. Les prendre
    // pour la travée en aurait raccourci la mesure de 20 cm.
    let best: { j: number; lo: number; hi: number; width: number } | null = null;
    for (let j = i + 1; j < sorted.length; j += 1) {
      const thickness = sorted[j].fixed - sorted[i].fixed;
      if (thickness < MIN_SPAN_THICKNESS_M) continue;
      if (thickness > MAX_SPAN_THICKNESS_M) break;
      const lo = Math.max(sorted[i].lo, sorted[j].lo);
      const hi = Math.min(sorted[i].hi, sorted[j].hi);
      const width = hi - lo;
      if (width < MIN_OPENING_M) continue;
      const shortest = Math.min(sorted[i].hi - sorted[i].lo, sorted[j].hi - sorted[j].lo);
      if (width / shortest < MIN_SPAN_OVERLAP) continue;
      if (!best || width > best.width) best = { j, lo, hi, width };
    }
    if (best) {
      const { j, lo, hi, width } = best;
      const thickness = sorted[j].fixed - sorted[i].fixed;
      const centre = sorted[i].fixed + thickness / 2;

      // 2. AUCUNE MAÇONNERIE. Ni sur les nus eux-mêmes, ni sous la forme d'un mur qui recouvrirait
      //    la travée : dans les deux cas, ce qu'on tient n'est pas une façade vitrée mais le dessin
      //    d'un mur — que ce ticket a précisément l'interdiction de doubler.
      const onNu = fragments.some((run) => [sorted[i].fixed, sorted[j].fixed].some((nu) => Math.abs(run.fixed - nu) <= FACE_TOLERANCE_M) && run.hi > lo + 0.05 && run.lo < hi - 0.05);
      const inWall = bands.some((band) => Math.abs(band.centre - centre) <= band.thickness / 2 + FACE_TOLERANCE_M && band.hi > lo + 0.05 && band.lo < hi - 0.05);
      if (onNu || inWall) { continue; }

      const point = (value: number): Coordinate => (axis === "h" ? { x: value, y: centre } : { x: centre, y: value });
      const start = point(lo);
      const end = point(hi);
      if (envelope) {
        const inside = (coordinate: Coordinate) => coordinate.x >= envelope.minX && coordinate.x <= envelope.maxX && coordinate.y >= envelope.minY && coordinate.y <= envelope.maxY;
        if (!inside(start) || !inside(end)) continue;
      }

      // 3. LE REPÈRE, imprimé dans la longueur de la travée.
      const mark = marks
        .map((item) => ({ item, along: axis === "h" ? item.position.x : item.position.y, across: axis === "h" ? item.position.y : item.position.x }))
        .filter((entry) => entry.along >= lo && entry.along <= hi && Math.abs(entry.across - centre) <= SPAN_MARK_DISTANCE_M)
        .sort((a, b) => Math.abs(a.across - centre) - Math.abs(b.across - centre))[0];
      if (!mark) continue;

      // 4. LA COTE DE LARGEUR, qui doit retrouver la longueur mesurée. C'est la preuve écrite que
      //    ces deux traits sont bien la baie que le dessinateur a cotée, et pas un tracé voisin.
      const middle = point((lo + hi) / 2);
      const label = dimensions
        .filter((entry) => Math.abs(entry.value - width) <= SPAN_LABEL_TOLERANCE_M && Math.hypot(entry.position.x - middle.x, entry.position.y - middle.y) <= SPAN_LABEL_DISTANCE_M)
        .sort((a, b) => Math.abs(a.value - width) - Math.abs(b.value - width))[0];
      if (!label) continue;

      used.add(i); used.add(j);
      const round = (value: number) => Math.round(value * 1000) / 1000;
      spans.push({
        id: `${levelId}-s${axis}${spans.length}`,
        axis,
        start: { x: round(start.x), y: round(start.y) },
        end: { x: round(end.x), y: round(end.y) },
        thickness: round(thickness),
        width: round(width),
        reference: mark.item.reference,
        printedWidth: label.value,
      });
    }
  }
  // Un repère désigne UNE menuiserie : on garde la plus longue travée qui le porte, jamais deux.
  const byReference = new Map<string, ExtractedFacadeSpan>();
  for (const span of spans) {
    const previous = byReference.get(span.reference);
    if (!previous || span.width > previous.width) byReference.set(span.reference, span);
  }
  return [...byReference.values()];
}

/** Construit murs et ouvertures à partir des traits d'une page, déjà convertis en MÈTRES.
 *  `metresPerPoint` vient de l'échelle du cartouche, vérifiée séparément (voir verifyScale). */
export function buildVectorGeometry(
  segments: VectorSegment[],
  metresPerPoint: number,
  levelId: string,
  options: { marks?: PlanMarkPoint[]; dimensions?: PrintedDimension[]; gap?: number; overall?: number[] } = {},
): VectorPlanGeometry | null {
  // QUELLE PLUME DESSINE LA MAÇONNERIE ?
  //
  // La règle historique retenait la classe noire la plus ÉPAISSE. Elle est juste sur beaucoup de
  // planches, et fausse dès que l'épaisseur ne trie plus : mesuré sur un plan RDC réel au 1/75
  // (22 760 traits, quatre classes noires), la plus épaisse était un cadre — 5 murs bruts, AUCUN
  // mur structurel ; la deuxième dessinait un détail dans un coin — 13 murs sur 3,6 × 7,9 m ; et
  // c'est la TROISIÈME, la plus fine des trois, qui portait la maison : 23 murs structurels sur
  // 18,9 × 9,6 m, soit exactement les cotes hors-tout imprimées sur la planche.
  //
  // Ce qui départage n'est ni l'épaisseur du trait, ni le NOMBRE de murs — compter les murs fait
  // gagner une plume de mobilier dès qu'elle dessine trois meubles fermés plutôt qu'une pièce, et
  // c'est exactement ce qui cassait la lecture de Villa Mimoun. Ce qui départage, c'est l'ÉTENDUE :
  // la maçonnerie est l'enveloppe du bâtiment, elle couvre la planche. Un cadre n'apparie aucun
  // mur, un détail et un meuble restent locaux — 28 m² et 4 m² d'emprise contre 181 m².
  //
  // À égalité, la plus épaisse l'emporte : la règle historique décide donc partout où elle décidait
  // déjà. Chaque classe est effectivement construite — il n'existe aucun moyen de connaître
  // l'emprise d'une plume sans extraire ses murs — et elles sont peu nombreuses (deux à cinq sur
  // les planches mesurées).
  // UN MUR N'EST PAS TOUJOURS TRACÉ AVEC UNE SEULE PLUME. Ses deux faces peuvent l'être avec deux
  // épaisseurs voisines, et l'appariement, qui ne regarde qu'une classe à la fois, ne les voit
  // alors jamais ensemble. Mesuré sur une planche réelle : la meilleure classe seule relevait 23
  // murs structurels et 90 m de maçonnerie ; les classes voisines fondues en relèvent 94 et 230 m,
  // pour une emprise de 18,9 m — exactement la cote hors-tout imprimée.
  //
  // MAIS ON NE FOND QUE DES PLUMES COMPARABLES, et c'est essentiel : la menuiserie est reconnue
  // précisément parce qu'elle est tracée PLUS FIN que la maçonnerie (voir `thin` dans
  // buildWithStroke). Fondre toutes les plumes noires efface cette distinction — mesuré sur Villa
  // Mimoun, dont la maçonnerie est au 0,96 et la menuiserie aux 0,24 / 0,12 : 12 ouvertures lues
  // deviennent 5, et la porte P-2 disparaît. Une bande ne réunit donc que les classes dont la plus
  // fine vaut au moins la moitié de la plus épaisse — deux traits de maçonnerie, jamais un trait de
  // maçonnerie et un trait de menuiserie.
  const classes = blackStrokeClasses(segments);
  /** Rapport minimal entre la plume la plus fine et la plus épaisse d'une même bande. */
  const SAME_WEIGHT_RATIO = 0.5;
  const penOf = (segment: VectorSegment) => Math.round(segment.width * 100) / 100;
  // L'encre de la maçonnerie n'est pas toujours le noir pur (voir isInk) : les nuances très sombres
  // d'une même planche sont traitées comme une seule encre avant tout appariement.
  const inkedClasses = blackStrokeClasses(segments.map((segment) => (isInk(segment.colour) ? { ...segment, colour: "#000000" } : segment)));
  const bands = inkedClasses
    .map((top) => inkedClasses.filter((width) => width <= top && width >= top * SAME_WEIGHT_RATIO))
    .filter((band) => band.length > 1);

  // La cote de référence est la PLUS GRANDE de la planche, et elle seule : c'est la dimension
  // hors-tout du bâtiment. Accepter n'importe quelle cote ferait s'« accorder » une lecture de trois
  // murs avec la largeur d'une chambre — mesuré sur NIGHTY NINE, où une lecture de 7,80 m tombait
  // sur la cote 7,9 d'une pièce et gagnait contre le bâtiment entier.
  const longest = Math.max(0, ...(options.overall ?? []));
  const spanOf = (geometry: VectorPlanGeometry) => Math.max(geometry.extent.width, geometry.extent.height);
  const agreesWithPlate = (geometry: VectorPlanGeometry): boolean =>
    longest > 0 && spanOf(geometry) > 0 && Math.abs(longest - spanOf(geometry)) / longest * 100 <= ENVELOPE_TOLERANCE_PERCENT;

  const candidates: MasonryLayer[] = [
    ...classes.map((width) => ({ label: `plume noire ${width}`, strokeWidth: width, holds: (segment: VectorSegment) => BLACK.test(segment.colour) && penOf(segment) === width })),
    ...bands.map((band) => ({ label: `plumes d'encre ${band.join(" + ")}`, strokeWidth: null, holds: (segment: VectorSegment) => isInk(segment.colour) && band.includes(penOf(segment)) })),
    ...colourLayers(segments, metresPerPoint, longest),
  ];
  // LA PLANCHE DIT SA PROPRE TAILLE. Les cotes hors-tout imprimées ne servent pas à fabriquer de la
  // géométrie — c'est interdit, et ce serait faux — mais à DÉPARTAGER deux lectures qui existent
  // déjà : celle qui reproduit la dimension écrite est la bonne, celle qui ne la reproduit pas lit
  // autre chose que le bâtiment. Sur NIGHTY NINE, la lecture polluée par les chaînes de cotes donne
  // 22,22 m quand la planche imprime 18,9 ; la lecture de la maçonnerie donne 18,7.
  //
  // C'est un FILTRE, jamais un classement : à l'intérieur des lectures qui s'accordent avec la
  // planche, c'est le métré qui décide, comme avant. Et quand aucune ne s'accorde — ou qu'aucune
  // cote n'est lisible — tout le monde reste en lice : la règle d'origine décide seule.
  let result: VectorPlanGeometry | null = null;
  let best = 0;
  let bestAgrees = false;
  for (const attempt of candidates) {
    const candidate = buildWithStroke(segments, metresPerPoint, levelId, options, attempt);
    if (!candidate) continue;
    // LE MÉTRÉ DE MAÇONNERIE, et non le nombre de murs, ni l'étendue de leur boîte, ni la surface
    // qu'ils enferment. Chacun de ces trois-là a été essayé et chacun se trompe sur une planche
    // réelle : compter les murs fait gagner une plume de mobilier dès qu'elle dessine trois meubles
    // fermés ; mesurer la boîte fait gagner une plume qui déborde du bâti ; et mesurer la SURFACE
    // ENCLOSE fait perdre Villa Mimoun, dont la plume de maçonnerie (0,96) n'enferme rien du tout
    // faute de portes rebouchées, quand sa plume de cotes (0,12) enferme 47 m². La longueur cumulée
    // de murs STRUCTURELS, elle, dit ce qui a réellement été relevé de maçonnerie.
    const covered = structuralWalls(candidate.walls).kept.reduce((total, wall) => total + Math.hypot(wall.end.x - wall.start.x, wall.end.y - wall.start.y), 0);
    // `>` et non `>=` : les candidates arrivent dans l'ordre historique — plume noire la plus
    // épaisse d'abord, bandes d'encre ensuite, couches de couleur en dernier. La première à
    // atteindre un métré le garde, ce qui laisse la règle d'origine décider partout où elle
    // décidait déjà.
    const agrees = agreesWithPlate(candidate);
    const better = result === null || (agrees && !bestAgrees) || (agrees === bestAgrees && covered > best);
    if (better) { best = covered; bestAgrees = agrees; result = candidate; }
  }
  // Aucune candidate ne relève de maçonnerie : on rend quand même ce qu'a donné la plus épaisse,
  // pour que l'appelant dispose de la mesure au lieu d'un simple `null` — c'est lui qui refuse.
  return result;
}

/** UNE COUCHE DE DESSIN : la règle qui dit, trait par trait, « ceci est de la maçonnerie ». */
interface MasonryLayer {
  label: string;
  /** La plume de la couche, quand elle n'en a qu'une — sinon `null`. */
  strokeWidth: number | null;
  holds: (segment: VectorSegment) => boolean;
}

/** UN TRAIT QU'ON NE VOIT PAS N'EST PAS UN MUR. Un plan se sert d'encre BLANCHE pour masquer : on
 *  pose un aplat blanc sur le fond pour y écrire une cote ou dégager un symbole. Ces aplats suivent
 *  souvent la maçonnerie et forment donc, géométriquement, des « murs » parfaits à l'emprise juste
 *  — mesuré sur NIGHTY NINE : 38 bandes sur exactement 18,93 m, et pas un seul mur réel. Rien sur
 *  la planche imprimée ne les montre : ils ne peuvent pas être de la maçonnerie. */
const INVISIBLE_CHANNEL_MIN = 0xf0;
/** Écart admis entre les trois canaux pour qu'une encre soit dite NEUTRE. Un gris de dessin est
 *  rigoureusement neutre (« #8f8f8f », « #3b3b3b ») ; un vert de végétation, un bleu de repère ou
 *  un rouge de réseau ne le sont jamais. */
const NEUTRAL_CHANNEL_SPREAD = 0x10;
function channels(colour: string): [number, number, number] | null {
  const match = /^#([0-9a-f]{6})$/i.exec(colour);
  if (!match) return null;
  const value = parseInt(match[1], 16);
  return [(value >> 16) & 0xff, (value >> 8) & 0xff, value & 0xff];
}
function paintsNothing(colour: string): boolean {
  const rgb = channels(colour);
  return rgb !== null && rgb.every((channel) => channel >= INVISIBLE_CHANNEL_MIN);
}
/** UNE MAÇONNERIE SE TRACE EN ENCRE NEUTRE. C'est ce qui reste vrai quand « la maçonnerie est
 *  noire » ne l'est plus : un plan trace ses murs en noir ou en gris, jamais en vert ni en bleu —
 *  ces couleurs-là portent la végétation, les repères, les réseaux. Écarter les teintes protège la
 *  règle d'origine (une planche entièrement verte reste un refus) sans interdire les gris, où
 *  certaines planches mettent pourtant toute leur maçonnerie. */
function isNeutralInk(colour: string): boolean {
  const rgb = channels(colour);
  return rgb !== null && Math.max(...rgb) - Math.min(...rgb) <= NEUTRAL_CHANNEL_SPREAD;
}

/** LA MAÇONNERIE N'EST PAS TOUJOURS L'ENCRE LA PLUS SOMBRE, et c'est la découverte de la planche
 *  NIGHTY NINE. Elle y est tracée en gris moyen — les murs porteurs en « #3b3b3b », les cloisons en
 *  « #8f8f8f » —, tandis que le NOIR PUR porte les axes, les chaînes de cotes et les appareils
 *  sanitaires. Un critère de noirceur retenait donc précisément ce qu'il fallait écarter.
 *
 *  Ce qu'une couleur est — mur, meuble, cote — ne se lit pas dans sa valeur : il faut essayer. On
 *  propose donc chaque couleur suffisamment représentée, puis les RÉUNIONS cumulatives des
 *  couleurs, de la plus « maçonne » à la moins — une planche sépare couramment ses porteurs et ses
 *  cloisons en deux couches, et aucune des deux seule ne donne le bâtiment. Le classement se fait
 *  sur la longueur de bords APPARIÉS en bandes d'épaisseur architecturale : un mur se dessine à
 *  deux faces parallèles, une chaîne de cotes non. C'est un ordre de présentation, pas une
 *  décision — c'est la surface enclose qui tranche, dans buildVectorGeometry. */
function colourLayers(segments: VectorSegment[], metresPerPoint: number, limit: number): MasonryLayer[] {
  const byColour = new Map<string, VectorSegment[]>();
  for (const segment of segments) {
    // L'encre NOIRE PURE est déjà traitée, plume par plume, par les candidates historiques. En
    // proposer une couche fondrait toutes ses plumes en une seule et effacerait ce qui distingue la
    // menuiserie de la maçonnerie : elle est tracée PLUS FIN. Mesuré sur Villa Mimoun, dont la
    // maçonnerie est au 0,96 et la menuiserie aux 0,24 / 0,12 — la couche fondue relève plus de
    // métré, gagne au classement, et la porte P-2 disparaît. Les couches de couleur servent à lire
    // ce que la plume ne trie PAS ; là où elle trie, on ne la court-circuite pas.
    if (BLACK.test(segment.colour)) continue;
    if (paintsNothing(segment.colour) || !isNeutralInk(segment.colour)) continue;
    byColour.set(segment.colour, [...(byColour.get(segment.colour) ?? []), segment]);
  }
  // Emprise du DESSIN de chaque couche, en mètres : ce qu'elle couvre de la planche.
  const extents = new Map<string, Array<{ width: number; height: number }>>();
  for (const [colour, set] of byColour) {
    const xs = set.flatMap((segment) => [segment.ax, segment.bx]), ys = set.flatMap((segment) => [segment.ay, segment.by]);
    extents.set(colour, [{ width: (Math.max(...xs) - Math.min(...xs)) * metresPerPoint, height: (Math.max(...ys) - Math.min(...ys)) * metresPerPoint }]);
  }
  const ranked = [...byColour]
    .filter(([, set]) => set.length >= MIN_STROKES_PER_CLASS)
    .map(([colour, set]) => ({ colour, pairedLength: pairedFaceLength(set, metresPerPoint) }))
    .filter((entry) => entry.pairedLength > 0)
    .sort((first, second) => second.pairedLength - first.pairedLength)
    .map((entry) => entry.colour);
  const layers: MasonryLayer[] = ranked.map((colour) => ({ label: `couche ${colour}`, strokeWidth: null, holds: (segment: VectorSegment) => segment.colour === colour }));
  // LES RÉUNIONS, SOUS LA CONTRAINTE DE LA PLANCHE. Une planche sépare couramment ses murs porteurs
  // et ses cloisons en deux couches, et aucune des deux seule ne donne le bâtiment : il faut les
  // réunir. Mais réunir au hasard du classement fait entrer la couche des chaînes de cotes, qui
  // déborde du bâti de plusieurs mètres et emporte tout.
  //
  // La planche dit elle-même où s'arrête le bâtiment : sa plus grande cote imprimée. Une couche qui
  // pousse l'emprise au-delà n'est pas de la maçonnerie — on ne la réunit pas. La contrainte ne
  // fabrique aucune géométrie : elle ne fait qu'interdire une réunion.
  if (limit > 0) {
    const accepted: string[] = [];
    for (const colour of ranked) {
      const trial = [...accepted, colour];
      const xs = trial.flatMap((c) => extents.get(c) ?? []);
      if (xs.length === 0) continue;
      const span = Math.max(...xs.map((e) => Math.max(e.width, e.height)));
      if (span > limit * (1 + ENVELOPE_TOLERANCE_PERCENT / 100)) continue;
      accepted.push(colour);
      if (accepted.length > 1) {
        const chosen = new Set(accepted);
        layers.push({ label: `couches ${accepted.join(" + ")}`, strokeWidth: null, holds: (segment: VectorSegment) => chosen.has(segment.colour) });
      }
    }
  }
  return layers;
}

/** Longueur de bords qui s'apparient en bandes d'épaisseur de mur, dans une couche — mesure brute,
 *  sans aucun jugement architectural : elle ne sert qu'à ordonner les essais. */
function pairedFaceLength(points: VectorSegment[], metresPerPoint: number): number {
  const segments = points.map((segment) => ({
    ...segment,
    ax: segment.ax * metresPerPoint, ay: segment.ay * metresPerPoint,
    bx: segment.bx * metresPerPoint, by: segment.by * metresPerPoint,
  }));
  const paired: ExtractedWall[] = [];
  for (const axis of ["h", "v"] as const) {
    const oriented = segments.filter((segment) => {
      const angle = angleOf(segment);
      return axis === "h" ? angle < ANGLE_TOLERANCE_DEG || angle > 180 - ANGLE_TOLERANCE_DEG : Math.abs(angle - 90) < ANGLE_TOLERANCE_DEG;
    });
    const fragments = mergeRuns(oriented.filter((segment) => lengthOf(segment) > 0), axis, COLLINEAR_TOLERANCE_M, 0);
    pairRuns(fragments, MIN_WALL_THICKNESS_M, MAX_WALL_THICKNESS_M, MIN_WALL_LENGTH_M).bands.forEach((band, index) => {
      if (band.jamb) return;
      paired.push({
        id: `${axis}${index}`, axis, thickness: band.thickness,
        start: axis === "h" ? { x: band.lo, y: band.centre } : { x: band.centre, y: band.lo },
        end: axis === "h" ? { x: band.hi, y: band.centre } : { x: band.centre, y: band.hi },
      });
    });
  }
  // LE MÉTRÉ STRUCTUREL, exactement celui qui départage les lectures dans buildVectorGeometry : une
  // couche s'ordonne sur ce qu'elle relève de MAÇONNERIE, pas sur ce qu'elle apparie. Sans cela,
  // une couche de mobilier gagne — mesuré sur NIGHTY NINE, les lits, la table et le canapé
  // apparient 39 m contre 33 m pour la couche qui porte les façades ; en métré structurel, où un
  // meuble n'est plus relié à rien et où un calepinage n'est plus une trame, 18 m contre 37 m.
  return structuralWalls(paired).kept.reduce((total, wall) => total + Math.hypot(wall.end.x - wall.start.x, wall.end.y - wall.start.y), 0);
}

/** L'épaisseur au-delà de laquelle une bande n'est plus une CLOISON de distribution mais un refend :
 *  un refend porte, il se trace avec le gros œuvre et appartient donc à la couche de la maçonnerie.
 *  Mesuré : les cloisons d'une maison individuelle sont cotées 7 à 10 cm sur la planche. */
export const MAX_PARTITION_THICKNESS_M = 0.15;
/** Distance à laquelle l'about d'une cloison est dit rejoindre le mur qu'il bute. Même valeur que
 *  la tolérance de jonction du squelette porteur : c'est la même jonction. */
export const PARTITION_JOIN_M = 0.25;
/** Longueur à partir de laquelle une cloison n'a plus besoin de ses deux appuis : en dessous, un
 *  fragment qui ne bute que d'un côté est un retour de placard ou un montant de meuble. */
export const PARTITION_SINGLE_SUPPORT_M = 1.5;

/** LA DISTRIBUTION SE LIT APRÈS LE GROS ŒUVRE, ET SEULEMENT DEDANS.
 *
 *  Une planche ne trace pas ses cloisons comme ses murs porteurs : les porteurs sont pochés d'une
 *  encre grise épaisse, les cloisons d'un double trait fin — mesuré sur NIGHTY NINE, où la couche
 *  qui porte l'enveloppe (18,7 m de façade, exactement la cote imprimée) ne contient pas une seule
 *  cloison, et où celle qui les contient porte aussi les chaînes de cotes et les axes. Aucune
 *  couche unique ne donne donc la maison, et les réunir revient à réunir les cotes avec les murs.
 *
 *  Ce qui distingue une cloison d'une chaîne de cotes n'est ni sa couleur ni sa plume : c'est ce
 *  qu'elle FAIT. Une cloison est fine, elle tient TOUT ENTIÈRE dans l'enveloppe déjà mesurée, et
 *  ses DEUX abouts butent contre de la maçonnerie déjà reconnue — directement, ou par une autre
 *  cloison qui, elle, bute. Une chaîne de cotes sort du bâtiment ; un axe ne s'apparie pas en
 *  bande ; un meuble touche au plus d'un côté ; un calepinage se répète à l'identique.
 *
 *  Cette passe n'invente aucune géométrie : elle ne retient que des bandes réellement dessinées,
 *  et seulement celles que le gros œuvre déjà lu vient confirmer. */
function partitionWalls(input: {
  /** Les traits que la couche de maçonnerie n'a PAS retenus, déjà convertis en mètres. */
  rest: VectorSegment[];
  envelope: { minX: number; maxX: number; minY: number; maxY: number };
  walls: ExtractedWall[];
  levelId: string;
  gap: number;
}): ExtractedWall[] {
  if (input.walls.length === 0) return [];
  const visible = input.rest.filter((segment) => isNeutralInk(segment.colour) && !paintsNothing(segment.colour) && lengthOf(segment) > 0);
  const round = (value: number) => Math.round(value * 1000) / 1000;
  const candidates: ExtractedWall[] = [];
  for (const axis of ["h", "v"] as const) {
    const oriented = visible.filter((segment) => {
      const angle = angleOf(segment);
      return axis === "h" ? angle < ANGLE_TOLERANCE_DEG || angle > 180 - ANGLE_TOLERANCE_DEG : Math.abs(angle - 90) < ANGLE_TOLERANCE_DEG;
    });
    const fragments = mergeRuns(oriented, axis, COLLINEAR_TOLERANCE_M, 0, input.gap);
    // Les tronçons d'une même cloison, de part et d'autre de sa porte, sont un seul ouvrage.
    const bands = joinBands(pairRuns(fragments, MIN_WALL_THICKNESS_M, MAX_PARTITION_THICKNESS_M, MIN_WALL_LENGTH_M).bands, COLLINEAR_TOLERANCE_M * 3);
    bands.forEach((band, index) => {
      if (band.jamb) return;
      candidates.push({
        id: `${input.levelId}-p${axis}${index}`, axis, thickness: round(band.thickness),
        start: axis === "h" ? { x: round(band.lo), y: round(band.centre) } : { x: round(band.centre), y: round(band.lo) },
        end: axis === "h" ? { x: round(band.hi), y: round(band.centre) } : { x: round(band.centre), y: round(band.hi) },
      });
    });
  }
  // DEDANS, et pas à cheval : une cloison qui sort de l'enveloppe est une chaîne de cotes ou une
  // bordure. La marge est celle d'une jonction — un about se pose SUR le nu du mur, donc à son
  // épaisseur près.
  const inside = (wall: ExtractedWall) =>
    Math.min(wall.start.x, wall.end.x) >= input.envelope.minX - PARTITION_JOIN_M
    && Math.max(wall.start.x, wall.end.x) <= input.envelope.maxX + PARTITION_JOIN_M
    && Math.min(wall.start.y, wall.end.y) >= input.envelope.minY - PARTITION_JOIN_M
    && Math.max(wall.start.y, wall.end.y) <= input.envelope.maxY + PARTITION_JOIN_M;
  const combed = fillPatternIds(candidates);
  let pool = candidates.filter((wall) => inside(wall) && !combed.has(wall.id));

  // LES ABOUTS BUTENT, et l'appui se propage : une cloison qui bute sur une cloison déjà confirmée
  // est confirmée à son tour. On recommence tant que la liste grandit — la distribution d'un
  // logement est un arbre qui part des murs porteurs.
  //
  // Deux appuis par principe. Un seul suffit quand la cloison est LONGUE, et c'est nécessaire : la
  // maçonnerie relevée est lacunaire là où une baie n'a pas été refermée, et une cloison de chambre
  // se retrouve alors à buter dans le vide. Sous 1,50 m, en revanche, un fragment à un seul appui
  // n'est pas une cloison — c'est un retour de placard, un montant de meuble ou une amorce de cote.
  const confirmed: ExtractedWall[] = [];
  const buttsAgainst = (point: Coordinate, against: ExtractedWall[]) =>
    against.some((other) => distanceToWall(point, other) <= PARTITION_JOIN_M);
  for (;;) {
    const support = [...input.walls, ...confirmed];
    const found = pool.filter((wall) => {
      const appuis = Number(buttsAgainst(wall.start, support)) + Number(buttsAgainst(wall.end, support));
      return appuis === 2 || (appuis === 1 && Math.hypot(wall.end.x - wall.start.x, wall.end.y - wall.start.y) >= PARTITION_SINGLE_SUPPORT_M);
    });
    if (found.length === 0) break;
    confirmed.push(...found);
    const taken = new Set(found.map((wall) => wall.id));
    pool = pool.filter((wall) => !taken.has(wall.id));
  }
  return confirmed;
}

function buildWithStroke(
  segments: VectorSegment[],
  metresPerPoint: number,
  levelId: string,
  options: { marks?: PlanMarkPoint[]; dimensions?: PrintedDimension[]; gap?: number; overall?: number[] },
  layer: MasonryLayer,
): VectorPlanGeometry | null {
  const gap = options.gap ?? COLLINEAR_TOLERANCE_M;

  const candidates = segments.filter((segment) => layer.holds(segment));
  const thinStrokes = segments.length - candidates.length;
  const metric = candidates.map((segment) => ({
    ...segment,
    ax: segment.ax * metresPerPoint, ay: segment.ay * metresPerPoint,
    bx: segment.bx * metresPerPoint, by: segment.by * metresPerPoint,
  }));
  const horizontal = metric.filter((segment) => { const a = angleOf(segment); return a < ANGLE_TOLERANCE_DEG || a > 180 - ANGLE_TOLERANCE_DEG; });
  const vertical = metric.filter((segment) => Math.abs(angleOf(segment) - 90) < ANGLE_TOLERANCE_DEG);
  const nonOrthogonal = metric.length - horizontal.length - vertical.length;

  // Les MORCEAUX de face, sans longueur minimale : ils ne font pas de mur à eux seuls, mais ils
  // disent où la maçonnerie est réellement dessinée — donc où elle ne l'est pas. Ils servent deux
  // fois : à situer les trous d'un mur, et à fournir les JAMBAGES qui referment une baie (voir
  // pairRuns et joinBands, ticket « CORRIGER P-2 / P-8 »).
  const hFragments = mergeRuns(horizontal.filter((segment) => lengthOf(segment) > 0), "h", COLLINEAR_TOLERANCE_M, 0, gap);
  const vFragments = mergeRuns(vertical.filter((segment) => lengthOf(segment) > 0), "v", COLLINEAR_TOLERANCE_M, 0, gap);
  const hPairs = pairRuns(hFragments, MIN_WALL_THICKNESS_M, MAX_WALL_THICKNESS_M, MIN_WALL_LENGTH_M);
  const vPairs = pairRuns(vFragments, MIN_WALL_THICKNESS_M, MAX_WALL_THICKNESS_M, MIN_WALL_LENGTH_M);
  // La menuiserie est tracée d'un trait FIN : elle n'appartient donc pas à la plume de la maçonnerie.
  const thin = segments
    .filter((segment) => !layer.holds(segment))
    .map((segment) => ({
      ...segment,
      ax: segment.ax * metresPerPoint, ay: segment.ay * metresPerPoint,
      bx: segment.bx * metresPerPoint, by: segment.by * metresPerPoint,
    }))
    .filter((segment) => lengthOf(segment) > 0);
  const drawn = [...metric, ...thin];
  const hJoinery = mergeRuns(thin.filter((segment) => { const a = angleOf(segment); return a < ANGLE_TOLERANCE_DEG || a > 180 - ANGLE_TOLERANCE_DEG; }), "h", COLLINEAR_TOLERANCE_M, 0);
  const vJoinery = mergeRuns(thin.filter((segment) => Math.abs(angleOf(segment) - 90) < ANGLE_TOLERANCE_DEG), "v", COLLINEAR_TOLERANCE_M, 0);

  const round = (value: number) => Math.round(value * 1000) / 1000;
  const walls: ExtractedWall[] = [];
  const openings: ExtractedOpening[] = [];
  const refusedOpenings: RefusedOpening[] = [];
  const marks = options.marks ?? [];
  // DEUX PASSES, et l'ordre compte. Les trous de la maçonnerie se lisent d'abord, PARTOUT ; les baies
  // en about ne sont examinées qu'ensuite, et seulement pour les repères qu'aucun trou ne sert déjà.
  // Sans cela, un mur déjà correctement percé s'allongerait une seconde fois pour le même repère.
  interface Pass { band: Band; axis: "h" | "v"; index: number; found: ReturnType<typeof openingsOfWall> }
  const passes: Pass[] = [];
  const served: Coordinate[] = [];
  const scan = (bands: Band[], axis: "h" | "v") => {
    bands.forEach((band, index) => {
      const found = openingsOfWall({ band, fragments: axis === "h" ? hFragments : vFragments, reveals: axis === "h" ? vertical : horizontal, axis });
      passes.push({ band, axis, index, found });
      for (const hole of found) {
        if (hole.refused) continue;
        const at = (hole.span[0] + hole.span[1]) / 2;
        served.push(axis === "h" ? { x: at, y: band.centre } : { x: band.centre, y: at });
      }
    });
  };
  const hBands = joinBands(hPairs.bands, COLLINEAR_TOLERANCE_M * 3);
  const vBands = joinBands(vPairs.bands, COLLINEAR_TOLERANCE_M * 3);
  scan(hBands, "h");
  scan(vBands, "v");
  const unserved = marks.filter((mark) => !served.some((point) => Math.hypot(point.x - mark.position.x, point.y - mark.position.y) <= BAY_SERVED_DISTANCE_M));

  const orphans = new Map<string, { distance: number; entry: RefusedOpening }>();
  const emit = (only: "h" | "v") => {
    for (const { band, axis, index, found } of passes) {
      if (axis !== only) continue;
      const id = `${levelId}-w${axis}${index}`;
      const fragments = axis === "h" ? hFragments : vFragments;
      const allJoinery = axis === "h" ? hJoinery : vJoinery;

      // Les baies en about : elles avancent l'extrémité du mur, jamais son axe ni son épaisseur.
      const attempts = ([1, -1] as const).map((direction) => ({
        direction,
        result: bayAtWallEnd({ band, direction, fragments, joinery: allJoinery, perpendicular: axis === "h" ? vertical : horizontal, local: drawn, marks: unserved, axis }),
      }));
      const bays = attempts.map(({ result }) => result.bay).filter((bay): bay is { span: Span; reference: string } => bay !== undefined);
      const lo = Math.min(band.lo, ...bays.map((bay) => bay.span[0]));
      const hi = Math.max(band.hi, ...bays.map((bay) => bay.span[1]));

      walls.push({
        id, axis, thickness: round(band.thickness),
        start: axis === "h" ? { x: round(lo), y: round(band.centre) } : { x: round(band.centre), y: round(lo) },
        end: axis === "h" ? { x: round(hi), y: round(band.centre) } : { x: round(band.centre), y: round(hi) },
        ...(bays.length > 0 ? { extendedTo: bays.map((bay) => bay.reference) } : {}),
      });
      // Les mêmes valeurs ARRONDIES que celles publiées pour le mur : c'est sur elles que le moteur
      // 3D recalcule l'intervalle percé, et une baie qui affleure l'extrémité du mur — c'est le cas
      // de toutes les baies en about — se retrouverait sinon à déborder de quelques dixièmes de
      // millimètre, donc refusée « trop large pour le mur » et invisible en 3D.
      const span = round(hi) - round(lo);
      const fixed = (value: number): Coordinate => (axis === "h" ? { x: round(value), y: round(band.centre) } : { x: round(band.centre), y: round(value) });
      let kept = 0;
      const push = (hole: Span) => {
        const at = (hole[0] + hole[1]) / 2;
        const width = round(hole[1] - hole[0]);
        const half = width / span / 2;
        // Un millimètre de garde, très en dessous de ce qu'un dessin au 1/100 peut porter : la
        // largeur MESURÉE n'est pas touchée, seul le centre rentre dans son mur.
        const margin = Math.min(0.001 / span, Math.max(0, 0.5 - half));
        openings.push({
          id: `${id}-o${kept}`,
          hostWallId: id,
          positionOnWall: Math.min(1 - half - margin, Math.max(half + margin, (at - round(lo)) / span)),
          position: fixed(at),
          width,
        });
        kept += 1;
      };
      for (const { span: hole, refused } of found) {
        if (refused) {
          refusedOpenings.push({ hostWallId: id, position: fixed((hole[0] + hole[1]) / 2), width: round(hole[1] - hole[0]), reason: refused });
          continue;
        }
        push(hole);
      }
      for (const bay of bays.sort((a, b) => a.span[0] - b.span[0])) push(bay.span);

      // Un repère resté sans ouverture, à portée d'une extrémité de ce mur : on DIT pourquoi la baie
      // n'a pas été retenue plutôt que de laisser croire à un oubli. Une seule explication par
      // repère — la plus proche —, sinon le rapport se noie dans les extrémités de murs voisines.
      for (const { direction, result } of attempts) {
        if (!result.refused) continue;
        const point = fixed(direction === 1 ? band.hi : band.lo);
        for (const mark of unserved) {
          const distance = Math.hypot(mark.position.x - point.x, mark.position.y - point.y);
          if (distance > BAY_MARK_DISTANCE_M) continue;
          const previous = orphans.get(mark.reference);
          if (!previous || distance < previous.distance) orphans.set(mark.reference, { distance, entry: { hostWallId: id, position: point, width: 0, reason: `${mark.reference} : ${result.refused}` } });
        }
      }
    }
  };
  emit("h");
  emit("v");
  for (const orphan of orphans.values()) refusedOpenings.push(orphan.entry);

  const xs = walls.flatMap((wall) => [wall.start.x, wall.end.x]);
  const ys = walls.flatMap((wall) => [wall.start.y, wall.end.y]);
  if (xs.length === 0) return null;

  // Les travées de façade se lisent APRÈS les murs : elles n'existent que là où il n'y en a pas, et
  // elles doivent tomber dans l'emprise de ceux du niveau.
  const envelope = { minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys) };

  // La DISTRIBUTION, une fois le gros œuvre en place : les cloisons que la couche de maçonnerie ne
  // porte pas, mais que l'enveloppe déjà mesurée confirme (voir partitionWalls).
  walls.push(...partitionWalls({ rest: thin, envelope, walls, levelId, gap }));

  const facadeSpans = [
    ...facadeSpansOf({ joinery: hJoinery, fragments: hFragments, bands: hBands, marks, dimensions: options.dimensions ?? [], envelope, axis: "h", levelId }),
    ...facadeSpansOf({ joinery: vJoinery, fragments: vFragments, bands: vBands, marks, dimensions: options.dimensions ?? [], envelope, axis: "v", levelId }),
  ];

  return {
    walls,
    facadeSpans,
    openings,
    refusedOpenings,
    extent: { width: round(Math.max(...xs) - Math.min(...xs)), height: round(Math.max(...ys) - Math.min(...ys)) },
    totalWallLength: round(walls.reduce((total, wall) => total + Math.hypot(wall.end.x - wall.start.x, wall.end.y - wall.start.y), 0)),
    strokeWidth: layer.strokeWidth,
    layerLabel: layer.label,
    dropped: { nonOrthogonal, unpaired: hPairs.unpaired + vPairs.unpaired, thinStrokes },
  };
}

// --- Échelle ------------------------------------------------------------------------------------

/** La SQUELETTE PORTEUR d'un plan scanné (moteur générique PDF → 3D).
 *
 *  Un scan ne porte pas de plume : le mobilier et les marches d'escalier se dessinent, eux aussi,
 *  en paires de traits parallèles espacés de 7 à 60 cm, et deviennent donc des « murs » par la seule
 *  géométrie. Ce qui les distingue n'est pas leur forme mais leur RÔLE : un mur porte ou délimite,
 *  il RELIE. D'où deux règles, appliquées uniquement aux pages raster (le vectoriel sépare déjà
 *  mobilier et maçonnerie par la plume) :
 *
 *    1. un mur dont une extrémité ne rejoint RIEN — ni l'extrémité ni le CORPS d'un autre mur —
 *       est une pièce de mobilier ou un fragment isolé : il est élagué, et l'élagage se répète
 *       jusqu'à stabilité (une branche morte s'effeuille jusqu'au tronc) ;
 *    2. une composante dont TOUS les murs sont parallèles n'est pas une structure : c'est une
 *       échelle de nez de marches ou une rangée de hachures. Une cloison relie toujours, quelque
 *       part, perpendiculairement.
 *
 *  Avant tout, les RETRACES d'un scan — le même mur relu à quelques millimètres — sont fondues en
 *  un seul mur : deux murs de même axe à moins de 6 cm d'écart qui se chevauchent sont un double
 *  trait de compression, pas une double cloison.
 *
 *  Aucune longueur minimale, aucun compteur : la structure est ce qui tient par ses liaisons.
 *
 *  QUAND LES PRIMITIVES ONT DÉJÀ ÉTÉ CLASSÉES (`semanticallyClassified`), ces règles-ci ne sont
 *  plus celles qui séparent le mobilier de la maçonnerie — la classification l'a fait en amont,
 *  sur des preuves de DESSIN (cavité de mur vide, traversée d'une ligne d'axe, famille de
 *  calepinage) plutôt que sur la topologie d'un appariement déjà pollué. Les faire tourir en plus
 *  punit deux fois : mesuré sur Villa Oasis classée, la chasse topologique retirait encore 172 m
 *  de maçonnerie réelle — dont la façade gauche (10,2 m / 25 cm) et la façade basse (14,2 m /
 *  41 cm) — et faisait retomber la lecture de 14 régions fermées à 4. Ne restent donc que les
 *  règles d'HYGIÈNE GÉOMÉTRIQUE, qui ne présument rien du rôle d'un mur : les retraces de scan,
 *  les ruptures artificielles, et la restauration par continuité. */
export function structuralWalls(walls: ExtractedWall[], tolerance = 0.25, options: { semanticallyClassified?: boolean; provenIds?: ReadonlySet<string> } = {}): { kept: ExtractedWall[]; droppedFurniture: ExtractedWall[]; droppedParallel: ExtractedWall[]; unresolvedShort: ExtractedWall[] } {
  /** MURS DÉJÀ PROUVÉS AILLEURS. La chasse topologique conclut au mobilier quand une composante ne
   *  compte que des traits de même direction. C'est un bon indice — un plan de travail, un placard,
   *  une trame de terrasse s'y reconnaissent —, mais c'est un indice de FORME, et il se trompe sur
   *  une cloison intérieure isolée, qui est verticale et ne touche que des verticales.
   *
   *  Une cloison récupérée (partition-recovery.ts) a déjà passé un examen PLUS EXIGEANT que
   *  celui-ci : deux faces parallèles appariées, épaisseur d'ouvrage mesurée, raccordement au gros
   *  œuvre par point fixe, et parfois la séparation de deux espaces que le dossier nomme. La punir
   *  une seconde fois sur sa seule direction, c'est exactement le double châtiment que cette
   *  fonction s'interdit déjà après une classification sémantique. */
  const proven = options.provenIds ?? new Set<string>();
  /** La classification sémantique des primitives a déjà écarté mobilier, sanitaire, cuisine,
   *  cotes, annotations et calepinage : la chasse topologique n'a plus de gibier, seulement des
   *  murs à perdre. */
  const classified = options.semanticallyClassified === true;
  // SYMÉTRIQUE : une jonction en T pose l'about d'une cloison au MILIEU d'un mur — l'about touche
  // le corps, mais aucune extrémité du mur ne touche la cloison. Tester un seul sens élagueait le
  // mur porteur puis, privé de son appui, la cloison elle-même : toute une aile disparaissait.
  const axisOfWall = (wall: ExtractedWall) => (Math.abs(wall.end.y - wall.start.y) <= Math.abs(wall.end.x - wall.start.x)
    ? { horizontal: true, fixed: (wall.start.y + wall.end.y) / 2 }
    : { horizontal: false, fixed: (wall.start.x + wall.end.x) / 2 });
  const touches = (a: ExtractedWall, b: ExtractedWall): boolean =>
    distanceToWall(a.start, b) <= tolerance || distanceToWall(a.end, b) <= tolerance
    || distanceToWall(b.start, a) <= tolerance || distanceToWall(b.end, a) <= tolerance;

  // 0. RETRACES : le plus long de deux traits confondus survive, l'écho disparaît.
  const spreadOf = (wall: ExtractedWall) => wall.axis === "h"
    ? { lo: Math.min(wall.start.x, wall.end.x), hi: Math.max(wall.start.x, wall.end.x), fixed: (wall.start.y + wall.end.y) / 2 }
    : { lo: Math.min(wall.start.y, wall.end.y), hi: Math.max(wall.start.y, wall.end.y), fixed: (wall.start.x + wall.end.x) / 2 };
  const lengthOf = (wall: ExtractedWall) => Math.hypot(wall.end.x - wall.start.x, wall.end.y - wall.start.y);
  let alive = [...walls];
  const droppedParallel: ExtractedWall[] = [];
  for (const axis of ["h", "v"] as const) {
    const sameAxis = alive.filter((wall) => wall.axis === axis).map((wall) => ({ wall, ...spreadOf(wall) })).sort((a, b) => a.fixed - b.fixed);
    const echoes = new Set<string>();
    for (let i = 0; i < sameAxis.length; i += 1) {
      if (echoes.has(sameAxis[i].wall.id)) continue;
      for (let j = i + 1; j < sameAxis.length && sameAxis[j].fixed - sameAxis[i].fixed <= 0.06; j += 1) {
        const overlap = Math.min(sameAxis[i].hi, sameAxis[j].hi) - Math.max(sameAxis[i].lo, sameAxis[j].lo);
        const shortest = Math.min(sameAxis[i].hi - sameAxis[i].lo, sameAxis[j].hi - sameAxis[j].lo);
        if (overlap > shortest * 0.5) echoes.add(lengthOf(sameAxis[i].wall) < lengthOf(sameAxis[j].wall) ? sameAxis[i].wall.id : sameAxis[j].wall.id);
      }
    }
    alive = alive.filter((wall) => wall.axis !== axis || !echoes.has(wall.id));
  }
  // 0bis. RUPTURES ARTIFICIELLES : deux murs colinéaires interrompus de moins de 30 cm ne sont pas
  // deux murs — une vraie baie fait au minimum 55 cm, et le seuil d'un scan casse l'encre bien
  // en-deçà. Le plus long absorbe l'intervalle : une seule ligne de mur, un seul mur.
  for (const axis of ["h", "v"] as const) {
    const onAxis = alive.filter((wall) => wall.axis === axis).map((wall) => ({ wall, ...spreadOf(wall) })).sort((first, second) => first.fixed - second.fixed || first.lo - second.lo);
    for (let i = 0; i < onAxis.length; i += 1) {
      const neighbours = onAxis.filter((entry, index) => index !== i && Math.abs(entry.fixed - onAxis[i].fixed) <= 0.04 && entry.lo >= onAxis[i].hi);
      const right = neighbours.length > 0 ? neighbours.reduce((nearest, entry) => (entry.lo < nearest.lo ? entry : nearest), neighbours[0]) : undefined;
      if (!right || right.lo - onAxis[i].hi > 0.3) continue;
      const host = onAxis[i].hi - onAxis[i].lo >= right.hi - right.lo ? onAxis[i] : right;
      const absorbed = host === onAxis[i] ? right : onAxis[i];
      if (host.wall.axis === "h") {
        host.wall.start = { x: Math.min(host.wall.start.x, absorbed.wall.start.x), y: host.wall.start.y };
        host.wall.end = { x: Math.max(host.wall.end.x, absorbed.wall.end.x), y: host.wall.end.y };
      } else {
        host.wall.start = { x: host.wall.start.x, y: Math.min(host.wall.start.y, absorbed.wall.start.y) };
        host.wall.end = { x: host.wall.end.x, y: Math.max(host.wall.end.y, absorbed.wall.end.y) };
      }
      alive = alive.filter((wall) => wall !== absorbed.wall);
      // l'entrée absorbée ne doit plus jamais apparaître comme voisine : son intervalle est vide.
      const mergedLo = Math.min(onAxis[i].lo, right.lo), mergedHi = Math.max(onAxis[i].hi, right.hi);
      absorbed.lo = Infinity; absorbed.hi = -Infinity;
      onAxis[i] = { ...onAxis[i], lo: mergedLo, hi: mergedHi };
    }
  }

  // 0ter. UN MOTIF DE REMPLISSAGE N'EST PAS DE LA MAÇONNERIE. Le dessinateur remplit une terrasse,
  //  un porche, un dallage d'un CALEPINAGE : des dizaines de traits parallèles. Pris deux à deux,
  //  ils s'apparient exactement comme les deux nus d'un mur — mesuré sur NIGHTY NINE, le carrelage
  //  de la terrasse fabrique à lui seul plus de « maçonnerie » que la maison entière, et emporte
  //  donc le classement des plumes : la couche du MOBILIER gagne contre celle des murs. La règle 2
  //  (composante tout-parallèle) ne les attrape pas : un calepinage est un QUADRILLAGE, ses traits
  //  horizontaux et verticaux se croisent et forment une composante parfaitement mixte.
  // CETTE RÈGLE-CI RESTE, CLASSÉE OU NON, et c'est la seule de la chasse dans ce cas : elle ne
  // présume rien du RÔLE d'un mur, elle compare des ÉPAISSEURS MESURÉES — une information que le
  // niveau des primitives n'a pas encore (une primitive est un bord, elle n'a pas d'épaisseur).
  // C'est ce qui lui permet d'épargner les façades qui BORDENT un calepinage sur la même étendue :
  // elles sont plus épaisses que ses lignes. La classification amont attrape les trames que leur
  // étendue commune trahit ; celle-ci attrape celles que seule leur minceur trahit.
  {
    const combed = fillPatternIds(alive);
    if (combed.size > 0) {
      droppedParallel.push(...alive.filter((wall) => combed.has(wall.id)));
      alive = alive.filter((wall) => !combed.has(wall.id));
    }
  }

  // 1. ÉLAGAGE ITERATIF des abouts libres. Chaque tour retire les murs dont une extrémité ne
  //    rejoint aucun mur restant ; on recommence tant que quelque chose bouge.
  if (!classified) for (;;) {
    const survivors = alive.filter((wall) =>
      alive.some((other) => other !== wall && touches(wall, other)));
    if (survivors.length === alive.length) break;
    alive = survivors;
  }

  // 1bis. UNE LIGNE FINE ET LONGUE N'EST PAS UN MUR. Une chaîne de cotes court sur toute la
  //  largeur de la planche en trait fin, appariée à la ligne voisine à 9-13 cm : elle RELIE tout
  //  (les abouts de cloisons s'y posent), aucun critère de jonction ne la distingue. Ce qui la
  //  trahit est CONSTRUCTIF : une portée de plus de 5 m ne se maçonnera pas à moins de 15 cm —
  //  les longs murs réels d'un plan (façades, refends) sont épais, et les vraies cloisons fines
  //  courent entre murs, jamais sur toute la planche. Mesuré sur le dossier réel : chaînes à
  //  0,09-0,13 m pour 8-17 m ; murs porteurs longs à 0,25-0,45 m.
  if (!classified) alive = alive.filter((wall) => {
    const thin = wall.thickness < 0.15;
    const span = Math.hypot(wall.end.x - wall.start.x, wall.end.y - wall.start.y);
    return !(thin && span > 5);
  });

  // 2. Une composante connexe dont tous les murs partagent le même axe n'est pas une structure.
  const parent = new Map<string, string>();
  const find = (id: string): string => { const root = parent.get(id) ?? id; if (root !== id) parent.set(id, find(root)); return parent.get(id) ?? id; };
  for (let i = 0; i < alive.length; i += 1) for (let j = i + 1; j < alive.length; j += 1) {
    if (touches(alive[i], alive[j])) parent.set(find(alive[i].id), find(alive[j].id));
  }
  const components = new Map<string, ExtractedWall[]>();
  for (const wall of alive) {
    const root = find(wall.id);
    components.set(root, [...(components.get(root) ?? []), wall]);
  }
  const kept: ExtractedWall[] = [];
  const unresolvedShort: ExtractedWall[] = [];
  for (const component of components.values()) {
    const allSameAxis = component.every((wall) => wall.axis === component[0].axis);
    // Classification of individual ink strokes is not proof of an architectural wall.
    // Detached short parallel stubs cannot enclose a room or carry a continuous support;
    // preserve them as localized questions (glyph, furniture or pier), not building extent.
    const shortDetached = classified && allSameAxis && component.every(w => Math.hypot(w.end.x-w.start.x,w.end.y-w.start.y) < .6)
      && component.reduce((n,w)=>n+Math.hypot(w.end.x-w.start.x,w.end.y-w.start.y),0)<1.5
      && !component.some(w=>proven.has(w.id));
    if (shortDetached) { unresolvedShort.push(...component); droppedParallel.push(...component); }
    else if (!classified && allSameAxis && component.length > 0 && !component.some((wall) => proven.has(wall.id))) droppedParallel.push(...component);
    else kept.push(...component);
  }
  // 3. AUCUNE LIGNE LONGUE HORS DU BÂTIMENT : le cœur porteur du plan est l'emprise de ses murs
  //    ÉPAIS (≥ 18 cm) dans la plus grande composante — une fine ligne qui court à plus d'un mètre
  //    de ce cœur ET sur plus de 3 m n'y rattache rien (chaîne de cotes en marge, bordure, limite
  //    de terrain). Une petite construction détachée reste : elle ne court pas sur toute la planche.
  if (!classified) {
    const lengthOf = (wall: ExtractedWall) => Math.hypot(wall.end.x - wall.start.x, wall.end.y - wall.start.y);
    let core: ExtractedWall[] = [];
    for (const component of components.values()) {
      const total = component.reduce((sum, wall) => sum + lengthOf(wall), 0);
      const coreTotal = core.reduce((sum, wall) => sum + lengthOf(wall), 0);
      if (total > coreTotal) core = component;
    }
    const bearing = core.filter((wall) => wall.thickness >= 0.18);
    if (bearing.length > 0) {
      const xs = bearing.flatMap((wall) => [wall.start.x, wall.end.x]);
      const ys = bearing.flatMap((wall) => [wall.start.y, wall.end.y]);
      const margin = 1.0;
      const outside = (wall: ExtractedWall) =>
        Math.max(wall.start.x, wall.end.x) < Math.min(...xs) - margin || Math.min(wall.start.x, wall.end.x) > Math.max(...xs) + margin
        || Math.max(wall.start.y, wall.end.y) < Math.min(...ys) - margin || Math.min(wall.start.y, wall.end.y) > Math.max(...ys) + margin;
      const isolated = kept.filter((wall) => wall.thickness < 0.18 && lengthOf(wall) > 3 && outside(wall) && !core.includes(wall));
      if (isolated.length > 0) {
        const isolatedIds = new Set(isolated.map((wall) => wall.id));
        droppedParallel.push(...kept.filter((wall) => isolatedIds.has(wall.id)));
      }
    }
    const droppedIds = new Set(droppedParallel.map((wall) => wall.id));
    const survivors = kept.filter((wall) => !droppedIds.has(wall.id));
    kept.length = 0;
    kept.push(...survivors);
  }
  // 4. COMPOSANTES ARCHITECTURALES : le plan est le réseau de ses murs LIÉS. Un amas qui flotte —
  //    mobilier serré contre un mur, symbole sanitaire, fragment de cartouche en marge — ne devient
  //    jamais un mur canonique : il part en preuve, pas en géométrie. La liaison se PROUVE
  //    architecturalement : about en jonction (≤ 25 cm d'un mur hors de l'amas), continuité de
  //    porte ou de baie sur la MÊME ligne (≤ 1,25 m d'interruption), pièce fermable à lui seul
  //    (≥ 4 m²), ou masse d'aile réelle (≥ 8 m de maçonnerie). Une vraie aile détachée passe par
  //    l'une ou l'autre de ces preuves ; un amas décoratif n'en passe aucune.
  if (!classified) {
    const lengthOf = (wall: ExtractedWall) => Math.hypot(wall.end.x - wall.start.x, wall.end.y - wall.start.y);
    const axisOf = (wall: ExtractedWall) => (Math.abs(wall.end.y - wall.start.y) <= Math.abs(wall.end.x - wall.start.x)
      ? { horizontal: true, fixed: (wall.start.y + wall.end.y) / 2 }
      : { horizontal: false, fixed: (wall.start.x + wall.end.x) / 2 });
    const parentOf = new Map<ExtractedWall, ExtractedWall>();
    for (const wall of kept) parentOf.set(wall, wall);
    const find = (wall: ExtractedWall): ExtractedWall => { let root = wall; while (parentOf.get(root) !== root) root = parentOf.get(root)!; for (let node = wall; parentOf.get(node) !== node;) { const next = parentOf.get(node)!; parentOf.set(node, root); node = next; } return root; };
    for (let i = 0; i < kept.length; i += 1) for (let j = i + 1; j < kept.length; j += 1) {
      if (touches(kept[i], kept[j])) { const ra = find(kept[i]), rb = find(kept[j]); if (ra !== rb) parentOf.set(ra, rb); }
    }
    const groups = new Map<ExtractedWall, ExtractedWall[]>();
    for (const wall of kept) { const root = find(wall); if (!groups.has(root)) groups.set(root, []); groups.get(root)!.push(wall); }
    let building: ExtractedWall[] = [];
    let buildingTotal = -1;
    for (const group of groups.values()) {
      const total = group.reduce((sum, wall) => sum + lengthOf(wall), 0);
      if (total > buildingTotal) { buildingTotal = total; building = group; }
    }
    const buildingIds = new Set(building.map((wall) => wall.id));
    const linkedEndpoint = (point: Coordinate, wall: ExtractedWall, outside: ExtractedWall[]): boolean => {
      for (const other of outside) {
        if (other.id === wall.id) continue;
        if (distanceToWall(point, other) <= tolerance) return true;
        // CONTINUITÉ DE PORTE/BAIE : l'about et le mur distant partagent la MÊME ligne d'axe, et
        // l'interruption entre eux est un passage. Un meuble PARALLÈLE à un mur n'est pas une
        // continuité : sa ligne d'axe est décalée de son épaisseur propre.
        const a = axisOf(wall), b = axisOf(other);
        if (a.horizontal !== b.horizontal || Math.abs(a.fixed - b.fixed) > 0.12) continue;
        const near = a.horizontal ? point.x : point.y;
        const lo = b.horizontal ? Math.min(other.start.x, other.end.x) : Math.min(other.start.y, other.end.y);
        const hi = b.horizontal ? Math.max(other.start.x, other.end.x) : Math.max(other.start.y, other.end.y);
        const gap = near < lo ? lo - near : near > hi ? near - hi : 0;
        if (gap > 0 && gap <= 1.25) return true;
      }
      return false;
    };
    const parasites: ExtractedWall[] = [];
    for (const group of groups.values()) {
      if (group === building) continue;
      const outside = kept.filter((wall) => !group.includes(wall));
      const total = group.reduce((sum, wall) => sum + lengthOf(wall), 0);
      const endpoints = group.flatMap((wall) => [wall.start, wall.end]);
      const linked = endpoints.filter((point, index) => linkedEndpoint(point, group[index >> 1], outside)).length;
      const room = largestEnclosedRoom(group);
      // UN PETIT COMPOSANT (ni pièce fermable, ni masse d'aile) doit encore prouver DEUX choses.
      // CONSTRUCTIF : les deux tiers de sa masse en épaisseur de maçonnerie réelle (15-45 cm) —
      // un amas de meubles s'apparie en épaisseurs de tableau (40-60 cm) ou de trait fin (<15 cm),
      // jamais de cloison (mesuré sur le vrai RDC : lits 0,51-0,59, cotes 0,11-0,14, bloc
      // sanitaire 0,24-0,34). LIÉ : la moitié de ses murs au moins ont un about soutenu.
      const loadBearing = (wall: ExtractedWall) => (wall.thickness ?? 0) >= 0.15 && (wall.thickness ?? 0) <= 0.45;
      const constructiveMass = group.filter(loadBearing).reduce((sum, wall) => sum + lengthOf(wall), 0);
      const supportedWalls = group.filter((wall) => linkedEndpoint(wall.start, wall, outside) || linkedEndpoint(wall.end, wall, outside)).length;
      const proven = linked * 3 >= endpoints.length || room >= 4 || total >= 8
        ? (room >= 4 || total >= 8 ? true : constructiveMass >= total * 0.66 && supportedWalls * 2 >= group.length)
        : false;
      if (!proven) parasites.push(...group);
    }
    if (parasites.length > 0) {
      const parasiteIds = new Set(parasites.map((wall) => wall.id));
      const survivors = kept.filter((wall) => !parasiteIds.has(wall.id));
      kept.length = 0;
      kept.push(...survivors);
    }
  }
  // 5. LE SQUELETTE CYCLIQUE : la maçonnerie réelle forme des CYCLES — le contour du bâtiment,
  //    les chaînes de pièces fermées. Un amas qui PEND — lit, canapé, comptoir, symbole —
  //    s'accroche aux murs par des jonctions en T mais ne boucle jamais : c'est un arbre pendu
  //    au squelette, pas de la maçonnerie (mesuré sur le vrai RDC : lits appariés à 0,51-0,59 m
  //    d'épaisseur, comptoirs à 0,24-0,34 — l'épaisseur appariée ne distingue pas un meuble d'une
  //    cloison, la topologie oui). Ne reste sur le graphe que ce qui participe à un cycle.
  if (!classified) {
    // LIENS DU GRAPHE : la jonction (≤ 25 cm) ET la continuité d'axe (≤ 8 m sur la même ligne —
    // une baie ou une porte interrompt le mur, le mur continue au-dessus). Sans le second lien,
    // chaque baie documentée casse le cycle du contour et le moteur détruisait ses jambages.
    const axisOfWall = (wall: ExtractedWall) => (Math.abs(wall.end.y - wall.start.y) <= Math.abs(wall.end.x - wall.start.x)
      ? { horizontal: true, fixed: (wall.start.y + wall.end.y) / 2 }
      : { horizontal: false, fixed: (wall.start.x + wall.end.x) / 2 });
    const continuesAxis = (a: ExtractedWall, b: ExtractedWall): boolean => {
      const first = axisOfWall(a), second = axisOfWall(b);
      if (first.horizontal !== second.horizontal || Math.abs(first.fixed - second.fixed) > 0.12) return false;
      for (const point of [a.start, a.end]) {
        const near = first.horizontal ? point.x : point.y;
        const lo = second.horizontal ? Math.min(b.start.x, b.end.x) : Math.min(b.start.y, b.end.y);
        const hi = second.horizontal ? Math.max(b.start.x, b.end.x) : Math.max(b.start.y, b.end.y);
        const gap = near < lo ? lo - near : near > hi ? near - hi : -1;
        if (gap > 0.05 && gap <= 8) return true;
      }
      return false;
    };
    const adjacency: number[][] = kept.map(() => []);
    for (let i = 0; i < kept.length; i += 1) for (let j = i + 1; j < kept.length; j += 1) {
      if (touches(kept[i], kept[j]) || continuesAxis(kept[i], kept[j])) { adjacency[i].push(j); adjacency[j].push(i); }
    }
    // COMPOSANTS BICONNEXES (Tarjan itératif) : une arête est CYCLIQUE si sa composante porte
    // au moins deux arêtes. Un mur dont toutes les arêtes sont des ponts pend du squelette.
    const onCycle = new Uint8Array(kept.length);
    const disc = new Int32Array(kept.length).fill(-1);
    const low = new Int32Array(kept.length).fill(-1);
    let clock = 0;
    for (let root = 0; root < kept.length; root += 1) {
      if (disc[root] !== -1) continue;
      const stack: Array<[number, number]> = [[root, -1]];
      const edgeStack: Array<[number, number]> = [];
      disc[root] = low[root] = clock++;
      while (stack.length > 0) {
        const [at, parent] = stack[stack.length - 1];
        let advanced = false;
        for (const next of adjacency[at]) {
          if (next === parent && !advanced) continue;
          if (disc[next] === -1) {
            disc[next] = low[next] = clock++;
            stack.push([next, at]);
            edgeStack.push([at, next]);
            advanced = true;
            break;
          } else if (disc[next] < disc[at]) {
            edgeStack.push([at, next]);
            low[at] = Math.min(low[at], disc[next]);
          }
        }
        if (advanced) continue;
        stack.pop();
        if (parent !== -1) {
          low[parent] = Math.min(low[parent], low[at]);
          if (low[at] >= disc[parent]) {
            const component: Array<[number, number]> = [];
            while (edgeStack.length > 0) {
              const edge = edgeStack.pop()!;
              component.push(edge);
              if ((edge[0] === parent && edge[1] === at) || (edge[0] === at && edge[1] === parent)) break;
            }
            // UN CYCLE ARCHITECTURAL ENFERME UNE PIÈCE : le contour boucle autour d'au moins
            // 4 m². Un anneau de mobilier — lit, baignoire — boucle aussi, autour de 2 m² de
            // matelas : la taille de ce qu'il enferme le dit meuble, pas maçonnerie.
            if (component.length >= 2) {
              const componentWalls = new Set<number>();
              for (const [a, b] of component) { componentWalls.add(a); componentWalls.add(b); }
              if (largestEnclosedRoom([...componentWalls].map((at) => kept[at])) >= 4) {
                for (const [a, b] of component) { onCycle[a] = 1; onCycle[b] = 1; }
              }
            }
          }
        }
      }
    }
    // UN MUR PORTEUR ne doit pas disparaître parce que son cycle s'est fragmenté au scan :
    //    épais d'au moins 35 cm et long de 2 m — aucun meuble ne s'apparie à ces dimensions.
    for (let at = 0; at < kept.length; at += 1) {
      if ((kept[at].thickness ?? 0) >= 0.35 && lengthOf(kept[at]) >= 2.0) onCycle[at] = 1;
    }
    const survivors = kept.filter((_, at) => onCycle[at] === 1);
    if (survivors.length > 0) {
      kept.length = 0;
      kept.push(...survivors);
    }
    // 6. LE BOYAU DE MOBILIER : dans le graphe des ABOUTS (jonction about-à-about ou continuité
    //    de porte ≤ 1,25 m — pas les jonctions en T par lesquelles un meuble s'appuie au mur), un
    //    sous-groupe isolé qui ne ferme aucune pièce, tient en moins de 8 m, et présente soit une
    //    PAIRE PARALLÈLE SERRÉE (< 0,75 m d'écart : l'encadrement d'un lit, d'un comptoir, d'une
    //    baignoire — un vrai couloir fait au moins 0,80 m), soit une chaîne de traits fins
    //    (< 0,15 m : lignes de cotes), est du mobilier. Il part en preuve, jamais en géométrie.
    {
      const link6 = (a: ExtractedWall, b: ExtractedWall): boolean => {
        if ([a.start, a.end].some((p) => [b.start, b.end].some((q) => Math.hypot(p.x - q.x, p.y - q.y) < 0.35))) return true;
        const first = axisOfWall(a), second = axisOfWall(b);
        if (first.horizontal !== second.horizontal || Math.abs(first.fixed - second.fixed) > 0.12) return false;
        for (const point of [a.start, a.end]) {
          const near = first.horizontal ? point.x : point.y;
          const lo = second.horizontal ? Math.min(b.start.x, b.end.x) : Math.min(b.start.y, b.end.y);
          const hi = second.horizontal ? Math.max(b.start.x, b.end.x) : Math.max(b.start.y, b.end.y);
          const gap = near < lo ? lo - near : near > hi ? near - hi : -1;
          if (gap > 0.05 && gap <= 1.25) return true;
        }
        return false;
      };
      const parent6 = kept.map((_, at) => at);
      const find6 = (at: number): number => parent6[at] === at ? at : (parent6[at] = find6(parent6[at]));
      for (let i = 0; i < kept.length; i += 1) for (let j = i + 1; j < kept.length; j += 1) {
        if (link6(kept[i], kept[j])) { const a = find6(i), b = find6(j); if (a !== b) parent6[a] = b; }
      }
      const groups6 = new Map<number, number[]>();
      kept.forEach((_, at) => { const root = find6(at); if (!groups6.has(root)) groups6.set(root, []); groups6.get(root)!.push(at); });
      const ranked = [...groups6.values()].sort((a, b) => b.reduce((sum, at) => sum + lengthOf(kept[at]), 0) - a.reduce((sum, at) => sum + lengthOf(kept[at]), 0));
      const spared = new Set([...(ranked[0] ?? []), ...(ranked[1] ?? [])]);
      const furniture6: ExtractedWall[] = [];
      for (const group of ranked.slice(2)) {
        const walls6 = group.map((at) => kept[at]);
        const total6 = walls6.reduce((sum, wall) => sum + lengthOf(wall), 0);
        if (total6 >= 8 || largestEnclosedRoom(walls6) >= 4) continue;
        const tightParallelPair = walls6.some((a, i) => walls6.some((b, j) => {
          if (j <= i) return false;
          const first = axisOfWall(a), second = axisOfWall(b);
          if (first.horizontal !== second.horizontal) return false;
          const offset = Math.abs(first.fixed - second.fixed);
          if (offset < 0.2 || offset >= 0.75) return false;
          const lo = first.horizontal ? Math.max(Math.min(a.start.x, a.end.x), Math.min(b.start.x, b.end.x)) : Math.max(Math.min(a.start.y, a.end.y), Math.min(b.start.y, b.end.y));
          const hi = first.horizontal ? Math.min(Math.max(a.start.x, a.end.x), Math.max(b.start.x, b.end.x)) : Math.min(Math.max(a.start.y, a.end.y), Math.max(b.start.y, b.end.y));
          return hi - lo > Math.min(lengthOf(a), lengthOf(b)) * 0.5;
        }));
        const thinChain = walls6.length >= 2 && walls6.every((wall) => (wall.thickness ?? 0) < 0.15);
        // UN JAMBAGE DE BAIE n'est jamais du mobilier : un mur épais dont l'interruption
        // colinéaire (0,55-8 m) regarde un autre mur épais est l'about d'une baie documentée —
        // le rapprochement plan × nomenclature en percera l'ouverture. Le boyau ne l'emporte pas.
        const isBayJamb = (wall: ExtractedWall): boolean => {
          const first = axisOfWall(wall);
          if ((wall.thickness ?? 0) < 0.15 || (wall.thickness ?? 0) > 0.45) return false;
          return kept.some((other) => {
            if (other === wall || (other.thickness ?? 0) < 0.15 || (other.thickness ?? 0) > 0.45) return false;
            const second = axisOfWall(other);
            if (first.horizontal !== second.horizontal || Math.abs(first.fixed - second.fixed) > 0.12) return false;
            const lo = first.horizontal ? Math.min(other.start.x, other.end.x) : Math.min(other.start.y, other.end.y);
            const hi = first.horizontal ? Math.max(other.start.x, other.end.x) : Math.max(other.start.y, other.end.y);
            return [wall.start, wall.end].some((point) => {
              const near = first.horizontal ? point.x : point.y;
              const gap = near < lo ? lo - near : near > hi ? near - hi : -1;
              return gap >= 0.55 && gap <= 8;
            });
          });
        };
        if (tightParallelPair || thinChain) furniture6.push(...group.map((at) => kept[at]).filter((wall) => !isBayJamb(wall)));
      }
      if (furniture6.length > 0) {
        const sparedIds = new Set([...spared].map((at) => kept[at].id));
        const drop6 = new Set(furniture6.map((wall) => wall.id));
        const survivors = kept.filter((wall) => sparedIds.has(wall.id) || !drop6.has(wall.id));
        kept.length = 0;
        kept.push(...survivors);
      }
    }
  }
  // 7. SEGMENTS RESTAURÉS PAR PREUVE : un mur que le CV a EXTRAIT (l'encre existe) mais que les
  //    filtres ont écarté est réadmis lorsque sa CONTINUÏTÉ le pruit : ses deux abouts rejoignent
  //    des murs conservés (≤ 0,50 m), dans l'alignement (colinéaire ± 0,12 ou jonction
  //    perpendiculaire). C'est la restauration d'un segment architecturale dessiné — jamais une
  //    ligne inventée : sans l'encre, rien n'est restauré (et la zone reste à résoudre).
  {
    const dropped = walls.filter((wall) => !kept.some((kept2) => kept2.id === wall.id) && !droppedParallel.some((dropped2) => dropped2.id === wall.id));
    // La chaîne se PROPAGE de maillon en maillon, mais chaque attache est PROUVÉE :
    //  - CONTINUITÉ COLINÉAIRE au-delà d'un passage (≤ 1,60 m, alignement ± 0,12) : le pan
    //    restauré prolonge un mur conservé de l'autre côté d'une porte — l'axe porte la preuve ;
    //  - JONCTION PROCHE (≤ 0,50 m) colinéaire ou perpendiculaire : about contre corps de mur.
    // Un pan qui ne satisfait aucune des deux reste écarté — un lit contre un mur n'est pas un mur.
    const collinearContinuation = (wall: ExtractedWall, anchor: ExtractedWall): boolean => {
      const first = axisOfWall(wall), second = axisOfWall(anchor);
      if (first.horizontal !== second.horizontal || Math.abs(first.fixed - second.fixed) > 0.12) return false;
      return [wall.start, wall.end].some((point) => {
        const near = first.horizontal ? point.x : point.y;
        const lo = second.horizontal ? Math.min(anchor.start.x, anchor.end.x) : Math.min(anchor.start.y, anchor.end.y);
        const hi = second.horizontal ? Math.max(anchor.start.x, anchor.end.x) : Math.max(anchor.start.y, anchor.end.y);
        const gap = near < lo ? lo - near : near > hi ? near - hi : -1;
        return gap > 0.05 && gap <= 1.6;
      });
    };
    const closeJunction = (wall: ExtractedWall, anchor: ExtractedWall): boolean => {
      if (!(distanceToWall(wall.start, anchor) <= 0.5 || distanceToWall(wall.end, anchor) <= 0.5)) return false;
      const first = axisOfWall(wall), second = axisOfWall(anchor);
      if (first.horizontal === second.horizontal) return Math.abs(first.fixed - second.fixed) <= 0.12;
      return true;
    };
    let restoredCount = -1;
    while (restoredCount !== 0) {
      restoredCount = 0;
      for (const wall of [...dropped]) {
        if (kept.some((kept2) => kept2.id === wall.id)) continue;
        const continuation = kept.some((anchor) => collinearContinuation(wall, anchor));
        // SIGNATURE MOBILIER (épais > 0,45 m et court < 1,50 m — un lit, une paire de faces de
        // comptoir) : réadmissible SEULEMENT par continuité colinéaire, jamais par simple voisinage.
        const furnitureSignature = (wall.thickness ?? 0) > 0.45 && Math.hypot(wall.end.x - wall.start.x, wall.end.y - wall.start.y) < 1.5;
        if (furnitureSignature && !continuation) continue;
        const proven = continuation || kept.some((anchor) => closeJunction(wall, anchor));
        if (proven) { kept.push(wall); restoredCount += 1; }
      }
    }
  }
  // Les murs élagués à l'étape 1 sont du mobilier/fragments : ils sont dits, jamais dessinés.
  const keptIds = new Set(kept.map((wall) => wall.id));
  const parallelIds = new Set(droppedParallel.map((wall) => wall.id));
  const droppedFurnitureFinal = walls.filter((wall) => !keptIds.has(wall.id) && !parallelIds.has(wall.id));
  return { kept, droppedFurniture: droppedFurnitureFinal, droppedParallel, unresolvedShort };
}

// --- Échelle ------------------------------------------------------------------------------------

/** Un point PostScript vaut 1/72 pouce ; à l'échelle 1/D, il représente donc 0,000352778 × D mètres
 *  sur le terrain. Aucune estimation : c'est la définition de l'unité PDF. */
export const METRES_PER_POINT_AT_1_1 = 0.0254 / 72;
export function metresPerPoint(scaleDenominator: number): number { return METRES_PER_POINT_AT_1_1 * scaleDenominator; }

/** Dénominateur d'une échelle écrite dans un cartouche (« 1/100 », « 1:50 »). */
export function parseScaleLabel(label: string | null | undefined): number | null {
  if (!label) return null;
  const match = /\b1\s*[/:]\s*(\d{1,4})\b/.exec(label);
  if (!match) return null;
  const denominator = Number(match[1]);
  return Number.isInteger(denominator) && denominator > 0 ? denominator : null;
}

/** L'ÉCHELLE MESURÉE SUR LES COTES IMPRIMÉES, plutôt qu'annoncée par un cartouche.
 *
 *  Un cartouche ment plus souvent qu'on ne le croit : il décrit l'échelle du dessin D'ORIGINE, pas
 *  celle de la planche qu'on a réellement en main. Mesuré sur un dossier réel — cartouche « 1/50 »
 *  sur une planche A3 dont le plan est en fait au 1/75 — et le cartouche lui-même n'était pas
 *  extractible : le seul texte d'échelle lisible de la page était une annotation parasite.
 *
 *  Ce que ce contrôle mesure, lui, ne dépend d'aucune déclaration. Une cote imprimée (« 8.5 ») est
 *  écrite le long de la ligne qu'elle cote : la valeur en mètres est lisible, la longueur de la
 *  ligne est mesurable en points, et leur rapport EST l'échelle. Une seule paire ne prouverait
 *  rien — n'importe quel nombre trouve une ligne à sa mesure. Plusieurs cotes INDÉPENDANTES qui
 *  tombent toutes sur le même rapport, elles, ne sont pas une coïncidence : sur la planche
 *  ci-dessus, treize cotes allant de 1,20 m à 8,50 m s'accordent à 1,5 % près sur le 1/75.
 *
 *  Aucune géométrie n'est déduite ici, et aucun dessin n'est redimensionné de force : on rend une
 *  mesure et le nombre de cotes qui la portent. C'est l'appelant qui décide. */
export interface CoteScale {
  metresPerPoint: number;
  /** Dénominateur correspondant (« 75 » pour 1/75), arrondi au dixième. */
  denominator: number;
  /** Les valeurs de cote DISTINCTES qui portent cette mesure, de la plus grande à la plus petite. */
  cotes: number[];
  /** Nombre total d'appariements cote/ligne retenus. */
  pairings: number;
}

/** Une cote s'écrit avec sa décimale (« 3.76 ») ; les entiers nus d'un plan sont des numéros d'axe,
 *  de marche ou de menuiserie — voir la même règle dans verifyScale. */
const COTE_TEXT = /^\d{1,3}[.,]\d{1,2}$/;
const MIN_COTE_M = 0.5, MAX_COTE_M = 200;
/** Sous 8 points, la ligne est un tiret ou une amorce : sa longueur ne mesure rien. */
const MIN_COTE_LINE_PT = 8;
/** Une cote s'écrit CONTRE sa ligne. Au-delà, le texte appartient à un autre endroit du dessin. */
const MAX_COTE_OFFSET_PT = 30;
/** Deux rapports séparés de moins de 1,5 % décrivent la même échelle : c'est l'ordre de grandeur
 *  de l'arrondi d'une cote imprimée au centimètre. */
const COTE_FAMILY_TOLERANCE = 0.015;
/** En dessous, ce n'est plus un accord : c'est une coïncidence entre deux ou trois nombres. */
const MIN_COTES_FOR_SCALE = 4;
/** Hors de cette plage, ce n'est pas un plan d'architecture : ni un détail, ni un plan de masse.
 *  Exportée : c'est aussi la plage dans laquelle une échelle DÉCIDÉE par l'utilisateur est admise —
 *  la même règle, au même endroit. */
export const MIN_SCALE_DENOMINATOR = 15, MAX_SCALE_DENOMINATOR = 400;

export function scaleFromPrintedCotes(texts: Array<{ text: string; x: number; y: number }>, segments: VectorSegment[]): CoteScale | null {
  const cotes = texts
    .map((entry) => ({ value: Number(entry.text.trim().replace(",", ".")), x: entry.x, y: entry.y, raw: entry.text.trim() }))
    .filter((entry) => COTE_TEXT.test(entry.raw) && Number.isFinite(entry.value) && entry.value >= MIN_COTE_M && entry.value <= MAX_COTE_M);
  if (cotes.length === 0) return null;
  const lower = metresPerPoint(MIN_SCALE_DENOMINATOR), upper = metresPerPoint(MAX_SCALE_DENOMINATOR);
  const pairs: Array<{ value: number; metresPerPoint: number }> = [];
  for (const cote of cotes) {
    for (const segment of segments) {
      const dx = Math.abs(segment.bx - segment.ax), dy = Math.abs(segment.by - segment.ay);
      const length = Math.hypot(dx, dy);
      if (length < MIN_COTE_LINE_PT) continue;
      const horizontal = dy <= 0.6 && dx > 0, vertical = dx <= 0.6 && dy > 0;
      if (!horizontal && !vertical) continue;
      // Le texte doit être PORTÉ par cette ligne : compris dans son étendue le long de son axe, et
      // proche perpendiculairement. Sans ces deux conditions, n'importe quel trait de la planche
      // ferait l'affaire pour n'importe quel nombre.
      const [low, high] = horizontal ? [Math.min(segment.ax, segment.bx), Math.max(segment.ax, segment.bx)] : [Math.min(segment.ay, segment.by), Math.max(segment.ay, segment.by)];
      const along = horizontal ? cote.x : cote.y;
      const across = Math.abs((horizontal ? segment.ay : segment.ax) - (horizontal ? cote.y : cote.x));
      if (along < low - 2 || along > high + 2 || across > MAX_COTE_OFFSET_PT) continue;
      const ratio = cote.value / length;
      if (ratio < lower || ratio > upper) continue;
      pairs.push({ value: cote.value, metresPerPoint: ratio });
    }
  }
  return coteFamily(pairs);
}

/** La famille de rapports la mieux portée : le plus de valeurs DISTINCTES qui s'accordent. */
function coteFamily(pairs: Array<{ value: number; metresPerPoint: number }>): CoteScale | null {
  if (pairs.length === 0) return null;
  const sorted = [...pairs].sort((a, b) => a.metresPerPoint - b.metresPerPoint);
  let best: CoteScale | null = null;
  for (const seed of sorted) {
    const family = sorted.filter((pair) => Math.abs(pair.metresPerPoint - seed.metresPerPoint) / seed.metresPerPoint <= COTE_FAMILY_TOLERANCE);
    const values = [...new Set(family.map((pair) => pair.value))].sort((a, b) => b - a);
    if (best && (values.length < best.cotes.length || (values.length === best.cotes.length && family.length <= best.pairings))) continue;
    const median = family[family.length >> 1].metresPerPoint;
    best = { metresPerPoint: median, denominator: Math.round(median / METRES_PER_POINT_AT_1_1 * 10) / 10, cotes: values, pairings: family.length };
  }
  return best && best.cotes.length >= MIN_COTES_FOR_SCALE ? best : null;
}

/** L'ÉCHELLE D'UN PLAN IMAGE, lue sur ses CHAÎNES DE COTES.
 *
 *  Sur un dessin rendu en pixels, le chiffre d'une cote est posé DANS sa ligne et l'interrompt
 *  (mesuré sur un plan réel : « 18.90 » entre deux tronçons 222→570 et 595→937 pt), et une chaîne
 *  de cotes est une ligne continue que seuls ses petits TRAITS DE REPÈRE découpent. La règle
 *  vectorielle — une cote contre UN segment — mesure alors une moitié de ligne ou la chaîne
 *  entière. Ici la ligne est recousue à travers le texte qui la coupe, puis mesurée entre les deux
 *  repères qui encadrent le chiffre (à défaut, entre ses extrémités). Les deux lectures sont
 *  proposées ; seule une famille de valeurs DISTINCTES qui s'accordent fait une échelle, exactement
 *  comme pour une page vectorielle : un repère parasite (trame de terrasse, trait d'axe) ne produit
 *  qu'un rapport isolé, écarté. Aucune géométrie n'est déduite, aucun dessin n'est redimensionné. */
export function scaleFromDimensionChains(texts: Array<{ text: string; bounds: { x0: number; y0: number; x1: number; y1: number } }>, segments: VectorSegment[]): CoteScale | null {
  const horizontals = segments.filter((segment) => Math.abs(segment.ay - segment.by) <= 0.6 && Math.abs(segment.bx - segment.ax) > 0);
  const verticals = segments.filter((segment) => Math.abs(segment.ax - segment.bx) <= 0.6 && Math.abs(segment.by - segment.ay) > 0);
  const lower = metresPerPoint(MIN_SCALE_DENOMINATOR), upper = metresPerPoint(MAX_SCALE_DENOMINATOR);
  const pairs: Array<{ value: number; metresPerPoint: number }> = [];
  for (const entry of texts) {
    const raw = entry.text.trim();
    const value = Number(raw.replace(",", "."));
    if (!COTE_TEXT.test(raw) || !Number.isFinite(value) || value < MIN_COTE_M || value > MAX_COTE_M) continue;
    const { x0, y0, x1, y1 } = entry.bounds;
    const height = Math.max(1, y1 - y0);
    // La ligne cotée passe DANS le texte ou juste dessous : jamais à plus d'une hauteur de chiffre.
    const near = horizontals.filter((segment) => segment.ay >= y0 - height * 1.5 && segment.ay <= y1 + height * 0.5);
    const rows = new Map<number, Array<[number, number]>>();
    for (const segment of near) {
      const key = [...rows.keys()].find((fixed) => Math.abs(fixed - segment.ay) <= 0.8) ?? segment.ay;
      rows.set(key, [...(rows.get(key) ?? []), [Math.min(segment.ax, segment.bx), Math.max(segment.ax, segment.bx)]]);
    }
    const centre = (x0 + x1) / 2;
    let chosen: { fixed: number; lo: number; hi: number } | null = null;
    for (const [fixed, spans] of rows) {
      spans.sort((a, b) => a[0] - b[0]);
      const merged: Array<[number, number]> = [];
      for (const span of spans) {
        const last = merged[merged.length - 1];
        // Recousue : un jour de plume, ou le trou exact que le chiffre découpe dans sa ligne.
        const bridgesText = last && last[1] <= x0 + 2 && span[0] >= x1 - 2 && span[0] - last[1] <= (x1 - x0) + height * 2;
        if (last && (span[0] - last[1] <= 3 || bridgesText)) last[1] = Math.max(last[1], span[1]);
        else merged.push([span[0], span[1]]);
      }
      const carrying = merged.find(([lo, hi]) => lo <= centre && hi >= centre);
      if (carrying && (!chosen || Math.abs(fixed - (y0 + y1) / 2) < Math.abs(chosen.fixed - (y0 + y1) / 2))) chosen = { fixed, lo: carrying[0], hi: carrying[1] };
    }
    if (!chosen || chosen.hi - chosen.lo < MIN_COTE_LINE_PT) continue;
    const line = chosen;
    const ticks = verticals
      .filter((segment) => Math.min(segment.ay, segment.by) <= line.fixed + 1 && Math.max(segment.ay, segment.by) >= line.fixed - 1 && segment.ax >= line.lo - 6 && segment.ax <= line.hi + 6)
      .map((segment) => segment.ax);
    const left = Math.max(line.lo, ...ticks.filter((x) => x < x0 - 1));
    const right = Math.min(line.hi, ...ticks.filter((x) => x > x1 + 1));
    for (const length of new Set([right - left, line.hi - line.lo])) {
      if (length < MIN_COTE_LINE_PT) continue;
      const ratio = value / length;
      if (ratio >= lower && ratio <= upper) pairs.push({ value, metresPerPoint: ratio });
    }
  }
  return coteFamily(pairs);
}

/** Écart admis entre l'emprise mesurée des murs et une cote hors-tout imprimée. Même valeur que la
 *  tolérance de vérification d'échelle, et pour la même raison : une cote hors-tout est prise
 *  tantôt entre axes, tantôt entre nus de murs, et l'écart de convention vaut déjà une épaisseur de
 *  mur. Elle n'est PAS relâchée pour faire entrer un dessin — elle sert à écarter les lectures qui
 *  se trompent de plusieurs mètres, pas à certifier le centimètre. */
export const ENVELOPE_TOLERANCE_PERCENT = 5;
const ENVELOPE_CHECK = "emprise des murs / cotes hors-tout imprimées";

export interface ScaleCheck {
  ok: boolean;
  metresPerPoint: number;
  /** Ce qui a été comparé, et le résultat : le ticket exige de vérifier sur plusieurs cotes
   *  indépendantes plutôt que de faire confiance au cartouche seul. */
  checks: Array<{ label: string; expected: number; measured: number; deltaPercent: number; ok: boolean }>;
  reason?: string;
}

/** Vérifie l'échelle du cartouche contre les cotes RÉELLEMENT imprimées sur le dessin.
 *
 *  Le principe : les plus grandes cotes d'un plan sont ses dimensions hors-tout. Si l'échelle est
 *  juste, l'emprise mesurée des murs doit retrouver l'une de ces cotes. Une seconde vérification,
 *  indépendante et physique, porte sur les épaisseurs : une maçonnerie mesure entre 7 cm et 60 cm —
 *  une échelle fausse d'un facteur 2 produit immédiatement des murs absurdes.
 *
 *  Si les vérifications se contredisent, la fonction REFUSE plutôt que d'ajuster l'échelle pour
 *  faire entrer le dessin : forcer une échelle est exactement ce que le ticket interdit. */
export function verifyScale(input: {
  metresPerPoint: number;
  extent: { width: number; height: number };
  thicknesses: number[];
  /** Textes de la page : seules les valeurs numériques plausibles comme cotes sont retenues. */
  texts: string[];
  tolerancePercent?: number;
  /** L'échelle MESURÉE sur les cotes imprimées (voir scaleFromPrintedCotes). Quand elle existe,
   *  c'est le repère le plus fort dont dispose cette fonction : plusieurs cotes indépendantes,
   *  chacune comparée à la ligne qu'elle cote, sans aucune hypothèse sur ce que le dessin
   *  représente. L'appelant la calcule, car lui seul dispose des traits et de la position des
   *  textes. */
  measured?: CoteScale | null;
  /** Nombre MINIMAL de repères indépendants exigés. 2 par défaut (cote imprimée + physique) ; une
   *  page RASTER peut ne porter aucune cote lisible par OCR — son échelle vient alors du cartouche
   *  LU sur la page, et la vérification physique des épaisseurs reste l'unique contre-épreuve : on
   *  l'exige seule plutôt que de refuser tout un dossier scanné (moteur générique PDF → 3D). */
  minimumChecks?: number;
}): ScaleCheck {
  // 5 % : cette vérification sert à détecter une ERREUR D'ÉCHELLE (un facteur 2, un dessin au 1/50
  // pris pour du 1/100), pas à certifier le centimètre. Une cote hors-tout est prise tantôt entre
  // axes, tantôt entre nus de murs : l'écart de convention seul vaut déjà une épaisseur de mur.
  const tolerance = input.tolerancePercent ?? 5;
  // Une COTE porte des décimales : « 31.71 », « 16.27 », « 14.42 ». Les entiers nus d'un plan sont
  // des numéros — d'axe, de marche d'escalier, de menuiserie. Sur la page de l'étage, les 25 marches
  // de l'escalier fournissaient ainsi les nombres 1 à 25, dont « 22 » venait se faire passer pour
  // une dimension hors-tout. Exiger la décimale supprime toute cette famille d'un coup.
  const printed = input.texts
    .filter((text) => /^\d{1,3}[.,]\d{1,2}$/.test(text.trim()))
    .map((text) => Number(text.trim().replace(",", ".")))
    .filter((value) => Number.isFinite(value) && value >= 5 && value <= 200);
  const checks: ScaleCheck["checks"] = [];

  // 0. L'ÉCHELLE MESURÉE SUR LES COTES, quand la page en porte assez. C'est le seul repère qui ne
  //    suppose RIEN : ni ce que le dessin représente, ni où s'arrête le bâtiment. Chaque cote est
  //    confrontée à la ligne qu'elle cote, et seule leur concordance compte.
  const measured = input.measured;
  const confirmedByCotes = measured !== null && measured !== undefined
    && Math.abs(measured.metresPerPoint - input.metresPerPoint) / measured.metresPerPoint * 100 <= tolerance;
  if (measured) {
    const delta = Math.abs(measured.metresPerPoint - input.metresPerPoint) / measured.metresPerPoint * 100;
    checks.push({ label: `échelle mesurée sur ${measured.cotes.length} cotes imprimées`, expected: measured.denominator, measured: Math.round(input.metresPerPoint / METRES_PER_POINT_AT_1_1 * 10) / 10, deltaPercent: Math.round(delta * 10) / 10, ok: delta <= tolerance });
  }

  // 1. La plus grande cote imprimée doit correspondre à l'emprise mesurée du bâtiment. On cherche
  //    la cote la plus proche de l'emprise plutôt que la plus grande dans l'absolu : une planche
  //    porte aussi des cotes de terrain plus larges que le bâti.
  const span = Math.max(input.extent.width, input.extent.height);
  // La cote de référence est cherchée parmi les PLUS GRANDES cotes imprimées : ce sont les
  // dimensions hors-tout. Chercher la plus proche parmi toutes les cotes ferait correspondre
  // l'emprise à n'importe quel petit nombre du dessin, ce qui ne vérifierait rien.
  const largest = [...new Set(printed)].sort((a, b) => b - a).slice(0, 6);
  if (largest.length > 0 && span > 0) {
    const closest = largest.reduce((best, value) => (Math.abs(value - span) < Math.abs(best - span) ? value : best), largest[0]);
    const delta = Math.abs(closest - span) / closest * 100;
    checks.push({ label: ENVELOPE_CHECK, expected: closest, measured: Math.round(span * 100) / 100, deltaPercent: Math.round(delta * 10) / 10, ok: delta <= tolerance });
  }

  // 2. Les épaisseurs de mur doivent rester dans les valeurs constructives réelles.
  if (input.thicknesses.length > 0) {
    const sorted = [...input.thicknesses].sort((a, b) => a - b);
    const median = sorted[sorted.length >> 1];
    const ok = median >= MIN_WALL_THICKNESS_M && median <= MAX_WALL_THICKNESS_M;
    checks.push({ label: "épaisseur médiane des murs", expected: 0.2, measured: Math.round(median * 1000) / 1000, deltaPercent: 0, ok });
  }

  // L'EMPRISE N'EST QU'UN PROXY, et un proxy faible : il suppose que la plus grande cote imprimée
  // est le hors-tout du bâtiment ET que l'emprise des murs mesure la même chose. Sur une planche
  // réelle, une margelle de piscine et une terrasse débordent du hors-tout coté : 20,84 m mesurés
  // contre 18,90 m imprimés, soit 10 % — alors que treize cotes de la même page confirmaient
  // l'échelle à 0,1 % près. Quand les cotes ont tranché, l'emprise reste MESURÉE et affichée, mais
  // elle ne refuse plus : une coïncidence de treize nombres n'existe pas, un débord de terrasse si.
  const failed = checks.filter((check) => !check.ok && !(confirmedByCotes && check.label === ENVELOPE_CHECK));
  const minimum = input.minimumChecks ?? 2;
  return {
    ok: checks.length >= minimum && failed.length === 0,
    metresPerPoint: input.metresPerPoint,
    checks,
    ...(checks.length < minimum
      ? { reason: "Pas assez de repères indépendants pour vérifier l'échelle : la lecture n'est pas confirmée." }
      : failed.length > 0
        ? { reason: `Échelle non confirmée : ${failed.map((check) => check.label).join(" ; ")}. Le dessin n'est pas redimensionné de force.` }
        : {}),
  };
}

/** LES SURFACES DE NIVEAU IMPRIMÉES sur la planche : « Surface : 376 m² », « 128,50 m2 ». C'est
 *  l'architecte qui écrit ce nombre, et il porte le niveau ENTIER — pas une pièce, pas un lot.
 *  L'OCR d'un scan abîme l'exposant (« 376m° », « 376 m2 ») : les trois graphies sont admises.
 *  Sous 20 m², ce n'est plus un niveau mais une pièce, et le contrôle ci-dessous n'a plus de sens. */
export function printedFloorSurfaces(texts: string[]): number[] {
  const surfaces: number[] = [];
  for (const text of texts) {
    const match = /(\d{2,4}(?:[.,]\d{1,2})?)\s*m\s*[²2°]/i.exec(text.replace(/\s+/g, " "));
    if (!match) continue;
    const value = Number(match[1].replace(",", "."));
    if (Number.isFinite(value) && value >= 20 && value <= 5000) surfaces.push(value);
  }
  return surfaces;
}

/** LA CONTRADICTION D'ÉCHELLE QU'AUCUNE MESURE DE DESSIN NE PEUT LEVER.
 *
 *  Un plancher ne tient pas dans une planche plus petite que lui. Si l'échelle annoncée par le
 *  cartouche donne à la PAGE ENTIÈRE une surface inférieure à celle que l'architecte a IMPRIMÉE
 *  pour le niveau qu'elle dessine, alors cette échelle est fausse : ce n'est pas une tolérance,
 *  c'est une impossibilité géométrique, et elle se lit sans extraire un seul mur.
 *
 *  C'est le seul contrôle d'échelle qui reste valide sur une page RASTER, où `verifyScale` ne
 *  dispose plus que de l'épaisseur médiane de bandes appariées à l'aveugle — une médiane qui tombe
 *  dans 7-60 cm par construction dès que le dessin est dense, et qui ne peut donc rien réfuter.
 *  Mesuré sur un dossier réel : cartouche « 1/50 » sur une planche A3 (312 m²) portant
 *  « Surface : 376 m² » — la planche est en réalité une réduction, et tout le bâtiment sortait
 *  2,4 fois trop petit sans qu'aucune vérification ne s'en aperçoive.
 *
 *  Ce que la contradiction PROUVE est un MINORANT du dénominateur, jamais sa valeur : la vraie
 *  échelle reste à confirmer par l'utilisateur. On ne redimensionne rien de force. */
export interface ScaleContradiction {
  /** La plus grande surface de niveau imprimée sur la page, en m². */
  printedSurfaceM2: number;
  /** Ce que la page entière mesurerait à l'échelle annoncée, en m². */
  sheetSurfaceM2: number;
  statedDenominator: number;
  /** Le plus petit dénominateur qui ferait tenir la surface imprimée dans la planche. */
  minimumDenominator: number;
}

export function scaleContradiction(input: {
  metresPerPoint: number;
  statedDenominator: number;
  page: { width: number; height: number };
  texts: string[];
}): ScaleContradiction | null {
  const sheet = input.page.width * input.page.height * input.metresPerPoint * input.metresPerPoint;
  if (!(sheet > 0)) return null;
  const printed = printedFloorSurfaces(input.texts);
  if (printed.length === 0) return null;
  const largest = Math.max(...printed);
  if (largest <= sheet) return null;
  return {
    printedSurfaceM2: largest,
    sheetSurfaceM2: Math.round(sheet * 10) / 10,
    statedDenominator: input.statedDenominator,
    minimumDenominator: Math.ceil(input.statedDenominator * Math.sqrt(largest / sheet)),
  };
}

/** LA PLUS GRANDE PIÈCE FERMÉE, en m². Un plan d'architecte ferme des PIÈCES ; des lettres
 *  océrisées en traits s'apparient en « murs » mais ne ferment que des alvéoles de glyphe.
 *  La maçonnerie est rasterisée sur une grille fine, les PORTES rebouchées (toute interruption
 *  de mur ≤ 1,20 m est une baie de passage, pas un flanc ouvert), l'extérieur inondé depuis les
 *  bords — et la plus grande surface que l'eau n'atteint pas est la plus grande pièce. Déterministe,
 *  local, sans seuil dépendant d'un projet. */
export function largestEnclosedRoom(walls: Array<{ start: { x: number; y: number }; end: { x: number; y: number }; thickness?: number }>): number {
  if (walls.length === 0) return 0;
  const xs = walls.flatMap((wall) => [wall.start.x, wall.end.x]);
  const ys = walls.flatMap((wall) => [wall.start.y, wall.end.y]);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
  const CELL = 0.2;
  const cols = Math.max(3, Math.ceil((maxX - minX) / CELL) + 1);
  const rows = Math.max(3, Math.ceil((maxY - minY) / CELL) + 1);
  const marked = new Uint8Array(cols * rows);
  const colOf = (x: number) => Math.round((x - minX) / CELL);
  const rowOf = (y: number) => Math.round((y - minY) / CELL);
  const markSegment = (ax: number, ay: number, bx: number, by: number, radius: number) => {
    const length = Math.hypot(bx - ax, by - ay);
    const steps = Math.max(1, Math.ceil(length / (CELL * 0.5)));
    const reach = Math.ceil(radius / CELL);
    for (let step = 0; step <= steps; step += 1) {
      const t = step / steps;
      const cx = colOf(ax + (bx - ax) * t), cy = rowOf(ay + (by - ay) * t);
      for (let dy = -reach; dy <= reach; dy += 1) for (let dx = -reach; dx <= reach; dx += 1) {
        if (dx * dx + dy * dy > reach * reach + 0.5) continue;
        const nx = cx + dx, ny = cy + dy;
        if (nx >= 0 && ny >= 0 && nx < cols && ny < rows) marked[ny * cols + nx] = 1;
      }
    }
  };
  for (const wall of walls) {
    markSegment(wall.start.x, wall.start.y, wall.end.x, wall.end.y, Math.max((wall.thickness ?? 0.2) / 2, CELL * 0.75));
  }
  // LES PORTES REBOUCHÉES : une interruption de mur ≤ 1,20 m entre deux maçonneries est un
  // passage, pas un flanc ouvert — l'inondation ne passe pas par une porte.
  for (const wall of walls) {
    for (const point of [wall.start, wall.end]) {
      for (const other of walls) {
        if (other === wall) continue;
        const dx = other.end.x - other.start.x, dy = other.end.y - other.start.y;
        const lengthSq = dx * dx + dy * dy;
        const t = lengthSq === 0 ? 0 : Math.max(0, Math.min(1, ((point.x - other.start.x) * dx + (point.y - other.start.y) * dy) / lengthSq));
        const projection = { x: other.start.x + dx * t, y: other.start.y + dy * t };
        const distance = Math.hypot(point.x - projection.x, point.y - projection.y);
        if (distance > 0.05 && distance <= 1.2) markSegment(point.x, point.y, projection.x, projection.y, CELL);
      }
    }
  }
  // L'extérieur entre par les bords : toute cellule libre atteignable depuis un bord est dehors.
  const reached = new Uint8Array(cols * rows);
  const queue: number[] = [];
  for (let x = 0; x < cols; x += 1) for (const y of [0, rows - 1]) { const at = y * cols + x; if (!marked[at] && !reached[at]) { reached[at] = 1; queue.push(at); } }
  for (let y = 0; y < rows; y += 1) for (const x of [0, cols - 1]) { const at = y * cols + x; if (!marked[at] && !reached[at]) { reached[at] = 1; queue.push(at); } }
  while (queue.length > 0) {
    const at = queue.pop()!;
    const x = at % cols, y = (at - x) / cols;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue;
      const next = ny * cols + nx;
      if (!marked[next] && !reached[next]) { reached[next] = 1; queue.push(next); }
    }
  }
  // La plus grande pièce : composante connexe de cellules libres jamais atteintes par l'extérieur.
  let largest = 0;
  const room = new Uint8Array(cols * rows);
  for (let at = 0; at < marked.length; at += 1) {
    if (marked[at] || reached[at] || room[at]) continue;
    let size = 0;
    const cells: number[] = [at];
    room[at] = 1;
    while (cells.length > 0) {
      const here = cells.pop()!;
      size += 1;
      const x = here % cols, y = (here - x) / cols;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue;
        const next = ny * cols + nx;
        if (!marked[next] && !reached[next] && !room[next]) { room[next] = 1; cells.push(next); }
      }
    }
    if (size > largest) largest = size;
  }
  return largest * CELL * CELL;
}

/** NOMBRE DE PIÈCES FERMÉES (≥ 4 m², portes ≤ 1,20 m rebouchées) d'un jeu de murs. Un mur
 *  ARCHITECTURAL sépare : l'enlever fusionne deux pièces ou en détruit une. Un MEUBLE ne sépare
 *  rien — l'enlever ne change aucune pièce. C'est la preuve qui distingue une cloison d'un lit
 *  dessiné (mesuré sur le vrai RDC : canapés et comptoirs s'apparient en « murs » de 0,46-0,59 m
 *  d'épaisseur, jonchés de jonctions en T contre les vrais murs). */
export function roomRegionCount(walls: Array<{ start: { x: number; y: number }; end: { x: number; y: number }; thickness?: number }>): number {
  if (walls.length === 0) return 0;
  const xs = walls.flatMap((wall) => [wall.start.x, wall.end.x]);
  const ys = walls.flatMap((wall) => [wall.start.y, wall.end.y]);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
  const CELL = 0.2;
  const cols = Math.max(3, Math.ceil((maxX - minX) / CELL) + 1);
  const rows = Math.max(3, Math.ceil((maxY - minY) / CELL) + 1);
  const marked = new Uint8Array(cols * rows);
  const colOf = (x: number) => Math.round((x - minX) / CELL);
  const rowOf = (y: number) => Math.round((y - minY) / CELL);
  const markSegment = (ax: number, ay: number, bx: number, by: number, radius: number) => {
    const length = Math.hypot(bx - ax, by - ay);
    const steps = Math.max(1, Math.ceil(length / (CELL * 0.5)));
    const reach = Math.ceil(radius / CELL);
    for (let step = 0; step <= steps; step += 1) {
      const t = step / steps;
      const cx = colOf(ax + (bx - ax) * t), cy = rowOf(ay + (by - ay) * t);
      for (let dy = -reach; dy <= reach; dy += 1) for (let dx = -reach; dx <= reach; dx += 1) {
        if (dx * dx + dy * dy > reach * reach + 0.5) continue;
        const nx = cx + dx, ny = cy + dy;
        if (nx >= 0 && ny >= 0 && nx < cols && ny < rows) marked[ny * cols + nx] = 1;
      }
    }
  };
  for (const wall of walls) markSegment(wall.start.x, wall.start.y, wall.end.x, wall.end.y, Math.max((wall.thickness ?? 0.2) / 2, CELL * 0.75));
  // REBOUCHAGE POUR L'INONDATION : une PORTE (interruption ≤ 1,20 m dans toute direction) ou une
  // BAIE (interruption COLINÉAIRE sur la même ligne d'axe, jusqu'à 8 m — la largeur d'un
  // coulissant documenté). Sans le second cas, le plan à l'échelle page — avant que le
  // rapprochement documentaire n'étende son mur hôte — laisse toutes les pièces fuir par leurs
  // baies, et plus rien ne sépare rien.
  const axisFixed = (wall: { start: { x: number; y: number }; end: { x: number; y: number } }) =>
    Math.abs(wall.end.y - wall.start.y) <= Math.abs(wall.end.x - wall.start.x)
      ? { horizontal: true, fixed: (wall.start.y + wall.end.y) / 2 }
      : { horizontal: false, fixed: (wall.start.x + wall.end.x) / 2 };
  for (const wall of walls) {
    for (const point of [wall.start, wall.end]) {
      for (const other of walls) {
        if (other === wall) continue;
        const dx = other.end.x - other.start.x, dy = other.end.y - other.start.y;
        const lengthSq = dx * dx + dy * dy;
        const t = lengthSq === 0 ? 0 : Math.max(0, Math.min(1, ((point.x - other.start.x) * dx + (point.y - other.start.y) * dy) / lengthSq));
        const projection = { x: other.start.x + dx * t, y: other.start.y + dy * t };
        const distance = Math.hypot(point.x - projection.x, point.y - projection.y);
        const a = axisFixed(wall), b = axisFixed(other);
        const collinear = a.horizontal === b.horizontal && Math.abs(a.fixed - b.fixed) <= 0.12;
        const near = a.horizontal ? point.x : point.y;
        const lo = b.horizontal ? Math.min(other.start.x, other.end.x) : Math.min(other.start.y, other.end.y);
        const hi = b.horizontal ? Math.max(other.start.x, other.end.x) : Math.max(other.start.y, other.end.y);
        const gap = near < lo ? lo - near : near > hi ? near - hi : 0;
        // PASSAGE (porte, entrée, couloir ouvert) : toute interruption de maçonnerie ≤ 1,60 m
        // est franchissable par un usager, pas par l'inondation — la pièce existe derrière sa
        // porte. Les BAIES restent couvertes par la continuité colinéaire ci-dessous.
        if (distance > 0.05 && distance <= 1.6) markSegment(point.x, point.y, projection.x, projection.y, CELL);
        else if (collinear && gap > 0.05 && gap <= 8) {
          const target = a.horizontal ? { x: near < lo ? lo : hi, y: point.y } : { x: point.x, y: near < lo ? lo : hi };
          markSegment(point.x, point.y, target.x, target.y, CELL);
        }
      }
    }
  }
  const reached = new Uint8Array(cols * rows);
  const queue: number[] = [];
  for (let x = 0; x < cols; x += 1) for (const y of [0, rows - 1]) { const at = y * cols + x; if (!marked[at] && !reached[at]) { reached[at] = 1; queue.push(at); } }
  for (let y = 0; y < rows; y += 1) for (const x of [0, cols - 1]) { const at = y * cols + x; if (!marked[at] && !reached[at]) { reached[at] = 1; queue.push(at); } }
  while (queue.length > 0) {
    const at = queue.pop()!;
    const x = at % cols, y = (at - x) / cols;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue;
      const next = ny * cols + nx;
      if (!marked[next] && !reached[next]) { reached[next] = 1; queue.push(next); }
    }
  }
  let rooms = 0;
  const seen = new Uint8Array(cols * rows);
  for (let at = 0; at < marked.length; at += 1) {
    if (marked[at] || reached[at] || seen[at]) continue;
    let size = 0;
    const cells: number[] = [at];
    seen[at] = 1;
    while (cells.length > 0) {
      const here = cells.pop()!;
      size += 1;
      const x = here % cols, y = (here - x) / cols;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue;
        const next = ny * cols + nx;
        if (!marked[next] && !reached[next] && !seen[next]) { seen[next] = 1; cells.push(next); }
      }
    }
    if (size * CELL * CELL >= 4) rooms += 1;
  }
  return rooms;
}

/** DE QUOI L'INONDATION DOIT SE MÉFIER, selon l'origine du dessin. Les trois rayons ne servent
 *  qu'à REBOUCHER ce qui manque dans le tracé ; ils ne déplacent aucune maçonnerie mesurée. Les
 *  monter referme les fuites, mais épaissit les murs sur la grille et efface les pièces étroites :
 *  c'est un compromis qui dépend de la qualité du trait, pas une préférence.
 *   · `stitch`   — raccord direct entre deux abouts voisins (coin manquant, pan non extrait) ;
 *   · `inkGap`   — fermeture morphologique des jours de plume laissés par la compression d'un scan ;
 *   · `skeleton` — bande posée autour de la plus grande composante de maçonnerie, que l'extérieur
 *                  ne franchit pas là où un pan entier manque. */
export interface EnclosureClosure {
  stitch: number; inkGap: number; skeleton: number;
  /** Pas de la grille d'inondation (15 cm par défaut). Chaque cloison y occupe au moins trois
   *  cellules : à 15 cm, un WC de 90 cm ou un dégagement se réduisent à un jour. Une lecture dont
   *  les cloisons fines et les portes sont mesurées peut demander une grille plus fine. */
  cell?: number;
}

/** UN SCAN : le trait est de l'encre compressée, interrompue, parfois absente. Valeurs mesurées sur
 *  le dossier Oasis raster — sans elles, l'extérieur s'infiltre et vide toutes les pièces. */
export const SCAN_CLOSURE: EnclosureClosure = { stitch: 2.0, inkGap: 0.6, skeleton: 1.1 };

/** UN DESSIN VECTORIEL : les traits sont EXACTS, il n'y a aucun jour de plume à reboucher. Dilater
 *  la maçonnerie de 60 cm y coûte 1,20 m sur la largeur de chaque pièce — un dégagement, une salle
 *  d'eau ou un placard disparaissent purement et simplement. Seul le raccord d'abouts reste utile
 *  (un angle où deux murs se croisent sans partager leur point), et il est ramené à la porte la
 *  plus étroite pour ne pas souder deux murs qui se font légitimement face de part et d'autre d'un
 *  couloir. */
export const VECTOR_CLOSURE: EnclosureClosure = { stitch: 0.7, inkGap: 0, skeleton: 0 };

/** LES PIÈCES D'UN PLAN SCANNÉ, par inondation de grille. Le parcours de faces exact
 *  (rooms-from-walls.ts, fait pour le CAO) exige un graphe fermé : un plan raster porte ses
 *  PORTES et ses BAIES comme des interruptions, et ne ferme aucune face. Ici, la maçonnerie est
 *  rasterisée, les passages rebouchés pour l'inondation (porte ≤ 1,20 m, baie colinéaire ≤ 8 m —
 *  le mur continue au-dessus), l'extérieur inondé depuis les bords : chaque enclave atteignable
 *  est une pièce, son contour tracé cellule par cellule. Déterministe, générique, sans nommage
 *  inventé — « Pièce 1, 2, 3… », l'usage réel n'est écrit nulle part. */
/** Sous cette surface, une enclave n'est pas une pièce — sauf à l'appelant de dire mieux (un nom écrit). */
export const ENCLOSED_ROOM_MIN_M2 = 4;

export function enclosedRoomsFromWalls(walls: Array<{ id?: string; start: { x: number; y: number }; end: { x: number; y: number }; thickness?: number }>, levelId: string, unit: "m" | "cm" | "mm" = "m", closure: EnclosureClosure = SCAN_CLOSURE, minArea = ENCLOSED_ROOM_MIN_M2): Array<{ id: string; name: string; type: string; estimatedArea: number; position: { x: number; y: number }; polygon: Array<{ x: number; y: number }>; levelId: string; confidence: number }> {
  if (walls.length === 0) return [];
  const scale = unit === "m" ? 1 : unit === "cm" ? 0.01 : 0.001;
  const scaled = walls.map((wall) => ({ start: { x: wall.start.x * scale, y: wall.start.y * scale }, end: { x: wall.end.x * scale, y: wall.end.y * scale }, thickness: (wall.thickness ?? 0.2) * scale }));
  const xs = scaled.flatMap((wall) => [wall.start.x, wall.end.x]);
  const ys = scaled.flatMap((wall) => [wall.start.y, wall.end.y]);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
  const CELL = closure.cell ?? 0.15;
  const cols = Math.max(3, Math.ceil((maxX - minX) / CELL) + 1);
  const rows = Math.max(3, Math.ceil((maxY - minY) / CELL) + 1);
  const marked = new Uint8Array(cols * rows);
  const colOf = (x: number) => Math.round((x - minX) / CELL);
  const rowOf = (y: number) => Math.round((y - minY) / CELL);
  const markSegment = (ax: number, ay: number, bx: number, by: number, radius: number) => {
    const length = Math.hypot(bx - ax, by - ay);
    const steps = Math.max(1, Math.ceil(length / (CELL * 0.5)));
    const reach = Math.ceil(radius / CELL);
    for (let step = 0; step <= steps; step += 1) {
      const t = step / steps;
      const cx = colOf(ax + (bx - ax) * t), cy = rowOf(ay + (by - ay) * t);
      for (let dy = -reach; dy <= reach; dy += 1) for (let dx = -reach; dx <= reach; dx += 1) {
        if (dx * dx + dy * dy > reach * reach + 0.5) continue;
        const nx = cx + dx, ny = cy + dy;
        if (nx >= 0 && ny >= 0 && nx < cols && ny < rows) marked[ny * cols + nx] = 1;
      }
    }
  };
  for (const wall of scaled) markSegment(wall.start.x, wall.start.y, wall.end.x, wall.end.y, Math.max(wall.thickness / 2, CELL * 0.75));
  // REBOUCHAGE : portes (≤ 1,20 m toute direction) et baies (interruption colinéaire ≤ 8 m).
  const axisFixed = (wall: { start: { x: number; y: number }; end: { x: number; y: number } }) => (Math.abs(wall.end.y - wall.start.y) <= Math.abs(wall.end.x - wall.start.x)
    ? { horizontal: true, fixed: (wall.start.y + wall.end.y) / 2 }
    : { horizontal: false, fixed: (wall.start.x + wall.end.x) / 2 });
  for (const wall of scaled) {
    for (const point of [wall.start, wall.end]) {
      for (const other of scaled) {
        if (other === wall) continue;
        const dx = other.end.x - other.start.x, dy = other.end.y - other.start.y;
        const lengthSq = dx * dx + dy * dy;
        const t = lengthSq === 0 ? 0 : Math.max(0, Math.min(1, ((point.x - other.start.x) * dx + (point.y - other.start.y) * dy) / lengthSq));
        const projection = { x: other.start.x + dx * t, y: other.start.y + dy * t };
        const distance = Math.hypot(point.x - projection.x, point.y - projection.y);
        const a = axisFixed(wall), b = axisFixed(other);
        const collinear = a.horizontal === b.horizontal && Math.abs(a.fixed - b.fixed) <= 0.12;
        const near = a.horizontal ? point.x : point.y;
        const lo = b.horizontal ? Math.min(other.start.x, other.end.x) : Math.min(other.start.y, other.end.y);
        const hi = b.horizontal ? Math.max(other.start.x, other.end.x) : Math.max(other.start.y, other.end.y);
        const gap = near < lo ? lo - near : near > hi ? near - hi : -1;
        if (distance > 0.05 && distance <= 1.2) markSegment(point.x, point.y, projection.x, projection.y, CELL);
        else if (collinear && gap > 0.05 && gap <= 8) {
          const target = a.horizontal ? { x: near < lo ? lo : hi, y: point.y } : { x: point.x, y: near < lo ? lo : hi };
          markSegment(point.x, point.y, target.x, target.y, CELL);
        }
      }
    }
  }
  // COIN ET PAN MANQUANT : deux abouts de murs censés se rejoindre (coin) — ou se faire face
  // de part et d'autre d'un pan que le scan n'a pas livré — sont raccordés directement. Un pan
  // entier absent laisse les deux abouts de ses murs voisins face à face : les raccorder referme
  // le bâtiment sans inventer de mur (le raccord sert l'INONDATION, jamais la maçonnerie).
  for (let i = 0; i < scaled.length; i += 1) for (const point of [scaled[i].start, scaled[i].end]) {
    for (let j = i + 1; j < scaled.length; j += 1) {
      for (const other of [scaled[j].start, scaled[j].end]) {
        if (closure.stitch > 0 && Math.hypot(point.x - other.x, point.y - other.y) <= closure.stitch) markSegment(point.x, point.y, other.x, other.y, CELL);
      }
    }
  }
  // FERMETURE MORPHOLOGIQUE : un scan laisse des jours d'épaisseur de plume entre murs et ponts
  // (diagonales, raccords obliques) par lesquels l'extérieur s'infiltre et vide toutes les pièces.
  // Dilater la maçonnerie de 60 cm referme ces jours sans déplacer une seule pièce : les portes
  // et baies ouvertes restent couvertes par leurs ponts, seuls les VRAIS manques de mur fuient.
  if (closure.inkGap > 0) {
    const dilated = new Uint8Array(marked.length);
    const reach = Math.ceil(closure.inkGap / CELL);
    for (let at = 0; at < marked.length; at += 1) {
      if (!marked[at]) continue;
      const x = at % cols, y = (at - x) / cols;
      for (let dy = -reach; dy <= reach; dy += 1) for (let dx = -reach; dx <= reach; dx += 1) {
        if (dx * dx + dy * dy > reach * reach + 0.5) continue;
        const nx = x + dx, ny = y + dy;
        if (nx >= 0 && ny >= 0 && nx < cols && ny < rows) dilated[ny * cols + nx] = 1;
      }
    }
    marked.set(dilated);
  }
  // LE SQUELETTE DU BÂTIMENT referme ses propres manques : la plus grande composante connexe
  // de maçonnerie, dilatée de 1,10 m, forme une bande que l'extérieur ne franchit pas — un pan de
  // mur non extrait (jour de scan, angle ouvert) laisse un vide ≤ 2,20 m que la bande recouvre.
  // Un patio INTÉRIEUR reste de l'autre côté : c'est un espace du bâtiment, pas du terrain.
  const barrier = new Uint8Array(cols * rows);
  if (closure.skeleton > 0) {
    const wallCells: number[] = [];
    for (let at = 0; at < marked.length; at += 1) if (marked[at]) wallCells.push(at);
    const component = new Uint8Array(cols * rows);
    const label = new Int32Array(cols * rows).fill(-1);
    let bestLabel = -1, bestSize = 0, nextLabel = 0;
    for (const start of wallCells) {
      if (label[start] !== -1) continue;
      const stack = [start];
      label[start] = nextLabel;
      let size = 0;
      while (stack.length > 0) {
        const at = stack.pop()!;
        size += 1;
        const x = at % cols, y = (at - x) / cols;
        for (let dy = -1; dy <= 1; dy += 1) for (let dx = -1; dx <= 1; dx += 1) {
          const nx = x + dx, ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue;
          const candidate = ny * cols + nx;
          if (marked[candidate] && label[candidate] === -1) { label[candidate] = nextLabel; stack.push(candidate); }
        }
      }
      if (size > bestSize) { bestSize = size; bestLabel = nextLabel; }
      nextLabel += 1;
    }
    const reach = Math.ceil(closure.skeleton / CELL);
    for (let at = 0; at < marked.length; at += 1) {
      if (label[at] !== bestLabel) continue;
      const x = at % cols, y = (at - x) / cols;
      for (let dy = -reach; dy <= reach; dy += 1) for (let dx = -reach; dx <= reach; dx += 1) {
        if (dx * dx + dy * dy > reach * reach + 0.5) continue;
        const nx = x + dx, ny = y + dy;
        if (nx >= 0 && ny >= 0 && nx < cols && ny < rows) component[ny * cols + nx] = 1;
      }
    }
    for (let at = 0; at < barrier.length; at += 1) if (!marked[at] && component[at]) barrier[at] = 1;
    void component;
  }
  // Extérieur inondé depuis les bords.
  const reached = new Uint8Array(cols * rows);
  const queue: number[] = [];
  for (let x = 0; x < cols; x += 1) for (const y of [0, rows - 1]) { const at = y * cols + x; if (!marked[at] && !barrier[at] && !reached[at]) { reached[at] = 1; queue.push(at); } }
  for (let y = 0; y < rows; y += 1) for (const x of [0, cols - 1]) { const at = y * cols + x; if (!marked[at] && !barrier[at] && !reached[at]) { reached[at] = 1; queue.push(at); } }
  while (queue.length > 0) {
    const at = queue.pop()!;
    const x = at % cols, y = (at - x) / cols;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue;
      const next = ny * cols + nx;
      if (!marked[next] && !barrier[next] && !reached[next]) { reached[next] = 1; queue.push(next); }
    }
  }
  // Chaque enclave non atteinte ≥ 4 m² est une pièce ; son contour est tracé sur la grille.
  const rooms: Array<{ id: string; name: string; type: string; estimatedArea: number; position: { x: number; y: number }; polygon: Array<{ x: number; y: number }>; levelId: string; confidence: number }> = [];
  const seen = new Uint8Array(cols * rows);
  let index = 0;
  for (let start = 0; start < marked.length; start += 1) {
    if (marked[start] || reached[start] || seen[start]) continue;
    const cells: number[] = [start];
    seen[start] = 1;
    const members: number[] = [];
    while (cells.length > 0) {
      const here = cells.pop()!;
      members.push(here);
      const x = here % cols, y = (here - x) / cols;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue;
        const next = ny * cols + nx;
        if (!marked[next] && !reached[next] && !seen[next]) { seen[next] = 1; cells.push(next); }
      }
    }
    if (members.length * CELL * CELL < minArea) continue;
    const member = new Set(members);
    // Contour : arêtes entre une cellule de la pièce et une cellule extérieure à la pièce.
    const edges: Array<[[number, number], [number, number]]> = [];
    for (const at of members) {
      const cx = at % cols, cy = (at - cx) / cols;
      if (!member.has((cy - 1) * cols + cx)) edges.push([[cx, cy], [cx + 1, cy]]);
      if (!member.has((cy + 1) * cols + cx)) edges.push([[cx + 1, cy + 1], [cx, cy + 1]]);
      if (!member.has(cy * cols + cx - 1)) edges.push([[cx, cy + 1], [cx, cy]]);
      if (!member.has(cy * cols + cx + 1)) edges.push([[cx + 1, cy], [cx + 1, cy + 1]]);
    }
    const byStart = new Map<string, Array<[[number, number], [number, number]]>>();
    for (const edge of edges) { const key = `${edge[0][0]},${edge[0][1]}`; if (!byStart.has(key)) byStart.set(key, []); byStart.get(key)!.push(edge); }
    const remaining = [...edges];
    const loops: Array<Array<{ x: number; y: number }>> = [];
    for (let guard = 0; guard < edges.length && remaining.length > 0; guard += 1) {
      const edge = remaining.pop()!;
      const loop: Array<{ x: number; y: number }> = [{ x: edge[0][0], y: edge[0][1] }];
      let cursor = edge[1];
      for (let step = 0; step < edges.length + 2; step += 1) {
        loop.push({ x: cursor[0], y: cursor[1] });
        const key = `${cursor[0]},${cursor[1]}`;
        const next = byStart.get(key)?.find((candidate) => remaining.includes(candidate));
        if (!next) break;
        remaining.splice(remaining.indexOf(next), 1);
        cursor = next[1];
      }
      if (loop.length > 3) loops.push(loop);
    }
    const contour = loops.sort((a, b) => b.length - a.length)[0];
    if (!contour) continue;
    const corners = contour.filter((point, i) => {
      const previous = contour[(i - 1 + contour.length) % contour.length], next = contour[(i + 1) % contour.length];
      return (previous.x - point.x) !== (point.x - next.x) || (previous.y - point.y) !== (point.y - next.y);
    });
    index += 1;
    const cxCells = members.reduce((total, at) => total + (at % cols), 0) / members.length;
    const cyCells = members.reduce((total, at) => total + Math.floor(at / cols), 0) / members.length;
    rooms.push({
      id: `${levelId}-room${index}`,
      name: `Pièce ${index}`,
      type: "unknown",
      estimatedArea: Math.round(members.length * CELL * CELL * 10) / 10,
      position: { x: Math.round((minX + cxCells * CELL) / scale * 1000) / 1000, y: Math.round((minY + cyCells * CELL) / scale * 1000) / 1000 },
      polygon: corners.map((point) => ({ x: Math.round((minX + point.x * CELL) / scale * 1000) / 1000, y: Math.round((minY + point.y * CELL) / scale * 1000) / 1000 })),
      levelId,
      confidence: 0.75,
    });
  }
  return rooms;
}
