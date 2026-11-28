// UN TRAIT FIN QUI SORT DE L'ENVELOPPE BÂTIE N'EST PAS UN MUR.
//
// MESURÉ sur un plan de maçonnerie de villa au 1/100 : la planche du rez-de-chaussée dessine aussi
// la plage de la piscine, les rives des terrasses en bois et leurs emmarchements. Ces traits sont
// appariés comme de fines cloisons — un « mur » de 19 m longeait le bassin jusqu'au fond du jardin.
// Conséquences : un panneau dressé au milieu du jardin dans la maquette, et une emprise de
// 33 × 27,5 m pour un bâtiment de 33 × 14,6 m — le plan de masse, recalé sur l'emprise, était alors
// REFUSÉ, et avec lui la piscine, les terrasses, le stationnement et les plantations.
//
// LA RÈGLE, et ses deux garde-fous :
//   - seule une cloison FINE peut être écartée. Un mur de l'épaisseur de la maçonnerie reste un mur
//     où qu'il soit : mur de clôture, muret, local technique isolé.
//   - elle doit être DEHORS sur l'essentiel de sa longueur. « Dehors » se mesure, point par point :
//     loin de toute pièce close, ET sans maçonnerie autour (un point intérieur voit de la
//     maçonnerie dans au moins trois des quatre directions ; un point du jardin, dans une ou deux).
//     Une cloison intérieure d'une zone que la lecture n'a pas su refermer en pièce reste donc là.
import type { Coordinate } from "../../types/index.ts";

interface EnvelopeWall { start: Coordinate; end: Coordinate; thickness: number }
interface EnvelopeRoom { polygon?: Coordinate[] }

export const OUTSIDE = {
  /** En dessous, une cloison ; à partir de là, de la maçonnerie (jamais écartée, et témoin d'intérieur). */
  structuralM: 0.18,
  /** Une cloison borde sa pièce : au-delà de cette distance de toute pièce, elle n'en borde aucune. */
  roomReachM: 0.45,
  /** Part de la longueur qui doit être dehors pour écarter le trait. */
  share: 0.6,
  stepM: 0.25,
  /** En dessous, un bout de trait : il n'a pas assez de longueur pour être jugé. */
  minLengthM: 1,
} as const;

const insidePolygon = (point: Coordinate, polygon: Coordinate[]): boolean => {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[i]!, b = polygon[j]!;
    if ((a.y > point.y) !== (b.y > point.y) && point.x < ((b.x - a.x) * (point.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
};

const distanceToSegment = (point: Coordinate, a: Coordinate, b: Coordinate): number => {
  const dx = b.x - a.x, dy = b.y - a.y;
  const length = dx * dx + dy * dy;
  const t = length === 0 ? 0 : Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / length));
  return Math.hypot(point.x - (a.x + t * dx), point.y - (a.y + t * dy));
};

const nearRoom = (point: Coordinate, rooms: Coordinate[][]): boolean => rooms.some((polygon) =>
  insidePolygon(point, polygon) || polygon.some((corner, index) => distanceToSegment(point, corner, polygon[(index + 1) % polygon.length]!) <= OUTSIDE.roomReachM));

/** Dans combien des quatre directions ce point voit-il de la maçonnerie ? */
function masonryDirections(point: Coordinate, masonry: EnvelopeWall[]): number {
  const seen = { left: false, right: false, up: false, down: false };
  for (const wall of masonry) {
    const reach = wall.thickness / 2;
    const minX = Math.min(wall.start.x, wall.end.x) - reach, maxX = Math.max(wall.start.x, wall.end.x) + reach;
    const minY = Math.min(wall.start.y, wall.end.y) - reach, maxY = Math.max(wall.start.y, wall.end.y) + reach;
    if (point.y >= minY && point.y <= maxY) { if (maxX < point.x) seen.left = true; else if (minX > point.x) seen.right = true; }
    if (point.x >= minX && point.x <= maxX) { if (maxY < point.y) seen.up = true; else if (minY > point.y) seen.down = true; }
  }
  return Number(seen.left) + Number(seen.right) + Number(seen.up) + Number(seen.down);
}

/** Les cloisons fines dessinées hors de l'enveloppe bâtie : rives de terrasse, plage de piscine. */
export function strokesOutsideEnvelope<W extends EnvelopeWall>(walls: W[], rooms: EnvelopeRoom[]): W[] {
  const polygons = rooms.map((room) => room.polygon ?? []).filter((polygon) => polygon.length >= 3);
  const masonry = walls.filter((wall) => wall.thickness >= OUTSIDE.structuralM);
  // Sans pièce ni maçonnerie, il n'y a pas d'enveloppe : rien ne peut être dit « dehors ».
  if (polygons.length === 0 || masonry.length < 3) return [];
  return walls.filter((wall) => {
    if (wall.thickness >= OUTSIDE.structuralM) return false;
    const length = Math.hypot(wall.end.x - wall.start.x, wall.end.y - wall.start.y);
    if (length < OUTSIDE.minLengthM) return false;
    const steps = Math.max(2, Math.round(length / OUTSIDE.stepM));
    let outside = 0;
    for (let step = 0; step <= steps; step++) {
      const t = step / steps;
      const point = { x: wall.start.x + (wall.end.x - wall.start.x) * t, y: wall.start.y + (wall.end.y - wall.start.y) * t };
      if (!nearRoom(point, polygons) && masonryDirections(point, masonry) < 3) outside += 1;
    }
    return outside / (steps + 1) >= OUTSIDE.share;
  });
}
