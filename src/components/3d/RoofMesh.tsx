"use client";
import { memo } from "react";
import type { ThreeEvent } from "@react-three/fiber";
import { roofGeometry } from "@/lib/3d/roof";
import { customMaterial, sceneMaterial } from "@/components/3d/materials";
import { findMaterialDefinition } from "@/lib/3d/material-catalog";
import type { RoofDefinition, SceneSelection } from "@/lib/3d/types";
import type { PlanUnit } from "@/types";

// Toit V1 (étape "AUTHORING 3D + BIBLIOTHÈQUE PRO", point 1). Toute la géométrie vient de
// roofGeometry() : ce composant ne calcule AUCUNE pente ni position lui-même — la même fonction
// alimente les tests, il ne peut donc pas exister deux vérités sur la forme du toit.
// Un materialId inconnu retombe sur le matériau de mur par défaut, exactement comme WallMesh /
// RoomSurface : jamais un plantage parce qu'un catalogue a changé.
function RoofMeshComponent({ roof, unit, isSelected, onSelect }: { roof: RoofDefinition; unit: PlanUnit; isSelected: boolean; onSelect: (selection: SceneSelection) => void }) {
  const geometry = roofGeometry(roof, unit);
  const definition = roof.materialId ? findMaterialDefinition(roof.materialId) : undefined;
  const material = isSelected ? sceneMaterial("wall-selected") : definition ? customMaterial(definition) : sceneMaterial("wall");
  return <group name="roof" userData={{ entityId: "roof", entityType: "roof" }} onClick={(event: ThreeEvent<MouseEvent>) => { event.stopPropagation(); onSelect({ entityId: "roof", entityType: "roof", levelId: roof.levelId }); }}>
    {geometry.panels.map((panel) => (
      <mesh key={panel.id} name={panel.id} position={[panel.center.x, panel.center.y, panel.center.z]} rotation={[panel.rotation.x, panel.rotation.y, panel.rotation.z]} material={material}>
        <boxGeometry args={[panel.size.x, panel.size.y, panel.size.z]} />
      </mesh>
    ))}
  </group>;
}

export const RoofMesh = memo(RoofMeshComponent);
