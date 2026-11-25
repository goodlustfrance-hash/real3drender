'use client';
import { useTranslations } from "@/components/i18n/LanguageProvider";

import { useEffect, useMemo, useRef, useState, type MutableRefObject } from 'react';
import { Canvas, useThree, type ThreeEvent } from '@react-three/fiber';
import { Bounds, OrbitControls, useBounds } from '@react-three/drei';
import { BoxHelper, Matrix3, Mesh, Vector3 } from 'three';
import { DecalManipulator } from '../3d/DecalManipulator';
import { prepareMockupLighting } from '@/lib/mockup/lighting';
import { surfaceDecal } from '@/lib/3d/surface-decal';
import type { ObjectDesign } from '@/lib/object-workshop/design';
import type { GraphicDecal } from '@/lib/object-workshop/graphics';
import { buildObjectDesign, disposeObjectDesign } from '@/lib/object-workshop/geometry';
import { createGraphicDecals, decalAtHit, loadGraphicCanvases, updateGraphicMaterials, type GraphicCanvases } from '@/lib/object-workshop/graphic-materials';
import { ModelErrorBoundary } from '@/components/3d/FurnitureModel';
import { ProductMockup } from '../3d/ProductMockup';
import { capturePresentation } from '@/lib/3d/capture-presentation';
import type { ProductRenderView } from '../3d/ProductRenderPanel';
import type { BrandingTool } from './GraphicTools';

