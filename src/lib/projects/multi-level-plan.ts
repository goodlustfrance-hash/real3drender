import { plainCadText } from "../cad/cad-text.ts";
import { separateCadRoofRole } from "../cad/cad-roof-role.ts";
import { replaceCadRoofs, withCoverageFidelity } from "../cad/cad-roofs.ts";
// Assemblage MULTI-NIVEAUX (ticket « PATCH PRODUIT COMPLET », point 6).
//
// Chaque document de plan est analysé séparément par le pipeline existant — c'est lui qui sait lire
// un plan, et il n'est pas question de le refaire. Ce module fait ce qui manquait : recoller ces
// analyses en UN SEUL bâtiment.
//
// Trois problèmes concrets à résoudre, et la façon dont ils sont traités ici :
//
//  1. COLLISION D'IDENTIFIANTS. Deux plans analysés séparément produisent tous deux "wall-0",
//     "room-1"… Fusionnés tels quels, l'étage écraserait le rez-de-chaussée. Chaque entité est donc
//     re-préfixée par son niveau.
//  2. EMPILEMENT VERTICAL. Un plan analysé seul commence à l'altitude 0. Les niveaux sont empilés
//     en cumulant les hauteurs réelles de chaque niveau, jamais une hauteur inventée.
//  3. ALIGNEMENT HORIZONTAL. Deux plans scannés séparément ne partagent pas leur origine : le
//     premier étage peut être décalé de plusieurs mètres. On recale chaque niveau sur l'emprise des
//     MURS du rez-de-chaussée (jamais sur l'image entière, dont les marges varient d'un scan à
//     l'autre) — c'est l'équivalent numérique de la superposition de calques d'un architecte.
//
// Ce que ce module ne fait PAS : inventer un niveau absent, deviner une hauteur, fabriquer un
// escalier de liaison. Ce qui n'est pas dans les plans n'apparaît pas dans la scène.
import type { CadRoof, Coordinate, Level, Opening, ProjectPlan, Room, SitePlan, Wall } from "@/types";
import type { ProjectDocumentLevel } from "./project-document.ts";
import { appliedHeight, appliedSlab, levelKeyOf, DEFAULT_SLAB_M, type VerticalConstraints } from "../architecture/vertical-constraints.ts";
import { resolveStairs } from "../architecture/stairs.ts";
import { registerLevel, stairRegistrationResidual, type AxisRegistration } from "./level-registration.ts";
import { assembledPlanFindings, geometryFindings, unresolvedScaleFindings, withReliability, type PlausibilityFinding } from "./plan-plausibility.ts";

/** Hauteur sous plafond appliquée quand un plan ne la donne pas. Marquée `preview-default` dans le
 *  niveau produit : l'interface doit pouvoir dire que ce n'est pas une mesure. */
export const DEFAULT_LEVEL_HEIGHT_M = 2.7;
/** Épaisseur du plancher entre deux niveaux, quand aucune coupe ne la précise. Déclarée dans
 *  vertical-constraints.ts, qui s'en sert pour déduire une hauteur de niveau à partir de deux
 *  altitudes de plancher : une seule valeur, deux calculs qui ne peuvent pas diverger. */
export { DEFAULT_SLAB_M };

export interface LevelSource {
  /** Le niveau visé, tel que confirmé par l'utilisateur (voir project-document.ts). */
  level: Exclude<ProjectDocumentLevel, null>;
  /** Le nom affiché du niveau — « RDC », « Étage 1 », « Terrasse toiture ». */
  name: string;
  /** L'analyse RÉELLE de ce document, produite par le pipeline existant. */
  plan: ProjectPlan;
}

/** Portée (m) à laquelle deux lectures d'un même escalier se confirment d'un niveau à l'autre. */
const STAIR_ANCHOR_M = 0.6;
/** Un trait de coupe : ses deux repères sont alignés à 30 cm près et distants d'au moins 3 m. */
const SECTION_LINE = { alignM: 0.3, minLengthM: 3 };

/** LES TRAITS DE COUPE D'UN PLAN : une même lettre écrite deux fois (« A … A », « B … B' »), aux deux
 *  bouts d'un trait vertical (il fixe x) ou horizontal (il fixe y). Lus sur les libellés gardés
 *  avec le dessin source — un plan sans repère de coupe n'en rend aucun. */
