"use client";
import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef } from "react";
import { OrbitControls } from "@react-three/drei";
import { useFrame, useThree } from "@react-three/fiber";
import type { OrbitControls as OrbitControlsImpl } from "three-stdlib";
import { clampAboveGround, navigationLimits } from "@/lib/3d/navigation";
import type { CameraPreset, SceneFraming, WorldCoordinate } from "@/lib/3d/types";

// Capture la position/cible/fov RÉELLES de la caméra à l'instant présent (utilisé par "Enregistrer
// cette vue", voir Real3DScene.tsx) — de simples nombres, jamais l'objet Three.js lui-même.
export interface SceneControlsHandle { zoomBy(factor: number): void; captureView(): { position: WorldCoordinate; target: WorldCoordinate; fov: number } | null; }

const TRANSITION_MS = 480;
// Ease-out cubique : rapide au départ, ralentit franchement en fin de transition — "courte et
// propre" (étape "FINITION DU WORKFLOW CORE", point 3), jamais un saut instantané ni un mouvement
// linéaire mécanique.
function easeOutCubic(t: number): number { return 1 - (1 - t) ** 3; }

interface CameraGoal { position: WorldCoordinate; target: WorldCoordinate; fov: number; }

/** `activePreset` anime la caméra vers la vue choisie (position + cible + fov, transition courte —
 *  voir TRANSITION_MS) — seulement quand l'utilisateur choisit explicitement une vue (built-in ou
 *  enregistrée). `null` ne fait jamais rien de plus que le cadrage automatique déjà en place via
 *  `target`/SceneCamera ci-dessous : aucune régression pour un projet qui n'a jamais choisi de vue.
 *  `recenterToken` (incrémenté par le bouton "Recentrer", voir ViewControls.tsx) force une animation
 *  vers le cadrage automatique MÊME si `activePreset` est déjà `null` et n'a donc pas changé de
 *  référence — un simple changement de dépendance ne suffirait pas à re-déclencher l'effet. */
