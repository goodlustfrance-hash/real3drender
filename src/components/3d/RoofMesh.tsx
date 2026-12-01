"use client";
import { roofOutlineGeometries } from "./roof-outline-geometry";
import { MetricBox } from "./MetricBox";
import { memo, useEffect, useMemo } from "react";
import * as THREE from "three";
import type { ThreeEvent } from "@react-three/fiber";
import { roofGeometry } from "@/lib/3d/roof";
import { toMeters } from "@/lib/3d/coordinates";
import { surfaceMaterial, sceneMaterial, DEFAULT_WALL_COLOR } from "@/components/3d/materials";
import { findMaterialDefinition } from "@/lib/3d/material-catalog";
import type { RoofDefinition, SceneSelection, SurfaceMaterialOverride } from "@/lib/3d/types";
import type { PlanUnit } from "@/types";

// Toit V1 (étape "AUTHORING 3D + BIBLIOTHÈQUE PRO", point 1). Toute la géométrie vient de
// roofGeometry() : ce composant ne calcule AUCUNE pente ni position lui-même — la même fonction
// alimente les tests, il ne peut donc pas exister deux vérités sur la forme du toit.
// Un materialId inconnu retombe sur le matériau de toiture par défaut, exactement comme WallMesh /
// RoomSurface : jamais un plantage parce qu'un catalogue a changé.
//
// LES PIGNONS. Un toit à deux pans posé sur des murs de hauteur constante laisse, à chaque bout,
// un triangle vide entre le haut des murs et le faîtage : le bâtiment était ouvert au vent. Les
// deux pignons sont fermés dans le plan des façades d'extrémité, du haut des murs au faîtage.
const GABLE_MATERIAL = new THREE.MeshStandardMaterial({ color: DEFAULT_WALL_COLOR, roughness: 0.9, side: THREE.DoubleSide });

function gableGeometry(roof: RoofDefinition, unit: PlanUnit): THREE.BufferGeometry | null {
  if (roof.outline || roof.kind !== "gable" || roof.ridgeHeight <= 0) return null;
  const minX = toMeters(roof.footprint.minX, unit), maxX = toMeters(roof.footprint.maxX, unit);
  const minZ = toMeters(roof.footprint.minY, unit), maxZ = toMeters(roof.footprint.maxY, unit);
  const base = roof.baseElevationZ, ridge = roof.baseElevationZ + roof.ridgeHeight;
  const vertices = roof.ridgeAxis === "x"
    ? [minX, base, minZ, minX, base, maxZ, minX, ridge, (minZ + maxZ) / 2, maxX, base, minZ, maxX, ridge, (minZ + maxZ) / 2, maxX, base, maxZ]
    : [minX, base, minZ, maxX, base, minZ, (minX + maxX) / 2, ridge, minZ, minX, base, maxZ, (minX + maxX) / 2, ridge, maxZ, maxX, base, maxZ];
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(vertices, 3));
  // Coordonnées de texture du parement : en largeur sur toute la façade d'extrémité, en hauteur au
  // pas d'un étage (comme une face de mur), pour que le pignon prolonge le mur qui le porte.
  const span = roof.ridgeAxis === "x" ? [minZ, maxZ] : [minX, maxX], uv: number[] = [];
  for (let index = 0; index < vertices.length; index += 3) {
    const along = roof.ridgeAxis === "x" ? vertices[index + 2]! : vertices[index]!;
    uv.push((along - span[0]!) / Math.max(.01, span[1]! - span[0]!), (vertices[index + 1]! - base) / 2.7);
  }
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  geometry.computeVertexNormals();
  return geometry;
}

function RoofMeshComponent({ roof, unit, isSelected, onSelect, override, inheritedMaterialId }: { roof: RoofDefinition; override?: SurfaceMaterialOverride; inheritedMaterialId?: string | null; unit: PlanUnit; isSelected: boolean; onSelect: (selection: SceneSelection) => void }) {
  const outlines = useMemo(() => roofOutlineGeometries(roof, unit), [roof, unit]);
  useEffect(() => () => outlines.forEach(g=>g.dispose()), [outlines]);
  const geometry = roof.outline ? {panels:[]} : roofGeometry(roof, unit);
  const gables = useMemo(() => gableGeometry(roof, unit), [roof, unit]);
  useEffect(() => () => gables?.dispose(), [gables]);
  const materialId = inheritedMaterialId ?? roof.materialId;
  const definition = materialId ? findMaterialDefinition(materialId) : undefined;
  // Les pignons prennent le parement des façades quand il a été choisi (voir plan-trace/facade-3d.ts).
  const gableDefinition = roof.gableMaterialId ? findMaterialDefinition(roof.gableMaterialId) : undefined;
  const gableMaterial = useMemo(() => {
    if (!gableDefinition) return GABLE_MATERIAL;
    const clone = (surfaceMaterial(gableDefinition, roof.gableOverride) as THREE.MeshStandardMaterial).clone();
    clone.side = THREE.DoubleSide;
    return clone;
  }, [gableDefinition, roof.gableOverride]);
  useEffect(() => () => { if (gableMaterial !== GABLE_MATERIAL) gableMaterial.dispose(); }, [gableMaterial]);
  const material = definition ? surfaceMaterial(definition, override) : sceneMaterial(isSelected ? "wall-selected" : "roof");
  return <group name="roof" userData={{ entityId: "roof", entityType: "roof" }} onClick={(event: ThreeEvent<MouseEvent>) => { event.stopPropagation(); onSelect({ entityId: "roof", entityType: "roof", levelId: roof.levelId }); }}>
    {roof.sections?.map((section,i)=><RoofMeshComponent key={`section-${i}`} roof={section} override={override} inheritedMaterialId={materialId} unit={unit} isSelected={isSelected} onSelect={onSelect}/>)}
    {outlines.map((outline,i)=><mesh key={`outline-${i}`} geometry={outline} material={material} castShadow receiveShadow />)}
    {geometry.panels.map((panel) => (
      <mesh castShadow receiveShadow key={panel.id} name={panel.id} position={[panel.center.x, panel.center.y, panel.center.z]} rotation={[panel.rotation.x, panel.rotation.y, panel.rotation.z]} material={material}>
        <MetricBox width={panel.size.x} height={panel.size.y} depth={panel.size.z} />
      </mesh>
    ))}
    {gables && <mesh name="roof-gables" geometry={gables} material={gableMaterial} castShadow receiveShadow />}
  </group>;
}

export const RoofMesh = memo(RoofMeshComponent);
