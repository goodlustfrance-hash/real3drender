import type { FurnitureAssetRef, FurniturePlacement } from './types.ts';
import type { Opening, Wall, PlanUnit } from '../../types/index.ts';
import { toMeters } from './coordinates.ts';
interface Footprint {x:number;y:number;w:number;d:number;angle:number;bottom:number;top:number;}
function overlap(a:Footprint,b:Footprint):boolean {
 if(a.top<=b.bottom+.005||b.top<=a.bottom+.005)return false;
 const axes=[a.angle,a.angle+Math.PI/2,b.angle,b.angle+Math.PI/2];
 return axes.every(angle=>{
  const x=Math.cos(angle),y=Math.sin(angle),distance=Math.abs((a.x-b.x)*x+(a.y-b.y)*y);
  const radius=(r:Footprint)=>Math.abs(Math.cos(r.angle)*x+Math.sin(r.angle)*y)*r.w/2+Math.abs(-Math.sin(r.angle)*x+Math.cos(r.angle)*y)*r.d/2;
  return distance < radius(a)+radius(b)-.008;
 });
}
export function kitchenConflicts(placements:FurniturePlacement[],catalog:FurnitureAssetRef[],walls:Wall[],openings:Opening[],unit:PlanUnit):Array<{entityId:string;message:string}> {
 const result:Array<{entityId:string;message:string}>=[];
 const entries=placements.flatMap(p=>{
  const asset=catalog.find(a=>a.id===p.assetId),n=asset?.nominalDimensions;if(!asset||!n)return [];
  return [{p,asset,box:{x:toMeters(p.transform.position.x,unit),y:toMeters(p.transform.position.y,unit),w:Number(asset.metadata?.carcassWidth??n.width)*p.transform.scale.x,d:Number(asset.metadata?.carcassDepth??n.depth)*p.transform.scale.y,angle:p.transform.rotationZ,bottom:toMeters(p.transform.elevationZ,unit),top:toMeters(p.transform.elevationZ,unit)+n.height*p.transform.scale.z}}];
 });
 for(const {p,asset,box} of entries.filter(e=>e.asset.metadata?.kitchenKind)) {
  for(const wall of walls.filter(w=>!w.levelId||w.levelId===p.levelId)) {
   if(wall.thickness===undefined){result.push({entityId:p.entityId,message:`Épaisseur inconnue du mur ${wall.id} : collision à vérifier.`});continue;}
   const dx=toMeters(wall.end.x-wall.start.x,unit),dy=toMeters(wall.end.y-wall.start.y,unit),angle=Math.atan2(dy,dx);
   const wb={x:toMeters((wall.start.x+wall.end.x)/2,unit),y:toMeters((wall.start.y+wall.end.y)/2,unit),w:Math.hypot(dx,dy),d:toMeters(wall.thickness,unit),angle,bottom:toMeters(wall.baseElevationZ??0,unit),top:toMeters((wall.baseElevationZ??0)+wall.height,unit)};
   if(overlap(box,wb))result.push({entityId:p.entityId,message:`${asset.name} traverse le mur ${wall.id}. Éloignez le module de la face intérieure.`});
   for(const o of openings.filter(o=>o.hostWallId===wall.id&&o.type==='door')) {
    if(o.width===undefined||o.height===undefined){result.push({entityId:p.entityId,message:`Dimensions incomplètes de la porte ${o.id} : passage à vérifier.`});continue;}
    const t=o.positionOnWall??.5,w=toMeters(o.width,unit),bottom=toMeters(o.elevationZ??0,unit);
    const door={x:toMeters(wall.start.x,unit)+dx*t,y:toMeters(wall.start.y,unit)+dy*t,w,d:w*2,angle,bottom,top:bottom+toMeters(o.height,unit)};
    if(overlap(box,door))result.push({entityId:p.entityId,message:`${asset.name} empiète sur le passage de la porte ${o.id}. Gardez le passage et son débattement libres.`});
   }
  }
  for(const other of entries.filter(e=>e.p.entityId!==p.entityId&&e.p.levelId===p.levelId)) {
   // The corner's empty quadrant is circulation space, not cabinetry.
   const occupied=(e:typeof other):Footprint[]=>e.asset.metadata?.kitchenKind==='corner'&&e.p.transform.scale.x===1&&e.p.transform.scale.y===1
    ? [{...e.box,d:.6,x:e.box.x+.15*Math.sin(e.box.angle),y:e.box.y-.15*Math.cos(e.box.angle)},{...e.box,w:.6,d:.3,x:e.box.x-.15*Math.cos(e.box.angle)-.30*Math.sin(e.box.angle),y:e.box.y-.15*Math.sin(e.box.angle)+.30*Math.cos(e.box.angle)}] : [e.box];
   if(occupied({p,asset,box}).some(a=>occupied(other).some(b=>overlap(a,b))))result.push({entityId:p.entityId,message:`${asset.name} chevauche ${other.asset.name}. Alignez leurs bords ou corrigez la hauteur.`});
  }
 }
 return result;
}
