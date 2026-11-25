'use client';
import { useEffect, useMemo } from 'react';
import { ExtrudeGeometry, Path, Shape } from 'three';
import { validDocumentedSurface, type DocumentedSurface } from '@/lib/3d/documented-surfaces';
import { toMeters } from '@/lib/3d/coordinates';
import { surfaceMaterial } from './materials';
import { findMaterialDefinition } from '@/lib/3d/material-catalog';
import type { PlanUnit } from '@/types';
import type { SceneSelection, SurfaceMaterialOverride } from '@/lib/3d/types';
import type { ThreeEvent } from '@react-three/fiber';
import { sceneMaterial } from './materials';
function Surface({surface:s,unit,selected=false,onSelect,materialId,override}:{surface:DocumentedSurface;unit:PlanUnit;selected?:boolean;onSelect?:(selection:SceneSelection)=>void;materialId?:string;override?:SurfaceMaterialOverride}) {
 const geometry=useMemo(()=>{
  const shape=new Shape();s.polygon.forEach((v,i)=>{if(i===0)shape.moveTo(toMeters(v.x,unit),toMeters(v.y,unit));else shape.lineTo(toMeters(v.x,unit),toMeters(v.y,unit));});shape.closePath();
  for(const polygon of s.holes??[]){const hole=new Path();polygon.forEach((v,i)=>{if(i===0)hole.moveTo(toMeters(v.x,unit),toMeters(v.y,unit));else hole.lineTo(toMeters(v.x,unit),toMeters(v.y,unit));});hole.closePath();shape.holes.push(hole);}
  return new ExtrudeGeometry(shape,{depth:s.thickness,bevelEnabled:false});
 },[s,unit]);
 useEffect(()=>()=>geometry.dispose(),[geometry]);
 const definition=findMaterialDefinition(materialId??s.presentationMaterialId??'paint-warm-white');
 // Sélectionnable comme toute surface (ticket « MATÉRIAUX ») : un toit documenté reçoit son revêtement.
 const material=useMemo(()=>{
  const base=definition && (materialId || override || !selected) ? surfaceMaterial(definition,override) : selected ? sceneMaterial('room-selected') : sceneMaterial('roof');
  if(s.kind!=='vegetated-zone')return base;
  // Thin documentary ground finishes overlay the terrain. Bias only their raster depth;
  // keep the measured elevation and geometry for editing and physical rendering.
  const overlay=base.clone();overlay.polygonOffset=true;overlay.polygonOffsetFactor=-1;overlay.polygonOffsetUnits=-2;return overlay;
 },[selected,definition,materialId,override,s.kind]);
 useEffect(()=>()=>{if(s.kind==='vegetated-zone')material.dispose();},[material,s.kind]);
 const pick=onSelect?(event:ThreeEvent<MouseEvent>)=>{event.stopPropagation();onSelect({entityId:s.id,entityType:'surface',levelId:s.levelId,surfaceKind:s.kind==='roof-terrace'?'roof-terrace':s.kind==='vegetated-zone'?'lawn':'roof'});}:undefined;
 return <mesh name={s.id} geometry={geometry} rotation={[Math.PI/2,0,0]} position={[0,s.elevationZ,0]} receiveShadow castShadow={s.kind!=='vegetated-zone'} onClick={pick} material={material} userData={{entityType:s.kind==='vegetated-zone'?'site-vegetated-zone':'roof',levelId:s.levelId,documentedKind:s.kind,label:s.label,evidence:s.evidence,presentationMaterialOnly:true}} />;
}
export function DocumentedSurfaces({surfaces,unit,selection,onSelect,surfaceMaterials,materialOverrides}:{surfaces:DocumentedSurface[];unit:PlanUnit;selection?:SceneSelection|null;onSelect?:(selection:SceneSelection)=>void;surfaceMaterials?:Record<string,string>;materialOverrides?:Record<string,SurfaceMaterialOverride>}) {
 return <group name="documented-surfaces">{surfaces.filter(validDocumentedSurface).map(s=><Surface key={s.id} surface={s} unit={unit} selected={selection?.entityType==='surface'&&selection.entityId===s.id} onSelect={onSelect} materialId={surfaceMaterials?.[s.id]} override={materialOverrides?.[s.id]}/>)}</group>;
}
