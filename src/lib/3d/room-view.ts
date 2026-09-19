import type { Coordinate, PlanUnit, Room, Wall, Level } from '../../types/index.ts';
import type { LevelView, ResolvedEntity } from './types.ts';
import { toMeters } from './coordinates.ts';
import { insideRoom } from './furnishing-zones.ts';
import { furnitureInRoom, roomAnchor } from './workshop-room.ts';

export function pointSegmentDistance(p: Coordinate, a: Coordinate, b: Coordinate): number {
  const dx=b.x-a.x, dy=b.y-a.y;
  const t=Math.max(0,Math.min(1,((p.x-a.x)*dx+(p.y-a.y)*dy)/(dx*dx+dy*dy||1)));
  return Math.hypot(p.x-a.x-t*dx,p.y-a.y-t*dy);
}
/** CE QU'UN MUR (ou une baie de façade) EST POUR UNE PIÈCE : la portion de sa longueur qui longe le
 *  contour de la pièce, et le côté où se trouve la pièce — « front » (normale gauche du segment
 *  départ → fin, la face +Z de WallMesh) ou « back ». `null` quand il ne la borde pas.
 *
 *  POURQUOI PAR RECOUVREMENT, ET PLUS PAR PROXIMITÉ DU MILIEU. Un mur de façade de 11 m borde le séjour
 *  sur 4 m : son milieu tombe hors de la pièce. Testé au milieu, son côté restait inconnu — le mur ne
 *  se coupait jamais côté caméra et montrait son parement de façade à l'intérieur. Testé par
 *  proximité, un doublage de la pièce VOISINE entrait dans la vue. Ici, seul compte ce qui longe
 *  réellement le contour : parallèle à une arête, à une demi-épaisseur près, sur au moins 15 cm. */
export function roomBoundary(segment: { start: Coordinate; end: Coordinate; thickness?: number; estimatedThickness?: number }, room: Room, unit: PlanUnit): { side: 'front'|'back'; overlap: number } | null {
  const polygon = room.polygon;
  if (!polygon || polygon.length < 3) return null;
  const metre = toMeters(1, unit);
  const dx = segment.end.x - segment.start.x, dy = segment.end.y - segment.start.y, length = Math.hypot(dx, dy);
  if (length * metre < .05) return null;
  const ux = dx / length, uy = dy / length, nx = -uy, ny = ux;
  const reach = (segment.thickness ?? segment.estimatedThickness ?? 0) / 2 + .2 / metre;
  // Orientation du contour : l'intérieur est à gauche des arêtes d'un contour anti-horaire.
  let signed = 0;
  for (let i = 0; i < polygon.length; i++) { const a = polygon[i], b = polygon[(i + 1) % polygon.length]; signed += a.x * b.y - b.x * a.y; }
  const inward = signed >= 0 ? 1 : -1;
  let front = 0, back = 0;
  for (let i = 0; i < polygon.length; i++) {
    const a = polygon[i], b = polygon[(i + 1) % polygon.length];
    const ex = b.x - a.x, ey = b.y - a.y, edge = Math.hypot(ex, ey);
    if (edge * metre < .05 || Math.abs(ux * ey - uy * ex) / edge > .17) continue;
    const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    if (Math.abs((mid.x - segment.start.x) * nx + (mid.y - segment.start.y) * ny) > reach) continue;
    const ta = (a.x - segment.start.x) * ux + (a.y - segment.start.y) * uy, tb = (b.x - segment.start.x) * ux + (b.y - segment.start.y) * uy;
    const overlap = Math.min(length, Math.max(ta, tb)) - Math.max(0, Math.min(ta, tb));
    if (overlap * metre < .15) continue;
    // Un point juste À L'INTÉRIEUR de l'arête dit de quel côté du mur est la pièce — même quand le
    // contour suit l'axe du mur plutôt que sa face.
    const inside = { x: mid.x - inward * ey / edge * .05 / metre, y: mid.y + inward * ex / edge * .05 / metre };
    if ((inside.x - segment.start.x) * nx + (inside.y - segment.start.y) * ny >= 0) front += overlap; else back += overlap;
  }
  if (front === 0 && back === 0) return null;
  return { side: front >= back ? 'front' : 'back', overlap: toMeters(Math.max(front, back), unit) };
}

