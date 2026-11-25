"use client";
import { useEffect, useRef, type Dispatch, type SetStateAction } from "react";
import { useFrame, useStore } from "@react-three/fiber";
import { PerspectiveCamera as DreiPerspectiveCamera } from "@react-three/drei";
import type { PerspectiveCamera } from "three";
import { clampPitch, clampTourFov, tourWheelDelta, TOUR_FOV } from "@/lib/3d/tour";

/** Rotation on the spot. Pointer capture keeps drags continuous and one event stream handles
 * mouse, pen and touch, so pinch gestures cannot also rotate the camera. */
export function TourCamera({ position, yaw, pitch, fov, onFovChange, label }: {
  position: { x: number; y: number; z: number };
  yaw: number;
  pitch: number;
  fov: number;
  onFovChange: Dispatch<SetStateAction<number>>;
  label: string;
}) {
  const camera = useRef<PerspectiveCamera>(null);
  const orientation = useRef({ yaw, pitch });
  const store = useStore();
  useEffect(() => { orientation.current = { yaw, pitch }; }, [yaw, pitch, position.x, position.y, position.z]);

  useEffect(() => {
    const element = store.getState().gl.domElement;
    const previousTabIndex = element.tabIndex;
    const previousLabel = element.getAttribute("aria-label");
    element.tabIndex = 0;
    element.setAttribute("aria-label", label);
    const pointers = new Map<number, { x: number; y: number }>();
    const distance = () => { const [a, b] = [...pointers.values()]; return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0; };
    const down = (event: PointerEvent) => {
      if (event.button !== 0) return;
      element.focus({ preventScroll: true });
      pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
      element.setPointerCapture(event.pointerId);
    };
    const move = (event: PointerEvent) => {
      const previous = pointers.get(event.pointerId);
      if (!previous) return;
      const before = distance();
      pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
      if (pointers.size === 2) {
        const delta = distance() - before;
        onFovChange(current => clampTourFov(current - delta * .2));
      } else if (pointers.size === 1) {
        orientation.current.yaw -= (event.clientX - previous.x) * .16;
        orientation.current.pitch = clampPitch(orientation.current.pitch - (event.clientY - previous.y) * .16);
      }
    };
    const up = (event: PointerEvent) => { pointers.delete(event.pointerId); };
    const wheel = (event: WheelEvent) => {
      event.preventDefault();
      const delta = tourWheelDelta(event.deltaY, event.deltaMode, element.clientHeight);
      onFovChange(current => clampTourFov(current + delta));
    };
    const key = (event: KeyboardEvent) => {
      if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "+", "=", "-", "0", "Home"].includes(event.key)) return;
      event.preventDefault();
      if (event.key === "+" || event.key === "=") onFovChange(current => clampTourFov(current - 8));
      if (event.key === "-") onFovChange(current => clampTourFov(current + 8));
      if (event.key === "0" || event.key === "Home") { orientation.current = { yaw, pitch: 0 }; onFovChange(TOUR_FOV.default); }
      if (event.key === "ArrowLeft") orientation.current.yaw -= 5;
      if (event.key === "ArrowRight") orientation.current.yaw += 5;
      if (event.key === "ArrowUp") orientation.current.pitch = clampPitch(orientation.current.pitch + 5);
      if (event.key === "ArrowDown") orientation.current.pitch = clampPitch(orientation.current.pitch - 5);
    };
    element.addEventListener("pointerdown", down);
    element.addEventListener("pointermove", move);
    element.addEventListener("pointerup", up);
    element.addEventListener("pointercancel", up);
    element.addEventListener("lostpointercapture", up);
    element.addEventListener("wheel", wheel, { passive: false });
    element.addEventListener("keydown", key);
    return () => {
      element.tabIndex = previousTabIndex;
      if (previousLabel === null) element.removeAttribute("aria-label"); else element.setAttribute("aria-label", previousLabel);
      element.removeEventListener("pointerdown", down);
      element.removeEventListener("pointermove", move);
      element.removeEventListener("pointerup", up);
      element.removeEventListener("pointercancel", up);
      element.removeEventListener("lostpointercapture", up);
      element.removeEventListener("wheel", wheel);
      element.removeEventListener("keydown", key);
    };
  }, [store, onFovChange, label, yaw]);

  useFrame(() => {
    const instance = camera.current;
    if (!instance) return;
    const yawRad = orientation.current.yaw * Math.PI / 180;
    const pitchRad = orientation.current.pitch * Math.PI / 180;
    instance.position.set(position.x, position.y, position.z);
    instance.lookAt(position.x + Math.sin(yawRad) * Math.cos(pitchRad), position.y + Math.sin(pitchRad), position.z - Math.cos(yawRad) * Math.cos(pitchRad));
  });
  return <DreiPerspectiveCamera ref={camera} makeDefault fov={fov} near={.05} far={600} position={[position.x, position.y, position.z]} />;
}
