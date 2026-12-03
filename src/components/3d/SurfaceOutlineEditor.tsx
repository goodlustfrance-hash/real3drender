"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { useThree } from "@react-three/fiber";
import { Line } from "@react-three/drei";
import * as THREE from "three";
import type { Coordinate, PlanUnit } from "@/types";
import type { ExteriorObject, ExteriorTransformOverride } from "@/lib/3d/types";
import { toMeters, worldToPlanCoordinate } from "@/lib/3d/coordinates";
import { MAX_HOLE_POINTS, MAX_OUTLINE_POINTS, removeSurfacePoint, reshapeSurface, surfaceRings } from "@/lib/3d/exterior-catalog";
import { beginPlaneDrag, continuePlaneDrag, type PlaneDrag } from "@/lib/3d/pointer-drag";

/** Un sommet choisi : `ring` 0 pour le tour du sol, 1, 2… pour ses trous. */
export type RingPoint = { ring: number; index: number };

/** MODIFIER LES POINTS D'UN SOL DESSINÉ (demandes d'usage : « je veux pouvoir modifier les points du
 *  sol après coup », « ajouter des trous dans un sol »). Une poignée par sommet — orange pour le tour,
 *  bleue pour les trous : on la glisse pour déplacer le point. Un carré blanc au milieu de chaque côté :
 *  on le glisse pour AJOUTER un point. Un double-clic (ou double-tape) sur une poignée retire le point
 *  — un trou réduit à deux points disparaît. Le sol suit en direct (`onPreview`) ; l'édition n'est
 *  écrite qu'au relâché (`onCommit`), par l'opération ordinaire d'un objet extérieur : annuler et
 *  refaire fonctionnent comme pour tout geste. Un changement qui ferait se recouper un contour, sortir
 *  un trou du sol ou se chevaucher deux trous est refusé et le sol revient à sa forme. Les gestes
 *  partagent la caméra comme le gizmo des meubles : une poignée prend le pointeur, ailleurs on
 *  continue de tourner la vue. */
