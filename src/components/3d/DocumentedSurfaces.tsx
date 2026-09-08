'use client';
import { useEffect, useMemo } from 'react';
import { ExtrudeGeometry, Path, Shape } from 'three';
import { validDocumentedSurface, type DocumentedSurface } from '@/lib/3d/documented-surfaces';
import { toMeters } from '@/lib/3d/coordinates';
import { surfaceMaterial } from './materials';
import { findMaterialDefinition } from '@/lib/3d/material-catalog';
import type { PlanUnit } from '@/types';
function Surface({surface:s,unit}:{surface:DocumentedSurface;unit:PlanUnit}) {
 const geometry=useMemo(()=>{
  const shape=new Shape();s.polygon.forEach((v,i)=>{if(i===0)shape.moveTo(toMeters(v.x,unit),toMeters(v.y,unit));else shape.lineTo(toMeters(v.x,unit),toMeters(v.y,unit));});shape.closePath();
  for(const polygon of s.holes??[]){const hole=new Path();polygon.forEach((v,i)=>{if(i===0)hole.moveTo(toMeters(v.x,unit),toMeters(v.y,unit));else hole.lineTo(toMeters(v.x,unit),toMeters(v.y,unit));});hole.closePath();shape.holes.push(hole);}
  return new ExtrudeGeometry(shape,{depth:s.thickness,bevelEnabled:false});
 },[s,unit]);
 useEffect(()=>()=>geometry.dispose(),[geometry]);
 const definition=findMaterialDefinition(s.presentationMaterialId??'paint-warm-white');
 return <mesh name={s.id} geometry={geometry} rotation={[Math.PI/2,0,0]} position={[0,s.elevationZ,0]} receiveShadow castShadow={s.kind!=='vegetated-zone'} material={definition?surfaceMaterial(definition):undefined} userData={{entityType:s.kind==='vegetated-zone'?'site-vegetated-zone':'roof',levelId:s.levelId,documentedKind:s.kind,label:s.label,evidence:s.evidence,presentationMaterialOnly:true}} />;
}
export function DocumentedSurfaces({surfaces,unit}:{surfaces:DocumentedSurface[];unit:PlanUnit}) {
 return <group name="documented-surfaces">{surfaces.filter(validDocumentedSurface).map(s=><Surface key={s.id} surface={s} unit={unit}/>)}</group>;
}
