'use client';
import { useMemo } from 'react';
import type { CanonicalElement } from '@/lib/architecture/canonical-elements';
import { containsPoint } from '@/lib/architecture/host-resolution';
/** Decorative foliage is explicitly separate from the documentary planted footprint. */
export function CanonicalPlanting({element}:{element:CanonicalElement}) {
 const points=useMemo(()=>{
  const polygon=element.geometry!.footprint,xs=polygon.map(p=>p.x),ys=polygon.map(p=>p.y),result:Array<[number,number,number]>=[];
  const minX=Math.min(...xs),maxX=Math.max(...xs),minY=Math.min(...ys),maxY=Math.max(...ys);
  const step=Math.max(.45,Math.sqrt((maxX-minX)*(maxY-minY)/400));
  for(let x=minX+step/2;x<maxX;x+=step)for(let y=minY+step/2;y<maxY;y+=step)if(containsPoint({x,y},polygon)&&!(element.geometry?.holes??[]).some(h=>containsPoint({x,y},h)))result.push([x,element.dimensions.elevation+.16,y]);
  return result;
 },[element]);
 return <group name={`${element.id}:presentation-foliage`} userData={{entityId:element.id,presentationOnly:true,botanicalSpecies:'unknown'}}>{points.map((p,i)=><mesh key={i} position={p} scale={[.22,.2,.22]} castShadow><icosahedronGeometry args={[1,1]}/><meshStandardMaterial color={i%3===0?'#607849':'#49683e'} roughness={1}/></mesh>)}</group>;
}
