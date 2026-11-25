import type { FurnitureFinish } from './types';
import { findMaterialDefinition } from './material-catalog.ts';

export function isFurnitureFinish(value:unknown):value is FurnitureFinish {
  if(!value||typeof value!=='object'||Array.isArray(value))return false;
  const v=value as Record<string,unknown>;
  if(Object.keys(v).some(k=>!['materialId','color','roughness','scale','rotationDegrees'].includes(k)))return false;
  if(v.materialId!==undefined&&(typeof v.materialId!=='string'||!findMaterialDefinition(v.materialId)))return false;
  if(v.color!==undefined&&(typeof v.color!=='string'||!/^#[0-9a-f]{6}$/i.test(v.color)))return false;
  return ([['roughness',0,1],['scale',.1,12],['rotationDegrees',-180,180]] as const).every(([key,min,max])=>v[key]===undefined||(typeof v[key]==='number'&&Number.isFinite(v[key])&&(v[key] as number)>=min&&(v[key] as number)<=max));
}
export function isFurnitureFinishMap(value:unknown):value is Record<string,FurnitureFinish> {
  return !!value&&typeof value==='object'&&!Array.isArray(value)&&Object.entries(value).every(([id,finish])=>id.length>0&&id.length<256&&isFurnitureFinish(finish));
}
