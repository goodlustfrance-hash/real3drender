// LA RECONSTRUCTION DU BÂTIMENT — une seule, pour toutes les sources.
//
//   lecture du document (PDF vectoriel, scan, image, DWG, IFC) → ProjectPlan
//     → normalisation → raccordement des murs → groupes → pièces → dalles
//     → toiture (murs montés sous la sablière cotée) → ouvertures complétées et vérifiées
//     → couvertures → validation
//   → ProjectPlan + BuildingReconstruction → scène 3D
//
// Chaque étape rend un rapport inspectable (StageReport). Aucune règle ne dépend d'un fichier,
// d'un calque ou d'un projet : les seuils viennent des épaisseurs de murs, des hauteurs de niveaux
// et de bornes architecturales générales.
//
// Fonction PURE et IDEMPOTENTE : reconstruire un plan déjà reconstruit rend le même plan. C'est ce
// qui garantit qu'enregistrer puis recharger conserve exactement la reconstruction.
import { plainCadText } from "../cad/cad-text.ts";
import { labelledZones } from "./labelled-zones.ts";
import type { Door, Opening, ProjectPlan, Room, Wall, Window } from "../../types";
import { toMeters } from "../3d/coordinates.ts";
import { BUILDING_RECONSTRUCTION_VERSION, emptyStatusCount, type BuildingReconstruction, type StageReport, type StatusCount, type UnresolvedElement } from "./building-model.ts";
import { completeOpenings } from "./opening-completion.ts";
import { buildCovers, buildSlabs, documentedRoofLevel, exteriorWallIds, isOpenTerrace, levelFootprints } from "./surfaces.ts";
import { SOURCE_FIDELITY_CHECK, validateBuilding } from "./validation.ts";
import { FIDELITY_MISMATCH_MESSAGE } from "../plan-import/source-fidelity.ts";
import { wallGroups } from "./wall-groups.ts";
import { reconnectWalls } from "./wall-topology.ts";
import { cadRoomCandidates } from "../cad/cad-perimeter.ts";
import { nameDrawnRooms, roomCellsFromWalls, type SpaceLabel } from "./room-cells.ts";
import { refreshDocumentedSpaces } from "../plan-import/partition-recovery.ts";
import { geometryFindings, withReliability } from "../projects/plan-plausibility.ts";

/** Écart maximal entre le haut des murs et la sablière cotée pour que les murs montent la
 *  rejoindre : au-delà, la cote décrit un autre corps de bâtiment. */
const EAVES_REACH_M = 1;

/** Distance d'un point au contour, nulle à l'intérieur. */
function distanceToPolygon(point: { x: number; y: number }, polygon: Array<{ x: number; y: number }>): number {
  if (pointInPolygon(point, polygon)) return 0;
  let best = Infinity;
  for (let index = 0; index < polygon.length; index += 1) {
    const a = polygon[index], b = polygon[(index + 1) % polygon.length];
    const dx = b.x - a.x, dy = b.y - a.y, lengthSq = dx * dx + dy * dy || 1;
    const t = Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / lengthSq));
    best = Math.min(best, Math.hypot(point.x - (a.x + dx * t), point.y - (a.y + dy * t)));
  }
  return best;
}

function pointInPolygon(point: { x: number; y: number }, polygon: Array<{ x: number; y: number }>): boolean {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i, i += 1) {
    const p = polygon[i], q = polygon[j];
    if ((p.y > point.y) !== (q.y > point.y) && point.x < ((q.x - p.x) * (point.y - p.y)) / (q.y - p.y) + p.x) inside = !inside;
  }
  return inside;
}

const finitePoint = (point: { x: number; y: number } | undefined) => Boolean(point) && Number.isFinite(point!.x) && Number.isFinite(point!.y);

/** Ajoute une note sans jamais répéter ni écraser celles déjà présentes. */
function mergeNotes(existing: string | undefined, note: string): string {
  const notes = (existing ?? "").split(" ; ").filter(Boolean);
  return notes.includes(note) ? notes.join(" ; ") : [...notes, note].join(" ; ");
}

/** Le plan porte-t-il une reconstruction à jour ? */
export function hasCurrentReconstruction(plan: ProjectPlan): boolean {
  return plan.building?.version === BUILDING_RECONSTRUCTION_VERSION;
}

