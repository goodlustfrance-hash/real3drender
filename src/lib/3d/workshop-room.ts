import type { Coordinate, ProjectPlan, Room } from '../../types/index.ts';
import type { FurniturePlacement, WorkshopRoomRef } from './types.ts';
import { insideRoom } from './furnishing-zones.ts';

// IDENTITÉ D'UNE PIÈCE ENTRE DEUX OUVERTURES DU MÊME PROJET.
//
// `reconstructBuilding` numérote les pièces par leur RANG dans le niveau
// (`${level.id}:room-${index + 1}`, voir reconstruct.ts). Ce rang n'est pas une identité : il
// dépend de l'ordre de reconstruction, donc du nombre de pièces retrouvées. Confirmer une cloison,
// ignorer une cellule ou ajouter un mur peut décaler toute la numérotation d'un niveau — et un
// projet importé il y a des mois n'a de toute façon jamais été enregistré avec les identifiants que
// la reconstruction d'aujourd'hui produit.
//
// Réécrire ces identifiants casserait les projets existants (les meubles déjà posés portent
// `roomId`). La référence enregistrée porte donc, EN PLUS de l'identifiant, le niveau et un point
// d'ancrage RÉELLEMENT intérieur à la pièce. La géométrie, elle, ne se renumérote pas : c'est elle
// qui tranche quand l'identifiant a bougé. Aucun plan n'est modifié, aucune analyse relancée.

/** Un point franchement INTÉRIEUR à la pièce, en unités du plan.
 *
 *  `room.position` ne peut pas jouer ce rôle : selon la provenance du plan, c'est tantôt le
 *  centroïde (zones manuelles), tantôt le coin bas-gauche de l'englobant (plans analysés — voir
 *  Villa Mimoun, dont les pièces du RDC ont pour `position` un SOMMET de leur polygone). Poser un
 *  meuble « au centre de la pièce » à partir de ce point le collait au mur, ou le sortait de la
 *  pièce pour un L. Le centre de l'englobant a le même défaut sur un L. */
export function roomAnchor(room: Room): Coordinate {
  const polygon = room.polygon ?? [];
  if (polygon.length < 3) return room.position;
  const centroid = { x: polygon.reduce((total, p) => total + p.x, 0) / polygon.length, y: polygon.reduce((total, p) => total + p.y, 0) / polygon.length };
  if (insideRoom(centroid, polygon)) return centroid;
  const xs = polygon.map((p) => p.x), ys = polygon.map((p) => p.y);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
  // Balayage régulier : on garde le point intérieur le plus éloigné des faces, donc le plus utile
  // aussi bien pour poser un objet que pour reconnaître la pièce plus tard.
  let best: Coordinate | null = null, bestClearance = 0;
  for (let i = 1; i < 24; i += 1) for (let j = 1; j < 24; j += 1) {
    const point = { x: minX + (maxX - minX) * i / 24, y: minY + (maxY - minY) * j / 24 };
    if (!insideRoom(point, polygon)) continue;
    const clearance = Math.min(...polygon.map((a, index) => {
      const b = polygon[(index + 1) % polygon.length], dx = b.x - a.x, dy = b.y - a.y;
      const t = Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / (dx * dx + dy * dy || 1)));
      return Math.hypot(point.x - a.x - t * dx, point.y - a.y - t * dy);
    }));
    if (clearance > bestClearance) { bestClearance = clearance; best = point; }
  }
  return best ?? room.position;
}

/** La référence à enregistrer pour retrouver CETTE pièce dans ce projet, plus tard. */
export function workshopRefFor(room: Room): WorkshopRoomRef {
  return { roomId: room.id, levelId: room.levelId, anchor: roomAnchor(room) };
}

function contains(room: Room, point: Coordinate): boolean {
  const polygon = room.polygon ?? [];
  return polygon.length >= 3 && insideRoom(point, polygon);
}

