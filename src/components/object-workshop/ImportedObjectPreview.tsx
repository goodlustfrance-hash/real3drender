'use client';
import { useTranslations } from "@/components/i18n/LanguageProvider";

import { useEffect, useRef, type RefObject } from 'react';
import { Canvas, useThree, type ThreeEvent } from '@react-three/fiber';
import { Bounds, OrbitControls, useBounds } from '@react-three/drei';
import { ImportedPartManipulator, type ObjectManipulation } from './ImportedPartManipulator';
import { BoxHelper, Mesh, type Object3D } from 'three';
import { applyImportedEdits, dimensionsOf, type ImportedEdits, type ImportedModel, type ImportedPartEdit } from '@/lib/object-workshop/imported-model';
import { prepareMockupLighting } from '@/lib/mockup/lighting';
import { capturePresentation } from '@/lib/3d/capture-presentation';
import { ProductMockup } from '../3d/ProductMockup';
import { ModelErrorBoundary } from '../3d/FurnitureModel';
import type { ProductRenderView } from '../3d/ProductRenderPanel';

export interface ImportedPreviewProps { showSelection?: boolean; selected: string; mode: ObjectManipulation; onTransform: (patch: ImportedPartEdit) => boolean; recenter: number; onDimensions: (size: ImportedEdits['size']) => void; model: ImportedModel; edits: ImportedEdits; onSelect: (id: string) => void; viewRef: RefObject<ProductRenderView | null>; captureRef: RefObject<(() => Promise<Blob>) | null> }
const isDense = (model: ImportedModel) => model.parts.reduce((sum, part) => sum + (part.mesh.geometry.getAttribute('position')?.count ?? 0), 0) > 500_000;
function Product({ model, edits, onSelect, viewRef, captureRef, onDimensions, selected, mode, onTransform, recenter, showSelection }: ImportedPreviewProps) {
  const { gl, scene, camera, invalidate, size } = useThree(), bounds = useBounds();
  const geometryKey = JSON.stringify(edits.size);
  const gestureUntil=useRef(0);
  useEffect(() => prepareMockupLighting(gl, scene), [gl, scene]);
  useEffect(() => { applyImportedEdits(model, edits); onDimensions(dimensionsOf(model.root)); invalidate(); }, [model, edits, invalidate, onDimensions]);
  useEffect(() => {
    const part = model.parts.find(item => item.id === selected);
    if (!showSelection || !part || edits.parts[selected]?.hidden) return;
    const outline = new BoxHelper(part.mesh, '#d4af37');
    outline.userData.renderHelper = true;
    scene.add(outline);invalidate();
    return () => {scene.remove(outline);outline.dispose();invalidate();};
  }, [model, selected, edits, scene, invalidate, showSelection]);
  useEffect(() => { bounds.refresh(model.root).clip().fit(); invalidate(); }, [model, geometryKey, bounds, invalidate, size.width, size.height, recenter]);
  useEffect(() => {
    viewRef.current = { gl, scene, camera, ready: true };
    // Keep the current canvas resolution for dense objects. Render the latest edits once:
    // an offscreen demand canvas can otherwise still contain an older selection/frame.
    captureRef.current = isDense(model)
      ? () => new Promise<Blob>((resolve, reject) => {
        const helpers: Object3D[] = [];
        scene.traverse(node => { if (node.visible && node.userData.renderHelper) {helpers.push(node);node.visible = false;} });
        try {
          gl.render(scene, camera);
          gl.domElement.toBlob(blob => blob ? resolve(blob) : reject(Error('Capture indisponible')), 'image/png');
        } finally {helpers.forEach(node => {node.visible = true;});invalidate();}
      })
      : async () => (await fetch(capturePresentation(gl, scene, camera, 1600, 'studio').dataUrl)).blob();
    return () => { viewRef.current = null; captureRef.current = null; };
  }, [gl, scene, camera, model, edits, viewRef, captureRef, invalidate]);
  return <><ImportedPartManipulator model={model} selected={selected} value={edits.parts[selected]??{}} mode={mode} onCommit={onTransform} onInteraction={active=>{gestureUntil.current=active?Infinity:performance.now()+200;}}/><primitive object={model.root} dispose={null} onClick={(event: ThreeEvent<MouseEvent>) => {
    if (event.delta > 5 || performance.now()<gestureUntil.current || !(event.object instanceof Mesh) || !event.object.visible) return;
    event.stopPropagation(); const id = event.object.userData.workshopPartId; if (typeof id === 'string') onSelect(id);
  }} /></>;
}
export function ImportedObjectPreview(props: ImportedPreviewProps) {
  const ui = useTranslations();
  const dense = isDense(props.model);
  return <ModelErrorBoundary fallback={<p role="alert">{ui("La vue 3D nécessite l’accélération graphique du navigateur.")}</p>}>
    <Canvas shadows={!dense} camera={{ position: [3,2,4], fov: 40 }} dpr={dense ? 1 : [1,1.5]} frameloop="demand" gl={{ antialias: true, alpha: true, preserveDrawingBuffer: true }}>
      <ambientLight intensity={.7}/><directionalLight position={[4,6,4]} intensity={2.5} castShadow={!dense}/>
      <Bounds margin={1.35} maxDuration={dense ? 0 : 1}><Product {...props}/></Bounds>
      <ProductMockup enabled={!dense} entityId="mockup-product" revision={JSON.stringify(props.edits)}/><OrbitControls makeDefault enableDamping={!dense}/>
    </Canvas>
  </ModelErrorBoundary>;
}
