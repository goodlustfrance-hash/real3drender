// LES CELLULES HABITABLES D'UN NIVEAU — un seul moteur, pour toutes les sources.
//
// POURQUOI CE MODULE EXISTE
//
// Il y avait DEUX détecteurs de pièces dans le produit, et la reconstruction choisissait le mauvais.
// `roomsFromWalls` parcourt les faces du graphe planaire : exact, mais il exige un graphe FERMÉ. Une
// planche de maçonnerie réelle interrompt ses murs à chaque porte et à chaque baie ; le parcours n'y
// referme presque rien. Sur le dossier mesuré, il rendait 3 faces pour un rez-de-chaussée de 10
// pièces — dont une bande de 0,89 m² large de 10 cm, qui est une épaisseur de mur, pas une pièce.
// Et comme la reconstruction écrivait `exact.length > 0 ? exact : inondation`, ces 3 faces
// suffisaient à écarter l'inondation de grille, qui en trouve 13 correctes.
//
// La règle est donc MESURÉE, jamais préférentielle : les deux lectures sont faites, la surface
// réellement habitable de chacune est comparée, et la meilleure gagne. À égalité, le parcours exact
// l'emporte — sa géométrie est celle du dessin, pas celle d'une grille.
//
// CE QU'UNE CELLULE DOIT MÉRITER POUR ÊTRE UNE PIÈCE
//
// Une surface suffisante, OU un nom écrit dessus. Et dans tous les cas une LARGEUR : une bande plus
// étroite que 60 cm au contour d'inondation est une gaine, un jour entre deux faces de mur ou un
// résidu topologique — jamais un espace où l'on entre. Ce qui reste petit et sans nom n'est pas
// supprimé pour autant : il est conservé `needs_confirmation`, parce qu'un WC non nommé existe.
//
// Module PUR : aucune lecture de fichier, aucun appel réseau. Testable sans PDF.
import type { Coordinate, Room, Wall } from "../../types";
import { ENCLOSED_ROOM_MIN_M2, enclosedRoomsFromWalls, VECTOR_CLOSURE } from "../plan-import/pdf-vector-walls.ts";
import { roomsFromWalls } from "../plan-import/rooms-from-walls.ts";
import { CORRIDOR_NAME_NOTE, FIXTURE_NAME_NOTE, hasDrawnName } from "./drawn-names.ts";
export { CORRIDOR_NAME_NOTE, FIXTURE_NAME_NOTE, hasDrawnName };

/** Pas de la grille d'inondation pour un tracé MESURÉ (vectoriel, CAO, cotes saisies). 15 cm — le
 *  défaut, taillé pour un scan — réduit un WC de 90 cm à un jour et efface les dégagements. */
export const MEASURED_CELL_M = 0.075;
/** Sous cette surface, même nommé, un contour n'est plus un espace : c'est une annotation posée sur
 *  un placard ou un conduit. */
export const NAMED_ROOM_MIN_M2 = 1;
/** Largeur minimale du contour d'inondation pour qu'un petit espace soit un espace. Le contour rogne
 *  l'épaisseur des murs et le pas de la grille : 60 cm y décrivent un dégagement de 75-80 cm au nu. */
export const SMALL_ROOM_MIN_WIDTH_M = 0.6;

/** Le fournisseur des pièces DÉDUITES par ce module. Il sert de marqueur de fraîcheur : une pièce
 *  calculée qui ne le porte pas vient d'un moteur antérieur et doit être redéduite. */
export const DERIVED_ROOM_PROVIDER = "room-cells";

/** Un nom de pièce lu sur la planche, replacé dans le repère du plan. */
export interface SpaceLabel { text: string; point: Coordinate }

/** UN SEGMENT D'ENVELOPPE QUI N'EST PAS UN MUR. Une villa contemporaine ferme ses pièces de séjour
 *  avec des BAIES : un châssis aluminium de 5,53 m documenté au repérage menuiserie n'est pas de la
 *  maçonnerie, donc il n'est pas dans `walls` — et l'inondation s'échappait par là, laissant le
 *  séjour et son coin feu hors de toute pièce. Ces segments sont MESURÉS et déjà dans le plan
 *  (facadeSpans) : les rendre au contour n'invente rien, cela rend au bâtiment ce qui le ferme. */
export interface EnvelopeSegment { start: Coordinate; end: Coordinate; thickness?: number }

