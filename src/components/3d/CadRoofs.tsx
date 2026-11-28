"use client";
import { memo, useEffect, useMemo } from "react";
import * as THREE from "three";
import type { ThreeEvent } from "@react-three/fiber";
import type { CadRoof, PlanUnit } from "@/types";
import type { SceneSelection, SurfaceMaterialOverride } from "@/lib/3d/types";
import { toMeters } from "@/lib/3d/coordinates";
import { pitchedRoofGeometry, roofClosureGeometry } from "@/lib/3d/cad-roof-geometry";
import { keptRoofs } from "@/lib/cad/cad-roofs";
import { findMaterialDefinition } from "@/lib/3d/material-catalog";
import { sceneMaterial, surfaceMaterial, DEFAULT_WALL_COLOR } from "@/components/3d/materials";

/** LES TOITS LUS SUR LES PLANS D'ÉTAGE (ticket « DERET COMPLET »). Un toit à pans est dessiné pan par
 *  pan, relevé à la pente supposée depuis son égout ; un toit plat ou une terrasse est une dalle
 *  posée sur le haut des murs couverts. Chacun est UNE SURFACE SÉLECTIONNABLE, qui reçoit un
 *  matériau comme un mur ou un sol — jamais une extrusion pleine hauteur. */
const DEFAULTS: Record<CadRoof["kind"], THREE.Material> = {
  pitched: new THREE.MeshStandardMaterial({ color: "#a8654a", roughness: 0.92, side: THREE.DoubleSide }),
  flat: new THREE.MeshStandardMaterial({ color: "#d8d3c9", roughness: 0.9 }),
  terrace: new THREE.MeshStandardMaterial({ color: "#c9bfae", roughness: 0.85 }),
};
const CLOSURE_MATERIAL = new THREE.MeshStandardMaterial({ color: DEFAULT_WALL_COLOR, roughness: .9, side: THREE.DoubleSide });
/** UNE TOITURE PLANTÉE SE VOIT. Le plan d'étage écrit « JARDIN » sur le toit qu'il végétalise : rendu
 *  en dalle minérale comme les autres, le jardin de toiture disparaissait de la maquette. Couleur de
 *  substrat planté par défaut — un matériau choisi par l'utilisateur passe toujours devant. */
const PLANTED_MATERIAL = new THREE.MeshStandardMaterial({ color: "#8fa86a", roughness: 0.96 });
const isPlantedRoof = (roof: CadRoof) => roof.kind === "terrace" && /jardin|v[ée]g[ée]talis/i.test(roof.label ?? "");

function shapeOf(roof: CadRoof, unit: PlanUnit): THREE.Shape | null {
  if (roof.outline.length < 3) return null;
  const shape = new THREE.Shape();
  roof.outline.forEach((point, index) => { const x = toMeters(point.x, unit), y = toMeters(point.y, unit); if (index === 0) shape.moveTo(x, y); else shape.lineTo(x, y); });
  shape.closePath();
  for (const hole of roof.holes ?? []) {
    if (hole.length < 3) continue;
    const path = new THREE.Path();
    hole.forEach((point, index) => { const x = toMeters(point.x, unit), y = toMeters(point.y, unit); if (index === 0) path.moveTo(x, y); else path.lineTo(x, y); });
    path.closePath();
    shape.holes.push(path);
  }
  return shape;
}

