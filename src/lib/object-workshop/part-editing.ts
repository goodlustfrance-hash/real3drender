import { MAX_OBJECT_PARTS, type ObjectDesign, type ObjectPart } from './design.ts';
export interface RemovedPart {part:ObjectPart;index:number}
export function removeObjectPart(design:ObjectDesign,id:string):{design:ObjectDesign;removed:RemovedPart} {
  const index=design.parts.findIndex(part=>part.id===id);
  if(index<0)throw Error('Choisissez une pièce.');
  if(design.parts.length===1)throw Error('Gardez une pièce dans la création. Vous pouvez changer sa forme.');
  return {design:{...design,parts:design.parts.filter(part=>part.id!==id)},removed:{part:structuredClone(design.parts[index]),index}};
}
export function restoreObjectPart(design:ObjectDesign,removed:RemovedPart):ObjectDesign {
  if(design.parts.some(part=>part.id===removed.part.id))return design;
  if(design.parts.length>=MAX_OBJECT_PARTS)throw Error('Vous avez atteint les 32 éléments.');
  const parts=[...design.parts];parts.splice(Math.min(parts.length,removed.index),0,structuredClone(removed.part));return {...design,parts};
}
export function crystalPendant(anchor:ObjectPart,id:string):ObjectPart {
  return {id,name:'Pampille en cristal',shape:'gem',x:anchor.x+anchor.width/2-3,y:anchor.y-12,z:anchor.z+anchor.depth/2-3,width:6,height:12,depth:6,finish:'crystal',materialPreset:'crystal-clear',color:'#ffffff'};
}