function pointInPolygon(point: Coordinate, polygon: Coordinate[]): boolean {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i, i += 1) {
    const p = polygon[i], q = polygon[j];
    if ((p.y > point.y) !== (q.y > point.y) && point.x < ((q.x - p.x) * (point.y - p.y)) / (q.y - p.y) + p.x) inside = !inside;
  }
  return inside;
}

/** Largeur du plus grand disque inscrit dans le contour, en mètres : la mesure qui distingue une
 *  pièce étroite d'une gaine. Échantillonnée au pas de 5 cm — suffisant pour trancher à 60 cm. */
export function narrowWidthOf(polygon: Coordinate[] | undefined): number {
  if (!polygon || polygon.length < 3) return 0;
  const xs = polygon.map((point) => point.x), ys = polygon.map((point) => point.y);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
  const step = 0.05;
  const distanceToBoundary = (point: Coordinate) => Math.min(...polygon.map((vertex, index) => {
    const other = polygon[(index + 1) % polygon.length];
    const dx = other.x - vertex.x, dy = other.y - vertex.y, lengthSq = dx * dx + dy * dy || 1;
    const t = Math.max(0, Math.min(1, ((point.x - vertex.x) * dx + (point.y - vertex.y) * dy) / lengthSq));
    return Math.hypot(point.x - (vertex.x + dx * t), point.y - (vertex.y + dy * t));
  }));
  let widest = 0;
  for (let x = minX + step / 2; x < maxX; x += step) for (let y = minY + step / 2; y < maxY; y += step) {
    const point = { x, y };
    if (!pointInPolygon(point, polygon)) continue;
    widest = Math.max(widest, distanceToBoundary(point));
  }
  return 2 * widest;
}

const areaOf = (polygon: Coordinate[]): number => {
  let total = 0;
  for (let i = 0; i < polygon.length; i += 1) {
    const a = polygon[i], b = polygon[(i + 1) % polygon.length];
    total += a.x * b.y - b.x * a.y;
  }
  return Math.abs(total) / 2;
};

/** Identifiant d'une pièce déduite : son niveau et le barycentre de sa surface, au pas de 5 cm. Il ne
 *  dépend que de la cellule elle-même — ni de son rang, ni des autres pièces du niveau. */
export function stableRoomId(levelId: string, polygon: Coordinate[]): string {
  let area = 0, cx = 0, cy = 0;
  for (let i = 0; i < polygon.length; i += 1) {
    const a = polygon[i], b = polygon[(i + 1) % polygon.length];
    const cross = a.x * b.y - b.x * a.y;
    area += cross; cx += (a.x + b.x) * cross; cy += (a.y + b.y) * cross;
  }
  if (Math.abs(area) < 1e-9) {
    cx = polygon.reduce((total, p) => total + p.x, 0) / polygon.length;
    cy = polygon.reduce((total, p) => total + p.y, 0) / polygon.length;
  } else { cx /= 3 * area; cy /= 3 * area; }
  return `${levelId}:room-${Math.round(cx * 20)}-${Math.round(cy * 20)}`;
}

/** Un nom propre, débarrassé de la ponctuation que l'extraction de texte laisse aux bords. */
const cleanLabel = (text: string): string => text.replace(/^[^\p{L}\d]+|[^\p{L}\d]+$/gu, "").trim();

type Candidate = Omit<Room, "id"> & { id: string };

/** CE QUE LE DESSIN DIT D'UNE PIÈCE QUE LE DOSSIER N'ÉCRIT PAS. Deux preuves, toutes deux lues sur
 *  la planche et jamais supposées : les appareils sanitaires qu'elle dessine (lib/plan-import/
 *  sanitary-fixtures.ts) et les portes qui la desservent. */
export interface RoomEvidence { fixtures?: Coordinate[]; doors?: Coordinate[] }
/** Sous cette surface, une pièce d'eau est un WC ; au-delà, une salle de bain. */
export const WC_MAX_M2 = 3.5;
/** Un couloir : un passage étroit, nettement allongé, qui dessert au moins deux portes. */
const CORRIDOR_MAX_WIDTH_M = 1.3;
const CORRIDOR_MIN_ELONGATION = 2.2;
const CORRIDOR_MIN_DOORS = 2;
/** Une porte « dessert » une pièce quand elle touche son contour : une demi-épaisseur de mur. */
const DOOR_REACH_M = 0.4;

