import type { FurnitureAssetRef, FurniturePlacement, SceneEditOperation } from './types.ts';
import type { Coordinate, PlanUnit } from '../../types/index.ts';
import { convertUnit } from './coordinates.ts';
export interface FurnitureGroup { id:string; name:string; entityIds:string[]; }
export function validFurnitureGroup(g: unknown): g is FurnitureGroup {
 if(!g||typeof g!=='object')return false;const v=g as FurnitureGroup;
 return typeof v.id==='string'&&v.id.startsWith('group-')&&typeof v.name==='string'&&!!v.name.trim()&&v.name.length<=120&&Array.isArray(v.entityIds)&&v.entityIds.length>0&&v.entityIds.length<=50&&v.entityIds.every(id=>typeof id==='string'&&!!id)&&new Set(v.entityIds).size===v.entityIds.length;
}
/** A composition is a batch of ordinary placements, never a separate scene or save format. */
export function kitchenComposition({shape,origin,levelId,roomId,unit,id}:{shape:'straight'|'l';origin:Coordinate;levelId:string;roomId?:string;unit:PlanUnit;id:string}):SceneEditOperation {
 const cells: Array<[string,number,number,number,number]> = shape==='straight'
   ? [['base-60',.3,.3,0,0],['sink-60',.9,.3,0,0],['oven-60',1.5,.3,0,0],['upper-60',.3,.175,0,1.45],['tall-60',2.1,.3,0,0]]
   : [['corner-90',.45,.45,0,0],['sink-60',1.2,.3,0,0],['oven-60',1.8,.3,0,0],['base-60',.3,1.2,-Math.PI/2,0],['tall-60',.3,1.8,-Math.PI/2,0],['upper-60',1.2,.175,0,1.45]];
 const placements: FurniturePlacement[]=cells.map(([key,x,y,rotationZ,elevationZ],i)=>({entityId:`${id}-module-${i}`,entityType:'furniture',assetId:`asset-kitchen-${key}`,levelId,roomId,transform:{position:{x:origin.x+convertUnit(x,'m',unit),y:origin.y+convertUnit(y,'m',unit)},elevationZ:convertUnit(elevationZ,'m',unit),rotationZ,scale:{x:1,y:1,z:1}},provenance:{source:'user',provider:'kitchen-composition'}}));
 return {kind:'review-batch',entityId:id,operations:[...placements.map(placement=>({kind:'furniture-add' as const,placement})),{kind:'furniture-group-set',entityId:id,group:{id,name:shape==='l'?'Cuisine en L':'Cuisine droite',entityIds:placements.map(p=>p.entityId)}}]};
}
export function moveFurnitureGroup(placements:FurniturePlacement[],group:FurnitureGroup,dx:number,dy:number,degrees:number):SceneEditOperation {
 const members=placements.filter(p=>group.entityIds.includes(p.entityId));
 const centre={x:members.reduce((a,p)=>a+p.transform.position.x,0)/members.length,y:members.reduce((a,p)=>a+p.transform.position.y,0)/members.length};
 const radians=degrees*Math.PI/180,c=Math.cos(radians),s=Math.sin(radians);
 return {kind:'review-batch',entityId:group.id,operations:members.map(p=>{const x=p.transform.position.x-centre.x,y=p.transform.position.y-centre.y;return {kind:'furniture-transform',entityId:p.entityId,patch:{position:{x:centre.x+x*c-y*s+dx,y:centre.y+x*s+y*c+dy},rotationZ:p.transform.rotationZ+radians}};})};
}
export function fixedSizeProblem(asset:FurnitureAssetRef|undefined|null,scale:{x:number;y:number;z:number}):string|null {
 return asset?.metadata?.fixedDimensions===true&&[scale.x,scale.y,scale.z].some(v=>Math.abs(v-1)>1e-8)?'Cet appareil a des dimensions fixes. Rétablissez une échelle de 1 avant de le placer ou de le remplacer.':null;
}
