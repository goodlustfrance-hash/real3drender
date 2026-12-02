"use client";
import { useEffect, useRef, useState } from "react";
import { useThree } from "@react-three/fiber";
import { Line } from "@react-three/drei";
import { Raycaster, Vector3 } from "three";
import type { Coordinate, PlanUnit } from "@/types";
import { worldToPlanCoordinate } from "@/lib/3d/coordinates";
import { ScenePointerGesture } from "@/lib/3d/pointer-gesture";
import { pickHorizontal } from "./scene-pick";

/** Un objet en attente de pose (demande d'usage : « quand je veux ajouter un objet je veux l'ajouter
 *  où je veux ») : son nom, l'altitude du plan où il sera posé (m) et son emprise au sol (m). */
export type PointPlacementSession = { id: string; label: string; elevation: number; width: number; depth: number };

/** POSER UN OBJET OÙ L'ON CLIQUE. Une emprise suit le pointeur sur le plan horizontal de pose ; un
 *  clic pose, un glisser ou un pincement continuent de faire tourner ou de déplacer la vue (même
 *  partage des gestes que le tracé d'un mur, voir WallPlacementTool) ; Échap annule. Rien n'est
 *  écrit avant le clic : annuler laisse la scène intacte. */
export function PointPlacementTool({ session, unit, onPlace, onCancel }: { session: PointPlacementSession; unit: PlanUnit; onPlace: (point: Coordinate, surfaceY: number | null) => void; onCancel: () => void }) {
  const { gl, camera, scene, invalidate } = useThree();
  const [hover, setHover] = useState<{ x: number; z: number; y: number } | null>(null);
  const handlers = useRef({ onPlace, onCancel });
  useEffect(() => { handlers.current = { onPlace, onCancel }; }, [onPlace, onCancel]);
  useEffect(() => {
    const canvas = gl.domElement, raycaster = new Raycaster(), gesture = new ScenePointerGesture();
    // Le point réellement sous le curseur (voir scene-pick.ts) ; l'aperçu se pose sur la surface touchée.
    const resolve = (event: PointerEvent) => { const pick = pickHorizontal(event, canvas, camera, scene, session.elevation, raycaster); return pick ? { x: pick.x, z: pick.z, y: pick.surfaceY ?? session.elevation, surfaceY: pick.surfaceY } : null; };
    const move = (event: PointerEvent) => { gesture.move(event); if (event.buttons) return; const point = resolve(event); if (point) { setHover(point); invalidate(); } };
    const down = (event: PointerEvent) => { gesture.down(event); };
    const up = (event: PointerEvent) => {
      if (!gesture.up(event)) return;
      const point = resolve(event);
      if (point) handlers.current.onPlace(worldToPlanCoordinate(new Vector3(point.x, session.elevation, point.z), unit), point.surfaceY);
    };
    const cancelPointer = (event: PointerEvent) => { gesture.cancel(event.pointerId); };
    const key = (event: KeyboardEvent) => { if (event.key === "Escape") handlers.current.onCancel(); };
    canvas.addEventListener("pointermove", move);
    canvas.addEventListener("pointerdown", down);
    canvas.addEventListener("pointerup", up);
    canvas.addEventListener("pointercancel", cancelPointer);
    window.addEventListener("keydown", key);
    return () => {
      canvas.removeEventListener("pointermove", move);
      canvas.removeEventListener("pointerdown", down);
      canvas.removeEventListener("pointerup", up);
      canvas.removeEventListener("pointercancel", cancelPointer);
      window.removeEventListener("keydown", key);
    };
  }, [gl, camera, scene, invalidate, session.elevation, unit]);
  if (!hover) return null;
  const y = hover.y + .02, w = Math.max(.2, session.width) / 2, d = Math.max(.2, session.depth) / 2;
  const outline: Array<[number, number, number]> = [[hover.x - w, y, hover.z - d], [hover.x + w, y, hover.z - d], [hover.x + w, y, hover.z + d], [hover.x - w, y, hover.z + d], [hover.x - w, y, hover.z - d]];
  return <group>
    <mesh position={[hover.x, y, hover.z]} rotation={[-Math.PI / 2, 0, 0]} raycast={() => {}}><planeGeometry args={[w * 2, d * 2]} /><meshBasicMaterial color="#d9aa69" transparent opacity={.28} depthWrite={false} /></mesh>
    <Line points={outline} color="#b5762e" lineWidth={2} />
  </group>;
}
