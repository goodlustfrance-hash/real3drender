"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { useThree } from "@react-three/fiber";
import { Html, Line } from "@react-three/drei";
import * as THREE from "three";
import type { Coordinate, PlanUnit } from "@/types";
import { toMeters, worldToPlanCoordinate } from "@/lib/3d/coordinates";
import { polygonArea } from "@/lib/3d/exterior-catalog";
import { ScenePointerGesture } from "@/lib/3d/pointer-gesture";
import { useTranslations } from "@/components/i18n/LanguageProvider";

/** Un sol en cours de dessin : son nom, l'altitude du plan de dessin (m) et sa teinte d'aperçu. */
export type ShapeDrawingSession = { id: string; label: string; elevation: number; colour: string };

const CLOSE_REACH = 0.4, ANGLE_STEP = Math.PI / 12;

/** DESSINER UN SOL EN FORME LIBRE (demande d'usage : « je veux pouvoir dessiner un sol en forme
 *  libre »). Chaque clic pose un sommet sur le plan horizontal de dessin ; l'aperçu montre le côté
 *  en cours avec sa longueur, et la forme remplie avec sa surface. Cliquer le premier point (ou
 *  Entrée) ferme le sol ; Retour arrière retire le dernier point ; Maj aligne le côté par pas de 15° ;
 *  Échap annule. Glisser ou pincer continue de naviguer, comme pendant le tracé d'un mur. Les points
 *  appartiennent à l'appelant : rien n'est écrit dans le projet avant la fermeture. */
export function ShapeDrawingTool({ session, points, unit, onAdd, onClose, onUndo, onCancel }: {
  session: ShapeDrawingSession; points: Coordinate[]; unit: PlanUnit;
  onAdd: (point: Coordinate) => void; onClose: () => void; onUndo: () => void; onCancel: () => void;
}) {
  const ui = useTranslations();
  const { gl, camera, invalidate } = useThree();
  const [hover, setHover] = useState<{ point: Coordinate; closing: boolean } | null>(null);
  const live = useRef({ points, onAdd, onClose, onUndo, onCancel });
  useEffect(() => { live.current = { points, onAdd, onClose, onUndo, onCancel }; }, [points, onAdd, onClose, onUndo, onCancel]);
  useEffect(() => {
    const canvas = gl.domElement, raycaster = new THREE.Raycaster(), plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -session.elevation), hit = new THREE.Vector3(), gesture = new ScenePointerGesture();
    const metre = toMeters(1, unit);
    const resolve = (event: PointerEvent) => {
      const rect = canvas.getBoundingClientRect();
      raycaster.setFromCamera(new THREE.Vector2((event.clientX - rect.left) / rect.width * 2 - 1, -(event.clientY - rect.top) / rect.height * 2 + 1), camera);
      if (!raycaster.ray.intersectPlane(plane, hit)) return null;
      let point = worldToPlanCoordinate(hit, unit);
      const drawn = live.current.points, last = drawn[drawn.length - 1];
      // Maj : le côté s'aligne par pas de 15°, sa longueur est gardée.
      if (event.shiftKey && last) {
        const dx = point.x - last.x, dy = point.y - last.y, length = Math.hypot(dx, dy), angle = Math.round(Math.atan2(dy, dx) / ANGLE_STEP) * ANGLE_STEP;
        point = { x: last.x + Math.cos(angle) * length, y: last.y + Math.sin(angle) * length };
      }
      const first = drawn[0], closing = drawn.length >= 3 && first !== undefined && Math.hypot(point.x - first.x, point.y - first.y) * metre <= CLOSE_REACH;
      return { point: closing ? first! : point, closing };
    };
    const move = (event: PointerEvent) => { gesture.move(event); if (event.buttons) return; const value = resolve(event); if (value) { setHover(value); invalidate(); } };
    const down = (event: PointerEvent) => { gesture.down(event); };
    const up = (event: PointerEvent) => {
      if (!gesture.up(event)) return;
      const value = resolve(event);
      if (!value) return;
      if (value.closing) live.current.onClose(); else live.current.onAdd(value.point);
      setHover(value); invalidate();
    };
    const cancelPointer = (event: PointerEvent) => { gesture.cancel(event.pointerId); };
    const key = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable)) return;
      if (event.key === "Escape") live.current.onCancel();
      else if (event.key === "Enter" && live.current.points.length >= 3) { event.preventDefault(); live.current.onClose(); }
      else if (event.key === "Backspace" || event.key === "Delete") { event.preventDefault(); live.current.onUndo(); }
    };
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
  }, [gl, camera, invalidate, session.elevation, unit]);

  const y = session.elevation + 0.03;
  const world = (point: Coordinate): [number, number, number] => [toMeters(point.x, unit), y, toMeters(point.y, unit)];
  const outline = useMemo(() => (hover && !hover.closing ? [...points, hover.point] : points), [points, hover]);
  // Aperçu rempli dès trois sommets, triangulé par three.js (formes concaves comprises).
  const fill = useMemo(() => {
    if (outline.length < 3) return null;
    const shape = new THREE.Shape(outline.map((point) => new THREE.Vector2(toMeters(point.x, unit), -toMeters(point.y, unit))));
    return new THREE.ShapeGeometry(shape);
  }, [outline, unit]);
  useEffect(() => () => fill?.dispose(), [fill]);
  const area = outline.length >= 3 ? Math.abs(polygonArea(outline.map((point) => ({ x: toMeters(point.x, unit), y: toMeters(point.y, unit) })))) : 0;
  const last = points[points.length - 1], segment = last && hover ? Math.hypot(toMeters(hover.point.x - last.x, unit), toMeters(hover.point.y - last.y, unit)) : 0;
  const metres = (value: number) => value.toFixed(2).replace(".", ",");
  return <group>
    {fill && <mesh geometry={fill} position={[0, y - 0.005, 0]} rotation={[-Math.PI / 2, 0, 0]} raycast={() => {}}><meshBasicMaterial color={session.colour} transparent opacity={0.45} depthWrite={false} side={THREE.DoubleSide} /></mesh>}
    {points.length >= 2 && <Line points={points.map(world)} color="#b5762e" lineWidth={2.5} />}
    {last && hover && <Line points={[world(last), world(hover.point)]} color="#b5762e" lineWidth={2} dashed dashSize={0.25} gapSize={0.15} />}
    {points.length >= 2 && hover && !hover.closing && <Line points={[world(hover.point), world(points[0]!)]} color="#b5762e" lineWidth={1} dashed dashSize={0.1} gapSize={0.15} />}
    {points.map((point, index) => <mesh key={index} position={world(point)} raycast={() => {}}><sphereGeometry args={[index === 0 ? 0.14 : 0.09, 12, 8]} /><meshBasicMaterial color={index === 0 && hover?.closing ? "#2e7d32" : "#b5762e"} /></mesh>)}
    {hover && <Html position={world(hover.point)} center style={{ pointerEvents: "none", transform: "translateY(-28px)" }}>
      <span style={{ whiteSpace: "nowrap", padding: "3px 8px", borderRadius: 999, background: "#14171c", color: "#f4f1ec", fontSize: 12, fontWeight: 700 }}>
        {hover.closing ? ui("Fermer le sol") : segment > 0 ? `${metres(segment)} m` : ui("Premier point")}{area > 0 ? ` · ${metres(area)} m²` : ""}
      </span>
    </Html>}
  </group>;
}
