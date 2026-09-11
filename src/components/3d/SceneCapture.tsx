"use client";
import { forwardRef, useImperativeHandle } from "react";
import { capturePanorama } from "@/lib/3d/capture-panorama";
import { captureGeometryGuides } from "@/lib/3d/capture-guides";
import type { GeometryGuides, GUIDE_CLASSES } from "@/lib/render/geometry-lock";
import { useStore } from "@react-three/fiber";

export interface CapturedFrame { dataUrl: string; width: number; height: number; geometryGuides?: GeometryGuides; }
export interface SceneCaptureHandle { capturePanorama(position: { x: number; y: number; z: number }, signal: AbortSignal): string; captureFrame(named?: Record<string, keyof typeof GUIDE_CLASSES>): CapturedFrame | null; }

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
    captureFrame(named) {
      const { gl, scene, camera, size } = store.getState();
      if (size.width === 0 || size.height === 0) return null;
      gl.render(scene, camera);
      const dataUrl = gl.domElement.toDataURL("image/jpeg", 0.85);
      if (!dataUrl.startsWith("data:image/jpeg")) return null;
      let geometryGuides: GeometryGuides | undefined;
      try { geometryGuides = captureGeometryGuides(gl, scene, camera, named); }
      catch { /* Shadow collection cannot hide a valid RGB capture. */ }
      return { dataUrl, width: gl.domElement.width, height: gl.domElement.height, ...(geometryGuides ? { geometryGuides } : {}) };
    },
  }), [store]);
  return null;
});
