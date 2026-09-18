"use client";
import { useFrame, useThree } from "@react-three/fiber";
import { useRef } from "react";

/** SONDE DE MESURE DU STUDIO — §6 du ticket « pièces incompréhensibles + studio trop lent ».
 *
 *  Elle n'existe QUE si `NEXT_PUBLIC_STUDIO_PROBE=1` : aucun coût, aucun code, aucune donnée
 *  exposée en production. Elle publie ce qu'un profil ne permet pas de deviner de l'extérieur —
 *  draw calls, triangles, programmes, meshes visibles — pour que l'optimisation soit MESURÉE plutôt
 *  que supposée. `window.__studioRenders` est incrémenté par les composants instrumentés.
 *
 *  Comment lire : `window.__studioProbe()` rend l'état du dernier rendu. */
export const STUDIO_PROBE = process.env.NEXT_PUBLIC_STUDIO_PROBE === "1";

export function StudioProbe() {
  const { gl, scene } = useThree();
  const frames = useRef(0);
  useFrame(() => {
    frames.current += 1;
    if (frames.current % 15 !== 0) return;
    let meshes = 0, visible = 0, triangles = 0;
    scene.traverse((object) => {
      const mesh = object as unknown as { isMesh?: boolean; visible?: boolean; geometry?: { index?: { count: number } | null; attributes?: { position?: { count: number } } } };
      if (!mesh.isMesh) return;
      meshes += 1;
      if (!mesh.visible) return;
      visible += 1;
      const index = mesh.geometry?.index, position = mesh.geometry?.attributes?.position;
      triangles += index ? index.count / 3 : position ? position.count / 3 : 0;
    });
    (window as unknown as Record<string, unknown>).__studioProbe = {
      drawCalls: gl.info.render.calls, trianglesDrawn: gl.info.render.triangles,
      programs: gl.info.programs?.length ?? null, geometries: gl.info.memory.geometries, textures: gl.info.memory.textures,
      meshes, visibleMeshes: visible, trianglesInScene: Math.round(triangles),
      shadowsEnabled: gl.shadowMap.enabled, clippingPlanes: gl.clippingPlanes.length,
      renders: (window as unknown as { __studioRenders?: Record<string, number> }).__studioRenders ?? {},
    };
  });
  return null;
}

/** Compteur de rendus React d'un composant, actif seulement avec la sonde. */
export function countRender(name: string) {
  if (!STUDIO_PROBE || typeof window === "undefined") return;
  const store = (window as unknown as { __studioRenders?: Record<string, number> });
  store.__studioRenders = store.__studioRenders ?? {};
  store.__studioRenders[name] = (store.__studioRenders[name] ?? 0) + 1;
}
