'use client';
import { useEffect, useMemo } from 'react';
import { DoubleSide } from 'three';
import type { CanonicalElement } from '@/lib/architecture/canonical-elements';
import { canonicalSurfaceGeometry } from '@/lib/3d/canonical-surface-geometry';
import { resolveArchitecturalHost } from '@/lib/architecture/host-resolution';
import { CanonicalPlanting } from './CanonicalPlanting';
import { WaterFeatureMesh } from './WaterFeatureMesh';

function Element({element}:{element:CanonicalElement}) {
 const built=useMemo(()=>canonicalSurfaceGeometry(element),[element]);
 useEffect(()=>()=>built?.geometry.dispose(),[built]);
 if(!built)return null;
 const planted=element.type==='VegetationZone'||element.type==='Planter';
 return <group><mesh name={element.id} geometry={built.geometry} receiveShadow userData={{entityId:element.id,entityType:'canonical-element',architecturalType:element.type,sourceRefs:element.sourceRefs,partial:built.partial,presentationMaterialOnly:true}}>
  <meshStandardMaterial side={DoubleSide} color={built.water?'#468d9c':planted?'#60764c':'#dedbd1'} roughness={built.water?.2:.9}/>
 </mesh>{planted&&<CanonicalPlanting element={element}/>}</group>;
}
export function CanonicalElements({elements,hosts=[]}:{elements:CanonicalElement[];hosts?:CanonicalElement[]}) {
 return <group name="canonical-elements">{elements.map(input=>{const element=['WaterFeature','SwimmingPool','Planter','VegetationZone'].includes(input.type)&&!Number.isFinite(input.dimensions.elevation)?resolveArchitecturalHost(input,[...elements,...hosts]):input;return element.waterFeature?<WaterFeatureMesh key={element.id} element={element}/>:<Element key={element.id} element={element}/>;})}</group>;
}
