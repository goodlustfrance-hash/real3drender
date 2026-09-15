"use client";
import { useEffect } from "react";
import { useStore } from "@react-three/fiber";
import * as THREE from "three";

// Rend explicite le tone mapping ACESFilmic déjà appliqué par défaut par react-three-fiber (Canvas
// `flat={false}` par défaut) — audité, pas changé au hasard : ce composant ne fait que fixer un
// comportement déjà en place, pour que `exposure` (issu d'un CameraPreset, voir camera-catalog.ts)
// ait une base de tone mapping définie plutôt qu'implicite. `exposure` par défaut (1) reproduit
// exactement le rendu d'avant cette étape. Le renderer Three.js reste un objet mutable par nature :
// `useStore()` renvoie le store zustand lui-même (jamais muté ici), `store.getState().gl` est lu à
// l'intérieur de l'effet pour toujours obtenir le renderer courant, sans jamais muter une valeur
// que le compilateur React considère comme un retour de hook.
export function SceneRendererConfig({ exposure, roomBounds }: { exposure: number; roomBounds?: {minX:number;maxX:number;minZ:number;maxZ:number} }) {
  const store = useStore();
  useEffect(() => {
    const { gl } = store.getState();
    gl.toneMapping = THREE.ACESFilmicToneMapping;
    gl.toneMappingExposure = exposure;
  }, [store, exposure]);
  useEffect(()=>{
    const {gl}=store.getState();
    const before=gl.clippingPlanes;
    gl.clippingPlanes=roomBounds ? [new THREE.Plane(new THREE.Vector3(1,0,0),-roomBounds.minX),new THREE.Plane(new THREE.Vector3(-1,0,0),roomBounds.maxX),new THREE.Plane(new THREE.Vector3(0,0,1),-roomBounds.minZ),new THREE.Plane(new THREE.Vector3(0,0,-1),roomBounds.maxZ)] : [];
    return ()=>{gl.clippingPlanes=before;};
  },[store,roomBounds]);
  return null;
}
