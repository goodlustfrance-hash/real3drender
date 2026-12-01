"use client";
import { memo, useMemo } from "react";
import type { FurnitureAssetRef, LevelView, SceneSelection, SurfaceMaterialOverride, WallPlinth } from "@/lib/3d/types";
import { RoomCutWall } from "./RoomCutWall";
import type { PlanUnit, Room } from "@/types";
import { WallMesh } from "@/components/3d/WallMesh";
import { RoomSurface } from "@/components/3d/RoomSurface";
import { FacadeSpanMesh } from "@/components/3d/FacadeSpanMesh";
import { FurnitureMesh } from "@/components/3d/FurnitureMesh";
import { StairMesh } from "@/components/3d/StairMesh";
import { toMeters } from "@/lib/3d/coordinates";
import { isVoidRoom, roomBoundary, roomFacingSide } from "@/lib/3d/room-view";
import type { Wall } from "@/types";

const scopedSelection = (selection: SceneSelection | null, wallId: string, selectedWallId: string | null) => selection && selectedWallId === wallId ? selection : null;

function LevelGroupComponent({ view, unit, catalog, selection, selectedWallId, onSelect, wallMaterials, wallPlinths, roomMaterials, furnitureVariants, furnitureFinishes, showOpeningMarkers = false, materialOverrides, cutRoom, contextOnly = false, cutTops = true }: { view: LevelView; unit: PlanUnit; catalog: FurnitureAssetRef[]; selection: SceneSelection | null; selectedWallId: string | null; onSelect: (selection: SceneSelection) => void; wallMaterials: Record<string, string>; wallPlinths?: Record<string, WallPlinth>; roomMaterials: Record<string, string>; furnitureVariants: Record<string, string>; furnitureFinishes?: import("@/lib/3d/types").SceneEdits["furnitureFinishes"]; showOpeningMarkers?: boolean; cutRoom?: Room; materialOverrides?: Record<string, SurfaceMaterialOverride>; /** Volume aperçu autour de la pièce (vide au-dessus) : faces orientées par `cutRoom`, sans tête de coupe. */ contextOnly?: boolean; /** Têtes de coupe des murs : vues Dessus et Coupe seulement (sous un plafond, elles sont invisibles). */ cutTops?: boolean }) {
  const { level, walls, rooms, furniture, facadeSpans, stairs } = view;
  // LE PAREMENT DE FAÇADE HABILLE L'EXTÉRIEUR. Hors de la pièce en cours (vue de la maison, ce qu'on
  // aperçoit autour d'une pièce), la face d'un mur à parement qui borde une pièce reçoit l'enduit
  // intérieur : vu par une porte ou depuis une double hauteur, un séjour n'est pas rouge.
  const finishedSides = useMemo(() => {
    const sides = new Map<string, "front" | "back" | "both">();
    if (cutRoom) return sides;
    for (const { wall } of walls) {
      if (!wall.documentaryFinish) continue;
      let front = false, back = false;
      for (const room of rooms) { const side = roomBoundary(wall, room, unit)?.side; if (side === "front") front = true; else if (side === "back") back = true; }
      if (front || back) sides.set(wall.id, front && back ? "both" : front ? "front" : "back");
    }
    return sides;
  }, [cutRoom, walls, rooms, unit]);
  return <group name={level.id} position={[0, toMeters(level.elevationZ, level.unit), 0]} userData={{ entityId: level.id, entityType: "level" }}>
    {rooms.filter((room) => !isVoidRoom(room)).map((room) => <RoomSurface key={room.id} room={room} unit={unit} isSelected={selection?.entityType === "room" && selection.entityId === room.id} onSelect={onSelect} materialId={roomMaterials[room.id]} materialOverride={materialOverrides?.[room.id]} />)}
    {walls.map(({ wall, openings }) => <RoomCutWall key={wall.id} wall={wall} room={cutRoom} unit={unit}><WallMesh openingOverrides={materialOverrides} wall={wall} openings={openings} unit={unit} selection={scopedSelection(selection, wall.id, selectedWallId)} onSelect={onSelect} materialId={wallMaterials[wall.id]} plinth={wallPlinths?.[wall.id]} faceMaterials={{front:wallMaterials[`${wall.id}:face:front`],back:wallMaterials[`${wall.id}:face:back`]}} faceOverrides={{front:materialOverrides?.[`${wall.id}:face:front`],back:materialOverrides?.[`${wall.id}:face:back`]}} showOpeningMarkers={showOpeningMarkers} materialOverride={materialOverrides?.[wall.id]} interiorFace={cutRoom ? roomFacingSide(wall, cutRoom, unit) : finishedSides.get(wall.id) ?? null} cutTop={!!cutRoom && !contextOnly && cutTops} /></RoomCutWall>)}
    {facadeSpans.map((span) => <RoomCutWall key={span.id} wall={span as unknown as Wall} room={cutRoom} unit={unit}><FacadeSpanMesh span={span} unit={unit} storeyHeight={toMeters(level.height, level.unit)} /></RoomCutWall>)}
    {stairs.map((stair) => <StairMesh key={stair.id} stair={stair} unit={unit} isSelected={selection?.entityType === "stair" && selection.entityId === stair.id} onSelect={onSelect} />)}
    {furniture.map((placement) => <FurnitureMesh key={placement.entityId} placement={placement} catalog={catalog} unit={unit} isSelected={selection?.entityType === "furniture" && selection.entityId === placement.entityId} onSelect={onSelect} variantId={furnitureVariants[placement.entityId]} finish={furnitureFinishes?.[placement.entityId]} showMarkers={showOpeningMarkers} />)}
  </group>;
}

export const LevelGroup = memo(LevelGroupComponent);
