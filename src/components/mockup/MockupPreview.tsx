'use client';
import { useTranslations } from "@/components/i18n/LanguageProvider";

import { useEffect, useState, type MutableRefObject } from 'react';
import { Canvas, useThree, type ThreeEvent } from '@react-three/fiber';
import { Bounds, OrbitControls, useBounds } from '@react-three/drei';
import { Box3, Mesh, Vector3, type Group } from 'three';
import { prepareProductMockup } from '@/lib/3d/product-mockup';
import { capturePresentation } from '@/lib/3d/capture-presentation';
import { MOCKUP_ENTITY } from '@/lib/mockup/model';
import { prepareMockupLighting } from '@/lib/mockup/lighting';
import type { ProductRenderView } from '../3d/ProductRenderPanel';
import { ModelErrorBoundary } from '@/components/3d/FurnitureModel';
import { applyMockupDecorations, mockupHit, type MockupDecorations, type MockupHit } from '@/lib/mockup/branding';
import { DecalManipulator, type DecalPlacement } from '../3d/DecalManipulator';

export type MockupAngle = 'perspective' | 'front' | 'side';
export type MockupCapture = () => Promise<Blob>;
interface Props {
  model: Group;
  renderViewRef?:MutableRefObject<ProductRenderView|null>;
  angle: MockupAngle;
  framing: number;
  captureRef: MutableRefObject<MockupCapture | null>;
  onReady: () => void;
  onError: (message: string) => void;
  decorations: MockupDecorations;
  placing: boolean;
  onPick: (hit: MockupHit) => void;
  onInteractionError: (message: string) => void;
  onViewChange: () => void;
  selectedLogo?: string | null;
  onTransform?: (id:string, value:DecalPlacement) => void;
}
function Product({renderViewRef, model, angle, framing, captureRef, onReady, onError, decorations, placing, onPick, onInteractionError,selectedLogo,onTransform}: Props) {
  const {gl, scene, camera, invalidate, size} = useThree(), bounds = useBounds();
  const [logoGroup,setLogoGroup]=useState<Group|null>(null);
  useEffect(()=>{if(renderViewRef)renderViewRef.current={gl,scene,camera,ready:true};return()=>{if(renderViewRef)renderViewRef.current=null;};},[gl,scene,camera,model,renderViewRef]);
  useEffect(() => {
    let restore: (() => void) | undefined;
    let restoreLighting: (() => void) | undefined;
    try {
      // Local studio reflections keep imported metal/glossy materials visible. No remote HDRI.
      restoreLighting = prepareMockupLighting(gl, scene);
      restore = prepareProductMockup(gl, scene, MOCKUP_ENTITY);
      captureRef.current = async () => {
        const frame = capturePresentation(gl, scene, camera, 2048, 'studio');
        return (await fetch(frame.dataUrl)).blob();
      };
      onReady(); invalidate();
    } catch (error) { onError(error instanceof Error ? error.message : 'Aperçu indisponible.'); }
    return () => {
      captureRef.current = null; restore?.();
      restoreLighting?.(); invalidate();
    };
  }, [gl, scene, camera, model, captureRef, onReady, onError, invalidate]);
  useEffect(() => {
    const center = new Box3().setFromObject(model).getCenter(new Vector3());
    camera.position.copy(center).add(new Vector3(...(angle === 'front' ? [0, 0, 4] as const : angle === 'side' ? [4, 0, 0] as const : [3, 2, 3] as const)));
    camera.lookAt(center); camera.updateMatrixWorld(true);
    bounds.refresh(model).clip().fit(); invalidate();
  }, [model, camera, angle, framing, bounds, invalidate]);
  useEffect(() => {
    // Responsive fitting keeps the direction the user chose by orbiting the product.
    bounds.refresh(model).clip().fit(); invalidate();
  }, [model, bounds, size.width, size.height, invalidate]);
  useEffect(() => {
    try {
      const applied = applyMockupDecorations(model, decorations); scene.add(applied.logos); const frame=requestAnimationFrame(()=>setLogoGroup(applied.logos)); invalidate();
      return () => {cancelAnimationFrame(frame);scene.remove(applied.logos); applied.dispose(); invalidate();};
    } catch (error) {onInteractionError(error instanceof Error ? error.message : 'Personnalisation impossible.');}
  }, [model, decorations, scene, invalidate, onInteractionError]);
  const pick = (event: ThreeEvent<MouseEvent>) => {
    if (!placing || event.delta > 4 || !(event.object instanceof Mesh) || !event.face) return;
    event.stopPropagation();
    try {onPick(mockupHit(event.object, event.point, event.face.normal));}
    catch (error) {onInteractionError(error instanceof Error ? error.message : 'Choisissez une autre partie.');}
  };
  const logo=decorations.logos.find(l=>l.id===selectedLogo),target=logo?model.getObjectByProperty('uuid',logo.meshId):null;
  const decal=logoGroup?.children.find(n=>n.userData.decalId===selectedLogo);
  return <><primitive object={model} dispose={null} onClick={pick}/>{!placing&&logo&&target instanceof Mesh&&decal instanceof Mesh&&<DecalManipulator target={target} decal={decal} position={new Vector3(...logo.position)} normal={new Vector3(...logo.normal)} width={logo.width} aspect={logo.artwork.canvas.width/logo.artwork.canvas.height} rotation={logo.rotation*Math.PI/180} onCommit={value=>onTransform?.(logo.id,value)}/>}</>;
}
export function MockupPreview(props: Props) {
  const ui = useTranslations();
  return <ModelErrorBoundary key={props.model.uuid}
    fallback={<p role="alert">{ui("La vue 3D est indisponible. Activez l’accélération graphique de votre navigateur ou essayez un autre appareil.")}</p>}
    onError={error => props.onError(error.message)}>
    <Canvas shadows camera={{position: [3, 2, 3], fov: 38}} dpr={[1, 1.5]} frameloop="demand" gl={{alpha: true, antialias: true}}>
      <Bounds margin={1.35} maxDuration={0}><Product {...props}/></Bounds>
      <OrbitControls makeDefault enablePan={false} enableDamping={false} enabled={!props.placing} onEnd={props.onViewChange}/>
    </Canvas>
  </ModelErrorBoundary>;
}
