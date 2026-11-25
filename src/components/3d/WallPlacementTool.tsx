"use client";
import { useEffect, useRef, useState } from "react";
import { useThree } from "@react-three/fiber";
import { Html, Line } from "@react-three/drei";
import { Plane, Raycaster, Vector2, Vector3 } from "three";
import type { Coordinate, PlanUnit, Wall } from "@/types";
import { convertUnit, toMeters, worldToPlanCoordinate } from "@/lib/3d/coordinates";
import { resizeWallSegment, moveWallTo, snapWallPoint, wallCenter, wallOverlaps, type WallSegment } from "@/lib/3d/wall-placement";
import { ScenePointerGesture } from "@/lib/3d/pointer-gesture";
import { useTranslations } from "@/components/i18n/LanguageProvider";

export type WallPlacementSession = { id: string; levelId: string; elevation: number; height: number; thickness: number; length?: number; moving?: Wall };

/** A temporary pointer tool. Only the final click commits; cancel/unmount leaves the plan intact. */
export function WallPlacementTool({ session, walls, unit, onFinish, onCancel }: {
  session: WallPlacementSession; walls: Wall[]; unit: PlanUnit;
  onFinish: (segment: WallSegment) => boolean; onCancel: () => void;
}) {
  const ui = useTranslations();
  const { gl, camera, invalidate } = useThree();
  const [preview, setPreview] = useState<{ segment?: WallSegment; point: Coordinate; joined: boolean } | null>(null);
  const [error, setError] = useState("");
  const start = useRef<Coordinate | null>(null);
  const handlers = useRef({ onFinish, onCancel });
  useEffect(() => { handlers.current = { onFinish, onCancel }; }, [onFinish, onCancel]);
  useEffect(() => {
    const canvas = gl.domElement;
    const raycaster = new Raycaster(), plane = new Plane(new Vector3(0, 1, 0), -session.elevation), hit = new Vector3();
    const gesture = new ScenePointerGesture();
    const resolve = (event: PointerEvent) => {
      const rect = canvas.getBoundingClientRect();
      raycaster.setFromCamera(new Vector2((event.clientX - rect.left) / rect.width * 2 - 1, -(event.clientY - rect.top) / rect.height * 2 + 1), camera);
      if (!raycaster.ray.intersectPlane(plane, hit)) return null;
      const point = worldToPlanCoordinate(hit, unit);
      if (session.moving) {
        let segment = moveWallTo(session.length ? resizeWallSegment(session.moving, convertUnit(session.length, "m", unit), true) : session.moving, snapWallPoint(point, [], unit).point);
        const candidates = [segment.start, segment.end].map(p => ({ from: p, snap: snapWallPoint(p, walls, unit) })).filter(c => c.snap.joined);
        candidates.sort((a, b) => Math.hypot(a.from.x - a.snap.point.x, a.from.y - a.snap.point.y) - Math.hypot(b.from.x - b.snap.point.x, b.from.y - b.snap.point.y));
        const join = candidates[0];
        if (join) { const center = wallCenter(segment); segment = moveWallTo(segment, { x: center.x + join.snap.point.x - join.from.x, y: center.y + join.snap.point.y - join.from.y }); }
        return { point, segment, joined: Boolean(join) };
      }
      const snapped = snapWallPoint(point, walls, unit, start.current ?? undefined);
      const raw = start.current ? { start: start.current, end: snapped.point } : undefined;
      const segment = raw && session.length ? resizeWallSegment(raw, convertUnit(session.length, "m", unit)) : raw;
      return { ...snapped, joined: snapped.joined && (!segment || Math.hypot(segment.end.x - snapped.point.x, segment.end.y - snapped.point.y) < 1e-6), segment };
    };
    // Let OrbitControls receive every pointer event. A drag/pinch navigates; a click places.
    const move = (event: PointerEvent) => { gesture.move(event); if (event.buttons) return; const value = resolve(event); if (value) { setPreview(value); invalidate(); } };
    const pointerDown = (event: PointerEvent) => { gesture.down(event); };
    const pointerUp = (event: PointerEvent) => {
      if (!gesture.up(event)) return;
      const value = resolve(event); if (!value) return;
      setPreview(value); setError("");
      if (!value.segment) { start.current = value.point; invalidate(); return; }
      if (toMeters(Math.hypot(value.segment.end.x - value.segment.start.x, value.segment.end.y - value.segment.start.y), unit) < .2) { setError("Écartez les deux points : longueur minimale 20 cm."); return; }
      if (wallOverlaps(value.segment, walls, unit)) { setError("Un mur existe déjà sur ce tracé. Choisissez un espace libre."); return; }
      if (!handlers.current.onFinish(value.segment)) setError("Cette position est incompatible avec le mur ou ses ouvertures. Essayez un autre emplacement.");
    };
    const cancelPointer = (event: PointerEvent) => { gesture.cancel(event.pointerId); };
    const suppressSelection = (event: MouseEvent) => { event.stopImmediatePropagation(); };
    const escape = (event: KeyboardEvent) => { if (event.key === "Escape") handlers.current.onCancel(); };
    canvas.addEventListener("pointerdown", pointerDown, true);
    canvas.addEventListener("pointermove", move, true);
    canvas.addEventListener("pointerup", pointerUp, true);
    canvas.addEventListener("pointercancel", cancelPointer, true);
    canvas.addEventListener("click", suppressSelection, true);
    window.addEventListener("keydown", escape);
    return () => {
      canvas.removeEventListener("pointerdown", pointerDown, true);
      canvas.removeEventListener("pointermove", move, true);
      canvas.removeEventListener("pointerup", pointerUp, true);
      canvas.removeEventListener("pointercancel", cancelPointer, true);
      canvas.removeEventListener("click", suppressSelection, true);
      window.removeEventListener("keydown", escape);
    };
  }, [gl, camera, invalidate, session, walls, unit]);
  const segment = preview?.segment && session.length ? resizeWallSegment(preview.segment, convertUnit(session.length, "m", unit), Boolean(session.moving)) : preview?.segment;
  const length = segment ? toMeters(Math.hypot(segment.end.x - segment.start.x, segment.end.y - segment.start.y), unit) : 0;
  const y = session.elevation + .03;
  return <group userData={{ renderHelper: true }}>
    {segment && length > 0 && <>
      <mesh position={[toMeters(wallCenter(segment).x, unit), session.elevation + session.height / 2, toMeters(wallCenter(segment).y, unit)]} rotation={[0, -Math.atan2(segment.end.y - segment.start.y, segment.end.x - segment.start.x), 0]}>
        <boxGeometry args={[length, session.height, session.thickness]} />
        <meshBasicMaterial color="#24684b" transparent opacity={.55} depthTest={false} />
      </mesh>
      <Line points={[[toMeters(segment.start.x, unit), y, toMeters(segment.start.y, unit)], [toMeters(segment.end.x, unit), y, toMeters(segment.end.y, unit)]]} color="#fff0bd" lineWidth={4} depthTest={false} />
    </>}
    <Html fullscreen style={{ pointerEvents: "none" }}><div role={error ? "alert" : "status"} style={{ position: "absolute", left: 12, bottom: 12, maxWidth: "calc(100% - 24px)", padding: "10px 14px", background: "#fffdf5", color: "#173c2c", border: "1px solid #b4c5aa", borderRadius: 10, fontSize: 14 }}>
      {error ? ui(error) : segment ? `${ui("Longueur du mur")} : ${length.toFixed(2)} m${preview?.joined ? " · " + ui("Raccordé") : ""}` : ui(preview ? "Départ choisi : cliquez sur l’arrivée." : "Cliquez pour poser. Glissez pour tourner ; clic droit pour déplacer la vue.")}
    </div></Html>
  </group>;
}