function distanceToBoundary(point: Coordinate, polygon: Coordinate[]): number {
  return Math.min(...polygon.map((vertex, index) => {
    const other = polygon[(index + 1) % polygon.length];
    const dx = other.x - vertex.x, dy = other.y - vertex.y, lengthSq = dx * dx + dy * dy || 1;
    const t = Math.max(0, Math.min(1, ((point.x - vertex.x) * dx + (point.y - vertex.y) * dy) / lengthSq));
    return Math.hypot(point.x - (vertex.x + dx * t), point.y - (vertex.y + dy * t));
  }));
}

/** LE NOM QUE LE DESSIN DONNE À UNE PIÈCE SANS NOM ÉCRIT, ou `null`. Un appareil sanitaire dedans en
 *  fait une salle de bain (un WC quand elle est minuscule) ; un passage étroit et allongé qui
 *  dessert plusieurs portes est un couloir. Rien d'autre n'est deviné. */
function drawnName(polygon: Coordinate[], area: number, evidence: RoomEvidence): { name: string; note: string } | null {
  if ((evidence.fixtures ?? []).some((point) => pointInPolygon(point, polygon))) return { name: area < WC_MAX_M2 ? "WC" : "Salle de bain", note: FIXTURE_NAME_NOTE };
  if (!evidence.doors?.length || area >= 12) return null;
  const width = narrowWidthOf(polygon);
  if (width <= 0 || width > CORRIDOR_MAX_WIDTH_M) return null;
  const xs = polygon.map((point) => point.x), ys = polygon.map((point) => point.y);
  const longest = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
  if (longest / width < CORRIDOR_MIN_ELONGATION) return null;
  const served = evidence.doors.filter((door) => pointInPolygon(door, polygon) || distanceToBoundary(door, polygon) <= DOOR_REACH_M).length;
  return served >= CORRIDOR_MIN_DOORS ? { name: "Couloir", note: CORRIDOR_NAME_NOTE } : null;
}

/** LES NOMS DESSINÉS, posés sur des pièces DÉJÀ déduites par ce moteur — sans toucher à leur
 *  géométrie ni à leur identifiant. Un projet reconstruit avant la lecture des sanitaires garde ses
 *  contours (la reconstruction ne redéduit pas une pièce du moteur courant) : ses « Pièce N » dont le
 *  dessin prouve la nature sont nommées, les autres renumérotées dans l'ordre d'affichage. Un nom
 *  écrit, un nom posé par l'utilisateur ou une pièce d'un autre fournisseur ne sont jamais touchés. */
export function nameDrawnRooms(rooms: Room[], levelId: string, evidence: RoomEvidence): Room[] {
  const unnamed = (room: Room) => room.levelId === levelId && room.provenance?.provider === DERIVED_ROOM_PROVIDER
    && room.reconstructionStatus !== "documented" && !hasDrawnName(room) && /^Pièce \d+$/.test(room.name);
  let changed = false;
  const named = rooms.map((room) => {
    if (!unnamed(room) || !room.polygon || room.polygon.length < 3) return room;
    const drawn = drawnName(room.polygon, room.estimatedArea ?? areaOf(room.polygon), evidence);
    if (!drawn) return room;
    changed = true;
    return { ...room, name: drawn.name, reconstructionStatus: "inferred" as const, reconstructionNote: drawn.note };
  });
  if (!changed) return rooms;
  let rank = 0;
  const numbering = new Map(named.filter(unnamed).sort((a, b) => (b.estimatedArea ?? 0) - (a.estimatedArea ?? 0)).map((room) => [room.id, `Pièce ${(rank += 1)}`]));
  return named.map((room) => numbering.has(room.id) ? { ...room, name: numbering.get(room.id)! } : room);
}

