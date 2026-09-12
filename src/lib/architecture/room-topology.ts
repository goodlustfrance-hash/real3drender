// RECALCUL DES PIÈCES APRÈS UNE MODIFICATION DU GRAPHE ARCHITECTURAL.
//
// LE DÉFAUT QUE CE MODULE CORRIGE
//
//   Ajouter un mur doit séparer deux espaces — c'est tout l'objet du geste. La route du parcours
//   assisté appelait pour cela `roomsFromWalls`, le parcours de FACES d'un graphe planaire. Sur un
//   plan d'architecte réel, ce parcours renvoie ZÉRO : il exige des boucles fermées, et une planche
//   porte ses portes et ses baies comme des interruptions, ses cotations et ses blocs comme des
//   traits qui recoupent la maçonnerie. Mesuré sur Nighty Nine : 57 murs, 5 pièces au dossier,
//   `roomsFromWalls` en trouve 0.
//
//   Ce n'était donc pas « le recalcul trouve moins de pièces » : c'était LE MAUVAIS MOTEUR. Les 5
//   pièces du plan ne viennent pas du parcours de faces, elles viennent de l'INONDATION de grille
//   (`enclosedRoomsFromWalls`), seule lecture capable de fermer un plan réel. L'import le sait déjà
//   — `exactOrFloodedRooms` essaie l'exact, puis retombe sur l'inondation. Le recalcul, lui,
//   n'essayait que l'exact, et une garde masquait le résultat en conservant les anciennes pièces.
//
//   Une garde qui empêche de perdre des pièces est une bonne garde. Elle ne remplace pas un moteur
//   qui fonctionne : tant qu'elle était le seul mécanisme, ajouter un mur ne pouvait RIEN séparer.
//
// CE QUE FAIT CE MODULE
//
//   1. Il relit les pièces avec EXACTEMENT le moteur de l'import — exact d'abord, inondation
//      ensuite —, de sorte qu'un plan modifié se lit comme il s'est importé.
//   2. Il RAPPROCHE chaque nouvelle face des anciennes pièces par recouvrement géométrique, et leur
//      rend leur nom, leur type, leur provenance et leur surface documentaire. Une pièce nommée par
//      le dossier ne redevient jamais « Pièce 3 » parce qu'un mur a bougé à l'autre bout du plan.
//   3. Quand une ancienne pièce se COUPE EN DEUX, la plus grande part garde l'identité de l'ancienne
//      et la seconde naît comme une pièce neuve — c'est exactement ce qu'un mur ajouté produit.
//   4. Il dit ce qu'il a fait (`kept`, `split`, `created`, `lost`), pour qu'un appelant puisse
//      refuser un recalcul destructeur au lieu de le découvrir dans la scène.
import type { Coordinate, ProjectPlan, Room, Wall } from "../../types/index.ts";
import { roomsFromWalls } from "../plan-import/rooms-from-walls.ts";
import { enclosedRoomsFromWalls, VECTOR_CLOSURE } from "../plan-import/pdf-vector-walls.ts";

/** Pas d'échantillonnage du recouvrement, en mètres. 10 cm : plus fin que la plus étroite des
 *  pièces habitables, assez grossier pour qu'une pièce de 25 m² se mesure en quelques milliers de
 *  points. Déterministe — aucun tirage, aucun ordre de parcours qui compte. */
const SAMPLE_M = 0.1;
/** Part d'une ancienne pièce qu'une nouvelle face doit couvrir pour en être l'héritière. En dessous,
 *  c'est un voisinage, pas une continuité. */
const INHERIT_RATIO = 0.5;

export interface RoomTopology {
  rooms: Room[];
  /** Anciennes pièces retrouvées telles quelles (une seule face leur correspond). */
  kept: number;
  /** Anciennes pièces coupées en plusieurs faces par la modification : le résultat recherché. */
  split: number;
  /** Faces nouvelles qui n'héritent d'aucune ancienne pièce. */
  created: number;
  /** Anciennes pièces ABSORBÉES par une face qui a gardé l'identité d'une autre : c'est ce que
   *  produit le RETRAIT d'un mur, et c'est un résultat voulu, pas une perte. */
  merged: number;
  /** Anciennes pièces qu'AUCUNE face ne recouvre, même partiellement : leur espace n'existe plus
   *  nulle part. C'est la seule situation qu'un appelant doit refuser d'écrire. */
  lost: number;
}

