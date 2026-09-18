"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { useThree } from "@react-three/fiber";
import { TransformControls } from "@react-three/drei";
import type { Object3D } from "three";
import { furnitureTransformFromWorld, furnitureWorldTransform } from "@/lib/3d/furniture";
import { snapPositionNearWalls } from "@/lib/3d/furniture-snap";
import { GIZMO_ROTATION_SNAP_RADIANS, GIZMO_SIZE, GIZMO_TRANSLATION_SNAP_METERS, type GizmoMode } from "@/lib/3d/gizmo-config";
import type { FurniturePlacement, FurnitureTransformOverride } from "@/lib/3d/types";
import type { PlanUnit, Wall } from "@/types";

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
export function FurnitureGizmo({ placement, mode, unit, walls, onCommit, onInteractionChange }: { onInteractionChange?: (dragging: boolean) => void; placement: FurniturePlacement; mode: GizmoMode; unit: PlanUnit; walls: Wall[]; onCommit: (patch: FurnitureTransformOverride) => boolean }) {
  const { scene, size } = useThree();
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
  }, [scene, placement.entityId]);

  const axisVisibility = useMemo(() => {
    // rotate : seul l'axe Y (lacet) a un sens métier — rotationZ est le seul angle stocké. Autoriser
    // X/Z produirait une orientation qu'aucun champ ne peut représenter, donc un arrondi silencieux
    // au relâchement : on retire la possibilité en amont plutôt que de la corriger après coup.
    if (mode === "rotate") return { showX: false, showY: true, showZ: false };
    // translate : le meuble reste sur son niveau (aucun champ d'élévation éditable, Mode Simple
    // comme Mode Pro, voir EntityPropertiesPanel.tsx) — l'axe vertical est retiré, jamais recentré
    // après un déplacement libre.
    if (mode === "translate") return { showX: true, showY: false, showZ: true };
    // scale : les trois axes correspondent chacun à un champ déjà éditable en Mode Pro (Échelle
    // X/Y/Z) — aucune restriction supplémentaire par rapport à ce qui existe déjà.
    return { showX: true, showY: true, showZ: true };
  }, [mode]);

  if (!target) return null;

  const revertToLastValid = () => {
    const world = furnitureWorldTransform(placement, unit);
    target.position.set(world.position.x, world.position.y, world.position.z);
    target.rotation.set(0, world.rotationY, 0);
    target.scale.set(world.scale.x, world.scale.y, world.scale.z);
  };

  // Le magnétisme mur (Smart Placement) est appliqué au RELÂCHEMENT, jamais pendant le drag en
  // continu : TransformControls recalcule la position de l'objet à chaque frame à partir de la
  // position de départ du geste + le déplacement cumulé du pointeur, pas de manière incrémentale —
  // une mutation de target.position depuis un écouteur "objectChange" serait donc écrasée dès le
  // mouvement suivant, un magnétisme "live" fiable exigerait de recoder ce calcul en parallèle de
  // TransformControls. Snapper au relâchement reste "léger" et sans risque de tremblement.
  const handleMouseUp = () => {
    onInteractionChange?.(false);
    const world = { position: { x: target.position.x, y: target.position.y, z: target.position.z }, rotationY: target.rotation.y, scale: { x: target.scale.x, y: target.scale.y, z: target.scale.z } };
    let transform = furnitureTransformFromWorld(world, unit);
    if (mode === "translate") {
      const snap = snapPositionNearWalls(transform.position, walls, unit, placement.levelId);
      transform = { ...transform, position: snap.position };
    }
    const patch: FurnitureTransformOverride = mode === "translate" ? { position: transform.position } : mode === "rotate" ? { rotationZ: transform.rotationZ } : { scale: transform.scale };
    const accepted = onCommit(patch);
    if (!accepted) { revertToLastValid(); return; }
    if (mode === "translate") {
      // Réconcilie l'objet Three.js avec la valeur RÉELLEMENT committée (potentiellement
      // magnétisée) : sans cela, l'objet resterait visuellement à la position brute du drag pendant
      // que SceneEdits retient la position magnétisée — le même risque de désynchronisation que le
      // rejet, voir revertToLastValid ci-dessus.
      const settled = furnitureWorldTransform({ ...placement, transform: { ...placement.transform, position: transform.position } }, unit);
      target.position.set(settled.position.x, settled.position.y, settled.position.z);
    }
  };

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
