'use client';
import { useEffect,useState,useMemo } from 'react';
import { BufferGeometry,Float32BufferAttribute } from 'three';
import type { Coordinate } from '@/types';
/** Orange contours are resolution previews, never reconstructed architecture. */
export function ArchitecturalResolutionHighlight(){
 const [preview,setPreview]=useState<{footprint:Coordinate[];host:Coordinate[];z:number}|null>(null);
 useEffect(()=>{const listener=(event:Event)=>setPreview((event as CustomEvent).detail);window.addEventListener('architecture-resolution-preview',listener);return()=>window.removeEventListener('architecture-resolution-preview',listener);},[]);
 const geometries=useMemo(()=>preview?[preview.footprint,preview.host].map(p=>new BufferGeometry().setAttribute('position',new Float32BufferAttribute(p.flatMap(v=>[v.x,preview.z+.03,v.y]),3))):[],[preview]);
 useEffect(()=>()=>geometries.forEach(g=>g.dispose()),[geometries]);
 return <group name="resolution-preview" userData={{presentationOnly:true}}>{geometries.map((geometry,i)=><lineLoop key={i} geometry={geometry} renderOrder={1000}><lineBasicMaterial color={i?'#00bfff':'#ff8c00'} depthTest={false}/></lineLoop>)}</group>;
}
