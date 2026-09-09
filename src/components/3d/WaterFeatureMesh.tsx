'use client';
import { useEffect, useMemo, useRef } from 'react';
import { DoubleSide, Group, Box3, Vector3, Vector2, Raycaster, Mesh } from 'three';
import { useFrame } from '@react-three/fiber';
import type { CanonicalElement } from '@/lib/architecture/canonical-elements';
import { waterFeatureGeometry } from '@/lib/3d/water-feature-geometry';
export function WaterFeatureMesh({element}:{element:CanonicalElement}) {
 const built=useMemo(()=>waterFeatureGeometry(element),[element]);
 const group=useRef<Group>(null),last=useRef(-Infinity),previous=useRef(''),proof=useRef<{id:string;geometry:boolean;visible:boolean;depthStatus:string;userResolved:boolean}|null>(null);
 useFrame(({scene,camera,clock})=>{
  if(!built||!group.current||clock.elapsedTime-last.current<1)return;last.current=clock.elapsedTime;
  const target=group.current.getObjectByName(`${element.id}:water:0`);if(!target)return;
  const centre=new Box3().setFromObject(target).getCenter(new Vector3()),projected=centre.clone().project(camera);
  let visible=false;
  if(Math.abs(projected.x)<=1&&Math.abs(projected.y)<=1&&projected.z>=-1&&projected.z<=1){
   const ray=new Raycaster();ray.setFromCamera(new Vector2(projected.x,projected.y),camera);const meshes:Mesh[]=[];scene.traverseVisible(o=>{if((o as Mesh).isMesh)meshes.push(o as Mesh);});
   let hit=ray.intersectObjects(meshes,false)[0]?.object;while(hit){if(hit===group.current){visible=true;break;}hit=hit.parent!;}
  }
  proof.current={id:element.id,geometry:true,visible,depthStatus:built.depthStatus,userResolved:!!element.userResolution};
  const signature=JSON.stringify(proof.current);if(signature!==previous.current){previous.current=signature;window.dispatchEvent(new CustomEvent('r3d-waterfeature-visibility',{detail:proof.current}));}
 });
 useEffect(()=>{const report=()=>{if(proof.current)window.dispatchEvent(new CustomEvent('r3d-waterfeature-visibility',{detail:proof.current}));};window.addEventListener('r3d-waterfeature-visibility-request',report);return()=>window.removeEventListener('r3d-waterfeature-visibility-request',report);},[]);
 useEffect(()=>()=>built?.parts.forEach(p=>p.geometry.dispose()),[built]);
 useEffect(()=>()=>{window.dispatchEvent(new CustomEvent('r3d-waterfeature-visibility',{detail:{id:element.id,geometry:false,visible:false}}));},[element.id]);
 if(!built)return null;
 return <group ref={group} name={element.id} userData={{entityId:element.id,entityType:'canonical-water-feature',subtype:element.subtype,sourceRefs:element.sourceRefs,depthStatus:built.depthStatus,elevation:built.elevation}}>
  {built.parts.map((part,i)=><mesh key={i} name={`${element.id}:${part.kind}:${i}`} geometry={part.geometry} receiveShadow castShadow={part.kind!=='water'} userData={{sourceEntityId:element.id,waterFeaturePart:part.kind,presentationProfile:part.presentationProfile??false}}><meshStandardMaterial side={DoubleSide} color={part.kind==='water'?'#318c9f':part.kind==='basin'?'#9bbfc5':'#dedbd1'} roughness={part.kind==='water'?.15:.75} transparent={part.kind==='water'} opacity={part.kind==='water'?.8:1}/></mesh>)}
 </group>;
}
