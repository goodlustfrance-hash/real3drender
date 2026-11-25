"use client";
import { visibleCoverPolygons } from "@/lib/3d/cover-visibility";
import type { DocumentedSurface } from "@/lib/3d/documented-surfaces";
import type { SceneSelection, SurfaceMaterialOverride } from "@/lib/3d/types";
import type { SurfaceKind } from "@/lib/3d/scene-surfaces";
import type { ThreeEvent } from "@react-three/fiber";
import { findMaterialDefinition } from "@/lib/3d/material-catalog";
import { sceneMaterial, surfaceMaterial } from "@/components/3d/materials";
import { memo, useEffect, useMemo } from "react";
import * as THREE from "three";
import { ceilingSlabLevels, isVoidRoom } from "@/lib/3d/room-view";
import type { BuildingSurface } from "@/lib/building/building-model";
import { toMeters } from "@/lib/3d/coordinates";
import type { Coordinate, PlanUnit, ProjectPlan } from "@/types";

// DALLES ET COUVERTURES DU BÂTIMENT RECONSTRUIT (voir lib/building/surfaces.ts).
//
// La dalle d'un niveau a son DESSUS au plancher du niveau : les murs, posés à l'altitude du niveau,
// démarrent donc sur elle et jamais dans le vide. Une couverture déduite repose sur le haut des
// murs qu'elle couvre. Une surface « à confirmer » garde une teinte distincte : ce que le plan ne
// dit pas n'a pas l'air de ce qu'il dit.

const SLAB = new THREE.MeshStandardMaterial({ color: "#b7b2a8", roughness: 0.92 });
const SLAB_UNCONFIRMED = new THREE.MeshStandardMaterial({ color: "#cbbd9c", roughness: 0.92 });
// Neutral presentation finish; geometry/status and unconfirmed junctions remain unchanged.
const COVER = sceneMaterial("roof");

/** Extrusion vers le BAS d'un contour de plan, dessus à y = 0 dans le repère du mesh. */
function surfaceGeometry(surface: BuildingSurface, unit: PlanUnit, depth: number, voids: readonly Coordinate[][] = [], coverPolygons?: Coordinate[][] | null): THREE.ExtrudeGeometry | null {
  if (surface.outer.length < 3) return null;
  const point = (p: { x: number; y: number }) => new THREE.Vector2(toMeters(p.x, unit), toMeters(p.y, unit));
  if (coverPolygons) return coverPolygons.length ? new THREE.ExtrudeGeometry(coverPolygons.map(polygon => new THREE.Shape(polygon.map(point))), { depth, bevelEnabled: false }) : null;
  const shape = new THREE.Shape(surface.outer.map(point));
  // UN VIDE PERCE LA DALLE : « Vide sur RDC » n'a pas de plancher. Seuls les vides entièrement dans le
  // contour de la dalle deviennent des trémies — un contour qui déborderait la casserait.
  const inside = voids.filter((hole) => hole.length >= 3 && hole.every((p) => pointInside(p, surface.outer)));
  shape.holes = [...surface.holes.filter((hole) => hole.length >= 3), ...inside].map((hole) => new THREE.Path(hole.map(point)));
  return new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false });
}

function pointInside(point: Coordinate, polygon: readonly Coordinate[]): boolean {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) { const a = polygon[i], b = polygon[j]; if ((a.y > point.y) !== (b.y > point.y) && point.x < (b.x - a.x) * (point.y - a.y) / (b.y - a.y) + a.x) inside = !inside; }
  return inside;
}

