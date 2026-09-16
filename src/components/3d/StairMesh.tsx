"use client";
import { Edges } from "@react-three/drei";
import * as THREE from "three";
import { memo, useMemo } from "react";
import type { ThreeEvent } from "@react-three/fiber";
import { toMeters } from "@/lib/3d/coordinates";
import { sceneMaterial } from "@/components/3d/materials";
import type { SceneSelection } from "@/lib/3d/types";
import type { Coordinate, PlanUnit, Stair } from "@/types";

// DE VRAIES MARCHES (ticket « ESCALIERS ARCHITECTURAUX RÉELS — VILLA MIMOUN », point 3).
//
// Chaque marche est le VOLUME d'une marche : son contour exact tel qu'il est dessiné sur le plan,
// extrudé de la hauteur d'une contremarche, posé à sa propre altitude. Ni rampe inclinée, ni bloc,
// ni prisme approximatif — l'escalier de la Villa Mimoun tourne d'un quart en bas sur deux marches
// BALANCÉES, qui sont des triangles : un volume rectangulaire les aurait fait déborder dans le mur.
//
// Rien n'est dessiné SOUS les marches. Le plan annote « Escalier léger » ; poser une masse pleine
// jusqu'au sol inventerait une paillasse en béton que le dossier ne décrit nulle part. Le dessous
// reste donc le profil en dents de scie des marches elles-mêmes — ce qui est dessiné, et rien de
// plus.
//
// La géométrie est relative au PLANCHER DE DÉPART : le groupe du niveau porte déjà son altitude
// (voir LevelGroup), comme pour les murs et les pièces.
function shapeOf(polygon: Coordinate[], unit: PlanUnit): THREE.Shape | null {
  if (polygon.length < 3) return null;
  const shape = new THREE.Shape();
  shape.moveTo(toMeters(polygon[0].x, unit), toMeters(polygon[0].y, unit));
  for (const point of polygon.slice(1)) shape.lineTo(toMeters(point.x, unit), toMeters(point.y, unit));
  shape.closePath();
  return shape;
}

interface Slab { key: string; shape: THREE.Shape; top: number; thickness: number; }

function StairMeshComponent({ stair, unit, isSelected, onSelect }: { stair: Stair; unit: PlanUnit; isSelected: boolean; onSelect: (selection: SceneSelection) => void }) {
  const rise = stair.riserHeight;
  const slabs = useMemo<Slab[]>(() => {
    if (rise === undefined || rise <= 0) return [];
    const built: Slab[] = [];
    for (const step of stair.steps ?? []) {
      const shape = shapeOf(step.polygon, unit);
      if (shape) built.push({ key: `${stair.id}:m${step.index}`, shape, top: toMeters(step.treadElevationZ, unit), thickness: toMeters(step.riserHeight ?? rise, unit) });
    }
    for (const landing of stair.landings ?? []) {
      const shape = shapeOf(landing.polygon, unit);
      if (shape) built.push({ key: landing.id, shape, top: toMeters(landing.elevationZ, unit), thickness: toMeters(rise, unit) });
    }
    return built;
  }, [stair, unit, rise]);
  if (slabs.length === 0) return null;

  const material = sceneMaterial(isSelected ? "stair-selected" : "stair");
  const select = (event: ThreeEvent<MouseEvent>) => {
    event.stopPropagation();
    onSelect({ entityId: stair.id, entityType: "stair", levelId: stair.levelId });
  };
  return <group name={stair.id} userData={{ entityId: stair.id, entityType: "stair", levelId: stair.levelId }}>
    {slabs.map((slab) => <mesh
      key={slab.key}
      name={slab.key}
      // La rotation est celle des surfaces de pièce (RoomSurface) : le repère du plan (x, y) devient
      // (x, z) au sol. L'extrusion part donc vers le bas, et la marche est posée par son DESSUS —
      // son nez est à l'altitude lue, sa contremarche descend vers la marche précédente.
      rotation={[Math.PI / 2, 0, 0]}
      position={[0, slab.top, 0]}
      material={material}
      onClick={select}
      userData={{ entityId: stair.id, entityType: "stair", levelId: stair.levelId }}
    >
      <extrudeGeometry args={[slab.shape, { depth: slab.thickness, bevelEnabled: false }]} />
      {stair.location === "exterior" && <Edges userData={{pathtracingOmit:"Traits de contour d’édition exclus ; la géométrie correspondante est conservée."}} color="#68655f" />}
    </mesh>)}
  </group>;
}

export const StairMesh = memo(StairMeshComponent);
