"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { useThree } from "@react-three/fiber";
import { Line } from "@react-three/drei";
import * as THREE from "three";
import type { Coordinate, PlanUnit } from "@/types";
import type { ExteriorObject, ExteriorTransformOverride } from "@/lib/3d/types";
import { toMeters, worldToPlanCoordinate } from "@/lib/3d/coordinates";
import { MAX_OUTLINE_POINTS, outlineCrosses, polygonArea, surfaceFromVertices, surfaceVertices } from "@/lib/3d/exterior-catalog";
import { beginPlaneDrag, continuePlaneDrag, type PlaneDrag } from "@/lib/3d/pointer-drag";

/** MODIFIER LES POINTS D'UN SOL DESSINÉ (demande d'usage : « je veux pouvoir modifier les points du
 *  sol après coup »). Une poignée par sommet : on la glisse pour déplacer le point. Un « + » au milieu
 *  de chaque côté : on le glisse pour AJOUTER un point. Un double-clic (ou double-tape) sur une
 *  poignée retire le point, tant qu'il en reste trois. Le sol suit en direct (`onPreview`) ; l'édition
 *  n'est écrite qu'au relâché (`onCommit`), par l'opération ordinaire d'un objet extérieur — annuler
 *  et refaire fonctionnent comme pour tout geste. Un contour qui se recouperait est refusé et le sol
 *  revient à sa forme précédente. Les gestes partagent la caméra comme le gizmo des meubles : une
 *  poignée prend le pointeur, ailleurs on continue de tourner la vue. */
