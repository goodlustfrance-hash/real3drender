"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { TransformControls } from "@react-three/drei";
import { Raycaster, Vector2, Vector3, type Object3D } from "three";
import { beginPlaneDrag, continuePlaneDrag, pointOnHorizontalPlane, pointOnVerticalPlane, pointerNdc, screenTurnToYaw, wallDragPlane, worldToScreen, type PlaneDrag } from "@/lib/3d/pointer-drag";
import { furnitureTransformFromWorld, furnitureWorldTransform } from "@/lib/3d/furniture";
import { alongWallRail, furnitureMount, moveWallMounted, placeOnWallRail, resolveFurniturePlacement, snapAgainstWall, wallMountRail, type WallMountRail } from "@/lib/3d/furniture-placement";
import { toMeters } from "@/lib/3d/coordinates";
import { GIZMO_ROTATION_SNAP_RADIANS, GIZMO_SIZE, GIZMO_TRANSLATION_SNAP_METERS, type GizmoMode } from "@/lib/3d/gizmo-config";
import type { FurnitureAssetRef, FurniturePlacement, FurnitureTransformOverride } from "@/lib/3d/types";
import type { Coordinate, Level, Opening, PlanUnit, Wall } from "@/types";

/** Manipulation directe (Direct Manipulation V1) d'UN meuble sélectionné : preview visuelle libre
 *  pendant le drag (TransformControls manipule l'Object3D directement, aucun commit), puis un seul
 *  commit métier au relâchement. Si ce commit est refusé (validateFurnitureEdit), l'objet Three.js
 *  est explicitement remis à la DERNIÈRE transformation valide via furnitureWorldTransform — sans
 *  cela, l'objet resterait visuellement à la position invalide : FurnitureMesh est mémoïsé sur
 *  `placement`, qui n'a pas changé puisque le commit a été rejeté, donc React ne re-render jamais
 *  ce meuble pour corriger la vue tout seul (voir le rapport d'étape, section "Coordonnées").
 *
 *  OrbitControls n'est jamais désactivé ici explicitement : @react-three/drei le fait déjà tout
 *  seul (TransformControls écoute son propre événement interne "dragging-changed" et désactive les
 *  controls `makeDefault` pendant le drag, voir SceneControls.tsx) — un second câblage manuel du
 *  même état serait une deuxième source de vérité pour la même chose. */
interface WallDrag { rail: WallMountRail; axis: "along" | "height" | null; along0: number; plane: "wall" | "floor"; point: Vector3; normal: { x: number; z: number }; offsetAlong: number; offsetY: number; maxY: number | null }