/** La pièce désignée par une référence enregistrée, dans le plan TEL QU'IL EST AUJOURD'HUI.
 *
 *  Quatre lectures, de la plus sûre à la plus tolérante — jamais de repli sur « la première pièce
 *  venue », qui ferait aménager silencieusement la mauvaise pièce :
 *   1. même identifiant ET l'ancre tombe dedans : la pièce n'a pas bougé ;
 *   2. l'ancre tombe dans une pièce du même niveau : l'identifiant a été renuméroté, pas la pièce ;
 *   3. même identifiant seul : la géométrie a changé (mur déplacé, cloison confirmée) ;
 *   4. rien ne correspond : la pièce a disparu, on le dit plutôt que de la remplacer. */
export function resolveWorkshopRoom(rooms: readonly Room[], reference: WorkshopRoomRef | null | undefined): Room | null {
  if (!reference) return null;
  const byId = rooms.find((room) => room.id === reference.roomId);
  if (byId && (!reference.anchor || contains(byId, reference.anchor))) return byId;
  if (reference.anchor) {
    const sameLevel = rooms.filter((room) => !reference.levelId || !room.levelId || room.levelId === reference.levelId);
    const matched = sameLevel.find((room) => contains(room, reference.anchor));
    if (matched) return matched;
  }
  return byId ?? null;
}

/** Ce meuble appartient-il à cette pièce ?
 *
 *  `roomId` fait foi quand il désigne une pièce qui existe encore. Un `roomId` ORPHELIN (pièce
 *  renumérotée depuis que le meuble a été posé) ne doit pas exclure le meuble de la pièce où il se
 *  trouve réellement : on retombe alors sur sa position, comme pour un meuble sans `roomId`. */
export function furnitureInRoom(placement: FurniturePlacement, room: Room, rooms: readonly Room[]): boolean {
  if (room.levelId && placement.levelId && placement.levelId !== room.levelId) return false;
  if (placement.roomId && rooms.some((candidate) => candidate.id === placement.roomId)) return placement.roomId === room.id;
  return contains(room, placement.transform.position);
}

/** Les pièces réellement proposables à l'aménagement pour un niveau donné, dans un ordre stable.
 *  Une « pièce » sans polygone exploitable n'en est pas une : on ne la propose pas plutôt que
 *  d'ouvrir un atelier vide. */
/** LES OUVERTURES QUI DONNENT SUR LA PIÈCE : celles dont la position touche son contour. Deux
 *  portes et trois fenêtres suffisent à reconnaître un séjour d'un dégagement dans une liste, sans
 *  avoir à entrer dedans. Aucune géométrie n'est modifiée ; on compte ce que le plan porte. */
export function roomOpeningCount(room: Room, plan: ProjectPlan | undefined): { doors: number; windows: number } {
  const polygon = room.polygon ?? [];
  if (!plan || polygon.length < 3) return { doors: 0, windows: 0 };
  const reach = 0.4;
  const touches = (point: Coordinate) => insideRoom(point, polygon) || polygon.some((a, index) => {
    const b = polygon[(index + 1) % polygon.length], dx = b.x - a.x, dy = b.y - a.y, lengthSq = dx * dx + dy * dy || 1;
    const t = Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / lengthSq));
    return Math.hypot(point.x - (a.x + dx * t), point.y - (a.y + dy * t)) <= reach;
  });
  const onLevel = (levelId: string | undefined) => !levelId || !room.levelId || levelId === room.levelId;
  const count = (list: Array<{ position: Coordinate; levelId?: string }>) => list.filter((item) => onLevel(item.levelId) && touches(item.position)).length;
  return { doors: count(plan.doors), windows: count(plan.windows) + count(plan.openings) };
}

export function furnishableRooms(plan: ProjectPlan | undefined, levelId: string | null): Room[] {
  if (!plan) return [];
  return plan.rooms
    .filter((room) => (room.polygon?.length ?? 0) >= 3)
    .filter((room) => !levelId || !room.levelId || room.levelId === levelId)
    .sort((a, b) => (b.estimatedArea ?? 0) - (a.estimatedArea ?? 0));
}