/** Only view arrays change. Wall/opening geometry and all source identities remain intact.
 *
 *  LA VUE DE TRAVAIL D'UNE PIÈCE garde ce qui la BORDE (roomBoundary) et ce qui est DEDANS — une
 *  cloison, un muret, un escalier —, rien d'autre : ni le doublage de la pièce voisine, ni un mur qui
 *  passe à 20 cm sans la longer. */
export function isolateRoomView(view: LevelView, room: Room, unit: PlanUnit): LevelView {
  if (room.levelId && view.level.id !== room.levelId) return {...view,walls:[],rooms:[],furniture:[],facadeSpans:[],stairs:[]};
  const polygon=room.polygon;
  if (!polygon || polygon.length<3) return view;
  const near=(p:Coordinate)=>insideRoom(p,polygon)||polygon.some((a,i)=>toMeters(pointSegmentDistance(p,a,polygon[(i+1)%polygon.length]),unit)<.25);
  const within=(segment:{start:Coordinate;end:Coordinate})=>{
    const mid={x:(segment.start.x+segment.end.x)/2,y:(segment.start.y+segment.end.y)/2};
    return insideRoom(mid,polygon)&&polygon.every((a,i)=>toMeters(pointSegmentDistance(mid,a,polygon[(i+1)%polygon.length]),unit)>.3);
  };
  const belongs=(segment:{start:Coordinate;end:Coordinate;thickness?:number;estimatedThickness?:number})=>roomBoundary(segment,room,unit)!==null||within(segment);
  // Les BAIES DE FAÇADE qui bordent la pièce restent visibles : elles la ferment. Les retirer toutes
  // montrait le séjour, le coin feu et la suite parentale comme des boîtes à trois murs, ouvertes
  // sur le vide du côté de leur baie vitrée.
  return {...view,rooms:view.rooms.filter(r=>r.id===room.id),walls:view.walls.filter(({wall:w})=>belongs(w)),furniture:view.furniture.filter(p=>furnitureInRoom(p,room,view.rooms)),stairs:view.stairs.filter(s=>near(s.position)),facadeSpans:view.facadeSpans.filter(span=>belongs(span))};
}

/** UN VIDE N'EST PAS UNE PIÈCE. Quand le dossier écrit « Vide sur RDC », « Trémie » ou « Double
 *  hauteur », il dit qu'il n'y a pas de plancher : ni sol à y dessiner, ni dalle, ni meuble à y poser. */
export const isVoidRoom = (room: Pick<Room, 'name' | 'reconstructionStatus'>): boolean =>
  room.reconstructionStatus === 'documented' && /^(vide|tr[ée]mie|double[- ]hauteur)\b/i.test(room.name.trim());

/** LES VIDES DU NIVEAU SUPÉRIEUR au-dessus d'une pièce : son volume y continue (séjour en double
 *  hauteur). Un vide « au-dessus » est un vide du niveau immédiatement supérieur qui contient un point
 *  intérieur de la pièce. */
export function voidRoomsAbove(room: Room, rooms: readonly Room[], levels: readonly Level[]): Room[] {
  const polygon = room.polygon;
  if (!polygon || polygon.length < 3 || !room.levelId) return [];
  const sorted = [...levels].sort((a, b) => toMeters(a.elevationZ, a.unit) - toMeters(b.elevationZ, b.unit));
  const next = sorted[sorted.findIndex((level) => level.id === room.levelId) + 1];
  if (!next) return [];
  const probes = [roomAnchor(room), ...polygon.map((p, i) => { const q = polygon[(i + 1) % polygon.length]; return { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 }; })];
  return rooms.filter((other) => other.levelId === next.id && isVoidRoom(other) && (other.polygon?.length ?? 0) >= 3 && probes.some((p) => insideRoom(p, other.polygon!)));
}

/** CE QUI ENTOURE LA PIÈCE sur son niveau : tout ce que la vue isolée n'a pas gardé. Vu depuis
 *  l'intérieur, c'est ce qu'on aperçoit par une porte ou par un côté ouvert — le coin feu depuis le
 *  séjour — au lieu du fond de la scène. */