export type ObjectCapture = () => Promise<Blob>;
interface PreviewProps {selectedId?:string;renderViewRef?:MutableRefObject<ProductRenderView|null>;mockup?:boolean;design:ObjectDesign;onSelect:(id:string)=>void;captureRef:MutableRefObject<ObjectCapture|null>;branding?:BrandingTool;onDecal?:(id:string,decal:GraphicDecal)=>void}
function Model({design,selectedId,onSelect,captureRef,branding,onDecal,canvases,ready,renderViewRef}:PreviewProps&{canvases:GraphicCanvases;ready:boolean}) {
  const geometryKey=JSON.stringify({...design,references:undefined,graphics:undefined,parts:design.parts.map(part=>({...part,texture:undefined,decals:undefined,colorReference:undefined,materialPreset:undefined,color:'#ffffff',finish:'plastic'}))});
  const geometryDesign=useMemo(()=>JSON.parse(geometryKey) as ObjectDesign,[geometryKey]);
  const model=useMemo(()=>buildObjectDesign(geometryDesign),[geometryDesign]);
  const selection=useMemo(()=>{const target=model.children.find(p=>p.userData.partId===selectedId);if(!target)return null;model.updateMatrixWorld(true);const helper=new BoxHelper(target,0xb89961);helper.userData.renderHelper=true;helper.raycast=()=>{};helper.material.depthTest=false;helper.material.transparent=true;helper.material.opacity=.65;return helper;},[model,selectedId]);
  useEffect(()=>()=>{selection?.geometry.dispose();selection?.material.dispose();},[selection]);
  const decalKey=JSON.stringify({...design,references:undefined,parts:design.parts.map(part=>({...part,texture:undefined,colorReference:undefined,materialPreset:undefined,color:'#ffffff',finish:'plastic'}))});
  const decalDesign=useMemo(()=>JSON.parse(decalKey) as ObjectDesign,[decalKey]);
  const decals=useMemo(()=>createGraphicDecals(model,decalDesign,canvases),[model,decalDesign,canvases]);
  const cursor=useRef<Mesh>(null);
  const {gl,scene,camera,invalidate,size}=useThree();
  const bounds=useBounds();
  useEffect(()=>prepareMockupLighting(gl,scene,.35),[gl,scene]);
  const editable=useMemo(()=>{
    if(branding?.active||!branding?.editingId)return null;
    const part=design.parts.find(p=>p.decals?.some(d=>d.id===branding.editingId)),entry=part?.decals?.find(d=>d.id===branding.editingId);
    const target=model.children.find(n=>n.userData.partId===part?.id),decal=decals.children.find(n=>n.userData.decalId===entry?.id);
    const asset=entry?design.graphics?.[entry.assetId]:undefined;
    if(!part||!entry||!asset||!(target instanceof Mesh)||!(decal instanceof Mesh))return null;
    const dimensions=new Vector3(part.width,part.height,part.depth).multiplyScalar(.01),edge=Math.max(...dimensions.toArray());
    const position=target.localToWorld(new Vector3(...entry.position).multiply(dimensions));
    const normal=new Vector3(...entry.normal).divide(dimensions).normalize().applyMatrix3(new Matrix3().getNormalMatrix(target.matrixWorld)).normalize();
    const fit=surfaceDecal(target,position,normal,entry.size[0]*edge,asset.width/asset.height,entry.rotation);fit.geometry.dispose();
    return {part,entry,target,decal,position:fit.position,normal,width:fit.width,aspect:asset.width/asset.height,dimensions,edge};
  },[branding,design,model,decals]);
  useEffect(()=>{if(renderViewRef)renderViewRef.current={gl,scene,camera,ready};return()=>{if(renderViewRef)renderViewRef.current=null;};},[gl,scene,camera,ready,renderViewRef]);
  useEffect(()=>{bounds.refresh(model).clip().fit();invalidate();},[bounds,model,size.width,size.height,invalidate]);
  useEffect(()=>()=>disposeObjectDesign(model),[model]);
  useEffect(()=>()=>disposeObjectDesign(decals),[decals]);
  useEffect(()=>{updateGraphicMaterials(model,design,canvases);invalidate();},[model,design,canvases,invalidate]);
  useEffect(()=>{if(cursor.current)cursor.current.visible=false;invalidate();},[branding?.active,invalidate]);
  useEffect(()=>{
    captureRef.current=()=>new Promise((resolve,reject)=>{if(!ready){reject(Error('Attendez le chargement des motifs et logos avant l’export.'));return;}try{const frame=capturePresentation(gl,scene,camera,2048,'studio');fetch(frame.dataUrl).then(r=>r.blob()).then(resolve,reject);}catch(e){reject(e);}});
    return ()=>{captureRef.current=null;};
  },[gl,scene,camera,captureRef,ready,design]);
  const click=(e:ThreeEvent<MouseEvent>)=>{
    if(e.delta>4||!(e.object instanceof Mesh))return;e.stopPropagation();
    const part=design.parts.find(p=>p.id===e.object.userData.partId);if(!part)return;onSelect(part.id);
    const asset=branding?.active?design.graphics?.[branding.assetId]:undefined;
    if(asset&&branding&&e.face&&onDecal)onDecal(part.id,decalAtHit(part,e.object,e.point,e.face.normal,{...branding,aspect:asset.width/asset.height}));
  };
  return <>{selection&&<primitive object={selection}/>}<primitive object={model} onClick={click} onPointerMove={(e:ThreeEvent<PointerEvent>)=>{if(!branding?.active||!cursor.current)return;cursor.current.visible=true;cursor.current.position.copy(e.point);invalidate();}} onPointerLeave={()=>{if(cursor.current)cursor.current.visible=false;invalidate();}}/><primitive object={decals}/>{editable&&<DecalManipulator target={editable.target} decal={editable.decal} position={editable.position} normal={editable.normal} width={editable.width} aspect={editable.aspect} rotation={editable.entry.rotation} onCommit={value=>onDecal?.(editable.part.id,{...editable.entry,rotation:value.rotation,position:editable.target.worldToLocal(value.position.clone()).divide(editable.dimensions).toArray(),size:[value.width/editable.edge,value.width/editable.edge/editable.aspect,editable.entry.size[2]]})}/>}<mesh ref={cursor} visible={false} raycast={()=>{}} userData={{renderHelper:true}}><sphereGeometry args={[.008,12,8]}/><meshBasicMaterial color="#e3a647" depthTest={false}/></mesh></>;
}
const EMPTY_CANVASES:GraphicCanvases={};
export function ObjectPreview(props:PreviewProps) {
  const ui = useTranslations();
  const graphicsKey=JSON.stringify(props.design.graphics??{});
  const [loaded,setLoaded]=useState<{key:string;canvases:GraphicCanvases}|null>(null),[failure,setFailure]=useState<{key:string;message:string}|null>(null);
  useEffect(()=>{const controller=new AbortController();loadGraphicCanvases({graphics:JSON.parse(graphicsKey)},controller.signal).then(canvases=>{if(!controller.signal.aborted)setLoaded({key:graphicsKey,canvases});}).catch(e=>{if(!controller.signal.aborted)setFailure({key:graphicsKey,message:e instanceof Error?e.message:'Chargement des motifs impossible.'});});return()=>controller.abort();},[graphicsKey]);
  const ready=loaded?.key===graphicsKey,error=failure?.key===graphicsKey?failure.message:null;
  return <ModelErrorBoundary fallback={<p role="alert">{ui("La vue 3D n’a pas pu démarrer. Essayez un navigateur avec l’accélération graphique activée.")}</p>}>
    {error&&<p role="alert" style={{position:'absolute',zIndex:2,background:'#fff',padding:12}}>{error}</p>}
    {!ready&&!error&&<p role="status" style={{position:'absolute',zIndex:2,background:'#fff',padding:12}}>{ui("Préparation des motifs…")}</p>}
    <Canvas shadows camera={{position:[3,1.8,5],fov:40}} dpr={[1,1.5]} frameloop="demand" gl={{preserveDrawingBuffer:true,antialias:true,alpha:true}}>
      <color attach="background" args={['#ebe6dc']}/><ProductMockup enabled={!!props.mockup&&!!ready} revision={JSON.stringify(props.design.parts.map(p=>[p.id,p.width,p.height,p.depth,p.shape,p.points,p.x,p.y,p.z,p.decals]))}/><ambientLight intensity={.22}/>
      <directionalLight position={[4,7,4]} intensity={1.8} castShadow shadow-mapSize={[1024,1024]} shadow-normalBias={.005}/><directionalLight position={[-4,3,-2]} intensity={.5}/>
      {!props.mockup&&<mesh rotation={[-Math.PI/2,0,0]} position={[0,-.002,0]} receiveShadow userData={{renderHelper:true}}><planeGeometry args={[100,100]}/><meshStandardMaterial color="#ebe6dc" roughness={1}/></mesh>}
      <Bounds margin={1.12}><Model {...props} ready={ready} canvases={ready?loaded.canvases:EMPTY_CANVASES}/></Bounds>
      <OrbitControls makeDefault enablePan={false} enabled={!props.branding?.active}/>
    </Canvas>
  </ModelErrorBoundary>;
}
