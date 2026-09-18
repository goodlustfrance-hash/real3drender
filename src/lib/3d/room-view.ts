import type { Coordinate, PlanUnit, Room, Wall, Level } from '../../types/index.ts';
import type { LevelView, ResolvedEntity } from './types.ts';
import { toMeters } from './coordinates.ts';
import { insideRoom } from './furnishing-zones.ts';
import { furnitureInRoom } from './workshop-room.ts';

export function pointSegmentDistance(p: Coordinate, a: Coordinate, b: Coordinate): number {
  const dx=b.x-a.x, dy=b.y-a.y;
  const t=Math.max(0,Math.min(1,((p.x-a.x)*dx+(p.y-a.y)*dy)/(dx*dx+dy*dy||1)));
  return Math.hypot(p.x-a.x-t*dx,p.y-a.y-t*dy);
}
/** Only view arrays change. Wall/opening geometry and all source identities remain intact. */
export function isolateRoomView(view: LevelView, room: Room, unit: PlanUnit): LevelView {
  if (room.levelId && view.level.id !== room.levelId) return {...view,walls:[],rooms:[],furniture:[],facadeSpans:[],stairs:[]};
  const polygon=room.polygon;
  if (!polygon || polygon.length<3) return view;
  const near=(p:Coordinate)=>insideRoom(p,polygon)||polygon.some((a,i)=>toMeters(pointSegmentDistance(p,a,polygon[(i+1)%polygon.length]),unit)<.25);
  const bounds=(segment:{start:Coordinate;end:Coordinate;thickness?:number;estimatedThickness?:number})=>polygon.some(p=>toMeters(pointSegmentDistance(p,segment.start,segment.end),unit)<=toMeters(segment.thickness??segment.estimatedThickness??0,unit)/2+.15)||near({x:(segment.start.x+segment.end.x)/2,y:(segment.start.y+segment.end.y)/2});
  // Les BAIES DE FAÇADE qui bordent la pièce restent visibles : elles la ferment. Les retirer toutes
  // montrait le séjour, le coin feu et la suite parentale comme des boîtes à trois murs, ouvertes
  // sur le vide du côté de leur baie vitrée.
  return {...view,rooms:view.rooms.filter(r=>r.id===room.id),walls:view.walls.filter(({wall:w})=>bounds(w)),furniture:view.furniture.filter(p=>furnitureInRoom(p,room,view.rooms)),stairs:view.stairs.filter(s=>near(s.position)),facadeSpans:view.facadeSpans.filter(span=>bounds(span))};
}

/** LA FACE D'UN MUR TOURNÉE VERS LA PIÈCE : « front » (normale gauche du segment départ → fin, la
 *  face +Z de WallMesh) ou « back ». `null` quand le mur ne borde pas la pièce d'un seul côté.
 *  Même test que la découpe côté caméra (RoomCutWall.tsx). */
export function roomFacingSide(wall: Pick<Wall,'start'|'end'|'thickness'|'estimatedThickness'>, room: Room, unit: PlanUnit): 'front'|'back'|null {
  if (!room.polygon || room.polygon.length < 3) return null;
  const mid={x:(wall.start.x+wall.end.x)/2,y:(wall.start.y+wall.end.y)/2};
  const dx=wall.end.x-wall.start.x,dy=wall.end.y-wall.start.y,len=Math.hypot(dx,dy)||1;
  const nx=-dy/len,ny=dx/len;
  const step=(wall.thickness??wall.estimatedThickness??0)/2+.12/toMeters(1,unit);
  const left=insideRoom({x:mid.x+nx*step,y:mid.y+ny*step},room.polygon);
  const right=insideRoom({x:mid.x-nx*step,y:mid.y-ny*step},room.polygon);
  if (left===right) return null;
  return left ? 'front' : 'back';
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
