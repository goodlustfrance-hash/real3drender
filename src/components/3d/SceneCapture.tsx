"use client";
import { forwardRef, useImperativeHandle } from "react";
import { useStore } from "@react-three/fiber";

export interface CapturedFrame { dataUrl: string; width: number; height: number; }
export interface SceneCaptureHandle { captureFrame(): CapturedFrame | null; }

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
    captureFrame() {
      const { gl, scene, camera, size } = store.getState();
      if (size.width === 0 || size.height === 0) return null;
      gl.render(scene, camera);
      const dataUrl = gl.domElement.toDataURL("image/jpeg", 0.85);
      if (!dataUrl.startsWith("data:image/jpeg")) return null;
      return { dataUrl, width: gl.domElement.width, height: gl.domElement.height };
    },
  }), [store]);
  return null;
});