function SurfaceMesh({ surface, unit, depth, top, material, kind, ceiling = false, voids, handlers, documented }: { surface: BuildingSurface; unit: PlanUnit; depth: number; top: number; material: THREE.Material; kind: "slab" | "cover"; ceiling?: boolean; voids?: readonly Coordinate[][]; handlers?: SurfaceHandlers; documented?: DocumentedSurface[] }) {
  const geometry = useMemo(() => surfaceGeometry(surface, unit, depth, voids, kind === "cover" && documented ? visibleCoverPolygons(surface, top, documented) : null), [surface, unit, depth, voids, kind, top, documented]);
  useEffect(() => () => geometry?.dispose(), [geometry]);
  if (!geometry) return null;
  // UNE SURFACE SÉLECTIONNABLE (ticket « MATÉRIAUX ») : dalle, plafond (la dalle vue de dessous) ou
  // couverture — chacune reçoit un revêtement, et surtout n'est plus transparente au clic.
  const surfaceKind: SurfaceKind = kind === "cover" ? "cover" : ceiling ? "ceiling" : "slab";
  const selected = handlers?.selection?.entityType === "surface" && handlers.selection.entityId === surface.id;
  const chosen = handlers?.surfaceMaterials?.[surface.id];
  const definition = chosen ? findMaterialDefinition(chosen) : undefined;
  const shown = definition ? surfaceMaterial(definition, handlers?.materialOverrides?.[surface.id]) : selected ? sceneMaterial("room-selected") : material;
  const pick = handlers?.onSelect ? (event: ThreeEvent<MouseEvent>) => { event.stopPropagation(); handlers.onSelect!({ entityId: surface.id, entityType: "surface", levelId: surface.levelId, surfaceKind }); } : undefined;
  // Rotation +90° autour de X : (x, y) du plan → (x, z) monde, extrusion +Z → vers le bas.
  return <mesh name={surface.id} geometry={geometry} material={shown} rotation={[Math.PI / 2, 0, 0]} position={[0, top, 0]} receiveShadow castShadow={kind === "cover" || ceiling} onClick={pick}
    userData={{ entityId: surface.id, entityType: "surface", surfaceKind, levelId: surface.levelId, reconstructionStatus: surface.status, reconstructionNote: surface.reason }} />;
}
interface SurfaceHandlers { selection?: SceneSelection | null; onSelect?: (selection: SceneSelection) => void; surfaceMaterials?: Record<string, string>; materialOverrides?: Record<string, SurfaceMaterialOverride> }

const NO_VOIDS: readonly Coordinate[][] = [];

function BuildingSurfacesComponent({ plan, visibleLevelIds, showCovers, showUpperSlabs = false, coverLevelIds, selection, onSelect, surfaceMaterials, materialOverrides }: { plan: ProjectPlan; visibleLevelIds: ReadonlySet<string>; showCovers: boolean; showUpperSlabs?: boolean; selection?: SceneSelection | null; onSelect?: (selection: SceneSelection) => void; surfaceMaterials?: Record<string, string>; materialOverrides?: Record<string, SurfaceMaterialOverride>; /** Couvertures d'autres niveaux que ceux affichés : le plafond d'une pièce vue de l'intérieur. */ coverLevelIds?: ReadonlySet<string> }) {
  const building = plan.building;
  // Les vides documentés de chaque niveau : ils percent sa dalle.
  const voids = useMemo(() => {
    const byLevel = new Map<string, Coordinate[][]>();
    for (const room of plan.rooms) if (room.levelId && room.polygon && room.polygon.length >= 3 && isVoidRoom(room)) byLevel.set(room.levelId, [...(byLevel.get(room.levelId) ?? []), room.polygon]);
    return byLevel;
  }, [plan.rooms]);
  if (!building) return null;
  const levelTop = new Map(plan.levels.map((level) => [level.id, toMeters(level.elevationZ, level.unit)] as const));
  const slabLevels=showUpperSlabs ? ceilingSlabLevels(plan.levels,visibleLevelIds) : visibleLevelIds;
  const handlers: SurfaceHandlers = { selection, onSelect, surfaceMaterials, materialOverrides };
  return <group name="building-surfaces">
    {building.slabs.filter((slab) => slabLevels.has(slab.levelId)).map((slab) => (
      <SurfaceMesh key={slab.id} kind="slab" ceiling={!visibleLevelIds.has(slab.levelId)} surface={slab} unit={plan.unit} depth={slab.thickness} top={levelTop.get(slab.levelId) ?? 0} material={slab.status === "needs_confirmation" ? SLAB_UNCONFIRMED : SLAB} voids={voids.get(slab.levelId) ?? NO_VOIDS} handlers={handlers} />
    ))}
    {showCovers && building.covers.filter((cover) => visibleLevelIds.has(cover.levelId) || !!coverLevelIds?.has(cover.levelId)).map((cover) => (
      <SurfaceMesh key={cover.id} kind="cover" surface={cover} unit={plan.unit} depth={cover.thickness} top={cover.baseElevationZ + cover.thickness} material={COVER} handlers={handlers} documented={plan.documentedSurfaces} />
    ))}
  </group>;
}

export const BuildingSurfaces = memo(BuildingSurfacesComponent);