/** Un texte CAD débarrassé de son formatage MTEXT (voir cad-text.ts). */
const plainDrawnLabel = plainCadText;

/** « WC HOMMES » → « WC Hommes » : un sigle court reste en capitales, un mot prend sa majuscule. */
const titleCase = (name: string): string => name.split(" ").map((word) => (word.length <= 3 && word === word.toUpperCase() ? word : word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())).join(" ");

/** Libellés qui désignent un accès ou un objet, jamais un espace. */
const NOT_A_SPACE = /^(entr[ée]es?|sorties?|acc[eè]s|issues?|desk|comptoir|ascenseur)\b/i;

/** UNE COTE N'EST PAS UN NOM DE PIÈCE. Un plan d'exécution pose DANS ses pièces les repères de ses
 *  menuiseries et de ses hauteurs : « Alg 00 » (allège), « H 3,20 », « L 5,00 », « HSP 4,20 »
 *  (hauteur sous plafond), « Niv +3.45 ». Pris pour des noms, ils baptisaient une chambre
 *  « Chambre 3 / Alg 00 » et une cuisine « Cuisine / HSP 4,20 » (mesuré sur un export ArchiCAD).
 *  Deux signes, tous deux propres à une mesure : un nombre décimal, ou une abréviation de cote
 *  suivie d'un nombre. « Chambre 2 » ou « WC 1 » ne portent ni l'un ni l'autre. */
const DIMENSION_MARK = /\d\s*[.,]\s*\d|\d\s*[x×]\s*\d|^(alg|all|all[èe]ge|hsp|hsfp|ht|haut|hauteur|larg|largeur|[ée]p|niv|ngf|h|l)\.?\s*[:=]?\s*[-+±]?\d/i;
/** Le vocabulaire des NOTES d'un dessin, qui désignent un ouvrage ou une consigne, jamais un espace. */
const DRAWING_NOTE = /^(pente|coupe|vide|tr[ée]mie|d[ée]bordement|garde[- ]?corps|poteaux?|meubles?|chemin[ée]e?s?|voir|vers|d[ée]tail|axe|joint)\b|(?:^|\s)[àa]\s+(pr[ée]voir|d[ée]finir|d[ée]terminer|confirmer)(?:\s|$)/i;

/** LE TITRE D'UN DESSIN N'EST PAS UNE PIÈCE. « REZ DE CHAUSSEE », « PLAN ETAGE », « PLAN SOUS SOL »
 *  sont écrits en grand sous chaque plan : pris pour un nom d'espace, ils écrasaient tous les vrais
 *  noms sous la règle de taille (le titre mesure 70 cm, « Salon » 20). */
const DRAWING_TITLE = /^(plan\b.*|rez[- ]de[- ]chauss[ée]e|rdc|r\s?\+\s?\d|[ée]tage(\s+\d+)?|\d+\s?(er|e|[èe]me)\s+[ée]tage|sous[- ]sol(\s+\d+)?|niveau\s*[-+]?\d+)$/i;

/** Un libellé court, fait de mots : au plus trois, sans ponctuation de note ni chiffre en tête, qui
 *  n'est ni une cote ni une note de dessin. Un mot tout en minuscules désigne un appareil ou un
 *  meuble (« baignoire », « lave-linge »), pas une pièce : un nom de pièce porte sa majuscule —
 *  sauf sur un plan qui écrit TOUS ses noms en minuscules (`lowercaseNames`, voir plus bas). */
export const isDrawnRoomName = (text: string, lowercaseNames = false): boolean => text.length >= 2 && text.length <= 30
  && /\p{L}{2,}/u.test(text) && !/[!:+=@/\\]|\d\s*m\s*[2²]/i.test(text) && !/^\d/.test(text)
  && text.split(/\s+/).length <= 3
  && !DIMENSION_MARK.test(text) && !DRAWING_NOTE.test(text) && !DRAWING_TITLE.test(text) && (lowercaseNames || text !== text.toLowerCase());