/** Applique à un jeu de contours la règle d'existence d'une pièce, et pose le nom écrit dessus. */
function qualify(cells: Candidate[], labels: SpaceLabel[], evidence: RoomEvidence = {}): Candidate[] {
  return cells.flatMap((cell) => {
    const polygon = cell.polygon;
    if (!polygon || polygon.length < 3) return [];
    const area = areaOf(polygon);
    const named = labels.filter((label) => pointInPolygon(label.point, polygon));
    const names = [...new Set(named.map((label) => cleanLabel(label.text)))].filter((name) => /\p{L}{3,}/u.test(name));
    const documented = names.length > 0;
    // Grande : elle existe, nommée ou non. Petite : il lui faut un nom OU le bénéfice du doute, et
    // dans les deux cas une largeur de passage — sinon c'est une épaisseur de mur ou une gaine.
    if (area < ENCLOSED_ROOM_MIN_M2) {
      if (area < NAMED_ROOM_MIN_M2 || narrowWidthOf(polygon) < SMALL_ROOM_MIN_WIDTH_M) return [];
    }
    const small = area < ENCLOSED_ROOM_MIN_M2;
    const drawn = documented ? null : drawnName(polygon, area, evidence);
    return [{
      ...cell,
      estimatedArea: Math.round(area * 100) / 100,
      ...(documented
        ? { name: names.join(" / "), reconstructionStatus: "documented" as const, reconstructionNote: "nom écrit sur le plan" }
        : drawn
          ? { name: drawn.name, reconstructionStatus: "inferred" as const, reconstructionNote: drawn.note }
        : small
          ? { reconstructionStatus: "needs_confirmation" as const, reconstructionNote: "petit espace fermé par la géométrie, sans nom lu sur le plan" }
          : { reconstructionStatus: "inferred" as const, reconstructionNote: "pièce déduite des murs qui la ferment" }),
      provenance: { source: "computed" as const, provider: DERIVED_ROOM_PROVIDER },
    }];
  });
}

/** La surface RÉELLEMENT habitable d'une lecture : ce qui sert à comparer deux détecteurs. Les
 *  espaces à confirmer n'y comptent pas — sinon une lecture qui hache le plan en couloirs douteux
 *  battrait une lecture qui rend de vraies pièces. */
const habitableArea = (cells: Candidate[]): number =>
  cells.reduce((total, cell) => total + (cell.reconstructionStatus === "needs_confirmation" ? 0 : cell.estimatedArea ?? 0), 0);

/** LES PIÈCES D'UN NIVEAU, depuis ses murs et les noms écrits dessus.
 *
 *  Les deux lectures du produit sont faites, puis comparées sur leur surface habitable. Aucune
 *  pièce n'est inventée : un niveau dont rien ne se referme rend un tableau vide. */
export function roomCellsFromWalls(walls: Wall[], levelId: string, unit: "m" | "cm" | "mm", labels: SpaceLabel[] = [], envelope: EnvelopeSegment[] = [], evidence: RoomEvidence = {}): Room[] {
  if (walls.length < 3) return [];
  const boundary = [
    ...walls.map((wall) => ({ start: wall.start, end: wall.end, thickness: wall.thickness })),
    ...envelope.map((span) => ({ start: span.start, end: span.end, thickness: span.thickness })),
  ];
  const faces = qualify(roomsFromWalls(boundary.map((segment, index) => ({ ...segment, id: `boundary-${index}` } as Wall)), levelId) as Candidate[], labels, evidence);
  const flooded = qualify(
    enclosedRoomsFromWalls(boundary, levelId, unit, { ...VECTOR_CLOSURE, cell: MEASURED_CELL_M }, NAMED_ROOM_MIN_M2) as unknown as Candidate[],
    labels,
    evidence,
  );
  // À égalité, le parcours exact : ses contours sont ceux du dessin, pas ceux d'une grille.
  const chosen = habitableArea(flooded) > habitableArea(faces) ? flooded : faces;
  // Les rangs des détecteurs ne veulent plus rien dire une fois les résidus écartés et les pièces
  // triées : une pièce sans nom écrit est renumérotée dans l'ordre où l'utilisateur la voit.
  //
  // L'IDENTIFIANT, LUI, N'EST PAS UN RANG. `${level}:room-${rang}` changeait de sens dès qu'une
  // cellule apparaissait ou disparaissait ailleurs sur le niveau : un meuble posé dans
  // « level-1:room-2 » se retrouvait dans une autre pièce après la reconstruction suivante. Il est
  // tiré du barycentre de la cellule, arrondi à 5 cm : la même pièce garde le même identifiant, quoi
  // qu'il arrive aux autres.
  let unnamed = 0;
  const taken = new Set<string>();
  return chosen
    .sort((first, second) => (second.estimatedArea ?? 0) - (first.estimatedArea ?? 0))
    .map((cell) => {
      let id = stableRoomId(levelId, cell.polygon!);
      for (let suffix = 2; taken.has(id); suffix += 1) id = `${stableRoomId(levelId, cell.polygon!)}-${suffix}`;
      taken.add(id);
      return {
        ...cell,
        id,
        name: cell.reconstructionStatus === "documented" || hasDrawnName(cell) ? cell.name : `Pièce ${(unnamed += 1)}`,
        levelId,
      };
    }) as Room[];
}