function polygonOf(room: { polygon?: Coordinate[]; position?: Coordinate; dimensions?: { width: number; height: number } }): Coordinate[] {
  if (room.polygon && room.polygon.length >= 3) return room.polygon;
  // Repli sur l'emprise rectangulaire quand une pièce n'a pas de contour : elle reste comparable
  // plutôt que d'être traitée comme inexistante.
  const position = room.position, dimensions = room.dimensions;
  if (!position || !dimensions) return [];
  return [
    { x: position.x, y: position.y },
    { x: position.x + dimensions.width, y: position.y },
    { x: position.x + dimensions.width, y: position.y + dimensions.height },
    { x: position.x, y: position.y + dimensions.height },
  ];
}

function pointInPolygon(point: Coordinate, polygon: Coordinate[]): boolean {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i, i += 1) {
    const a = polygon[i], b = polygon[j];
    if ((a.y > point.y) !== (b.y > point.y) && point.x < ((b.x - a.x) * (point.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

/** Points d'échantillonnage d'un contour, sur une grille ALIGNÉE SUR L'ORIGINE du plan et non sur
 *  la pièce : deux contours différents tombent ainsi sur les mêmes points, et leur recouvrement se
 *  compte sans biais d'alignement. */
function samples(polygon: Coordinate[]): Coordinate[] {
  if (polygon.length < 3) return [];
  const xs = polygon.map((point) => point.x), ys = polygon.map((point) => point.y);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
  const out: Coordinate[] = [];
  const from = (value: number) => Math.ceil(value / SAMPLE_M) * SAMPLE_M;
  for (let x = from(minX); x <= maxX; x += SAMPLE_M) {
    for (let y = from(minY); y <= maxY; y += SAMPLE_M) {
      const point = { x, y };
      if (pointInPolygon(point, polygon)) out.push(point);
    }
  }
  return out;
}

/** Les pièces d'un plan, relues avec le moteur de l'import : parcours de faces exact quand le
 *  graphe se ferme, inondation de grille sinon. C'est cette double lecture — et non le seul
 *  parcours exact — qui fait qu'un plan d'architecte réel produit des pièces. */
export function readRooms(walls: Wall[], levelId?: string): Room[] {
  const exact = roomsFromWalls(walls, levelId);
  if (exact.length > 0) return exact;
  const level = levelId ?? "level-0";
  return enclosedRoomsFromWalls(
    walls.map((wall) => ({ id: wall.id, start: wall.start, end: wall.end, thickness: wall.thickness })),
    level, "m", VECTOR_CLOSURE,
  ) as unknown as Room[];
}

/** Recalcule les pièces du plan et RAPPROCHE les nouvelles faces des anciennes pièces.
 *
 *  Rien n'est inventé : les noms, types, provenances et surfaces documentaires conservés viennent
 *  tous d'une pièce que le recouvrement géométrique désigne. Une face qui n'hérite de rien est une
 *  pièce neuve, et le dit. Pure. */
export function recomputeRoomTopology(plan: ProjectPlan): RoomTopology {
  const levelId = plan.rooms[0]?.levelId ?? plan.levels[0]?.id;
  const faces = readRooms(plan.walls, levelId);
  const previous = plan.rooms;
  if (faces.length === 0) return { rooms: previous, kept: 0, split: 0, created: 0, merged: 0, lost: previous.length };

  // Recouvrement de chaque ancienne pièce par chaque nouvelle face, par échantillonnage commun.
  const previousPolygons = previous.map(polygonOf);
  const previousSamples = previousPolygons.map(samples);
  const facePolygons = faces.map(polygonOf);

  /** Part de l'ancienne pièce `p` couverte par la face `f`. */
  const share: number[][] = previous.map((_, p) => {
    const points = previousSamples[p];
    if (points.length === 0) return faces.map(() => 0);
    return faces.map((_face, f) => points.filter((point) => pointInPolygon(point, facePolygons[f])).length / points.length);
  });

  // Pour chaque face : l'ancienne pièce qu'elle recouvre le mieux.
  const heirOf: Array<number | null> = faces.map((_face, f) => {
    let best: number | null = null, bestShare = 0;
    for (let p = 0; p < previous.length; p += 1) {
      if (share[p][f] > bestShare) { bestShare = share[p][f]; best = p; }
    }
    return bestShare > 0 ? best : null;
  });

  // Quand plusieurs faces revendiquent la MÊME ancienne pièce, elle a été coupée : la part la plus
  // grande hérite de l'identité, les autres sont des pièces neuves. C'est le cas nominal d'un mur
  // ajouté, et il ne doit ni perdre l'ancienne pièce ni dupliquer son nom.
  const claimants = new Map<number, number[]>();
  heirOf.forEach((p, f) => { if (p !== null) claimants.set(p, [...(claimants.get(p) ?? []), f]); });
  const inherits = new Map<number, number>();      // face -> ancienne pièce dont elle prend l'identité
  let split = 0, kept = 0;
  for (const [p, group] of claimants) {
    const winner = group.reduce((best, f) => (share[p][f] > share[p][best] ? f : best), group[0]);
    if (share[p][winner] < INHERIT_RATIO && group.length === 1) continue;   // voisinage, pas continuité
    inherits.set(winner, p);
    if (group.length > 1) split += 1; else kept += 1;
  }

  // IDENTIFIANTS ET NOMS DES FACES NEUVES. Le moteur de lecture numérote ses faces de 1 à N à
  // chaque passage ; une face neuve arrive donc avec un « Pièce 2 » et un identifiant qui existent
  // DÉJÀ sur une pièce conservée, et deux pièces portaient le même nom dans la scène. Une face qui
  // n'hérite de rien reçoit donc le premier numéro encore libre, et un identifiant qui l'est aussi.
  const takenIds = new Set<string>();
  const takenNames = new Set<string>();
  for (const [f, p] of inherits) { void f; takenIds.add(previous[p].id); takenNames.add(previous[p].name); }
  const freeName = (): string => {
    for (let index = 1; ; index += 1) { const name = `Pièce ${index}`; if (!takenNames.has(name)) { takenNames.add(name); return name; } }
  };
  const freeId = (base: string): string => {
    let id = base;
    for (let index = 2; takenIds.has(id); index += 1) id = `${base}-${index}`;
    takenIds.add(id);
    return id;
  };

  let created = 0;
  const rooms = faces.map((face, f) => {
    const p = inherits.get(f);
    if (p === undefined) {
      created += 1;
      // Provenance « computed » : cette pièce naît d'un recalcul du graphe, pas d'une lecture du
      // dossier — et elle ne doit jamais se faire passer pour une pièce documentée.
      return { ...face, id: freeId(face.id), name: freeName(), provenance: { source: "computed" as const } } as Room;
    }
    const old = previous[p];
    // La géométrie vient du recalcul, l'IDENTITÉ de l'ancienne pièce. Une surface documentaire
    // (`estimatedArea` d'une pièce lue au dossier) n'est conservée que si la face n'a PAS changé de
    // taille : une pièce coupée en deux ne garde pas la surface qu'elle avait entière.
    const sameExtent = share[p][f] > 0.95 && Math.abs((face.estimatedArea ?? 0) - (old.estimatedArea ?? 0)) < 0.5;
    return {
      ...face,
      id: old.id,
      name: old.name,
      type: old.type,
      ...(old.ceilingHeight !== undefined ? { ceilingHeight: old.ceilingHeight } : {}),
      ...(old.provenance ? { provenance: old.provenance } : {}),
      ...(sameExtent ? { estimatedArea: old.estimatedArea } : {}),
      levelId: old.levelId ?? face.levelId,
    } as Room;
  });

  // PERDUE N'EST PAS FUSIONNÉE, et la nuance décide de ce qu'on ose écrire.
  //
  // Une pièce qui ne garde pas son identité n'a pas forcément disparu : quand un mur est RETIRÉ,
  // deux pièces n'en font plus qu'une, et la seconde est absorbée par la première. C'est le
  // résultat recherché. Comptée comme « perdue », elle faisait refuser le recalcul à l'appelant —
  // et annuler l'ajout d'un mur laissait alors deux pièces là où il n'y en avait plus qu'une.
  //
  // Une pièce n'est PERDUE que si plus aucune face ne recouvre son espace, où que ce soit.
  const inherited = new Set(inherits.values());
  const orphans = previous.map((_room, p) => p).filter((p) => !inherited.has(p));
  const covered = (p: number) => share[p].some((value) => value > 0);
  const merged = orphans.filter(covered).length;
  const lost = orphans.filter((p) => !covered(p)).length;
  return { rooms, kept, split, created, merged, lost };
}