export const SceneControls = forwardRef<SceneControlsHandle, { freeNavigation?: boolean; locked?: boolean; interactionLocked?: boolean; fitPresetToViewport?: boolean; framing: SceneFraming | null; activePreset?: CameraPreset | null; recenterToken?: number; interiorNavigation?: boolean }>(function SceneControls({ freeNavigation = false, locked = false, interactionLocked = false, fitPresetToViewport = false, framing, activePreset, recenterToken, interiorNavigation = false }, ref) {
  const controls = useRef<OrbitControlsImpl>(null);
  const { size, invalidate } = useThree();
  const previousAspect = useRef(size.width / size.height);
  useEffect(() => {
    const aspect = size.width / size.height, before = previousAspect.current;
    previousAspect.current = aspect;
    const camera = controls.current?.object;
    if (!interiorNavigation || !camera || !("fov" in camera) || typeof camera.fov !== "number") return;
    // Preserve the user's target, position and orbit when the inspector changes the canvas.
    const factor = Math.min(1, before) / Math.min(1, aspect);
    camera.fov = Math.min(110, Math.max(20, 2 * Math.atan(Math.tan(camera.fov * Math.PI / 360) * factor) * 180 / Math.PI));
    (camera as unknown as { updateProjectionMatrix(): void }).updateProjectionMatrix();
  }, [size.width, size.height, interiorNavigation]);
  const limits = framing ? navigationLimits(framing.radius) : null;
  const animation = useRef<{ from: CameraGoal; to: CameraGoal; startedAt: number } | null>(null);

  useImperativeHandle(ref, () => ({
    zoomBy(factor) {
      const instance = controls.current;
      if (!instance || !Number.isFinite(factor) || factor <= 0) return;
      animation.current = null;
      instance.object.position.sub(instance.target).multiplyScalar(factor).add(instance.target);
      instance.update(); invalidate();
    },
    captureView() {
      const instance = controls.current;
      if (!instance) return null;
      const camera = instance.object;
      const fov = "fov" in camera && typeof (camera as unknown as { fov: unknown }).fov === "number" ? (camera as unknown as { fov: number }).fov : 45;
      return { position: { x: camera.position.x, y: camera.position.y, z: camera.position.z }, target: { x: instance.target.x, y: instance.target.y, z: instance.target.z }, fov };
    },
  }), [invalidate]);

  const startTransition = useCallback((goal: CameraGoal | null) => {
    const instance = controls.current;
    if (!instance || !goal) return;
    const camera = instance.object;
    const currentFov = "fov" in camera && typeof (camera as unknown as { fov: unknown }).fov === "number" ? (camera as unknown as { fov: number }).fov : goal.fov;
    animation.current = { from: { position: { x: camera.position.x, y: camera.position.y, z: camera.position.z }, target: { x: instance.target.x, y: instance.target.y, z: instance.target.z }, fov: currentFov }, to: goal, startedAt: performance.now() };
  }, []);

  // Vue explicitement choisie (built-in, enregistrée, ou preset "Dessus"/"Axonométrique").
  // A drawing gesture uses a fixed top view. Keep its horizontal extent visible on a phone.
  const gestureAspect = (interactionLocked || fitPresetToViewport) ? Math.min(1, size.width / Math.max(1, size.height)) : 1;
  useEffect(() => { if (activePreset) startTransition({ position: activePreset.position, target: activePreset.target, fov: Math.min(110, 2 * Math.atan(Math.tan(activePreset.fov * Math.PI / 360) / gestureAspect) * 180 / Math.PI) }); }, [activePreset, startTransition, gestureAspect]);

  // "Recentrer" : revient au cadrage automatique du plan, que la vue active soit déjà `null` ou non
  // — dépend de `recenterToken` justement pour re-déclencher même quand `activePreset` ne change pas.
  useEffect(() => {
    if (!recenterToken || !framing) return;
    startTransition({ position: framing.position, target: framing.target, fov: 45 });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- ne doit réagir qu'au clic (recenterToken), pas à un changement continu de framing/startTransition
  }, [recenterToken]);

  useFrame(() => {
    if (locked) { animation.current = null; return; }
    const active = animation.current;
    const instance = controls.current;
    if (!active || !instance) return;
    const elapsed = performance.now() - active.startedAt;
    const t = Math.min(1, elapsed / TRANSITION_MS);
    const eased = easeOutCubic(t);
    const camera = instance.object;
    camera.position.set(
      active.from.position.x + (active.to.position.x - active.from.position.x) * eased,
      active.from.position.y + (active.to.position.y - active.from.position.y) * eased,
      active.from.position.z + (active.to.position.z - active.from.position.z) * eased,
    );
    instance.target.set(
      active.from.target.x + (active.to.target.x - active.from.target.x) * eased,
      active.from.target.y + (active.to.target.y - active.from.target.y) * eased,
      active.from.target.z + (active.to.target.z - active.from.target.z) * eased,
    );
    if ("fov" in camera) { (camera as unknown as { fov: number }).fov = active.from.fov + (active.to.fov - active.from.fov) * eased; (camera as unknown as { updateProjectionMatrix: () => void }).updateProjectionMatrix(); }
    instance.update();
    if (t >= 1) animation.current = null;
  });

  const keepAboveGround = useCallback(() => {
    if (freeNavigation) return;
    const instance = controls.current;
    if (!instance) return;
    const camera = instance.object;
    const clamped = clampAboveGround({ x: camera.position.x, y: camera.position.y, z: camera.position.z }, { x: instance.target.x, y: instance.target.y, z: instance.target.z });
    if (!clamped.adjusted) return;
    camera.position.y = clamped.camera.y;
    instance.target.y = clamped.target.y;
  }, [freeNavigation]);
  // Un déplacement manuel de l'utilisateur (drag/zoom) doit interrompre toute animation en cours,
  // sinon la transition reprendrait la main sur la caméra au frame suivant et annulerait son geste.
  const cancelAnimation = useCallback(() => { animation.current = null; }, []);
  // enabled n'est jamais passé explicitement : @react-three/drei désactive déjà automatiquement les
  // controls `makeDefault` pendant un drag de TransformControls (événement interne
  // "dragging-changed", voir FurnitureGizmo.tsx) — dupliquer ce câblage recréerait une seconde
  // source de vérité pour le même état.
  // `regress` signale chaque mouvement de caméra à R3F : sans lui, AdaptiveDpr (Real3DScene) ne
  // sait jamais qu'un geste est en cours, et la définition ne baisse jamais.
  return <OrbitControls enabled={!locked} enableRotate={!interactionLocked} enablePan={!interactionLocked} ref={controls} makeDefault regress enableDamping dampingFactor={0.08} maxPolarAngle={freeNavigation ? Math.PI - .01 : interiorNavigation ? Math.PI * .95 : Math.PI / 2 - 0.02} minDistance={interiorNavigation || freeNavigation ? .1 : limits?.minDistance} maxDistance={limits?.maxDistance} onStart={cancelAnimation} onChange={keepAboveGround} target={framing ? [framing.target.x, framing.target.y, framing.target.z] : undefined} />;
});
