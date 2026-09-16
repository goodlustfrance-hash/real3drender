"use client";
import {abortable,capabilityProblem,checkAbort} from "@/lib/3d/pathtracing/policy";
import { forwardRef, useImperativeHandle } from "react";
import { capturePanorama } from "@/lib/3d/capture-panorama";
import { captureGeometryGuides } from "@/lib/3d/capture-guides";
import type { GeometryGuides, GUIDE_CLASSES } from "@/lib/render/geometry-lock";
import { useProgress } from "@react-three/drei";
import { capturePresentation } from "@/lib/3d/capture-presentation";
import { useStore } from "@react-three/fiber";

export interface CapturedFrame { dataUrl: string; width: number; height: number; geometryGuides?: GeometryGuides; metadata?: {mode:string;calculationMs:number}; }
export interface SceneCaptureHandle { inspectPath(signal:AbortSignal):Promise<unknown>; capturePath(canvas:HTMLCanvasElement,settings:import("@/lib/3d/pathtracing/policy").PathSettings,signal:AbortSignal,progress:(p:import("@/lib/3d/pathtracing/policy").PathProgress)=>void,sky:{color:string;intensity:number}): Promise<Awaited<ReturnType<typeof import("@/lib/3d/pathtracing/export").exportPathTracing>>>; capturePanorama(position: { x: number; y: number; z: number }, signal: AbortSignal): string; captureFrame(named?: Record<string, keyof typeof GUIDE_CLASSES>, longEdge?: number, quality?: "studio" | "presentation", guides?: boolean): Promise<CapturedFrame | null>; }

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
    async inspectPath(signal) {
      const {snapshotScene}=await abortable(import("@/lib/3d/pathtracing/snapshot"),signal);
      const {deviceFacts}=await abortable(import("@/lib/3d/pathtracing/export"),signal);
      const deadline=Date.now()+15_000;
      while(useProgress.getState().active && Date.now()<deadline) {checkAbort(signal);await new Promise(resolve=>setTimeout(resolve,50));}
      if(useProgress.getState().active || useProgress.getState().errors.length)throw new Error(`Ressource en chargement ou introuvable : ${useProgress.getState().errors.slice(0,3).join(", ") || "attendez la fin du chargement"}.`);
      const {scene,camera,gl}=store.getState(),facts=deviceFacts(gl);
      const snapshot=await snapshotScene(scene,camera,signal);
      try {return {...snapshot.diagnostics,device:facts,capabilityProblem:capabilityProblem(facts),camera:{position:camera.position.toArray(),quaternion:camera.quaternion.toArray(),projection:camera.projectionMatrix.toArray()}};} finally{snapshot.dispose();}
    },
    async capturePath(canvas,settings,signal,progress,sky) {
      const {exportPathTracing,deviceFacts}=await abortable(import("@/lib/3d/pathtracing/export"),signal);
      checkAbort(signal);
      const problem=capabilityProblem(deviceFacts(store.getState().gl));if(problem)throw new Error(problem);
      const deadline=Date.now()+15_000;
      while(useProgress.getState().active && Date.now()<deadline) {checkAbort(signal);await new Promise(resolve=>setTimeout(resolve,50));}
      checkAbort(signal);
      if(useProgress.getState().active || useProgress.getState().errors.length)throw new Error(`Ressource du modèle incomplète : ${useProgress.getState().errors.slice(0,3).join(", ") || "chargement en cours"}. Rechargez le projet avant l’export.`);
      const {gl,scene,camera}=store.getState();
      return exportPathTracing({source:scene,camera,studio:gl,canvas,settings,signal,progress,sky});
    },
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