export function reconstructBuilding(input: ProjectPlan, options: { excludedSurfaceIds?: ReadonlySet<string> } = {}): ProjectPlan {
  const stages: StageReport[] = [];
  const unresolved: UnresolvedElement[] = input.detectedElements.filter(element => (element.metadata?.cadStatus === "needs_confirmation" || element.metadata?.geometryStatus === "needs_confirmation")).map(element => ({ id: element.id, kind: element.metadata?.reviewKind === "roof" ? "roof" : "wall", position: element.position, levelId: typeof element.metadata?.levelId === "string" ? element.metadata.levelId : input.levels.find(level => element.id.startsWith(`${level.id}:`))?.id ?? (input.levels.length === 1 ? input.levels[0].id : undefined), status: "needs_confirmation", reason: `${element.metadata?.reason} ; source ${element.metadata?.sourceId}` }));
  const metre = toMeters(1, input.unit);

  // 1. NORMALISATION : aucune géométrie non finie ou nulle ne passe.
  const usableWalls = input.walls.filter((wall) => finitePoint(wall.start) && finitePoint(wall.end) && Math.hypot(wall.end.x - wall.start.x, wall.end.y - wall.start.y) > 0 && Number.isFinite(wall.height) && wall.height > 0);
  const walls0 = usableWalls.map((wall) => (Number.isFinite(wall.baseElevationZ) ? wall : { ...wall, baseElevationZ: 0 }));
  const levelIds = new Set(input.levels.map((level) => level.id));
  const orphanWalls = walls0.filter((wall) => wall.levelId && !levelIds.has(wall.levelId)).length;
  stages.push({ stage: "normalization", label: "Normalisation", summary: `${walls0.length} mur(s) exploitable(s) sur ${input.walls.length}, unité ${input.unit}, ${input.levels.length} niveau(x).`, data: { walls: walls0.length, dropped: input.walls.length - walls0.length, orphanWalls, unit: input.unit } });

  // 2. TOPOLOGIE.
  const allOpenings: Opening[] = [...input.doors, ...input.windows, ...input.openings];
  const topology = reconnectWalls(walls0, allOpenings, input.unit);
  const before = new Map(walls0.map((wall) => [wall.id, wall] as const));
  const walls: Wall[] = topology.walls.map((wall) => {
    const original = before.get(wall.id);
    const moved = original && (original.start.x !== wall.start.x || original.start.y !== wall.start.y || original.end.x !== wall.end.x || original.end.y !== wall.end.y);
    const measured = wall.thicknessStatus === "known" && wall.provenance?.source !== "computed";
    return { ...wall, reconstructionStatus: wall.reconstructionStatus ?? (measured ? "documented" : "inferred"), ...(moved ? { reconstructionNote: mergeNotes(wall.reconstructionNote, "extrémité raccordée au mur voisin") } : {}) };
  });
  unresolved.push(...walls.filter(w => w.reconstructionStatus === 'needs_confirmation' || w.reconstructionStatus === 'unresolved').map(w => ({ id: w.id, kind: 'wall' as const, levelId: w.levelId, status: w.reconstructionStatus as 'needs_confirmation' | 'unresolved', position: { x: (w.start.x + w.end.x) / 2, y: (w.start.y + w.end.y) / 2 }, reason: w.reconstructionNote ?? 'Dimensions du mur à confirmer' })));
  const openingById = new Map(topology.openings.map((opening) => [opening.id, opening] as const));
  let plan: ProjectPlan = {
    ...input,
    walls,
    doors: input.doors.flatMap((opening) => openingById.has(opening.id) ? [openingById.get(opening.id) as Door] : []),
    windows: input.windows.flatMap((opening) => openingById.has(opening.id) ? [openingById.get(opening.id) as Window] : []),
    openings: input.openings.flatMap((opening) => openingById.has(opening.id) ? [openingById.get(opening.id) as Opening] : []),
  };
  stages.push({ stage: "topology", label: "Raccordement des murs", summary: `${topology.report.connected} extrémité(s) raccordée(s) sur ${topology.report.endpoints}, ${topology.report.snapped} raccord(s), ${topology.report.duplicatesRemoved} doublon(s) retiré(s).`, data: { ...topology.report } });

  // 3. GROUPES.
  const { groups, unresolved: groupIssues } = wallGroups(plan);
  unresolved.push(...groupIssues);
  stages.push({ stage: "groups", label: "Groupes de murs", summary: `${groups.filter((group) => group.main).length} bâtiment(s) principal(aux), ${groups.filter((group) => !group.main).length} groupe(s) secondaire(s).`, data: { groups: groups.length, separated: groupIssues.length, farthest: Math.max(0, ...groups.map((group) => group.distanceToMain)) } });

  // 4. EMPRISES ET PIÈCES.
  const footprints = levelFootprints(plan);
  const cadLevels = new Set(plan.levels.filter(level => plan.walls.some(w => (!w.levelId || w.levelId === level.id) && w.provenance?.provider === "cad-walls")).map(level => level.id));
  // CE QUI EST GARDÉ, ET CE QUI EST REDÉDUIT. Une pièce posée par l'utilisateur ou nommée par le
  // dessin est une donnée : elle traverse la reconstruction intacte. Une pièce simplement CALCULÉE
  // par un moteur antérieur n'en est pas une — la garder, c'est figer pour toujours le découpage
  // qu'un ancien détecteur avait produit, et c'est exactement ce qui laissait un dossier réel avec
  // trois « pièces » dont une bande d'épaisseur de mur. Le marqueur est le fournisseur, pas un
  // numéro de version : une pièce déjà déduite par le moteur courant n'est pas recalculée.
  //
  // L'EMPREINTE D'UN ANCIEN DÉTECTEUR EST PRÉCISE, et elle seule est redéduite : une provenance
  // `computed` d'un autre fournisseur que le moteur courant, ou — les pièces que l'ancienne
  // reconstruction tirait de l'inondation ne portaient aucune provenance — le statut `inferred`
  // accompagné de la note exacte que cette reconstruction leur posait. Une pièce SANS provenance
  // venue d'une analyse (« Salon », « Chambre ») n'a pas cette empreinte : elle est gardée. La règle
  // précédente, plus large, la supprimait — une perte de données que les tests de persistance ont
  // attrapée.
  const LEGACY_DERIVED_NOTE = "pièce déduite des murs qui la ferment";
  // `roomsFromWalls` posait `{ source: "computed" }` sans fournisseur ; les pièces calculées d'un
  // fournisseur NOMMÉ (supports CAO, moteur courant) suivent leurs propres règles et restent.
  const staleDerived = (room: Room) => (room.provenance?.source === "computed" && !room.provenance.provider)
    || (!room.provenance && room.reconstructionStatus === "inferred" && room.reconstructionNote === LEGACY_DERIVED_NOTE);
  const authoritative = (room: Room) => !staleDerived(room);
  const rooms: Room[] = plan.rooms
    .filter(room => !(room.provenance?.source === "computed" && (room.levelId ? cadLevels.has(room.levelId) : cadLevels.size === 1)))
    .filter(room => authoritative(room) || (room.levelId ? cadLevels.has(room.levelId) : false))
    .map((room) => ({ ...room, reconstructionStatus: room.reconstructionStatus ?? (room.provenance?.source === "computed" ? "inferred" : "documented") }));
  // LES NOMS ÉCRITS SUR LA PLANCHE. Ils ne fabriquent aucune géométrie : ils nomment les contours
  // que les murs referment, et rien d'autre. Une fiche sans niveau vaut pour tous les niveaux — sa
  // position tranchera, puisqu'elle ne peut tomber que dans une pièce d'un seul d'entre eux.
  // UN NOM POSÉ SUR UN OUVRAGE NOMME L'OUVRAGE, PAS LA PIÈCE. « Escalier » écrit contre l'emprise de
  // l'escalier ne rebaptise pas le séjour qui l'entoure en « Salon / Escalier », et n'a pas non plus
  // à réclamer un espace clos à lui. L'emprise est celle que le plan porte déjà ; le jeu accepté est
  // celui d'une annotation posée au bord de ce qu'elle désigne, pas une liste de mots. Un escalier
  // traverse les niveaux : sa trémie occupe le même XY à l'étage, donc aucun filtre par niveau.
  // Deux conditions, toutes deux vérifiables : le texte REPREND le nom que le plan donne déjà à
  // l'ouvrage, et il est posé CONTRE lui. Ni l'une ni l'autre seule ne suffirait — une chambre
  // voisine de la trémie n'est pas un escalier, et un « Escalier » écrit à dix mètres nomme
  // autre chose.
  const ANNOTATION_REACH_M = 2;
  const sameWord = (a: string, b: string) => {
    const normalise = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
    return normalise(a).split(/\s+/)[0] === normalise(b).split(/\s+/)[0];
  };
  const namesAnOuvrage = (label: string, point: { x: number; y: number }) => plan.stairs.some((stair) =>
    stair.name && sameWord(label, stair.name)
    && stair.footprint && stair.footprint.length >= 3 && distanceToPolygon(point, stair.footprint) <= ANNOTATION_REACH_M);
  const spaceLabels = (plan.documentedSpaces ?? []).filter((space) => !namesAnOuvrage(space.label, space.point));
  // LES NOMS ÉCRITS SUR UN DESSIN CAD. Un plan DWG porte ses noms de pièces en toutes lettres
  // (« CUISINE », « WC HOMMES », « SAS ») — conservés avec le dessin source, mais jamais proposés
  // aux pièces : chaque espace clos sortait « Pièce N » alors que son nom était écrit dedans. Ne
  // sont retenus que des libellés courts ; une note de chantier, une surface (« 54m2 ») ou un
  // repère technique (« TV - UTP + HDMI ») n'est pas un nom de pièce.
  const drawnLabelsOfLevel = (levelId: string): Array<SpaceLabel & { height: number }> => (plan.sourceDrawings ?? [])
    .filter((drawing) => drawing.levelId === levelId)
    .flatMap((drawing) => drawing.labels ?? [])
    // Un dessin source enregistré par une version antérieure, ou venu d'une autre lecture, peut
    // porter une étiquette incomplète : elle est ignorée, jamais une cause d'échec de reconstruction.
    .filter((label) => typeof label?.text === "string" && Number.isFinite(label.position?.x) && Number.isFinite(label.position?.y))
    .map((label) => ({ text: plainDrawnLabel(label.text).replace(/[\s-]+$/, ""), point: label.position, height: label.height }))
    // Un dessin qui n'écrit AUCUN nom avec une majuscule nomme ses pièces en minuscules : elles
    // gardent leur nom. Dès qu'il en écrit un, ses mots en minuscules sont ses appareils.
    .filter((label, _index, all) => isDrawnRoomName(label.text, !all.some((other) => isDrawnRoomName(other.text))));
  const labelsOfLevel = (levelId: string): SpaceLabel[] => [
    ...spaceLabels.filter((space) => !space.levelId || space.levelId === levelId).map((space) => ({ text: space.label, point: space.point })),
    ...drawnLabelsOfLevel(levelId),
  ];
  // CE QUE LE DESSIN DIT DES PIÈCES SANS NOM ÉCRIT : les appareils sanitaires relevés sur la planche
  // et les portes du niveau (voir drawnName, room-cells.ts).
  const evidenceOfLevel = (levelId: string) => ({
    fixtures: (plan.sanitaryFixtures ?? []).filter((fixture) => fixture.levelId === levelId).map((fixture) => fixture.point),
    doors: [...plan.doors, ...plan.openings.filter((opening) => opening.type === "door")].filter((door) => !door.levelId || door.levelId === levelId).map((door) => door.position),
  });
  let roomsAdded = 0;
  for (const level of plan.levels) {
    if (level.role === "roof" || isOpenTerrace(level) || rooms.some((room) => !room.levelId || room.levelId === level.id)) continue;
    const levelWalls = plan.walls.filter((wall) => !wall.levelId || wall.levelId === level.id);
    if (levelWalls.length < 3) continue;
    const cad = cadLevels.has(level.id) ? cadRoomCandidates(levelWalls, level.id, { unit: plan.unit, openings: allOpenings }) : undefined;
    if (cad) unresolved.push(...cad.unresolved);
    const found = cad
      ? cad.rooms.map((room) => ({ ...room, levelId: level.id, reconstructionStatus: room.reconstructionStatus ?? "inferred" as const, reconstructionNote: room.reconstructionNote ?? "pièce déduite des murs qui la ferment" }))
      : roomCellsFromWalls(levelWalls, level.id, plan.unit, labelsOfLevel(level.id), (plan.facadeSpans ?? []).filter((span) => !span.levelId || span.levelId === level.id), evidenceOfLevel(level.id));
    // Une pièce d'un dessin CAD prend le nom ÉCRIT dans son contour, quand il y en a un (deux au
    // plus : au-delà, ce sont des repères, pas un nom).
    const drawn = cad ? drawnLabelsOfLevel(level.id) : [];
    const titled = drawn.length === 0 ? found : found.map((room) => {
      if (!room.polygon || room.polygon.length < 3 || !/^Pièce \d+$/.test(room.name)) return room;
      const names = [...new Set(drawn.filter((label) => pointInPolygon(label.point, room.polygon!)).map((label) => label.text.replace(/\s+/g, " ").trim()))];
      if (names.length === 0 || names.length > 2) return room;
      return { ...room, name: names.map(titleCase).join(" / "), reconstructionStatus: "documented" as const, reconstructionNote: "nom écrit sur le plan" };
    });
    rooms.push(...titled);
    roomsAdded += titled.length;
    // LES ESPACES OUVERTS QUE LE PLAN NOMME (voir labelled-zones.ts) : les noms qui ne sont tombés
    // dans aucune pièce fermée délimitent chacun leur espace dans l'emprise du niveau. Un libellé
    // d'accès ou de mobilier (« Entrée restaurant », « Desk réception ») désigne une porte ou un
    // objet, pas un espace.
    const footprint = cad ? footprints?.byLevel.get(level.id) : undefined;
    if (footprint && footprints) {
      const candidates = drawn.filter((label) => !NOT_A_SPACE.test(label.text) && !titled.some((room) => room.polygon && room.polygon.length >= 3 && pointInPolygon(label.point, room.polygon)));
      // LA TAILLE DU TEXTE DIT L'IMPORTANCE DE L'ESPACE. Un plan écrit « Restaurant » et « Cuisine »
      // en grand, « Techniques » ou « Mini bar » en petit : quand cette hiérarchie existe, seuls les
      // grands noms délimitent un espace ouvert — sinon une étiquette de local technique s'attribuait
      // 190 m² de salle. Sans hiérarchie, tous les noms comptent.
      //
      // CETTE HIÉRARCHIE EST CELLE DES NOMS ÉCRITS DANS LE BÂTIMENT. « PISCINE » ou « PLAGE » écrits
      // en grand dans le jardin ne disent rien de l'importance du salon : comptés, ils réduisaient
      // tous les noms intérieurs au rang d'étiquettes mineures, et le séjour restait sans nom.
      const metreOfPlan = toMeters(1, plan.unit);
      const indoors = candidates.filter((label) => {
        const col = Math.floor((label.point.x * metreOfPlan - footprints.grid.minX) / footprints.grid.cell), row = Math.floor((label.point.y * metreOfPlan - footprints.grid.minY) / footprints.grid.cell);
        return col >= 0 && row >= 0 && col < footprints.grid.cols && row < footprints.grid.rows && footprint.mask[row * footprints.grid.cols + col] === 1;
      });
      const heights = indoors.map((label) => label.height).filter((height) => height > 0);
      const tallest = Math.max(0, ...heights), smallest = Math.min(Infinity, ...heights);
      // Un nom écrit HORS de l'emprise (encadré, trait de rappel) reste proposé, au même seuil.
      const open = tallest >= smallest * 1.5 ? candidates.filter((label) => label.height >= tallest * 0.75) : candidates;
      const zones = labelledZones({ grid: footprints.grid, footprint: footprint.mask, walls: levelWalls, rooms: titled, labels: open.map((label) => ({ text: titleCase(label.text.replace(/\s+/g, " ").trim()), point: label.point })), levelId: level.id, metre: toMeters(1, plan.unit), paths: (plan.sourceDrawings ?? []).filter((drawing) => drawing.levelId === level.id).flatMap((drawing) => drawing.paths) });
      rooms.push(...zones);
      roomsAdded += zones.length;
    }
  }
  // Les pièces GARDÉES d'une reconstruction antérieure reçoivent, elles aussi, les noms que le dessin
  // prouve — sans recalcul de leur géométrie (nameDrawnRooms, room-cells.ts).
  plan = { ...plan, rooms: plan.levels.reduce((named, level) => nameDrawnRooms(named, level.id, evidenceOfLevel(level.id)), rooms) };
  // CE QUE CHAQUE NOM ÉCRIT EST DEVENU. Une pièce que la géométrie ne referme pas n'est pas tue :
  // sa fiche dit qu'aucun espace ne la porte, et l'atelier peut la proposer à la correction.
  if (spaceLabels.length > 0) {
    // CHAQUE NOM EST CONFRONTÉ AUX PIÈCES DE SON NIVEAU. Un étage se superpose au rez-de-chaussée :
    // confronté à toutes les pièces, « Suite parentale » tombait dans le coin feu du dessous et
    // deux pièces parfaitement représentées étaient annoncées confondues.
    const roomsOfLevel = (levelId: string | undefined) => (levelId ? rooms.filter((room) => room.levelId === levelId) : rooms);
    const byLevel = new Map<string | undefined, typeof spaceLabels>();
    for (const space of spaceLabels) byLevel.set(space.levelId, [...(byLevel.get(space.levelId) ?? []), space]);
    plan = { ...plan, documentedSpaces: [...byLevel].flatMap(([levelId, spaces]) =>
      refreshDocumentedSpaces(spaces, roomsOfLevel(levelId)).map((space) => ({ ...space, levelId }))) };
  }
  stages.push({ stage: "rooms", label: "Pièces", summary: `${rooms.length} pièce(s)${roomsAdded > 0 ? `, dont ${roomsAdded} déduite(s) des murs` : ""}.`, data: { rooms: rooms.length, added: roomsAdded } });

  // 4 bis. TERRASSES : sur un niveau à ciel ouvert, les murs du pourtour sont des garde-corps. Sans
  //        hauteur lue, ils ne montent jamais à la hauteur d'un étage.
  const PARAPET_HEIGHT_M = 1.1;
  const perimeter = exteriorWallIds(plan, footprints);
  let parapets = 0;
  plan = {
    ...plan,
    walls: plan.walls.map((wall) => {
      const level = plan.levels.find((candidate) => candidate.id === wall.levelId);
      if (!level || !isOpenTerrace(level) || wall.heightStatus === "known" || !perimeter.has(wall.id) || wall.height * metre <= PARAPET_HEIGHT_M) return wall;
      parapets += 1;
      return { ...wall, height: PARAPET_HEIGHT_M / metre, reconstructionStatus: "inferred" as const, reconstructionNote: mergeNotes(wall.reconstructionNote, "garde-corps de terrasse, hauteur estimée") };
    }),
  };
  if (parapets > 0) stages[stages.length - 1].summary += ` ${parapets} mur(s) de terrasse ramené(s) à la hauteur d'un garde-corps.`;

  // 5. DALLES.
  const slabs = buildSlabs(plan, footprints).filter(slab => !options.excludedSurfaceIds?.has(slab.id));
  for (const slab of slabs) if (slab.status === "needs_confirmation") unresolved.push({ id: slab.id, kind: "slab", levelId: slab.levelId, status: "needs_confirmation", polygon: slab.outer, position: { x: slab.outer.reduce((n,p)=>n+p.x,0)/slab.outer.length, y: slab.outer.reduce((n,p)=>n+p.y,0)/slab.outer.length }, reason: slab.reason });
  stages.push({ stage: "slabs", label: "Dalles", summary: `${slabs.length} dalle(s) pour ${new Set(slabs.map((slab) => slab.levelId)).size} niveau(x), ${slabs.reduce((total, slab) => total + slab.area, 0).toFixed(1)} m².`, data: { slabs: slabs.length, area: Math.round(slabs.reduce((total, slab) => total + slab.area, 0) * 10) / 10 } });

  // 6. TOITURE COTÉE : les murs montent jusqu'à la sablière qu'elle porte, sinon le toit flotte.
  let raised = 0;
  const roofLevel = documentedRoofLevel(plan, footprints);
  if (roofLevel && plan.documentedRoof) {
    const eaves = plan.documentedRoof.eavesZ - toMeters(roofLevel.elevationZ, roofLevel.unit);
    plan = {
      ...plan,
      walls: plan.walls.map((wall) => {
        if (wall.levelId && wall.levelId !== roofLevel.id) return wall;
        const top = (wall.baseElevationZ + wall.height) * metre;
        if (top >= eaves - 1e-6 || eaves - top > EAVES_REACH_M) return wall;
        raised += 1;
        return { ...wall, height: (eaves / metre) - wall.baseElevationZ, reconstructionNote: [wall.reconstructionNote, `monté jusqu'à la sablière cotée (${plan.documentedRoof!.eavesZ.toFixed(2)} m)`].filter(Boolean).join(" ; ") };
      }),
    };
  }

  // 7. OUVERTURES.
  const completion = completeOpenings(plan, exteriorWallIds(plan, footprints));
  plan = completion.plan;
  unresolved.push(...completion.report.unresolved);
  stages.push({ stage: "openings", label: "Ouvertures", summary: `${completion.report.cut} ouverture(s) percée(s) sur ${completion.report.retained} retenue(s) (${completion.report.declared} déclarée(s)) ; ${completion.report.heightsInferred} hauteur(s) et ${completion.report.typesInferred} nature(s) déduite(s), ${completion.report.unresolved.length} non intégrée(s).`, data: { ...Object.fromEntries(Object.entries(completion.report).filter(([, value]) => typeof value === "number")), notCut: completion.report.notCut.length, unresolved: completion.report.unresolved.length } });

  // 8. COUVERTURES.
  const { covers, roof } = buildCovers(plan, footprints);
  stages.push({ stage: "roof", label: "Toiture", summary: roof.map((entry) => entry.reason).join(" "), data: { covers: covers.length, documented: roof.some((entry) => entry.kind === "documented"), terraces: roof.filter((entry) => entry.kind === "open-terrace").length, wallsRaised: raised } });

  // 9. VALIDATION.
  const validation = validateBuilding({ plan, topology: topology.report, groups, slabs, covers, roof, openings: completion.report });
  const unfaithful = validation.checks.some((check) => check.id === SOURCE_FIDELITY_CHECK && check.status === "fail");
  stages.push({ stage: "validation", label: "Validation", summary: unfaithful ? FIDELITY_MISMATCH_MESSAGE : validation.ok ? (validation.sourceCorrespondence === "unverified" ? "Géométrie construite ; correspondance au plan non vérifiée." : validation.incomplete ? "Géométrie construite ; éléments restant à confirmer." : "Géométrie construite et contrôlée ; couverture des preuves à vérifier.") : `Reconstruction incomplète : ${validation.checks.filter((check) => check.status === "fail").map((check) => check.label.toLowerCase()).join(", ")}.`, data: { ok: validation.ok, fails: validation.checks.filter((check) => check.status === "fail").length, warnings: validation.checks.filter((check) => check.status === "warn").length } });

  const count = (statuses: Array<string | undefined>): StatusCount => {
    const result = emptyStatusCount();
    for (const status of statuses) if (status && status in result) result[status as keyof StatusCount] += 1;
    return result;
  };
  const building: BuildingReconstruction = {
    version: BUILDING_RECONSTRUCTION_VERSION,
    stages,
    groups,
    slabs,
    covers,
    roof,
    openings: { declared: completion.report.declared, retained: completion.report.retained, cut: completion.report.cut, unresolved: completion.report.unresolved.length },
    statuses: {
      walls: count(plan.walls.map((wall) => wall.reconstructionStatus)),
      openings: count([...plan.doors, ...plan.windows, ...plan.openings].map((opening) => opening.reconstructionStatus)),
      rooms: count(plan.rooms.map((room) => room.reconstructionStatus)),
      slabs: count(slabs.map((slab) => slab.status)),
      roof: count(roof.filter((entry) => entry.kind !== "none").map((entry) => entry.status)),
    },
    unresolved,
    validation,
  };
  const result = { ...plan, building };
  if (!cadLevels.size) return result;
  // Assembly diagnoses the raw supports before their junctions are connected.
  // Refresh these two CAD findings against the geometry actually sent to 3D.
  const codes = new Set(["NO_PERIMETER_WALL", "NO_OPENING"]);
  const retainedFindings = (plan.reliability?.findings ?? []).filter(f => !(codes.has(f.code) && (f.levelId ? cadLevels.has(f.levelId) : cadLevels.size === 1)));
  const currentFindings = plan.levels.filter(level => cadLevels.has(level.id)).flatMap(level => {
    const onLevel = <T extends { levelId?: string }>(items: T[]) => items.filter(item => !item.levelId || item.levelId === level.id);
    return geometryFindings({ walls: onLevel(plan.walls), rooms: onLevel(plan.rooms), doors: onLevel(plan.doors), windows: onLevel(plan.windows), openings: onLevel(plan.openings) }, { levelId: level.id, habitable: !isOpenTerrace(level) }).filter(f => codes.has(f.code));
  });
  return withReliability(result, [...retainedFindings, ...currentFindings]);
}
