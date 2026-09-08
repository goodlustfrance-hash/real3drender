"use client";
import { forwardRef, useImperativeHandle, useMemo } from "react";
import { useThree } from "@react-three/fiber";
import { Plane, Raycaster, Vector2, Vector3 } from "three";
import { worldToPlanCoordinate } from "@/lib/3d/coordinates";
import type { Coordinate, PlanUnit } from "@/types";

export interface SceneDropTargetHandle { planPointAt(clientX: number, clientY: number): Coordinate | null; }

/** Résout un point du plan RÉEL depuis une position écran (glisser-déposer catalogue -> scène,
 *  voir Real3DScene.tsx handleAssetDrop) : lance un rayon depuis la caméra active à travers le sol
 *  (plan Y=0, exactement l'altitude de niveau utilisée par furnitureWorldTransform sans élévation),
 *  puis convertit le point d'intersection monde en coordonnées plan via worldToPlanCoordinate —
 *  jamais une position devinée. Si le pointeur vise au-dessus de l'horizon (aucune intersection
 *  avec le sol, seulement possible en théorie : OrbitControls limite déjà l'angle de la caméra en
 *  usage normal, voir SceneControls.tsx maxPolarAngle), renvoie `null` : l'appelant retombe alors
 *  sur le même point par défaut qu'un clic "Ajouter" (voir Real3DScene.tsx), jamais une position
 *  inventée. */
export const SceneDropTarget = forwardRef<SceneDropTargetHandle, { unit: PlanUnit }>(function SceneDropTarget({ unit }, ref) {
  const { camera, gl } = useThree();
  const ground = useMemo(() => new Plane(new Vector3(0, 1, 0), 0), []);
  const raycaster = useMemo(() => new Raycaster(), []);

  useImperativeHandle(ref, () => ({
    planPointAt(clientX, clientY) {
      const rect = gl.domElement.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return null;
      const ndc = new Vector2(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
      raycaster.setFromCamera(ndc, camera);
      const hit = new Vector3();
      if (!raycaster.ray.intersectPlane(ground, hit)) return null;
      return worldToPlanCoordinate({ x: hit.x, z: hit.z }, unit);
    },
  }), [camera, gl, ground, raycaster, unit]);

  return null;
});
