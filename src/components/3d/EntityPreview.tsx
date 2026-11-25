"use client";
import { useTranslations } from "@/components/i18n/LanguageProvider";

import { Suspense } from 'react';
import { Canvas } from '@react-three/fiber';
import { Bounds, OrbitControls } from '@react-three/drei';
import type { FurnitureFinish, FurnitureAssetRef, FurniturePlacement } from '@/lib/3d/types';
import type { Opening, PlanUnit } from '@/types';
import { FurnitureMesh } from './FurnitureMesh';
import { JoineryMesh } from './JoineryMesh';
import { openingDisplayFrame } from '@/lib/3d/joinery-representation';
import { toMeters } from '@/lib/3d/coordinates';
const ignore=()=>{};
export function EntityPreview({placement,catalog,opening,unit,variant,openingColor,finish}:{finish?:FurnitureFinish;openingColor?:string;placement?:FurniturePlacement;catalog:FurnitureAssetRef[];opening?:Opening;unit:PlanUnit;variant?:string}) {
  const ui = useTranslations();

 const joinery=opening?openingDisplayFrame(opening,toMeters(opening.width??opening.estimatedWidth??0,unit),toMeters(opening.height??0,unit)):null;
 if(!placement&&!joinery&&opening) return <figure className="context-opening-preview"><svg viewBox="0 0 200 130" role="img" aria-label={ui("Aperçu du percement sélectionné")}><rect x="65" y="10" width="70" height="105" fill={openingColor??'#bd836b'} fillOpacity=".2" stroke="#8a8178"/></svg><figcaption>{ui("Percement · détail de menuiserie non documenté")}</figcaption></figure>;
 if(!placement&&!joinery)return null;
 const isolated=placement?{...placement,transform:{...placement.transform,position:{x:0,y:0},elevationZ:0,rotationZ:0}}:undefined;
 return <div className="context-preview" aria-label={ui("Aperçu de l’objet sélectionné")}>
  <Canvas camera={{position:[3,2.3,4],fov:40}} dpr={1} frameloop="demand">
   <color attach="background" args={['#ece9e3']}/><ambientLight intensity={1.7}/><directionalLight position={[3,5,4]} intensity={2}/>
   <Suspense fallback={null}><Bounds fit clip observe margin={1.3}>
    {isolated&&<FurnitureMesh placement={isolated} catalog={catalog} unit={unit} isSelected={false} onSelect={ignore} variantId={variant} finish={finish}/>}
    {joinery&&<JoineryMesh color={openingColor} model={joinery} selected={false} onSelect={ignore}/>}
   </Bounds></Suspense><OrbitControls makeDefault enableZoom={false} enablePan={false}/>
  </Canvas>
 </div>;
}
