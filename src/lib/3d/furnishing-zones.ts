import type { Coordinate, Room } from '../../types/index.ts';
import { outlineProblem } from './roof-outline.ts';
export interface FurnishingZone { id: string; name: string; levelId: string; polygon: Coordinate[]; }
export function validFurnishingZone(value: unknown): value is FurnishingZone {
  if (!value || typeof value !== 'object') return false;
  const z = value as FurnishingZone;
  return typeof z.id === 'string' && z.id.startsWith('zone-') && typeof z.name === 'string' && z.name.trim().length > 0 && z.name.length <= 120 && typeof z.levelId === 'string' && !!z.levelId && Array.isArray(z.polygon) && z.polygon.length <= 100 && z.polygon.every(p => p && Number.isFinite(p.x) && Number.isFinite(p.y)) && outlineProblem({outline:z.polygon,overhang:0}) === null;
}
export function insideRoom(p: Coordinate, polygon: Coordinate[]): boolean {
  let inside = false;
  for (let i=0,j=polygon.length-1;i<polygon.length;j=i++) {
    const a=polygon[i], b=polygon[j];
    if ((a.y>p.y)!==(b.y>p.y) && p.x<(b.x-a.x)*(p.y-a.y)/(b.y-a.y)+a.x) inside=!inside;
  }
  return inside;
}
export function zoneRoom(z: FurnishingZone): Room {
  const xs=z.polygon.map(p=>p.x), ys=z.polygon.map(p=>p.y), minX=Math.min(...xs), minY=Math.min(...ys), width=Math.max(...xs)-minX, height=Math.max(...ys)-minY;
  let position={x:minX+width/2,y:minY+height/2};
  if (!insideRoom(position,z.polygon)) {
    outer: for(let y=1;y<40;y++)for(let x=1;x<40;x++){const p={x:minX+width*x/40,y:minY+height*y/40};if(insideRoom(p,z.polygon)){position=p;break outer;}}
  }
  return {confidence:0,id:z.id,name:`${z.name} (zone manuelle)`,levelId:z.levelId,type:'other',polygon:z.polygon,position,dimensions:{width,height},estimatedArea:Math.abs(z.polygon.reduce((a,p,i)=>{const q=z.polygon[(i+1)%z.polygon.length];return a+p.x*q.y-q.x*p.y;},0)/2),provenance:{source:'user',provider:'furnishing-zone'}};
}
