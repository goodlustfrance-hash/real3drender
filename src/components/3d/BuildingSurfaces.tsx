"use client";
import { memo, useEffect, useMemo } from "react";
import * as THREE from "three";
import { ceilingSlabLevels } from "@/lib/3d/room-view";
import type { BuildingSurface } from "@/lib/building/building-model";
import { toMeters } from "@/lib/3d/coordinates";
import type { PlanUnit, ProjectPlan } from "@/types";

// DALLES ET COUVERTURES DU BÂTIMENT RECONSTRUIT (voir lib/building/surfaces.ts).
//
// La dalle d'un niveau a son DESSUS au plancher du niveau : les murs, posés à l'altitude du niveau,
// démarrent donc sur elle et jamais dans le vide. Une couverture déduite repose sur le haut des
// murs qu'elle couvre. Une surface « à confirmer » garde une teinte distincte : ce que le plan ne
// dit pas n'a pas l'air de ce qu'il dit.

const SLAB = new THREE.MeshStandardMaterial({ color: "#b7b2a8", roughness: 0.92 });
const SLAB_UNCONFIRMED = new THREE.MeshStandardMaterial({ color: "#cbbd9c", roughness: 0.92 });
// Neutral presentation finish; geometry/status and unconfirmed junctions remain unchanged.
const COVER = new THREE.MeshStandardMaterial({ color: "#e6e1d8", roughness: 0.85 });

/** Extrusion vers le BAS d'un contour de plan, dessus à y = 0 dans le repère du mesh. */
function surfaceGeometry(surface: BuildingSurface, unit: PlanUnit, depth: number): THREE.ExtrudeGeometry | null {
  if (surface.outer.length < 3) return null;
  const point = (p: { x: number; y: number }) => new THREE.Vector2(toMeters(p.x, unit), toMeters(p.y, unit));
  const shape = new THREE.Shape(surface.outer.map(point));
  shape.holes = surface.holes.filter((hole) => hole.length >= 3).map((hole) => new THREE.Path(hole.map(point)));
  return new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false });
}

function SurfaceMesh({ surface, unit, depth, top, material, kind, ceiling = false }: { surface: BuildingSurface; unit: PlanUnit; depth: number; top: number; material: THREE.Material; kind: "slab" | "cover"; ceiling?: boolean }) {
  const geometry = useMemo(() => surfaceGeometry(surface, unit, depth), [surface, unit, depth]);
  useEffect(() => () => geometry?.dispose(), [geometry]);
  if (!geometry) return null;
  // Rotation +90° autour de X : (x, y) du plan → (x, z) monde, extrusion +Z → vers le bas.
  return <mesh name={surface.id} geometry={geometry} material={material} rotation={[Math.PI / 2, 0, 0]} position={[0, top, 0]} receiveShadow castShadow={kind === "cover" || ceiling}
    userData={{ entityId: surface.id, entityType: kind, levelId: surface.levelId, reconstructionStatus: surface.status, reconstructionNote: surface.reason }} />;
}

function BuildingSurfacesComponent({ plan, visibleLevelIds, showCovers, showUpperSlabs = false }: { plan: ProjectPlan; visibleLevelIds: ReadonlySet<string>; showCovers: boolean; showUpperSlabs?: boolean }) {
  const building = plan.building;
  if (!building) return null;
  const levelTop = new Map(plan.levels.map((level) => [level.id, toMeters(level.elevationZ, level.unit)] as const));
  const slabLevels=showUpperSlabs ? ceilingSlabLevels(plan.levels,visibleLevelIds) : visibleLevelIds;
  return <group name="building-surfaces">
    {building.slabs.filter((slab) => slabLevels.has(slab.levelId)).map((slab) => (
      <SurfaceMesh key={slab.id} kind="slab" ceiling={!visibleLevelIds.has(slab.levelId)} surface={slab} unit={plan.unit} depth={slab.thickness} top={levelTop.get(slab.levelId) ?? 0} material={slab.status === "needs_confirmation" ? SLAB_UNCONFIRMED : SLAB} />
    ))}
    {showCovers && building.covers.filter((cover) => visibleLevelIds.has(cover.levelId)).map((cover) => (
      <SurfaceMesh key={cover.id} kind="cover" surface={cover} unit={plan.unit} depth={cover.thickness} top={cover.baseElevationZ + cover.thickness} material={COVER} />
    ))}
  </group>;
}

export const BuildingSurfaces = memo(BuildingSurfacesComponent);