export function SurfaceOutlineEditor({ object, unit, selected, onSelect, onPreview, onCommit, onRefused }: {
  object: ExteriorObject; unit: PlanUnit; selected: RingPoint | null;
  onSelect: (point: RingPoint | null) => void; onPreview: (patch: ExteriorTransformOverride | null) => void; onCommit: (patch: ExteriorTransformOverride) => void; onRefused: (reason: string) => void;
}) {
  const { gl, camera, controls, invalidate } = useThree();
  const rings = useMemo(() => { const value = surfaceRings(object, unit); return [value.outline, ...value.holes]; }, [object, unit]);
  const [draft, setDraft] = useState<Coordinate[][] | null>(null);
  const shown = draft ?? rings;
  const y = object.elevationZ + object.dimensions.height + 0.03;
  const handles = useRef<THREE.Group>(null);
  const live = useRef({ rings, object, onSelect, onPreview, onCommit, onRefused });
  useEffect(() => { live.current = { rings, object, onSelect, onPreview, onCommit, onRefused }; }, [rings, object, onSelect, onPreview, onCommit, onRefused]);

  useEffect(() => {
    const element = gl.domElement, raycaster = new THREE.Raycaster(), pointer = new THREE.Vector2(), world = new THREE.Vector3();
    const orbit = controls as unknown as { enabled?: boolean } | null;
    let drag: { id: number; ring: number; index: number; plane: PlaneDrag; rings: Coordinate[][]; moved: boolean } | null = null;
    let lastTap: { ring: number; index: number; at: number } | null = null;
    const preview = (next: Coordinate[][]) => { const result = reshapeSurface(live.current.object, next[0]!, next.slice(1), unit); live.current.onPreview("patch" in result ? result.patch : null); };
    const finish = (next: Coordinate[][]) => {
      const result = reshapeSurface(live.current.object, next[0]!, next.slice(1), unit);
      setDraft(null);
      if ("error" in result) { live.current.onRefused(result.error); live.current.onPreview(null); return; }
      live.current.onCommit(result.patch);
    };
    const onDown = (event: PointerEvent) => {
      if (event.button !== 0 || !handles.current) return;
      const rect = element.getBoundingClientRect();
      pointer.set((event.clientX - rect.left) / rect.width * 2 - 1, -(event.clientY - rect.top) / rect.height * 2 + 1);
      raycaster.setFromCamera(pointer, camera);
      const hit = raycaster.intersectObjects(handles.current.children, true)[0];
      if (!hit) return;
      const { kind, ring, index } = hit.object.userData as { kind?: "vertex" | "mid"; ring?: number; index?: number };
      if (kind === undefined || ring === undefined || index === undefined) return;
      event.preventDefault(); event.stopImmediatePropagation();
      const base = live.current.rings;
      // Double-clic sur un sommet : il est retiré.
      if (kind === "vertex" && lastTap && lastTap.ring === ring && lastTap.index === index && performance.now() - lastTap.at < 380) {
        lastTap = null;
        live.current.onSelect(null);
        const result = removeSurfacePoint(live.current.object, ring, index, unit);
        if ("error" in result) live.current.onRefused(result.error); else live.current.onCommit(result.patch);
        return;
      }
      const source = base[ring]!, limit = ring === 0 ? MAX_OUTLINE_POINTS : MAX_HOLE_POINTS;
      if (kind === "mid" && source.length >= limit) return;
      const edited = kind === "mid" ? [...source.slice(0, index + 1), { x: (source[index]!.x + source[(index + 1) % source.length]!.x) / 2, y: (source[index]!.y + source[(index + 1) % source.length]!.y) / 2 }, ...source.slice(index + 1)] : source.slice();
      const next = base.map((item, at) => (at === ring ? edited : item));
      const target = kind === "mid" ? index + 1 : index;
      hit.object.getWorldPosition(world);
      const plane = beginPlaneDrag(camera, rect, event.clientX, event.clientY, world, raycaster);
      if (!plane) return;
      drag = { id: event.pointerId, ring, index: target, plane, rings: next, moved: kind === "mid" };
      lastTap = kind === "vertex" ? { ring, index, at: performance.now() } : null;
      live.current.onSelect({ ring, index: target });
      element.setPointerCapture(event.pointerId);
      if (orbit) orbit.enabled = false;
      if (kind === "mid") { setDraft(next); preview(next); }
    };
    const onMove = (event: PointerEvent) => {
      if (!drag || event.pointerId !== drag.id) return;
      event.preventDefault();
      const next = continuePlaneDrag(drag.plane, camera, element.getBoundingClientRect(), event.clientX, event.clientY, raycaster);
      if (!next) return;
      const point = worldToPlanCoordinate(next, unit), current = drag;
      current.rings = current.rings.map((ringPoints, ring) => (ring === current.ring ? ringPoints.map((item, at) => (at === current.index ? point : item)) : ringPoints));
      current.moved = true;
      setDraft(current.rings);
      preview(current.rings);
      invalidate();
    };
    const onUp = (event: PointerEvent) => {
      if (!drag || event.pointerId !== drag.id) return;
      const done = drag; drag = null;
      if (element.hasPointerCapture(event.pointerId)) element.releasePointerCapture(event.pointerId);
      if (orbit) orbit.enabled = true;
      if (done.moved) finish(done.rings); else { setDraft(null); live.current.onPreview(null); }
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
  return <group>
    {shown.map((ring, ringIndex) => <Line key={`l${ringIndex}`} points={[...ring, ring[0]!].map(at)} color={ringIndex === 0 ? "#b5762e" : "#2f6f99"} lineWidth={2} />)}
    <group ref={handles}>
      {shown.map((ring, ringIndex) => ring.map((point, index) => { const chosen = selected?.ring === ringIndex && selected.index === index; return <mesh key={`v${ringIndex}-${index}`} position={at(point)} userData={{ kind: "vertex", ring: ringIndex, index }}>
        <sphereGeometry args={[chosen ? 0.2 : 0.16, 16, 10]} /><meshBasicMaterial color={chosen ? "#2e7d32" : ringIndex === 0 ? "#b5762e" : "#2f6f99"} />
      </mesh>; }))}
      {shown.map((ring, ringIndex) => ring.length < (ringIndex === 0 ? MAX_OUTLINE_POINTS : MAX_HOLE_POINTS) && ring.map((point, index) => { const next = ring[(index + 1) % ring.length]!; return <mesh key={`m${ringIndex}-${index}`} position={at({ x: (point.x + next.x) / 2, y: (point.y + next.y) / 2 })} userData={{ kind: "mid", ring: ringIndex, index }}>
        <boxGeometry args={[0.16, 0.06, 0.16]} /><meshBasicMaterial color="#f4f1ec" />
      </mesh>; }))}
    </group>
  </group>;
}