function RoofPiece({ roof, unit, selected, onSelect, materialId, override, closureMaterialId, closureOverride, closureSelected }: { roof: CadRoof; unit: PlanUnit; selected: boolean; onSelect?: (selection: SceneSelection) => void; materialId?: string; override?: SurfaceMaterialOverride; closureMaterialId?: string; closureOverride?: SurfaceMaterialOverride; closureSelected?: boolean }) {
  const slab = useMemo(() => { if (roof.vertexElevations) return null; const shape = shapeOf(roof, unit); return shape ? new THREE.ExtrudeGeometry(shape, { depth: roof.thickness, bevelEnabled: false }) : null; }, [roof, unit]);
  const panes = useMemo(() => {
    if (roof.kind !== "pitched") return null;
    const { positions, indices, uvs } = pitchedRoofGeometry(roof, unit);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    if (uvs) geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
    geometry.setIndex(indices);
    geometry.computeVertexNormals();
    return geometry;
  }, [roof, unit]);
  const closures = useMemo(() => {
    const { positions, indices, uvs } = roofClosureGeometry(roof, unit);
    if (!positions.length) return null;
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    if (uvs) geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geometry.setIndex(indices); geometry.computeVertexNormals(); return geometry;
  }, [roof, unit]);
  useEffect(() => () => { slab?.dispose(); panes?.dispose(); closures?.dispose(); }, [slab, panes, closures]);
  const definition = materialId ? findMaterialDefinition(materialId) : undefined;
  const closureDefinition = closureMaterialId ? findMaterialDefinition(closureMaterialId) : undefined;
  const material = definition ? surfaceMaterial(definition, override) : selected ? sceneMaterial("room-selected") : isPlantedRoof(roof) ? PLANTED_MATERIAL : DEFAULTS[roof.kind];
  const pick = (event: ThreeEvent<MouseEvent>) => { event.stopPropagation(); onSelect?.({ entityId: roof.id, entityType: "surface", levelId: roof.levelId, surfaceKind: roof.kind === "terrace" ? "roof-terrace" : "roof" }); };
  const userData = { entityId: roof.id, entityType: "surface", surfaceKind: roof.kind, levelId: roof.levelId, reconstructionNote: roof.reason };
  return <group name={roof.id} userData={userData}>
    {slab && <mesh geometry={slab} material={material} rotation={[Math.PI / 2, 0, 0]} position={[0, roof.elevationZ + roof.thickness, 0]} receiveShadow castShadow onClick={pick} />}
    {panes && <mesh geometry={panes} material={material} receiveShadow castShadow onClick={pick} />}
    {closures && <mesh name={`${roof.id}:wall-closures`} geometry={closures} material={closureDefinition ? surfaceMaterial(closureDefinition, closureOverride) : closureSelected ? sceneMaterial("wall-selected") : CLOSURE_MATERIAL} receiveShadow castShadow onClick={event=>{event.stopPropagation();onSelect?.({entityId:`${roof.id}:wall-closures`,entityType:"surface",levelId:roof.levelId,surfaceKind:"other"});}} />}
  </group>;
}

function CadRoofsComponent({ roofs, unit, visibleLevelIds, selection, onSelect, surfaceMaterials, materialOverrides }: { roofs: CadRoof[] | undefined; unit: PlanUnit; visibleLevelIds: ReadonlySet<string>; selection?: SceneSelection | null; onSelect?: (selection: SceneSelection) => void; surfaceMaterials?: Record<string, string>; materialOverrides?: Record<string, SurfaceMaterialOverride> }) {
  const shown = keptRoofs(roofs).filter((roof) => !roof.levelId || visibleLevelIds.has(roof.levelId) || (!!roof.drawnOnLevelId && visibleLevelIds.has(roof.drawnOnLevelId)));
  if (shown.length === 0) return null;
  return <group name="cad-roofs">
    {shown.map((roof) => <RoofPiece key={roof.id} roof={roof} unit={unit} selected={selection?.entityType === "surface" && selection.entityId === roof.id} onSelect={onSelect} materialId={surfaceMaterials?.[roof.id]} override={materialOverrides?.[roof.id]} closureMaterialId={surfaceMaterials?.[`${roof.id}:wall-closures`]} closureOverride={materialOverrides?.[`${roof.id}:wall-closures`]} closureSelected={selection?.entityId===`${roof.id}:wall-closures`} />)}
  </group>;
}

export const CadRoofs = memo(CadRoofsComponent);