export function sectionLinesOf(source: Pick<LevelSource, "plan">): Array<{ letter: string; axis: "x" | "y"; at: number }> {
  const metre = source.plan.unit === "mm" ? 0.001 : source.plan.unit === "cm" ? 0.01 : 1;
  const byLetter = new Map<string, Coordinate[]>();
  for (const label of (source.plan.sourceDrawings ?? []).flatMap((drawing) => drawing.labels ?? [])) {
    const match = /^([A-Z])['’′]?$/.exec(plainCadText(label.text));
    if (!match || !Number.isFinite(label.position?.x) || !Number.isFinite(label.position?.y)) continue;
    byLetter.set(match[1], [...(byLetter.get(match[1]) ?? []), label.position]);
  }
  const lines: Array<{ letter: string; axis: "x" | "y"; at: number }> = [];
  for (const [letter, points] of byLetter) {
    if (points.length !== 2) continue;
    const dx = Math.abs(points[0].x - points[1].x) * metre, dy = Math.abs(points[0].y - points[1].y) * metre;
    if (dx <= SECTION_LINE.alignM && dy >= SECTION_LINE.minLengthM) lines.push({ letter, axis: "x", at: (points[0].x + points[1].x) / 2 });
    else if (dy <= SECTION_LINE.alignM && dx >= SECTION_LINE.minLengthM) lines.push({ letter, axis: "y", at: (points[0].y + points[1].y) / 2 });
  }
  return lines;
}

/** Où un niveau était dessiné sur sa PLANCHE CAD (voir SourceDrawing.sheet) ; absent hors CAD. */
const sheetOf = (source: LevelSource) => source.plan.sourceDrawings?.find((drawing) => drawing.sheet)?.sheet;

const shift = (point: Coordinate, by: Coordinate): Coordinate => ({ x: point.x + by.x, y: point.y + by.y });
const hasPosition = (element: { position?: { x?: unknown; y?: unknown } }): boolean => Number.isFinite(element?.position?.x) && Number.isFinite(element?.position?.y);
const shiftRing = (ring: Coordinate[], by: Coordinate): Coordinate[] => ring.map((point) => shift(point, by));
/** Le site lu sur la planche suit le niveau qui le porte dans le repère du bâtiment. */
function shiftSite(site: SitePlan, by: Coordinate): SitePlan {
  if (by.x === 0 && by.y === 0) return site;
  return {
    ...site,
    ...(site.parcel ? { parcel: { ...site.parcel, polygon: shiftRing(site.parcel.polygon, by), holes: site.parcel.holes.map((hole) => shiftRing(hole, by)), platform: site.parcel.platform ? { ...site.parcel.platform, polygon: shiftRing(site.parcel.platform.polygon, by) } : null } } : {}),
    ...(site.boundary ? { boundary: { ...site.boundary, runs: site.boundary.runs.map((run) => ({ start: shift(run.start, by), end: shift(run.end, by) })), openings: site.boundary.openings.map((opening) => ({ ...opening, start: shift(opening.start, by), end: shift(opening.end, by), center: shift(opening.center, by) })) } } : {}),
    pools: site.pools.map((pool) => ({ ...pool, polygon: shiftRing(pool.polygon, by) })),
    surfaces: site.surfaces.map((surface) => ({ ...surface, polygon: shiftRing(surface.polygon, by), ...(surface.holes ? { holes: surface.holes.map((hole) => shiftRing(hole, by)) } : {}) })),
    landscape: site.landscape.map((zone) => ({ ...zone, polygon: shiftRing(zone.polygon, by), position: shift(zone.position, by) })),
    pergolas: site.pergolas.map((pergola) => ({ ...pergola, polygon: shiftRing(pergola.polygon, by) })),
  };
}
const shiftRoof = (roof: CadRoof, by: Coordinate): CadRoof => ({ ...roof, outline: shiftRing(roof.outline, by), ...(roof.holes ? { holes: roof.holes.map((hole) => shiftRing(hole, by)) } : {}), ...(roof.panes ? { panes: roof.panes.map((pane) => shiftRing(pane, by)) } : {}) });

/** Hauteur réelle d'un niveau si le plan la porte, sinon la valeur par défaut — jamais une moyenne
 *  inventée entre les deux. */
function heightOf(plan: ProjectPlan): { height: number; known: boolean } {
  const known = plan.levels.find((level) => level.heightStatus === "known" && level.height > 0);
  if (known) return { height: known.height, known: true };
  const wall = plan.walls.find((item) => item.heightStatus === "known" && item.height > 0);
  if (wall) return { height: wall.height, known: true };
  // A CAD reader already supplies a provisional storey height. Keep the same
  // hypothesis for stacking as for its walls, without promoting it to a measurement.
  // Otherwise 2.5 m preview walls were stacked as 2.7 m storeys, leaving a false gap.
  const preview = plan.sourceDrawings?.length ? plan.levels.find(level => level.heightStatus === "preview-default" && Number.isFinite(level.height) && level.height > 0) : undefined;
  return { height: preview?.height ?? DEFAULT_LEVEL_HEIGHT_M, known: false };
}

/** Hauteur RÉELLEMENT retenue pour un niveau : la cote d'une coupe quand elle a été retenue par le
 *  croisement des documents (voir crossCheckVerticalConstraints — une cote laissée « à confirmer »
 *  n'arrive jamais jusqu'ici), sinon la hauteur du plan, sinon la valeur par défaut. C'est le seul
 *  endroit où une coupe entre dans la géométrie : elle contraint le Z, jamais le XY. */
function resolvedHeightOf(plan: ProjectPlan, key: string, constraints: VerticalConstraints | undefined): { height: number; known: boolean; fromSection: boolean; origin: "section" | "elevation" | null } {
  const measured = constraints ? appliedHeight(constraints, key) : null;
  // « fromSection » a gardé son nom (il désigne « une cote de document a été appliquée »), mais une
  // FAÇADE cotée alimente désormais les mêmes contraintes qu'une coupe (point 5 du ticket
  // « RECONSTRUCTION 3D FAUSSE ») : l'origine réelle est conservée à côté pour que la provenance
  // n'annonce pas une coupe là où c'est une façade qui a donné la hauteur.
  if (measured) return { height: measured.value, known: true, fromSection: true, origin: measured.origin === "elevation" ? "elevation" : "section" };
  return { ...heightOf(plan), fromSection: false, origin: null };
}

/** Le contexte que le croisement des documents a besoin de connaître AVANT d'appliquer quoi que ce
 *  soit : quels niveaux existent réellement (ce sont les plans d'étage, et eux seuls, qui les
 *  décident) et ce que le plan disait déjà de leur hauteur. */
export function planLevelContexts(sources: LevelSource[]): Array<{ level: string; name: string; height: number; heightKnown: boolean; habitable: boolean }> {
  return sources.map((source) => {
    const { height, known } = heightOf(source.plan);
    return { level: levelKeyOf(source.level), name: source.name, height, heightKnown: known, habitable: typeof source.level === "number" };
  });
}

/** Ce qu'un recalage a réellement obtenu sur un axe, en clair : combien de murs communs ont servi
 *  d'ancrage, ce qu'ils portent, et l'écart qui reste après. */
export interface AlignmentAxisReport { offset: number; anchors: number; unmatched: number; residualMean: number; residualMax: number; coverage: number; spread: number; margin: number; }
const axisReport = (registration: AxisRegistration | null): AlignmentAxisReport | null => registration === null ? null : {
  offset: registration.offset, anchors: registration.matches.length, unmatched: registration.unmatched,
  residualMean: registration.residualMean, residualMax: registration.residualMax,
  coverage: registration.coverage, spread: registration.spread, margin: registration.margin,
};

export interface AssembledPlan { plan: ProjectPlan; levels: Level[]; alignment: Array<{ levelId: string; offset: Coordinate;
  /** « axes » : recalage sur les murs communs des deux niveaux. « bounds » : repli sur les centres
   *  d'emprise, avec sa raison. « none » : niveau de référence, rien à recaler. */
  alignedOn: "axes" | "bounds" | "sheet" | "markers" | "none"; reason?: string; anchors?: { x: AlignmentAxisReport | null; y: AlignmentAxisReport | null };
  /** CONTRÔLE INDÉPENDANT : de combien les deux lectures d'un même escalier restent séparées après
   *  recalage. Il n'entre pas dans le calcul — c'est ce qui lui donne sa valeur. */
  stairControl?: number }>;
  /** Ce que les COUPES et les FAÇADES ont réellement changé dans la géométrie — jamais un simple
   *  écho des lectures : uniquement les valeurs appliquées, niveau par niveau. Vide quand le
   *  dossier ne contient ni coupe ni façade : le comportement est alors strictement l'ancien. */
  verticalSources: Array<{ levelId: string; levelKey: string; height: number; heightFrom: "section" | "elevation" | "plan" | "default"; slab: number; slabFrom: "section" | "default" }> }

/** Recolle plusieurs analyses de plan en UN bâtiment. `sources` doit être trié du bas vers le haut
 *  (voir orderedFloorDocuments). Le premier niveau sert de référence d'alignement. */
export function assembleMultiLevelPlan(sources: LevelSource[], options: { constraints?: VerticalConstraints } = {}): AssembledPlan {
  if (sources.length === 0) throw new Error("MULTI_LEVEL_NO_SOURCE");
  /** Les murs du niveau PRÉCÉDENT, déjà posés dans le repère du bâtiment : c'est sur eux que le
   *  niveau suivant se recale. Deux planchers consécutifs partagent leur structure porteuse — c'est
   *  entre eux, et pas avec un niveau lointain, que les murs communs sont les plus nombreux. */
  let placed: Wall[] | null = null;
  let placedStairs: ProjectPlan["stairs"] = [];
  /** Les traits de coupe des niveaux déjà posés, dans le repère commun : « A:x » → abscisse. */
  const placedSectionLines = new Map<string, number>();

  const levels: Level[] = [];
  const rooms: ProjectPlan["rooms"] = [];
  const walls: ProjectPlan["walls"] = [];
  const doors: ProjectPlan["doors"] = [];
  const windows: ProjectPlan["windows"] = [];
  const openings: ProjectPlan["openings"] = [];
  const stairs: ProjectPlan["stairs"] = [];
  const facadeSpans: NonNullable<ProjectPlan["facadeSpans"]> = [];
  const alignment: AssembledPlan["alignment"] = [];
  const verticalSources: AssembledPlan["verticalSources"] = [];
  const constraints = options.constraints;

  let elevation = 0;
  sources.forEach((source, index) => {
    const levelId = `level-${index}`;
    const levelKey = levelKeyOf(source.level);
    const { height, known, fromSection, origin } = resolvedHeightOf(source.plan, levelKey, constraints);
    const measuredSlab = constraints ? appliedSlab(constraints, levelKey) : null;
    const slab = measuredSlab ?? DEFAULT_SLAB_M;
    verticalSources.push({ levelId, levelKey, height, heightFrom: origin ?? (known ? "plan" : "default"), slab, slabFrom: measuredSlab !== null ? "section" : "default" });
    levels.push({
      id: levelId,
      name: source.name,
      role: typeof source.level === "number" ? "floor" : source.level,
      index,
      elevationZ: elevation,
      height,
      heightStatus: known ? "known" : "preview-default",
      unit: source.plan.unit,
      provenance: { source: "ai", provider: origin === "elevation" ? "elevation-cross-check" : origin === "section" ? "section-cross-check" : "multi-level-assembly" } as Level["provenance"],
    });

    // RECALAGE HORIZONTAL SUR LES MURS COMMUNS (ticket « RECALAGE RDC / ÉTAGE EXACT »).
    //
    // Superposer les CENTRES DES EMPRISES — ce que faisait ce code — n'est juste que si les deux
    // niveaux ont la même emprise. Sur la Villa Mimoun, la planche du rez-de-chaussée porte le
    // groupement (32,8 m de large) et celle de l'étage une seule villa (16,4 m) : les centres ne
    // désignaient pas le même point du bâtiment, et l'étage se posait 3,3 m à côté. On cherche
    // désormais la translation qui superpose le plus de MURS COMMUNS possible — façades, refends,
    // axes porteurs. Voir level-registration.ts.
    let offset: Coordinate = { x: 0, y: 0 };
    let alignedOn: "axes" | "bounds" | "sheet" | "markers" | "none" = "none";
    let entry: AssembledPlan["alignment"][number] = { levelId, offset, alignedOn };
    if (index > 0 && placed && placed.length > 0 && source.plan.walls.length > 0) {
      // DEUX DESSINS DE LA MÊME PLANCHE, disposés en ligne (même hauteur) ou en colonne (même
      // abscisse) : cette disposition vaut pour l'axe que les murs laissent ambigu.
      const previous = sheetOf(sources[index - 1]), own = sheetOf(source), placedOffset = alignment[index - 1]?.offset ?? { x: 0, y: 0 };
      const sheetPrior: { x?: number; y?: number } = {};
      if (previous && own) {
        const overlapX = Math.min(previous.bounds.maxX, own.bounds.maxX) - Math.max(previous.bounds.minX, own.bounds.minX);
        const overlapY = Math.min(previous.bounds.maxY, own.bounds.maxY) - Math.max(previous.bounds.minY, own.bounds.minY);
        if (overlapY > 0 && overlapX <= 0) sheetPrior.y = own.origin.y - previous.origin.y + placedOffset.y;
        if (overlapX > 0 && overlapY <= 0) sheetPrior.x = own.origin.x - previous.origin.x + placedOffset.x;
      }
      // LES TRAITS DE COUPE COMMUNS (voir registerLevel) : chaque trait que ce plan partage avec un
      // niveau déjà posé fixe l'axe qui lui est perpendiculaire.
      const markerPrior: { x?: number; y?: number } = {};
      for (const line of sectionLinesOf(source)) {
        const known = placedSectionLines.get(`${line.letter}:${line.axis}`);
        if (known !== undefined && markerPrior[line.axis] === undefined) markerPrior[line.axis] = known - line.at;
      }
      let registration = registerLevel(placed, source.plan.walls, sheetPrior);
      if (markerPrior.x !== undefined || markerPrior.y !== undefined) {
        // L'axe que le trait de coupe ne fixe pas : les murs s'ils le prouvent ; sinon un escalier
        // commun aux deux niveaux, qui confirme le décalage que les murs proposaient sans pouvoir
        // le prouver seuls — ou, à défaut de proposition, deux escaliers qui s'accordent.
        const metreOfPlan = source.plan.unit === "mm" ? 0.001 : source.plan.unit === "cm" ? 0.01 : 1;
        const stairPrior = (fixed: "x" | "y", fixedOffset: number, proposed: number | undefined): number | undefined => {
          const free = fixed === "x" ? "y" : "x";
          const votes: number[] = [];
          for (const reference of placedStairs) for (const own of source.plan.stairs) {
            if (Math.abs(reference.position[fixed] - (own.position[fixed] + fixedOffset)) * metreOfPlan > STAIR_ANCHOR_M) continue;
            votes.push(reference.position[free] - own.position[free]);
          }
          if (proposed !== undefined && votes.some((vote) => Math.abs(vote - proposed) * metreOfPlan <= STAIR_ANCHOR_M)) return proposed;
          for (const vote of votes) { const group = votes.filter((other) => Math.abs(other - vote) * metreOfPlan <= STAIR_ANCHOR_M); if (group.length >= 2) return group.reduce((sum, value) => sum + value, 0) / group.length; }
          return undefined;
        };
        const prior = { ...sheetPrior };
        if (markerPrior.x !== undefined && markerPrior.y === undefined) prior.y = stairPrior("x", markerPrior.x, registration.y?.offset) ?? prior.y;
        if (markerPrior.y !== undefined && markerPrior.x === undefined) prior.x = stairPrior("y", markerPrior.y, registration.x?.offset) ?? prior.x;
        registration = registerLevel(placed, source.plan.walls, prior, markerPrior);
      }
      offset = registration.offset;
      alignedOn = registration.method;
      // UNE PLANCHE, UNE MISE EN PAGE : quand les emprises des deux niveaux se superposent DÉJÀ
      // en identité (les planches d'une même liasse partagent leur mise en page) et que les ancres
      // sont clairsemées, une translation « axes » d'un mètre est un appariement fortuit, pas un
      // décalage réel — mesuré sur un dossier scanné réel : couverture 26 %, décalage proposé
      // (0,84 ; −0,65) alors que les épaisseurs des deux planches coïncident à 20 cm près. On
      // garde alors l'identité, en le disant.
      const boundsOverlap = (moving: Wall[], staying: Wall[]): number => {
        const box = (list: Wall[]) => {
          const xs = list.flatMap((wall) => [wall.start.x, wall.end.x]), ys = list.flatMap((wall) => [wall.start.y, wall.end.y]);
          return { minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys) };
        };
        const a = box(moving), b = box(staying);
        const interX = Math.max(0, Math.min(a.maxX, b.maxX) - Math.max(a.minX, b.minX));
        const interY = Math.max(0, Math.min(a.maxY, b.maxY) - Math.max(a.minY, b.minY));
        const union = (a.maxX - a.minX + b.maxX - b.minX - interX) * (a.maxY - a.minY + b.maxY - b.minY - interY);
        return union > 0 ? (interX * interY) / union : 0;
      };
      const weakest = Math.min(registration.x?.coverage ?? 1, registration.y?.coverage ?? 1);
      if (alignedOn === "axes" && weakest < 0.5 && boundsOverlap(source.plan.walls, placed) >= 0.8) {
        offset = { x: 0, y: 0 };
        alignedOn = "none";
        entry = { levelId, offset, alignedOn, reason: `emprises déjà superposées en identité et ancres clairsemées (couverture ${Math.round(weakest * 100)} %) : le niveau reste à sa position de planche.` };
      } else {
        const control = stairRegistrationResidual(placedStairs, source.plan.stairs, offset);
        entry = {
          levelId, offset, alignedOn,
          ...(registration.reason ? { reason: registration.reason } : {}),
          anchors: { x: axisReport(registration.x), y: axisReport(registration.y) },
          ...(control !== null ? { stairControl: control } : {}),
        };
      }
    }
    alignment.push(entry);

    // Élévations RELATIVES au niveau, jamais absolues : la scène 3D place déjà chaque niveau à son
    // `elevationZ` (voir LevelGroup), exactement comme elle le fait pour les pièces et le mobilier.
    // Réécrire ici `baseElevationZ` avec l'élévation du niveau ajoutait donc cette hauteur DEUX fois
    // et faisait flotter le 1er étage au-dessus de son propre plancher — corrigé.
    const prefix = (id: string) => `${levelId}:${id}`;
    for (const room of source.plan.rooms) {
      rooms.push({ ...room, id: prefix(room.id), levelId, position: shift(room.position, offset), ...(room.polygon ? { polygon: room.polygon.map((point) => shift(point, offset)) } : {}) } as Room);
    }
    // La hauteur venue d'une COUPE descend jusqu'aux murs : sans cela, le niveau porterait la cote
    // lue mais la scène 3D continuerait d'afficher des murs à la hauteur estimée du plan — la coupe
    // n'aurait donc « influencé » que des métadonnées. Un mur dont le plan portait RÉELLEMENT sa
    // propre hauteur (heightStatus "known") garde la sienne : c'est aussi une mesure.
    const wallHeightOf = (wall: Wall) => (fromSection && wall.heightStatus !== "known" ? { height, heightStatus: "derived-from-level" as const } : {});
    for (const wall of source.plan.walls) {
      walls.push({ ...wall, id: prefix(wall.id), levelId, ...wallHeightOf(wall), start: shift(wall.start, offset), end: shift(wall.end, offset), ...(wall.connectedWallIds ? { connectedWallIds: wall.connectedWallIds.map(prefix) } : {}) });
    }
    // Les ouvertures suivent leur mur hôte : leur identifiant doit être réécrit exactement comme lui.
    const carry = <T extends { id: string; hostWallId?: string; position: Coordinate; roomId?: string; elevationZ?: number }>(item: T): T => ({
      ...item,
      id: prefix(item.id),
      levelId,
      position: shift(item.position, offset),
      ...(item.hostWallId ? { hostWallId: prefix(item.hostWallId) } : {}),
      ...(item.roomId ? { roomId: prefix(item.roomId) } : {}),
    });
    // Position verticale des ouvertures (allège, hauteur de baie) : elle ne se lit PAS sur un plan
    // d'étage — un plan est une coupe horizontale. Quand une coupe ou une façade la donne, elle
    // complète les ouvertures qui n'en avaient aucune ; elle n'écrase jamais une valeur déjà lue.
    const verticalOpening = constraints?.openings[levelKey];
    // Uniquement les FENÊTRES : une coupe cote des baies, pas des portes. Appliquer une hauteur de
    // baie de 1,35 m à une porte produirait une porte de 1,35 m — exactement le genre de donnée
    // fausse qu'une valeur par défaut n'aurait pas produite.
    // Une ouverture QUALIFIÉE par le repérage menuiserie porte déjà sa hauteur et son allège, lues
    // fiche par fiche (ticket « MENUISERIES + FAÇADES + COUPES + HSP »). Une valeur lue sur une
    // coupe vaut pour le niveau entier : l'appliquer par-dessus remplacerait une donnée précise par
    // une moyenne, et effacerait la seule chose que le repérage apportait.
    const withVertical = <T extends Opening>(opening: T): T => (opening.type !== "window" || opening.joinery !== undefined || (opening.heightStatus === "known" && opening.elevationZ !== undefined) ? opening : {
      ...opening,
      ...(verticalOpening?.sillHeight && (opening.elevationZ === undefined || opening.elevationZ === 0) ? { elevationZ: verticalOpening.sillHeight.value } : {}),
      ...(verticalOpening?.height && opening.height === undefined ? { height: verticalOpening.height.value } : {}),
    });
    for (const door of source.plan.doors) doors.push(withVertical(carry(door)));
    for (const window of source.plan.windows) windows.push(withVertical(carry(window)));
    for (const opening of source.plan.openings) openings.push(withVertical(carry(opening)));
    // Une travée de façade suit son niveau comme un mur : même préfixe d'identifiant, même recalage.
    for (const span of source.plan.facadeSpans ?? []) {
      facadeSpans.push({ ...span, id: prefix(span.id), levelId, start: shift(span.start, offset), end: shift(span.end, offset) });
    }
    // L'escalier suit son niveau comme un mur — mais TOUTE sa géométrie doit suivre, pas seulement
    // son point d'ancrage : l'emprise et chacune des marches sont recalées du même vecteur. Un
    // escalier dont seule la position aurait bougé se serait retrouvé à l'écart de ses propres
    // marches dès que l'étage était décalé de quelques mètres — ce qui est le cas ici.
    for (const stair of source.plan.stairs) {
      stairs.push({
        ...stair,
        id: prefix(stair.id),
        levelId,
        position: shift(stair.position, offset),
        ...(stair.roomId ? { roomId: prefix(stair.roomId) } : {}),
        ...(stair.footprint ? { footprint: stair.footprint.map((point) => shift(point, offset)) } : {}),
        ...(stair.steps ? { steps: stair.steps.map((step) => ({ ...step, polygon: step.polygon.map((point) => shift(point, offset)) })) } : {}),
        ...(stair.landings ? { landings: stair.landings.map((landing) => ({ ...landing, id: prefix(landing.id), polygon: landing.polygon.map((point) => shift(point, offset)) })) } : {}),
        ...(stair.flights ? { flights: stair.flights.map((flight) => ({ ...flight, id: prefix(flight.id) })) } : {}),
        ...(stair.ascent ? { ascent: { from: shift(stair.ascent.from, offset), to: shift(stair.ascent.to, offset) } } : {}),
      });
    }

    placed = source.plan.walls.map((wall) => ({ ...wall, start: shift(wall.start, offset), end: shift(wall.end, offset) }));
    placedStairs = source.plan.stairs.map((stair) => ({ ...stair, position: shift(stair.position, offset) }));
    for (const line of sectionLinesOf(source)) { const key = `${line.letter}:${line.axis}`; if (!placedSectionLines.has(key)) placedSectionLines.set(key, line.at + offset[line.axis]); }
    elevation += height + slab;
  });

  // LE REZ-DE-CHAUSSÉE EST AU SOL. L'empilement part du niveau le plus bas ; quand c'est un
  // sous-sol, c'est lui qui descend sous le terrain, jamais la maison qui monte d'un étage
  // (mesuré : un sous-sol posé à l'altitude 0 et tout le rez-de-chaussée à +2,75 m).
  const groundIndex = sources.findIndex((source) => source.level === 0);
  const groundElevation = groundIndex > 0 ? levels[groundIndex].elevationZ : 0;
  if (groundElevation !== 0) for (const level of levels) level.elevationZ = Math.round((level.elevationZ - groundElevation) * 1000) / 1000;

  // LE MÊME ESCALIER, LU SUR DEUX PLANS, EST UN SEUL OUVRAGE. Il est réuni ici et pas avant :
  // c'est seulement après recalage que ses deux lectures tombent au même endroit, et seulement
  // après empilement qu'on connaît la hauteur qu'il franchit (voir architecture/stairs.ts).
  const resolvedStairs = resolveStairs(stairs, levels);

  const base = sources[0].plan;
  // LE SITE ET LES TOITURES LUS SUR LA PLANCHE suivent leurs niveaux : le site avec le niveau qui le
  // porte (le rez-de-chaussée), chaque toit avec le plan d'étage qui le dessine — le niveau qu'il
  // couvre et son altitude sont posés ensuite (voir cad-roofs.ts, placeCadRoofs).
  const siteIndex = sources.findIndex((source) => source.plan.site);
  const site = siteIndex >= 0 ? shiftSite(sources[siteIndex].plan.site!, alignment[siteIndex]?.offset ?? { x: 0, y: 0 }) : undefined;
  const drawnFurniture = sources.flatMap((source, index) => (source.plan.drawnFurniture ?? []).map((item) => ({ ...item, id: `level-${index}:${item.id}`, levelId: `level-${index}`, position: shift(item.position as Coordinate, alignment[index]?.offset ?? { x: 0, y: 0 }) })));
  const cadRoofs = sources.flatMap((source, index) => (source.plan.cadRoofs ?? []).map((roof) => ({ ...shiftRoof(roof, alignment[index]?.offset ?? { x: 0, y: 0 }), id: `level-${index}:${roof.id}`, drawnOnLevelId: `level-${index}` })));
  const assembled: ProjectPlan = {
    ...base,
    ...(site ? { site } : { site: undefined }),
    ...(cadRoofs.length ? { cadRoofs } : { cadRoofs: undefined }),
    // Le mobilier dessiné suit son niveau, comme ses murs.
    ...(drawnFurniture.length ? { drawnFurniture } : {}),
    levels,
    rooms,
    walls,
    doors,
    windows,
    openings,
    stairs: resolvedStairs.stairs,
    facadeSpans,
    sourceDrawings: sources.flatMap((source,index)=>(source.plan.sourceDrawings??[]).map(drawing=>({...drawing,levelId:`level-${index}`,paths:drawing.paths.map(path=>path.map(point=>shift(point,alignment[index]?.offset??{x:0,y:0}))),labels:drawing.labels?.map(label=>({...label,position:shift(label.position,alignment[index]?.offset??{x:0,y:0})}))}))),
    // UN ÉLÉMENT DÉTECTÉ SANS POSITION NE PEUT PAS ÊTRE POSÉ. Une analyse d'image par IA rend
    // parfois un élément « vu » sans coordonnées ; le déplacer avec son niveau faisait échouer la
    // reconstruction ENTIÈRE sur une erreur interne (« Reconstruction impossible », sans raison).
    // Il est écarté ici : rien de construit n'en dépend, et le reste du bâtiment est assemblé.
    detectedElements: sources.flatMap((source, index) => source.plan.detectedElements.filter(hasPosition).map((element) => (() => {
      const offset=alignment[index]?.offset ?? {x:0,y:0};
      let metadata: typeof element.metadata=element.metadata ? {...element.metadata,levelId:`level-${index}`} : undefined;
      if(typeof metadata?.sourceGeometry==='string') {
        try {const geometry=JSON.parse(metadata.sourceGeometry);if(geometry.kind==='arc'&&geometry.center) metadata={...metadata,sourceGeometry:JSON.stringify({...geometry,center:shift(geometry.center,offset)})};}catch { /* Invalid source payload remains explicit and cannot be traced automatically. */ }
      }
      return {...element,metadata,position:shift(element.position,offset),id:`level-${index}:${element.id}`};
    })())),
    // La confiance de l'ensemble ne peut pas dépasser celle du plan le moins sûr : recoller des
    // analyses n'ajoute aucune certitude.
    confidence: Math.min(...sources.map((source) => source.plan.confidence)),
    provenance: { source: "ai", provider: "multi-level-assembly" } as ProjectPlan["provenance"],
  };
  // LA FIDÉLITÉ AU PLAN SOURCE SUIT LE BÂTIMENT : un seul niveau lu sur une image qui ne suit pas
  // son dessin suffit à ce que l'ensemble reste à confirmer.
  const fidelities = sources.flatMap((source) => (source.plan.sourceFidelity ? [{ name: source.name, fidelity: source.plan.sourceFidelity }] : []));
  const judged = fidelities.find((entry) => entry.fidelity.status === "mismatch") ?? fidelities[0];
  // Le verdict dit DE QUEL NIVEAU il parle : « 3 îlots de murs » ne veut rien dire sans lui.
  const fidelity = judged && fidelities.length > 1
    ? {
      ...judged.fidelity,
      reasons: judged.fidelity.reasons.map((reason) => `${judged.name} : ${reason}`),
      ...(judged.fidelity.status === "faithful" && fidelities.every((entry) => entry.fidelity.summary) ? { summary: fidelities.map((entry) => `${entry.name} : ${entry.fidelity.summary}`).join(" · ") } : {}),
    }
    : judged?.fidelity;
  if (fidelity) assembled.sourceFidelity = fidelity; else delete assembled.sourceFidelity;
  // LES TOITS LUS SUR LES PLANS D'ÉTAGE prennent place sur le bâtiment empilé — chacun couvre le
  // niveau sous celui qui le dessine, à l'altitude de ce dernier — puis la planche est jugée aussi
  // sur sa toiture et son site (voir cad-roofs.ts).
  if (assembled.cadRoofs) {
    assembled.cadRoofs = replaceCadRoofs(assembled).cadRoofs;
    const judged = withCoverageFidelity(assembled);
    if (judged.sourceFidelity) assembled.sourceFidelity = judged.sourceFidelity;
  }

  // VRAISEMBLANCE DU BÂTIMENT ASSEMBLÉ (ticket « RECONSTRUCTION 3D FAUSSE », points 7 et 8).
  // Les constats sont RECALCULÉS sur le bâtiment réuni plutôt que recopiés des lectures : après
  // préfixage, recalage et descente des hauteurs, ce sont ces murs-là qui seront affichés, et c'est
  // donc eux qu'il faut juger. S'y ajoute ce qu'aucune lecture isolée ne pouvait voir : deux plans
  // du même dossier lus à des échelles incompatibles.
  const findings: PlausibilityFinding[] = [
    ...levels.flatMap((level, index) => geometryFindings({
      walls: walls.filter((wall) => wall.levelId === level.id),
      rooms: rooms.filter((room) => room.levelId === level.id),
      doors: doors.filter((door) => door.levelId === level.id),
      windows: windows.filter((window) => window.levelId === level.id),
      openings: openings.filter((opening) => opening.levelId === level.id),
    }, { levelId: level.id, habitable: typeof sources[index].level === "number" })),
    ...assembledPlanFindings({ walls, levels }),
    // ... et ce qu'aucune géométrie ne peut trahir : une planche dont l'échelle imprimée est
    // impossible. Le constat vient de la lecture de la page et survit à l'assemblage avec son
    // élément de résolution utilisateur (voir unresolvedScaleFindings).
    ...unresolvedScaleFindings(assembled.detectedElements),
  ];
  const roofIds = new Set(sources.flatMap((source,index) => source.level === "roof" && source.plan.sourceDrawings?.length ? [`level-${index}`] : []));
  const classified = separateCadRoofRole(assembled, roofIds);
  return { plan: withReliability(classified, findings), levels: classified.levels, alignment, verticalSources };
}

/** Nom d'affichage d'un niveau, à partir de sa valeur de document. */
export function levelDisplayName(level: Exclude<ProjectDocumentLevel, null>): string {
  if (level === "roof") return "Toiture";
  if (level === "roof_terrace") return "Terrasse toiture";
  if (level === 0) return "RDC";
  if (level < 0) return `Sous-sol ${Math.abs(level)}`;
  return `Étage ${level}`;
}
