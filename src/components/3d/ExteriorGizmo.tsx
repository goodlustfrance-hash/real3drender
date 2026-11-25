"use client";
import { useEffect, useRef, useState } from "react";
import { useThree } from "@react-three/fiber";
import { TransformControls } from "@react-three/drei";
import type { Object3D } from "three";
import { toMeters, worldToPlanCoordinate } from "@/lib/3d/coordinates";
import { GIZMO_ROTATION_SNAP_RADIANS, GIZMO_SIZE, type GizmoMode } from "@/lib/3d/gizmo-config";
import type { ExteriorObject, ExteriorTransformOverride } from "@/lib/3d/types";
import type { PlanUnit } from "@/types";

/** Manipulation directe d'UN objet extérieur sélectionné (étape "PASSE CIBLÉE STUDIO 3D", point 1).
 *  Strictement la même mécanique que FurnitureGizmo — preview libre pendant le drag (TransformControls
 *  manipule l'Object3D), un seul commit métier au relâchement, et remise explicite à la dernière
 *  valeur valide si ce commit est refusé (ExteriorMesh est mémoïsé sur `object`, qui n'a pas changé
 *  puisque le commit a été rejeté : React ne re-rendrait jamais l'objet pour corriger la vue seul).
 *
 *  Trois différences réelles avec le mobilier, toutes dictées par le modèle de données :
 *  - `scale` n'existe pas sur un ExteriorObject : un objet extérieur porte des DIMENSIONS en mètres
 *    (largeur/longueur/hauteur), pas un facteur d'échelle. Le mode "scale" convertit donc l'échelle
 *    Three.js appliquée pendant le geste en dimensions réelles, exactement ce que l'inspecteur
 *    éditerait à la main — jamais un champ `scale` fantôme ajouté au modèle pour l'occasion.
 *  - la position est stockée dans l'UNITÉ DU PLAN (cm/mm possibles) alors que la scène vit en
 *    mètres : d'où worldToPlanCoordinate au commit et toMeters au retour.
 *  - aucun magnétisme aux murs : un arbre ou une piscine n'a aucune raison de se coller à un mur
 *    (c'est même le contraire qu'on veut), le snap régulier du gizmo suffit. */
export function ExteriorGizmo({ object, mode, unit, onCommit, onPreview }: { object: ExteriorObject; mode: GizmoMode; unit: PlanUnit; onPreview?: (id: string, patch: ExteriorTransformOverride | null) => void; onCommit: (patch: ExteriorTransformOverride) => boolean }) {
  const { scene } = useThree();
  const dragging = useRef(false);
  const lastPreview = useRef(0);
  const [target, setTarget] = useState<Object3D | null>(null);

  // Retrouvé par son nom (voir ExteriorMesh.tsx : `name={object.entityId}`), même raison que
  // FurnitureGizmo : le groupe d'un objet tout juste ajouté n'est attaché à `scene` qu'au commit
  // R3F, après la passe React qui le sélectionne — un useMemo lu pendant le rendu le manquerait.
  // eslint-disable-next-line react-hooks/set-state-in-effect -- voir commentaire ci-dessus
  useEffect(() => { setTarget(scene.getObjectByName(object.entityId) ?? null); }, [scene, object.entityId]);
  useEffect(() => () => { dragging.current = false; onPreview?.(object.entityId, null); }, [object.entityId, onPreview]);

  if (!target) return null;

  const revertToLastValid = () => {
    target.position.set(toMeters(object.position.x, unit), object.elevationZ, toMeters(object.position.y, unit));
    target.rotation.set(0, object.rotationZ, 0);
    target.scale.set(1, 1, 1);
  };

  const handleMouseUp = () => {
    dragging.current = false;
    onPreview?.(object.entityId, null);
    if (mode === "translate") {
      // `elevationZ` suit l'axe vertical du gizmo : une jardinière posée sur une terrasse ou un
      // rocher sur un talus ont une élévation réelle, contrairement au mobilier intérieur (dont
      // l'axe Y est justement masqué, voir FurnitureGizmo).
      const patch: ExteriorTransformOverride = {
        position: worldToPlanCoordinate({ x: target.position.x, z: target.position.z }, unit),
        elevationZ: target.position.y,
      };
      if (!onCommit(patch)) revertToLastValid();
      return;
    }
    if (mode === "rotate") {
      if (!onCommit({ rotationZ: target.rotation.y })) revertToLastValid();
      else target.rotation.set(0, target.rotation.y, 0);
      return;
    }
    const dimensions = {
      width: object.dimensions.width * Math.abs(target.scale.x),
      depth: object.dimensions.depth * Math.abs(target.scale.z),
      height: object.dimensions.height * Math.abs(target.scale.y),
    };
    const accepted = onCommit({ dimensions });
    // L'échelle Three.js est TOUJOURS remise à 1 : les nouvelles dimensions sont désormais portées
    // par le modèle (donc par la géométrie reconstruite au prochain rendu). La laisser en place
    // multiplierait la mise à l'échelle une seconde fois — l'objet doublerait de taille à l'écran.
    target.scale.set(1, 1, 1);
    if (!accepted) revertToLastValid();
  };

  return <TransformControls
    object={target}
    mode={mode}
    size={GIZMO_SIZE}
    showX
    showY={mode !== "rotate"}
    showZ
    translationSnap={0.01}
    rotationSnap={GIZMO_ROTATION_SNAP_RADIANS}
    onMouseDown={() => { dragging.current = true; lastPreview.current = 0; }}
    onObjectChange={() => {
      if (!dragging.current || performance.now() - lastPreview.current < 70) return;
      lastPreview.current = performance.now();
      onPreview?.(object.entityId, {
        position: worldToPlanCoordinate({ x: target.position.x, z: target.position.z }, unit),
        elevationZ: target.position.y,
        rotationZ: target.rotation.y,
        dimensions: { width: object.dimensions.width * Math.abs(target.scale.x), depth: object.dimensions.depth * Math.abs(target.scale.z), height: object.dimensions.height * Math.abs(target.scale.y) },
      });
    }}
    onMouseUp={handleMouseUp}
  />;
}
