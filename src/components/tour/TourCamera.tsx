"use client";
import { useEffect, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { PerspectiveCamera as DreiPerspectiveCamera } from "@react-three/drei";
import type { PerspectiveCamera } from "three";
import { clampPitch, normalizeYaw } from "@/lib/3d/tour";

// Caméra de visite : rotation LIBRE sur place, 360° complets.
//
// Ce n'est délibérément PAS OrbitControls (celui du Studio) : OrbitControls tourne AUTOUR d'une
// cible extérieure, avec un angle polaire bloqué au-dessus du sol et une distance bornée — c'est un
// viewport d'édition. Ici la caméra ne se déplace jamais : elle pivote sur elle-même depuis le point
// de visite, exactement comme un visiteur qui tourne la tête. D'où un contrôleur dédié, minimal :
//   - glisser (souris ou doigt) -> lacet illimité sur 360°, tangage borné à ±85° ;
//   - molette / pincement       -> champ de vision (zoom optique), borné ;
//   - aucune inertie parasite   -> le mouvement s'arrête où le doigt s'arrête.
//
// Le lacet n'est jamais normalisé PENDANT le geste : le laisser filer au-delà de 360° évite un saut
// visuel quand on repasse par l'origine en tournant continûment.

export const TOUR_FOV = { min: 35, max: 100, default: 72 } as const;
const DRAG_SENSITIVITY = 0.16;

export function TourCamera({ position, yaw, pitch, onOrientationChange }: {
  position: { x: number; y: number; z: number };
  yaw: number;
  pitch: number;
  onOrientationChange?: (orientation: { yaw: number; pitch: number }) => void;
}) {
  const camera = useRef<PerspectiveCamera>(null);
  const orientation = useRef({ yaw, pitch });
  const fov = useRef<number>(TOUR_FOV.default);
  const gl = useThree((state) => state.gl);

  // Un changement de point réoriente la caméra sur l'orientation initiale enregistrée pour CE
  // point : arriver quelque part doit toujours donner le cadrage voulu par l'auteur.
  useEffect(() => { orientation.current = { yaw, pitch }; }, [yaw, pitch, position.x, position.y, position.z]);

  useEffect(() => {
    const element = gl.domElement;
    let dragging = false;
    let lastX = 0;
    let lastY = 0;
    let pinchDistance: number | null = null;

    const touchDistance = (touches: TouchList) => Math.hypot(touches[0].clientX - touches[1].clientX, touches[0].clientY - touches[1].clientY);

    const start = (x: number, y: number) => { dragging = true; lastX = x; lastY = y; };
    const move = (x: number, y: number) => {
      if (!dragging) return;
      // Glisser vers la gauche fait tourner la vue vers la droite : on « attrape » le panorama,
      // c'est la convention de tous les lecteurs 360.
      orientation.current.yaw -= (x - lastX) * DRAG_SENSITIVITY;
      orientation.current.pitch = clampPitch(orientation.current.pitch - (y - lastY) * DRAG_SENSITIVITY);
      lastX = x; lastY = y;
      onOrientationChange?.({ yaw: normalizeYaw(orientation.current.yaw), pitch: orientation.current.pitch });
    };
    const end = () => { dragging = false; pinchDistance = null; };

    const onPointerDown = (event: PointerEvent) => { if (event.button === 0) start(event.clientX, event.clientY); };
    const onPointerMove = (event: PointerEvent) => move(event.clientX, event.clientY);
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      fov.current = Math.min(TOUR_FOV.max, Math.max(TOUR_FOV.min, fov.current + Math.sign(event.deltaY) * 4));
    };
    // Tactile géré explicitement (et non via les seuls PointerEvents) pour pouvoir distinguer le
    // glissé à un doigt du pincement à deux, et appeler preventDefault sur un listener non passif —
    // sans quoi le navigateur mobile fait défiler la page pendant qu'on tourne la vue.
    const onTouchStart = (event: TouchEvent) => {
      if (event.touches.length === 1) start(event.touches[0].clientX, event.touches[0].clientY);
      else if (event.touches.length === 2) { dragging = false; pinchDistance = touchDistance(event.touches); }
    };
    const onTouchMove = (event: TouchEvent) => {
      event.preventDefault();
      if (event.touches.length === 1) move(event.touches[0].clientX, event.touches[0].clientY);
      else if (event.touches.length === 2 && pinchDistance !== null) {
        const distance = touchDistance(event.touches);
        fov.current = Math.min(TOUR_FOV.max, Math.max(TOUR_FOV.min, fov.current - (distance - pinchDistance) * 0.12));
        pinchDistance = distance;
      }
    };

    // Curseur et `touch-action` sont posés en CSS (voir .tour-canvas canvas) plutôt qu'ici :
    // écrire dans le style du canvas depuis cet effet reviendrait à muter, après le rendu, une
    // valeur issue d'un hook — ce que le compilateur React refuse, à raison.
    element.addEventListener("pointerdown", onPointerDown);
    element.addEventListener("pointermove", onPointerMove);
    element.addEventListener("wheel", onWheel, { passive: false });
    element.addEventListener("touchstart", onTouchStart, { passive: true });
    element.addEventListener("touchmove", onTouchMove, { passive: false });
    window.addEventListener("pointerup", end);
    window.addEventListener("touchend", end);
    window.addEventListener("touchcancel", end);
    return () => {
      element.removeEventListener("pointerdown", onPointerDown);
      element.removeEventListener("pointermove", onPointerMove);
      element.removeEventListener("wheel", onWheel);
      element.removeEventListener("touchstart", onTouchStart);
      element.removeEventListener("touchmove", onTouchMove);
      window.removeEventListener("pointerup", end);
      window.removeEventListener("touchend", end);
      window.removeEventListener("touchcancel", end);
    };
  }, [gl, onOrientationChange]);

  useFrame(() => {
    const instance = camera.current;
    if (!instance) return;
    const yawRad = orientation.current.yaw * (Math.PI / 180);
    const pitchRad = orientation.current.pitch * (Math.PI / 180);
    // yaw 0 => regard vers -Z, sens horaire vu de dessus : la même convention que TourPoint.yaw et
    // que le placement depuis le Studio, sinon un point ne démarrerait pas sur le cadrage choisi.
    const cosPitch = Math.cos(pitchRad);
    instance.position.set(position.x, position.y, position.z);
    instance.lookAt(
      position.x + Math.sin(yawRad) * cosPitch,
      position.y + Math.sin(pitchRad),
      position.z - Math.cos(yawRad) * cosPitch,
    );
    if (instance.fov !== fov.current) { instance.fov = fov.current; instance.updateProjectionMatrix(); }
  });

  return <DreiPerspectiveCamera ref={camera} makeDefault fov={TOUR_FOV.default} near={0.05} far={600} position={[position.x, position.y, position.z]} />;
}