export function FurnitureGizmo({ placement, asset, mode, unit, walls, openings, levels, room, onCommit, onInteractionChange }: { onInteractionChange?: (dragging: boolean) => void; placement: FurniturePlacement; asset?: FurnitureAssetRef | null; mode: GizmoMode; unit: PlanUnit; walls: Wall[]; openings?: Opening[]; levels?: Level[]; room?: { name: string; polygon: Coordinate[] } | null; onCommit: (patch: FurnitureTransformOverride) => boolean }) {
  const { scene, size, gl, camera, controls } = useThree();
  // Un glisser d'objet est un geste comme un mouvement de caméra : il met R3F en régression le temps
  // du geste (voir AdaptiveDpr dans Real3DScene), puis la pleine définition revient.
  const regress = useThree((state) => state.performance.regress);
  const [target, setTarget] = useState<Object3D | null>(null);

  // Retrouvée par son nom (voir FurnitureMesh.tsx : `name={placement.entityId}`) plutôt que par une
  // ref transmise manuellement à travers ProjectPlanScene/LevelGroup pour chaque meuble — un seul
  // meuble est manipulable à la fois, inutile de faire remonter une ref par meuble jusqu'ici.
  // Synchronisation avec le graphe de scène Three.js (système externe à React, comme mesurer un ref
  // DOM) : le groupe d'un meuble tout juste ajouté (AddFurniturePanel) n'est attaché à `scene` qu'au
  // commit R3F, après la passe de rendu React qui sélectionne ce meuble — un useMemo lu pendant le
  // rendu le manquerait sur cette même passe. Une seule lecture manquait AUSSI le cas du projet
  // rouvert : le groupe du meuble s'attache après l'effet et plus rien ne re-tentait la résolution,
  // laissant le gizmo absent (barre Déplacer/Tourner/Taille sans effet) jusqu'à une re-sélection.
  // La résolution est donc persistante : quelques images pour couvrir le commit R3F, puis l'événement
  // 'add' de la scène pour tout attachement tardif.
  const resolvedRef = useRef(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    resolvedRef.current = false;
    let raf = 0;
    const resolve = () => {
      const found = scene.getObjectByName(placement.entityId);
      if (found) { resolvedRef.current = true; setTarget(found); return; }
      // Retry each frame until the group is attached: negligible while pending, stops for good
      // once resolved. Three offers no scene-level child-added event ('added' fires on the child).
      raf = requestAnimationFrame(resolve);
    };
    resolve();
    return () => { cancelAnimationFrame(raf); };
  }, [scene, placement.entityId, attempt]);

  // Le gizmo ne reste accroché qu'à un objet ENCORE dans la scène. Un objet retiré de la vue
  // (changement de niveau, annulation qui le ramène hors de la pièce ouverte) laissait
  // TransformControls sur un objet détaché : une erreur par image dans la console, et une poignée qui
  // ne manipulait plus rien. Détaché, il est relâché, et la résolution par nom reprend.
  useFrame(() => {
    if (!target) return;
    let node: Object3D | null = target;
    while (node && node !== scene) node = node.parent;
    if (!node) { resolvedRef.current = false; setTarget(null); setAttempt((value) => value + 1); }
  });

  const axisVisibility = useMemo(() => {
    // rotate : seul l'axe Y (lacet) a un sens métier — rotationZ est le seul angle stocké. Autoriser
    // X/Z produirait une orientation qu'aucun champ ne peut représenter, donc un arrondi silencieux
    // au relâchement : on retire la possibilité en amont plutôt que de la corriger après coup.
    if (mode === "rotate") return { showX: false, showY: true, showZ: false };
    // translate : le meuble reste sur son niveau (aucun champ d'élévation éditable, Mode Simple
    // comme Mode Pro, voir EntityPropertiesPanel.tsx) — l'axe vertical est retiré, jamais recentré
    // après un déplacement libre.
    // Un objet MURAL se déplace aussi en hauteur : c'est sa seule façon d'être réglé à la main. Un
    // meuble au sol reste sur son niveau.
    if (mode === "translate") return { showX: true, showY: furnitureMount(asset) === "wall", showZ: true };
    // scale : les trois axes correspondent chacun à un champ déjà éditable en Mode Pro (Échelle
    // X/Y/Z) — aucune restriction supplémentaire par rapport à ce qui existe déjà.
    return { showX: true, showY: true, showZ: true };
  }, [mode, asset]);

  const revertToLastValid = useCallback(() => {
    if (!target) return;
    const world = furnitureWorldTransform(placement, unit);
    target.position.set(world.position.x, world.position.y, world.position.z);
    target.rotation.set(0, world.rotationY, 0);
    target.scale.set(world.scale.x, world.scale.y, world.scale.z);
  }, [target, placement, unit]);

  // LE CONTRAT DE PLACEMENT au relâchement (furniture-placement.ts), pour les trois gestes. Il
  // remplace l'ancien magnétisme, qui collait le CENTRE de l'objet à 3 cm de la face et enfonçait
  // donc la moitié d'un canapé dans le mur. L'emprise réelle — dimensions, échelle, rotation — est
  // ramenée contre la face par le plus court chemin ; un objet mural est reposé sur le mur le plus
  // proche, tourné vers la pièce, à la hauteur choisie. Ce qui ne tient pas est envoyé tel quel à la
  // validation, qui le refuse AVEC sa raison, et l'objet revient à sa dernière position valide.
  //
  // TransformControls recalcule la position de l'objet à chaque frame à partir de la position de
  // départ du geste : une correction « live » serait écrasée au mouvement suivant. Elle a donc lieu
  // au relâchement, une seule fois, en une seule entrée d'historique.
  const handleMouseUp = useCallback(() => {
    if (!target) return;
    onInteractionChange?.(false);
    const world = { position: { x: target.position.x, y: target.position.y, z: target.position.z }, rotationY: target.rotation.y, scale: { x: target.scale.x, y: target.scale.y, z: target.scale.z } };
    let transform = furnitureTransformFromWorld(world, unit);
    if (furnitureMount(asset) === "wall" && asset?.nominalDimensions) {
      // Un objet mural GLISSE sur son mur, sur la même face (moveWallMounted). Aucun mur valide :
      // il revient à sa dernière position — il ne reste jamais flottant, ni derrière une cloison.
      const mounted = moveWallMounted({ current: placement.transform.position, requested: transform.position, dimensions: asset.nominalDimensions, scale: transform.scale, walls, openings, levelId: placement.levelId, unit, room });
      if (!mounted) { revertToLastValid(); return; }
      transform = { ...transform, position: mounted.position, rotationZ: mounted.rotationZ };
    }
    const placed = resolveFurniturePlacement({ transform, asset, walls, levelId: placement.levelId, levels, unit, correct: true, room });
    if (placed.ok) transform = placed.transform;
    // Relâché à moins de 25 cm d'un mur, un meuble au sol s'y plaque (sa face, jamais son centre).
    if (placed.ok && mode !== "scale") transform = snapAgainstWall({ transform, asset, walls, levelId: placement.levelId, levels, unit, openings, room })?.transform ?? transform;
    const patch: FurnitureTransformOverride = { position: transform.position, rotationZ: transform.rotationZ, scale: transform.scale, elevationZ: transform.elevationZ };
    const accepted = onCommit(patch);
    if (!accepted) { revertToLastValid(); return; }
    // Réconcilie l'objet Three.js avec la valeur RÉELLEMENT enregistrée (éventuellement ramenée
    // contre la face) : sans cela, il resterait visuellement là où le geste l'avait lâché.
    const settled = furnitureWorldTransform({ ...placement, transform }, unit);
    target.position.set(settled.position.x, settled.position.y, settled.position.z);
    target.rotation.set(0, settled.rotationY, 0);
    target.scale.set(settled.scale.x, settled.scale.y, settled.scale.z);
  }, [target, onInteractionChange, unit, asset, walls, openings, placement, levels, room, mode, onCommit, revertToLastValid]);

  // SAISIR L'OBJET LUI-MÊME — au doigt comme à la souris. Au téléphone, une flèche de gizmo de
  // quelques pixels ne s'attrape pas ; l'objet, si. En mode « Déplacer », presser l'objet sélectionné
  // puis glisser le fait suivre le sol ; en mode « Tourner », le glisser de côté le fait pivoter. Le
  // geste APPARTIENT À L'OBJET : écouté en phase de capture sur le canvas, il est pris au pointeur
  // (setPointerCapture), la caméra est suspendue et ni la caméra, ni les flèches, ni la page ne le
  // reçoivent. Au relâchement, exactement le même contrat que les flèches (handleMouseUp). Un simple
  // toucher sans mouvement ne crée aucune entrée d'historique.
  useEffect(() => {
    if (!target || (mode !== "translate" && mode !== "rotate")) return;
    const element = gl.domElement;
    const raycaster = new Raycaster();
    const pointer = new Vector2();
    const world = new Vector3();
    const orbit = controls as unknown as { enabled?: boolean } | null;
    let drag: { id: number; plane: PlaneDrag | null; wall: WallDrag | null; x0: number; y0: number; rotation: number; moved: boolean; cx: number; cy: number; angle0: number } | null = null;
    // Un objet MURAL glisse sur le plan VERTICAL de son mur, le long de son rail (furniture-placement.ts).
    const wallDimensions = mode === "translate" && furnitureMount(asset) === "wall" ? asset?.nominalDimensions ?? null : null;
    const toLocal = (point: Vector3) => (target.parent ? target.parent.worldToLocal(point) : point);
    // Sonde de recette (preview uniquement, NEXT_PUBLIC_STUDIO_PROBE) : le dernier état du glisser mural.
    const probe = (state: Record<string, unknown>) => { if (process.env.NEXT_PUBLIC_STUDIO_PROBE === "1") (window as unknown as { __wallDrag?: unknown[] }).__wallDrag = [...((window as unknown as { __wallDrag?: unknown[] }).__wallDrag ?? []).slice(-40), state]; };
    const beginWallDrag = (event: PointerEvent): WallDrag | null => {
      if (!wallDimensions) { probe({ phase: "down", refused: "pas un objet mural en mode déplacer", mode, mount: furnitureMount(asset) }); return null; }
      const rail = wallMountRail({ position: placement.transform.position, dimensions: wallDimensions, scale: placement.transform.scale, walls, openings, levelId: placement.levelId, unit });
      if (!rail) { probe({ phase: "down", refused: "aucun rail", position: placement.transform.position }); return null; }
      const normal = new Vector3(rail.normal.x, 0, rail.normal.y);
      if (target.parent) normal.transformDirection(target.parent.matrixWorld);
      target.getWorldPosition(world);
      const point = world.clone();
      // Le plan que le regard coupe franchement (pointer-drag.ts) : le mur de face, le sol vu de dessus.
      aim(event);
      const plane = wallDragPlane(raycaster.ray.direction, { x: normal.x, z: normal.z });
      const hit = plane === "wall"
        ? pointOnVerticalPlane(camera, element.getBoundingClientRect(), event.clientX, event.clientY, point, { x: normal.x, z: normal.z }, raycaster)
        : pointOnHorizontalPlane(camera, element.getBoundingClientRect(), event.clientX, event.clientY, point.y, raycaster);
      if (!hit) return null;
      const local = toLocal(hit.clone());
      const level = levels?.find((candidate) => candidate.id === placement.levelId);
      const ceiling = level && Number.isFinite(level.height) ? toMeters(level.height, level.unit) : null;
      const maxY = ceiling === null ? null : Math.max(0, ceiling - wallDimensions.height * placement.transform.scale.z);
      probe({ phase: "down", wallId: rail.wallId, plane, along: rail.along, min: rail.minAlong, max: rail.maxAlong, blocked: rail.blocked, openings: openings?.length ?? 0 });
      return { rail, axis: null, along0: rail.along, plane, point, normal: { x: normal.x, z: normal.z }, offsetAlong: rail.along - alongWallRail(rail, { x: local.x, y: local.z }), offsetY: target.position.y - local.y, maxY };
    };
    // Le centre de l'objet à l'écran : en mode « Tourner », le doigt tourne AUTOUR de lui, comme un bouton.
    const screenCentre = () => {
      target.getWorldPosition(world);
      return worldToScreen(camera, element.getBoundingClientRect(), world);
    };
    const aim = (event: PointerEvent) => {
      raycaster.setFromCamera(pointerNdc(element.getBoundingClientRect(), event.clientX, event.clientY, pointer), camera);
    };
    const onDown = (event: PointerEvent) => {
      if (drag || (event.pointerType === "mouse" && event.button !== 0)) return;
      aim(event);
      // Au doigt, l'objet est souvent plus petit que le doigt : une zone autour de son centre à l'écran
      // suffit à le saisir (44 px pour déplacer, 90 px pour tourner). À la souris, il faut toucher
      // l'objet lui-même — les flèches du gizmo, juste à côté, gardent leur déplacement sur un axe.
      if (raycaster.intersectObject(target, true).length === 0) {
        if (event.pointerType === "mouse") return;
        const centre = screenCentre();
        if (Math.hypot(event.clientX - centre.x, event.clientY - centre.y) > (mode === "rotate" ? 90 : 44)) return;
      }
      // LA MÊME PROJECTION pour la souris et le doigt (pointer-drag.ts) : l'objet reste sous le pointeur.
      // Un objet mural n'utilise PAS le plan horizontal : à hauteur d'œil, ce plan est vu par la
      // tranche, et quelques pixels y valent des dizaines de mètres.
      const wall = beginWallDrag(event);
      target.getWorldPosition(world);
      const grabbed = wall ? null : beginPlaneDrag(camera, element.getBoundingClientRect(), event.clientX, event.clientY, world, raycaster);
      if (!wall && (!grabbed || wallDimensions)) return;
      const centre = screenCentre();
      drag = { id: event.pointerId, plane: grabbed, wall, x0: event.clientX, y0: event.clientY, rotation: target.rotation.y, moved: false, cx: centre.x, cy: centre.y, angle0: Math.atan2(event.clientY - centre.y, event.clientX - centre.x) };
      element.setPointerCapture(event.pointerId);
      event.preventDefault();
      event.stopImmediatePropagation();
      if (orbit) orbit.enabled = false;
      onInteractionChange?.(true);
    };
    const onMove = (event: PointerEvent) => {
      if (!drag || event.pointerId !== drag.id) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (!drag.moved && Math.hypot(event.clientX - drag.x0, event.clientY - drag.y0) < 4) return;
      drag.moved = true;
      if (mode === "rotate") {
        // Le sens dépend de QUEL CÔTÉ du plan regarde la caméra (pointer-drag.ts), jamais d'une constante.
        target.getWorldPosition(world);
        const angle = drag.rotation + screenTurnToYaw(drag.angle0, Math.atan2(event.clientY - drag.cy, event.clientX - drag.cx), camera.position.y >= world.y);
        target.rotation.y = Math.round(angle / GIZMO_ROTATION_SNAP_RADIANS) * GIZMO_ROTATION_SNAP_RADIANS;
      } else if (drag.wall) {
        const { rail, plane, point, normal, offsetAlong, offsetY, maxY } = drag.wall;
        const hit = plane === "wall"
          ? pointOnVerticalPlane(camera, element.getBoundingClientRect(), event.clientX, event.clientY, point, normal, raycaster)
          : pointOnHorizontalPlane(camera, element.getBoundingClientRect(), event.clientX, event.clientY, point.y, raycaster);
        if (!hit) return;
        const local = toLocal(hit.clone());
        // Borné aux extrémités du mur ; devant une porte ou une fenêtre, il garde sa dernière place.
        // UN SEUL AXE PAR GESTE, celui que le doigt a pris : glisser le long du mur ne change pas la
        // hauteur (à dix mètres, six pixels de dérive valent vingt-cinq centimètres), et inversement.
        if (!drag.wall.axis && Math.hypot(event.clientX - drag.x0, event.clientY - drag.y0) >= 12) drag.wall.axis = plane === "floor" || Math.abs(event.clientX - drag.x0) >= Math.abs(event.clientY - drag.y0) ? "along" : "height";
        if (!drag.wall.axis) return;
        const placed = placeOnWallRail(rail, drag.wall.axis === "along" ? alongWallRail(rail, { x: local.x, y: local.z }) + offsetAlong : drag.wall.along0);
        probe({ phase: "move", wanted: alongWallRail(rail, { x: local.x, y: local.z }) + offsetAlong, placed: placed?.along ?? null });
        if (!placed) return;
        const height = drag.wall.axis !== "height" || maxY === null ? target.position.y : Math.min(Math.max(local.y + offsetY, 0), maxY);
        target.position.set(placed.position.x, height, placed.position.y);
      } else if (drag.plane) {
        const moved = continuePlaneDrag(drag.plane, camera, element.getBoundingClientRect(), event.clientX, event.clientY, raycaster);
        if (!moved) return;
        world.set(moved.x, drag.plane.planeY, moved.z);
        if (target.parent) target.parent.worldToLocal(world);
        target.position.set(world.x, target.position.y, world.z);
      }
      regress();
    };
    const onUp = (event: PointerEvent) => {
      if (!drag || event.pointerId !== drag.id) return;
      event.stopImmediatePropagation();
      if (element.hasPointerCapture(event.pointerId)) element.releasePointerCapture(event.pointerId);
      const moved = drag.moved;
      drag = null;
      if (orbit) orbit.enabled = true;
      if (moved) handleMouseUp(); else onInteractionChange?.(false);
    };
    element.addEventListener("pointerdown", onDown, true);
    element.addEventListener("pointermove", onMove, true);
    element.addEventListener("pointerup", onUp, true);
    element.addEventListener("pointercancel", onUp, true);
    return () => {
      element.removeEventListener("pointerdown", onDown, true);
      element.removeEventListener("pointermove", onMove, true);
      element.removeEventListener("pointerup", onUp, true);
      element.removeEventListener("pointercancel", onUp, true);
      if (drag && orbit) orbit.enabled = true;
    };
  }, [target, mode, gl, camera, controls, regress, handleMouseUp, onInteractionChange, asset, placement, walls, openings, levels, unit]);

  if (!target) return null;

  return <TransformControls
    object={target}
    mode={mode}
    size={size.width < 600 ? 1.1 : GIZMO_SIZE}
    showX={axisVisibility.showX}
    showY={axisVisibility.showY}
    showZ={axisVisibility.showZ}
    translationSnap={GIZMO_TRANSLATION_SNAP_METERS}
    rotationSnap={GIZMO_ROTATION_SNAP_RADIANS}
    onMouseDown={() => onInteractionChange?.(true)}
    onMouseUp={handleMouseUp}
    onObjectChange={regress}
  />;
}