export function SurfaceOutlineEditor({ object, unit, selected, onSelect, onPreview, onCommit, onRefused }: {
  object: ExteriorObject; unit: PlanUnit; selected: number | null;
  onSelect: (index: number | null) => void; onPreview: (patch: ExteriorTransformOverride | null) => void; onCommit: (patch: ExteriorTransformOverride) => void; onRefused: (reason: string) => void;
}) {
  const { gl, camera, controls, invalidate } = useThree();
  const vertices = useMemo(() => surfaceVertices(object, unit), [object, unit]);
  const [draft, setDraft] = useState<Coordinate[] | null>(null);
  const shown = draft ?? vertices;
  const y = object.elevationZ + object.dimensions.height + 0.03;
  const handles = useRef<THREE.Group>(null);
  const live = useRef({ vertices, object, onSelect, onPreview, onCommit, onRefused });
  useEffect(() => { live.current = { vertices, object, onSelect, onPreview, onCommit, onRefused }; }, [vertices, object, onSelect, onPreview, onCommit, onRefused]);

  useEffect(() => {
    const element = gl.domElement, raycaster = new THREE.Raycaster(), pointer = new THREE.Vector2(), world = new THREE.Vector3();
    const orbit = controls as unknown as { enabled?: boolean } | null;
    let drag: { id: number; index: number; plane: PlaneDrag; points: Coordinate[]; moved: boolean } | null = null;
    let lastTap: { index: number; at: number } | null = null;
    const metre = toMeters(1, unit);
    const finish = (points: Coordinate[]) => {
      const local = points.map((point) => ({ x: point.x * metre, y: point.y * metre }));
      if (points.length < 3 || outlineCrosses(local) || Math.abs(polygonArea(local)) < 0.05) { live.current.onRefused(points.length < 3 ? "Un sol garde au moins trois points." : "Ce déplacement ferait se recouper le contour : le point revient à sa place."); setDraft(null); live.current.onPreview(null); return; }
      live.current.onCommit(surfaceFromVertices(live.current.object, points, unit));
      setDraft(null);
    };
    const onDown = (event: PointerEvent) => {
      if (event.button !== 0 || !handles.current) return;
      const rect = element.getBoundingClientRect();
      pointer.set((event.clientX - rect.left) / rect.width * 2 - 1, -(event.clientY - rect.top) / rect.height * 2 + 1);
      raycaster.setFromCamera(pointer, camera);
      const hit = raycaster.intersectObjects(handles.current.children, true)[0];
      if (!hit) return;
      const { kind, index } = hit.object.userData as { kind?: "vertex" | "mid"; index?: number };
      if (kind === undefined || index === undefined) return;
      const base = live.current.vertices;
      // Double-clic sur un sommet : il est retiré (trois points au moins restent).
      if (kind === "vertex" && lastTap && lastTap.index === index && performance.now() - lastTap.at < 380) {
        lastTap = null;
        event.preventDefault(); event.stopImmediatePropagation();
        live.current.onSelect(null);
        finish(base.filter((_, at) => at !== index));
        return;
      }
      const points = kind === "mid" ? [...base.slice(0, index + 1), { x: (base[index]!.x + base[(index + 1) % base.length]!.x) / 2, y: (base[index]!.y + base[(index + 1) % base.length]!.y) / 2 }, ...base.slice(index + 1)] : base.slice();
      if (points.length > MAX_OUTLINE_POINTS) return;
      const target = kind === "mid" ? index + 1 : index;
      hit.object.getWorldPosition(world);
      const plane = beginPlaneDrag(camera, rect, event.clientX, event.clientY, world, raycaster);
      if (!plane) return;
      drag = { id: event.pointerId, index: target, plane, points, moved: kind === "mid" };
      lastTap = kind === "vertex" ? { index, at: performance.now() } : null;
      live.current.onSelect(target);
      element.setPointerCapture(event.pointerId);
      event.preventDefault(); event.stopImmediatePropagation();
      if (orbit) orbit.enabled = false;
      if (kind === "mid") { setDraft(points); live.current.onPreview(surfaceFromVertices(live.current.object, points, unit)); }
    };
    const onMove = (event: PointerEvent) => {
      if (!drag || event.pointerId !== drag.id) return;
      event.preventDefault();
      const next = continuePlaneDrag(drag.plane, camera, element.getBoundingClientRect(), event.clientX, event.clientY, raycaster);
      if (!next) return;
      const point = worldToPlanCoordinate(next, unit);
      drag.points = drag.points.map((item, at) => (at === drag!.index ? point : item));
      drag.moved = true;
      setDraft(drag.points);
      live.current.onPreview(surfaceFromVertices(live.current.object, drag.points, unit));
      invalidate();
    };
    const onUp = (event: PointerEvent) => {
      if (!drag || event.pointerId !== drag.id) return;
      const done = drag; drag = null;
      if (element.hasPointerCapture(event.pointerId)) element.releasePointerCapture(event.pointerId);
      if (orbit) orbit.enabled = true;
      if (done.moved) finish(done.points); else { setDraft(null); live.current.onPreview(null); }
    };
    element.addEventListener("pointerdown", onDown, true);
    element.addEventListener("pointermove", onMove);
    element.addEventListener("pointerup", onUp);
    element.addEventListener("pointercancel", onUp);
    return () => {
      element.removeEventListener("pointerdown", onDown, true);
      element.removeEventListener("pointermove", onMove);
      element.removeEventListener("pointerup", onUp);
      element.removeEventListener("pointercancel", onUp);
      if (drag && orbit) orbit.enabled = true;
    };
  }, [gl, camera, controls, invalidate, unit]);

  const at = (point: Coordinate): [number, number, number] => [toMeters(point.x, unit), y, toMeters(point.y, unit)];
  const ring = [...shown, shown[0]!].map(at);
  return <group>
    <Line points={ring} color="#b5762e" lineWidth={2} />
    <group ref={handles}>
      {shown.map((point, index) => <mesh key={`v${index}`} position={at(point)} userData={{ kind: "vertex", index }}>
        <sphereGeometry args={[index === selected ? 0.2 : 0.16, 16, 10]} /><meshBasicMaterial color={index === selected ? "#2e7d32" : "#b5762e"} />
      </mesh>)}
      {shown.length < MAX_OUTLINE_POINTS && shown.map((point, index) => { const next = shown[(index + 1) % shown.length]!; return <mesh key={`m${index}`} position={at({ x: (point.x + next.x) / 2, y: (point.y + next.y) / 2 })} userData={{ kind: "mid", index }}>
        <boxGeometry args={[0.16, 0.06, 0.16]} /><meshBasicMaterial color="#f4f1ec" />
      </mesh>; })}
    </group>
  </group>;
}
