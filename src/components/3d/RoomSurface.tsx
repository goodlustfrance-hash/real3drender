"use client";
import * as THREE from "three";
import { memo } from "react";
import type { ThreeEvent } from "@react-three/fiber";
import { toMeters } from "@/lib/3d/coordinates";
import { createGeometryCache, roomSurfaceKey } from "@/lib/3d/geometry-cache";
import { surfaceMaterial, sceneMaterial } from "@/components/3d/materials";
import { findMaterialDefinition } from "@/lib/3d/material-catalog";
import type { SceneSelection, SurfaceMaterialOverride } from "@/lib/3d/types";
import type { PlanUnit, Room } from "@/types";

const shapeCache = createGeometryCache<THREE.Shape | null>();

function buildShape(room: Room, unit: PlanUnit): THREE.Shape | null {
  const points = room.polygon || (room.dimensions ? [{ x: room.position.x, y: room.position.y }, { x: room.position.x + room.dimensions.width, y: room.position.y }, { x: room.position.x + room.dimensions.width, y: room.position.y + room.dimensions.height }, { x: room.position.x, y: room.position.y + room.dimensions.height }] : []);
  if (points.length < 3) return null;
  const shape = new THREE.Shape();
  shape.moveTo(toMeters(points[0].x, unit), toMeters(points[0].y, unit));
  points.slice(1).forEach((point) => shape.lineTo(toMeters(point.x, unit), toMeters(point.y, unit)));
  shape.closePath();
  return shape;
}

// materialId (Phase 4 — Asset & Material Foundation) : même principe que WallMesh — un materialId
// inconnu (catalogue rechargé sans cette entrée, document corrompu) retombe sur le rendu par
// défaut (le tint de sélection existant) plutôt que de planter. La sélection reste toujours
// prioritaire sur le matériau appliqué, exactement comme pour un mur.
function RoomSurfaceComponent({ room, unit, isSelected, onSelect, materialId, materialOverride }: { room: Room; unit: PlanUnit; isSelected: boolean; onSelect: (selection: SceneSelection) => void; materialId?: string; materialOverride?: SurfaceMaterialOverride }) {
  const shape = shapeCache.get(roomSurfaceKey(room, unit), () => buildShape(room, unit));
  if (!shape) return null;
  const customDefinition = materialId ? findMaterialDefinition(materialId) : undefined;
  const material = isSelected ? sceneMaterial("room-selected") : customDefinition ? surfaceMaterial(customDefinition, materialOverride) : sceneMaterial("room");
  return <mesh name={room.id} rotation={[Math.PI / 2, 0, 0]} position={[0, 0.01, 0]} material={material} onClick={(event: ThreeEvent<MouseEvent>) => { event.stopPropagation(); onSelect({ entityId: room.id, entityType: "room", levelId: room.levelId }); }} userData={{ entityId: room.id, entityType: "room", levelId: room.levelId }}><shapeGeometry args={[shape]} /></mesh>;
}

export const RoomSurface = memo(RoomSurfaceComponent);