export function contextView(view: LevelView, shell: LevelView, room: Room, unit: PlanUnit = 'm', reachMeters = CONTEXT_REACH_M): LevelView {
  const walls = new Set(shell.walls.map(({ wall }) => wall.id)), spans = new Set(shell.facadeSpans.map((span) => span.id));
  const furniture = new Set(shell.furniture.map((item) => item.entityId)), stairs = new Set(shell.stairs.map((stair) => stair.id));
  // À PORTÉE DE VUE : ce qu'on aperçoit par une porte ou un côté ouvert est proche. Au-delà, derrière
  // d'autres murs, rien ne se voit depuis la pièce — le dessiner ne coûtait que de la fluidité.
  const polygon = room.polygon ?? [];
  const reach = reachMeters / toMeters(1, unit);
  const xs = polygon.map((p) => p.x), ys = polygon.map((p) => p.y);
  const box = polygon.length ? { minX: Math.min(...xs) - reach, maxX: Math.max(...xs) + reach, minY: Math.min(...ys) - reach, maxY: Math.max(...ys) + reach } : null;
  const inReach = (p: Coordinate) => !box || (p.x >= box.minX && p.x <= box.maxX && p.y >= box.minY && p.y <= box.maxY);
  const segmentInReach = (s: { start: Coordinate; end: Coordinate }) => inReach(s.start) || inReach(s.end) || inReach({ x: (s.start.x + s.end.x) / 2, y: (s.start.y + s.end.y) / 2 });
  return {
    ...view,
    walls: view.walls.filter(({ wall }) => !walls.has(wall.id) && segmentInReach(wall)),
    facadeSpans: view.facadeSpans.filter((span) => !spans.has(span.id) && segmentInReach(span)),
    rooms: view.rooms.filter((other) => other.id !== room.id && !isVoidRoom(other) && (other.polygon ?? []).some(inReach)),
    furniture: view.furniture.filter((item) => !furniture.has(item.entityId) && inReach(item.transform.position)),
    stairs: view.stairs.filter((stair) => !stairs.has(stair.id) && inReach(stair.position)),
  };
}
/** Portée du contexte autour d'une pièce vue de l'intérieur. */
export const CONTEXT_REACH_M = 4;

/** LA FACE D'UN MUR TOURNÉE VERS LA PIÈCE : « front » (normale gauche du segment départ → fin, la
 *  face +Z de WallMesh) ou « back ». `null` quand le mur ne borde pas la pièce. Même règle que la
 *  découpe côté caméra (RoomCutWall.tsx). */
export function roomFacingSide(wall: Pick<Wall,'start'|'end'|'thickness'|'estimatedThickness'>, room: Room, unit: PlanUnit): 'front'|'back'|null {
  return roomBoundary(wall, room, unit)?.side ?? null;
}
/** Distance from a rotated furniture footprint to the finished face, in metres. */
export function furnitureWallDistances(entity: ResolvedEntity, walls: Wall[]) {
  if (!entity.position || !entity.nominalDimensions || !entity.scale) return [];
  const {position:p,nominalDimensions:d,scale:s}=entity, r=entity.rotationZ??0;
  return walls.filter(w=>!entity.levelId||!w.levelId||w.levelId===entity.levelId).map(w=>{
    const dx=w.end.x-w.start.x,dy=w.end.y-w.start.y,length=Math.hypot(dx,dy);
    if (!length) return null;
    const nx=-dy/length,ny=dx/length;
    const projection=((p.x-w.start.x)*dx+(p.y-w.start.y)*dy)/(length*length);
    if(projection<0||projection>1)return null;
    const support=Math.abs(nx*Math.cos(r)+ny*Math.sin(r))*d.width*s.x/2+Math.abs(-nx*Math.sin(r)+ny*Math.cos(r))*d.depth*s.y/2;
    const distance=toMeters(Math.abs((p.x-w.start.x)*nx+(p.y-w.start.y)*ny)-(w.thickness??w.estimatedThickness??0)/2,entity.unit)-support;
    return {id:w.id,distance};
  }).filter((v):v is {id:string;distance:number}=>v!==null).sort((a,b)=>a.distance-b.distance).slice(0,3);
}

/** The underside of the existing next-floor slab is the interior ceiling. Its geometry,
 * openings and status are unchanged; no cap is invented for areas without a slab. */
export function ceilingSlabLevels(levels:Level[],visible:ReadonlySet<string>):ReadonlySet<string> {
 const result=new Set(visible),sorted=[...levels].sort((a,b)=>toMeters(a.elevationZ,a.unit)-toMeters(b.elevationZ,b.unit));
 for(let i=0;i<sorted.length-1;i++)if(visible.has(sorted[i].id))result.add(sorted[i+1].id);
 return result;
}
