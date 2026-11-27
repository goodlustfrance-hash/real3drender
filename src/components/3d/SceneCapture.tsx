"use client";
import { captureSelectionMask } from "@/lib/3d/selection-mask";
import {abortable,capabilityProblem,checkAbort} from "@/lib/3d/pathtracing/policy";
import {preflightGpu,requireGpuAdmission,deviceFacts,type GpuPreflight} from "@/lib/3d/pathtracing/preflight";
import type {PathSettings} from "@/lib/3d/pathtracing/policy";
import { forwardRef, useImperativeHandle } from "react";
import { capturePanorama } from "@/lib/3d/capture-panorama";
import { captureGeometryGuides } from "@/lib/3d/capture-guides";
import type { GeometryGuides, GUIDE_CLASSES } from "@/lib/render/geometry-lock";
import { useProgress } from "@react-three/drei";
import { capturePresentation } from "@/lib/3d/capture-presentation";
import type { Camera } from "three";
import { sceneRenderCamera, sceneRenderAspect, cameraView, snapshotCamera } from "@/lib/3d/scene-render-camera";
import { useStore } from "@react-three/fiber";

export interface CapturedFrame { cameraView?: ReturnType<typeof cameraView>; selectionMask?: import("@/lib/render/selection-mask-types").SelectionMask; dataUrl: string; width: number; height: number; geometryGuides?: GeometryGuides; metadata?: {mode:string;calculationMs:number;warning?:string}; }
export interface SceneCaptureHandle { exportServer(signal: AbortSignal, cameraSnapshot?: Camera): Promise<Awaited<ReturnType<typeof import("@/lib/3d/server-render-export").exportServerScene>>>; snapshotCamera():Camera; preflightPath(settings:PathSettings,signal:AbortSignal):Promise<GpuPreflight>; captureMockup(entityId:string,longEdge:number,signal:AbortSignal):Promise<CapturedFrame>; inspectPath(signal:AbortSignal,longEdge?:number):Promise<unknown>; capturePath(canvas:HTMLCanvasElement,settings:import("@/lib/3d/pathtracing/policy").PathSettings,signal:AbortSignal,progress:(p:import("@/lib/3d/pathtracing/policy").PathProgress)=>void,sky:{color:string;intensity:number},cameraSnapshot?:Camera): Promise<Awaited<ReturnType<typeof import("@/lib/3d/pathtracing/export").exportPathTracing>>>; capturePanorama(position: { x: number; y: number; z: number }, signal: AbortSignal): string; captureFrame(named?: Record<string, keyof typeof GUIDE_CLASSES>, longEdge?: number, quality?: "studio" | "presentation", guides?: boolean, signal?: AbortSignal, selectionId?: string, cameraSnapshot?:Camera): Promise<CapturedFrame | null>; recordTour(settings: import("@/lib/3d/tour-video").TourVideoSettings, signal: AbortSignal, progress: (done: number) => void): Promise<import("@/lib/3d/tour-video").TourVideoResult>; }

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
export const SceneCapture = forwardRef<SceneCaptureHandle, { wholeScene?: boolean }>(function SceneCapture({ wholeScene = false }, ref) {
  const store = useStore();
  useImperativeHandle(ref, () => ({
    snapshotCamera() { return snapshotCamera(store.getState().camera); },
    async exportServer(signal, cameraSnapshot) {
      const clickedCamera = cameraSnapshot ?? snapshotCamera(store.getState().camera);
      const deadline = Date.now() + 15_000;
      while (useProgress.getState().active && Date.now() < deadline) await abortable(new Promise(resolve => setTimeout(resolve, 50)), signal);
      checkAbort(signal);
      if (useProgress.getState().active || useProgress.getState().errors.length) throw Error('Attendez le chargement complet des matériaux avant le rendu.');
      const { scene, size, gl } = store.getState();
      const { exportServerScene } = await import('@/lib/3d/server-render-export');
      const aspect = sceneRenderAspect(size.width, size.height, wholeScene);
      return exportServerScene(scene, sceneRenderCamera(scene, clickedCamera, aspect, wholeScene), aspect, gl.toneMappingExposure, signal);
    },
    async preflightPath(settings,signal) {
      if(useProgress.getState().active)throw Error("Attendez le chargement des objets avant de vérifier le GPU.");
      const {scene,gl}=store.getState();return preflightGpu(scene,gl,settings,signal);
    },
    async inspectPath(signal, longEdge = 800) {
      const source=store.getState();requireGpuAdmission(await preflightGpu(source.scene,source.gl,{longEdge:longEdge as PathSettings["longEdge"],samples:32},signal));
      const {snapshotScene}=await abortable(import("@/lib/3d/pathtracing/snapshot"),signal);
      const deadline=Date.now()+15_000;
      while(useProgress.getState().active && Date.now()<deadline) {checkAbort(signal);await new Promise(resolve=>setTimeout(resolve,50));}
      if(useProgress.getState().active || useProgress.getState().errors.length)throw new Error(`Ressource en chargement ou introuvable : ${useProgress.getState().errors.slice(0,3).join(", ") || "attendez la fin du chargement"}.`);
      const {scene,camera,gl,size}=store.getState(),facts=deviceFacts(gl);
      const exportCamera=sceneRenderCamera(scene,camera,sceneRenderAspect(size.width,size.height,wholeScene),wholeScene);
      const snapshot=await snapshotScene(scene,exportCamera,signal,longEdge);
      try {return {...snapshot.diagnostics,device:facts,capabilityProblem:capabilityProblem(facts),camera:{position:exportCamera.position.toArray(),quaternion:exportCamera.quaternion.toArray(),projection:exportCamera.projectionMatrix.toArray()}};} finally{snapshot.dispose();}
    },
    async capturePath(canvas,settings,signal,progress,sky,cameraSnapshot) {
      const clickedCamera=cameraSnapshot??snapshotCamera(store.getState().camera);
      const current=store.getState();requireGpuAdmission(await preflightGpu(current.scene,current.gl,settings,signal));
      const {exportPathTracing}=await abortable(import("@/lib/3d/pathtracing/export"),signal);
      checkAbort(signal);
      const problem=capabilityProblem(deviceFacts(store.getState().gl));if(problem)throw new Error(problem);
      const deadline=Date.now()+15_000;
      while(useProgress.getState().active && Date.now()<deadline) {checkAbort(signal);await new Promise(resolve=>setTimeout(resolve,50));}
      checkAbort(signal);
      if(useProgress.getState().active || useProgress.getState().errors.length)throw new Error(`Ressource du modèle incomplète : ${useProgress.getState().errors.slice(0,3).join(", ") || "chargement en cours"}. Rechargez le projet avant l’export.`);
      const {gl,scene,size}=store.getState();
      const aspect=sceneRenderAspect(size.width,size.height,wholeScene);
      const exportCamera=sceneRenderCamera(scene,clickedCamera,aspect,wholeScene);
      return exportPathTracing({source:scene,camera:exportCamera,studio:gl,canvas,settings,signal,progress,sky,aspect});
    },
    async captureMockup(entityId,longEdge,signal) {
      const {captureProductMockup}=await import('@/lib/3d/product-mockup');checkAbort(signal);
      if(useProgress.getState().active||useProgress.getState().errors.length)throw Error('Attendez le chargement complet du meuble avant son export.');
      const {gl,scene,camera}=store.getState();await abortable(gl.compileAsync(scene,camera),signal);checkAbort(signal);
      return captureProductMockup(gl,scene,camera,entityId,longEdge);
    },
    capturePanorama(position, signal) { const { gl, scene } = store.getState(); return capturePanorama(gl, scene, position, signal); },
    // LA VIDÉO DE VISITE : la boucle de rendu de l'application est suspendue le temps du tournage,
    // pour que chaque image soit celle du parcours et non celle de la vue de travail.
    async recordTour(settings, signal, progress) {
      const deadline = Date.now() + 15_000;
      while (useProgress.getState().active && Date.now() < deadline) await abortable(new Promise(resolve => setTimeout(resolve, 50)), signal);
      checkAbort(signal);
      if (useProgress.getState().active) throw new Error("Les matériaux sont encore en chargement");
      const state = store.getState();
      const previousLoop = state.frameloop;
      const { recordTourVideo } = await import("@/lib/3d/tour-video");
      state.setFrameloop("never");
      try { return await recordTourVideo(state.gl, state.scene, snapshotCamera(state.camera), settings, signal, progress); }
      finally { state.setFrameloop(previousLoop); state.invalidate(); }
    },
    async captureFrame(named, longEdge = 2048, quality = "studio", guides = true, signal = new AbortController().signal, selectionId?: string, cameraSnapshot?:Camera) {
      const clickedCamera=cameraSnapshot??snapshotCamera(store.getState().camera);
      checkAbort(signal);
      const deadline=Date.now()+15_000;
      while(useProgress.getState().active && Date.now()<deadline) await abortable(new Promise(resolve=>setTimeout(resolve,50)), signal);
      checkAbort(signal);
      if(useProgress.getState().active) throw new Error("Les matériaux sont encore en chargement");
      const { gl, scene, size } = store.getState();
      if (size.width === 0 || size.height === 0) return null;
      await abortable(gl.compileAsync(scene,clickedCamera), signal);
      checkAbort(signal);
      const aspect=sceneRenderAspect(size.width,size.height,wholeScene);
      const exportCamera=sceneRenderCamera(scene,clickedCamera,aspect,wholeScene);
      const capture=capturePresentation(gl,scene,exportCamera,longEdge,quality,aspect);
      // Both passes run synchronously on this same scene and camera after assets are loaded.
      const geometryGuides = guides ? captureGeometryGuides(gl, scene, exportCamera, named, aspect) : undefined;
      const selectionMask = selectionId ? captureSelectionMask(gl, scene, exportCamera, selectionId, capture.width, capture.height) : undefined;
      return {...capture,geometryGuides,selectionMask,cameraView:cameraView(exportCamera)};
    },
  }), [store, wholeScene]);
  return null;
});
