"use client";
import { forwardRef, useImperativeHandle } from "react";
import { capturePanorama } from "@/lib/3d/capture-panorama";
import { captureGeometryGuides } from "@/lib/3d/capture-guides";
import type { GeometryGuides, GUIDE_CLASSES } from "@/lib/render/geometry-lock";
import { useProgress } from "@react-three/drei";
import { capturePresentation } from "@/lib/3d/capture-presentation";
import { useStore } from "@react-three/fiber";

export interface CapturedFrame { dataUrl: string; width: number; height: number; geometryGuides?: GeometryGuides; metadata?: {mode:string;calculationMs:number}; }
export interface SceneCaptureHandle { capturePanorama(position: { x: number; y: number; z: number }, signal: AbortSignal): string; captureFrame(named?: Record<string, keyof typeof GUIDE_CLASSES>, longEdge?: number, quality?: "studio" | "presentation", guides?: boolean): Promise<CapturedFrame | null>; }

// Capture de référence pour le rendu photoréaliste (étape "ImageRenderProvider", point 6) :
// gl.domElement.toDataURL() ne lit QUE les pixels déjà composités dans le framebuffer WebGL —
// jamais les panneaux HTML (EntityPropertiesPanel, SceneActionBar, marqueurs <Html> de
// WallMesh/FurnitureMesh), qui vivent dans une couche DOM entièrement séparée du <canvas>. Un
// gl.render() explicite juste avant la lecture garantit que le framebuffer reflète bien la caméra
// ACTIVE au moment du clic (pas une frame partiellement à jour) ; `Canvas` doit être configuré
// avec `gl={{ preserveDrawingBuffer: true }}` (voir Real3DScene.tsx) pour que toDataURL() ne
// renvoie jamais une image vide selon le navigateur/moment de lecture. JPEG (pas PNG) : une
// photographie n'a pas besoin de canal alpha, et le payload transmis au provider reste
// nettement plus léger (voir le rapport d'étape sur client_max_body_size).
export const SceneCapture = forwardRef<SceneCaptureHandle, object>(function SceneCapture(_props, ref) {
  const store = useStore();
  useImperativeHandle(ref, () => ({
    capturePanorama(position, signal) { const { gl, scene } = store.getState(); return capturePanorama(gl, scene, position, signal); },
    async captureFrame(named, longEdge = 2048, quality = "studio", guides = true) {
      const deadline=Date.now()+15_000;
      while(useProgress.getState().active && Date.now()<deadline) await new Promise(resolve=>setTimeout(resolve,50));
      if(useProgress.getState().active) throw new Error("Les matériaux sont encore en chargement");
      const { gl, scene, camera, size } = store.getState();
      if (size.width === 0 || size.height === 0) return null;
      await gl.compileAsync(scene,camera);
      const capture=capturePresentation(gl,scene,camera,longEdge,quality);
      // Both passes run synchronously on this same scene and camera after assets are loaded.
      const geometryGuides = guides ? captureGeometryGuides(gl, scene, camera, named) : undefined;
      return {...capture,geometryGuides};
    },
  }), [store]);
  return null;
});
