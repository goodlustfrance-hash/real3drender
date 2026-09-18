"use client";
import { memo } from "react";
import type { FurnitureAssetRef, LevelView, SceneSelection, SurfaceMaterialOverride } from "@/lib/3d/types";
import { RoomCutWall } from "./RoomCutWall";
import type { PlanUnit, Room } from "@/types";
import { WallMesh } from "@/components/3d/WallMesh";
import { RoomSurface } from "@/components/3d/RoomSurface";
import { FacadeSpanMesh } from "@/components/3d/FacadeSpanMesh";
import { FurnitureMesh } from "@/components/3d/FurnitureMesh";
import { StairMesh } from "@/components/3d/StairMesh";
import { toMeters } from "@/lib/3d/coordinates";
import { roomFacingSide } from "@/lib/3d/room-view";
import type { Wall } from "@/types";

const scopedSelection = (selection: SceneSelection | null, wallId: string, selectedWallId: string | null) => selection && selectedWallId === wallId ? selection : null;

function LevelGroupComponent({ view, unit, catalog, selection, selectedWallId, onSelect, wallMaterials, roomMaterials, furnitureVariants, showOpeningMarkers = false, materialOverrides, cutRoom }: { view: LevelView; unit: PlanUnit; catalog: FurnitureAssetRef[]; selection: SceneSelection | null; selectedWallId: string | null; onSelect: (selection: SceneSelection) => void; wallMaterials: Record<string, string>; roomMaterials: Record<string, string>; furnitureVariants: Record<string, string>; showOpeningMarkers?: boolean; cutRoom?: Room; materialOverrides?: Record<string, SurfaceMaterialOverride> }) {
  const { level, walls, rooms, furniture, facadeSpans, stairs } = view;
  return <group name={level.id} position={[0, toMeters(level.elevationZ, level.unit), 0]} userData={{ entityId: level.id, entityType: "level" }}>
    {rooms.map((room) => <RoomSurface key={room.id} room={room} unit={unit} isSelected={selection?.entityType === "room" && selection.entityId === room.id} onSelect={onSelect} materialId={roomMaterials[room.id]} materialOverride={materialOverrides?.[room.id]} />)}
    {walls.map(({ wall, openings }) => <RoomCutWall key={wall.id} wall={wall} room={cutRoom} unit={unit}><WallMesh openingOverrides={materialOverrides} wall={wall} openings={openings} unit={unit} selection={scopedSelection(selection, wall.id, selectedWallId)} onSelect={onSelect} materialId={wallMaterials[wall.id]} faceMaterials={{front:wallMaterials[`${wall.id}:face:front`],back:wallMaterials[`${wall.id}:face:back`]}} faceOverrides={{front:materialOverrides?.[`${wall.id}:face:front`],back:materialOverrides?.[`${wall.id}:face:back`]}} showOpeningMarkers={showOpeningMarkers} materialOverride={materialOverrides?.[wall.id]} interiorFace={cutRoom ? roomFacingSide(wall, cutRoom, unit) : null} /></RoomCutWall>)}
    {facadeSpans.map((span) => <RoomCutWall key={span.id} wall={span as unknown as Wall} room={cutRoom} unit={unit}><FacadeSpanMesh span={span} unit={unit} /></RoomCutWall>)}
    {stairs.map((stair) => <StairMesh key={stair.id} stair={stair} unit={unit} isSelected={selection?.entityType === "stair" && selection.entityId === stair.id} onSelect={onSelect} />)}
    {furniture.map((placement) => <FurnitureMesh key={placement.entityId} placement={placement} catalog={catalog} unit={unit} isSelected={selection?.entityType === "furniture" && selection.entityId === placement.entityId} onSelect={onSelect} variantId={furnitureVariants[placement.entityId]} showMarkers={showOpeningMarkers} />)}
  </group>;
}

export const LevelGroup = memo(LevelGroupComponent);
