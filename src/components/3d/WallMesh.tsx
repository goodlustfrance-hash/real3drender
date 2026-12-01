"use client";
import { useTranslations } from "@/components/i18n/LanguageProvider";

import { MetricBox } from "./MetricBox";
import { memo, useMemo, useEffect, type MouseEvent as ReactMouseEvent } from "react";
import { MeshStandardMaterial } from "three";
import { JoineryMesh } from "./JoineryMesh";
import { openingDisplayFrame } from "@/lib/3d/joinery-representation";
import { Html } from "@react-three/drei";
import type { ThreeEvent } from "@react-three/fiber";
import { planToWorldCoordinate, toMeters } from "@/lib/3d/coordinates";
import { openingWallFillers, segmentMidpoint, segmentOrientation, wallExtrusionDimensions } from "@/lib/3d/geometry";
import { cachedWallSegmentation } from "@/lib/3d/geometry-cache";
import { surfaceMaterial, openingMaterialKind, sceneMaterial } from "@/components/3d/materials";
import { findMaterialDefinition } from "@/lib/3d/material-catalog";
import type { SceneSelection , SurfaceMaterialOverride, WallPlinth } from "@/lib/3d/types";
import type { Opening, PlanUnit, Wall } from "@/types";

// `showOpeningMarkers` (étape "FINAL PRODUCT PASS", finition visuelle) : les étiquettes « Porte » /
// « Fenêtre » étaient affichées EN PERMANENCE sur chaque ouverture. Sur une villa qui en compte six,
// elles couvraient la façade dans le Studio comme dans les captures, et donnaient à l'outil l'allure
// d'une vue de débogage technique plutôt que d'une visualisation d'architecture. Elles restent
// indispensables pour éditer une ouverture — elles sont donc affichées quand l'utilisateur travaille
// réellement dessus : repère « Cotes » actif, ou ouverture sélectionnée. Le clic direct sur le
// vitrage (le mesh) sélectionne toujours l'ouverture, dans tous les cas : aucune interaction perdue.
/** Le chapeau de coupe ne se sélectionne pas : un clic dessus reste un clic sur le mur, juste dessous. */
const noRaycast = () => {};

function WallMeshComponent({ wall, openings, unit, selection, onSelect, materialId, plinth, showOpeningMarkers = false, materialOverride, faceMaterials, faceOverrides, openingOverrides, interiorFace = null, cutTop = false }: { wall: Wall; openings: Opening[]; unit: PlanUnit; selection: SceneSelection | null; onSelect: (selection: SceneSelection) => void; materialId?: string; /** Le soubassement de façade de ce mur, côté extérieur. */ plinth?: WallPlinth; showOpeningMarkers?: boolean; materialOverride?: SurfaceMaterialOverride; openingOverrides?: Record<string,SurfaceMaterialOverride>; faceMaterials?: { front?: string; back?: string }; faceOverrides?: { front?: SurfaceMaterialOverride; back?: SurfaceMaterialOverride }; /** Vue de travail d'une pièce : la face tournée vers elle. Le parement de façade documenté habille l'EXTÉRIEUR ; vu de l'intérieur, il faisait d'une chambre une boîte rouge. */ interiorFace?: "front" | "back" | "both" | null; /** Vue de travail d'une pièce : la tête du mur est une COUPE, rendue comme sur un plan (aplat sombre) — jamais le parement de façade vu d'en haut. */ cutTop?: boolean }) {
  const ui = useTranslations();

  const dimensions = wallExtrusionDimensions(wall, unit);
  const segmented = cachedWallSegmentation(wall, openings, unit);
  const angle = segmentOrientation(wall.start, wall.end);
  const base = toMeters(wall.baseElevationZ, unit);
  const fillers = segmented.validOpenings.flatMap((opening) => openingWallFillers(opening, dimensions.height));
  const wallSelected = selection?.entityType === "wall" && selection.entityId === wall.id;
  // Un materialId inconnu (catalogue rechargé sans cette entrée, document corrompu) retombe sur le
  // matériau par défaut plutôt que de planter : findMaterialDefinition renvoie alors undefined.
  const customDefinition = materialId ? findMaterialDefinition(materialId) : undefined;
  const finishMaterial = useMemo(() => wall.documentaryFinish ? new MeshStandardMaterial({ color: wall.documentaryFinish.presentationColour, roughness: .8 }) : null, [wall.documentaryFinish]);
  useEffect(() => () => finishMaterial?.dispose(), [finishMaterial]);
  const wallMaterial = customDefinition ? surfaceMaterial(customDefinition, materialOverride) : wallSelected ? sceneMaterial("wall-selected") : finishMaterial ?? sceneMaterial("wall");
  // La face intérieure d'un mur à parement de façade reçoit l'enduit intérieur neutre — seulement
  // quand ni l'utilisateur ni un matériau propre au mur n'en décide autrement.
  const interiorPlain = interiorFace && finishMaterial && !customDefinition && !wallSelected ? interiorFace : null;
  const faceMaterial = (face: "front" | "back") => { const definition = findMaterialDefinition(faceMaterials?.[face] ?? ""); return definition ? surfaceMaterial(definition, faceOverrides?.[face]) : face === interiorPlain || interiorPlain === "both" ? sceneMaterial("wall") : wallMaterial; };
  const materials = faceMaterials?.front || faceMaterials?.back || interiorPlain ? [wallMaterial, wallMaterial, wallMaterial, wallMaterial, faceMaterial("front"), faceMaterial("back")] : wallMaterial;
  // LA TÊTE DE COUPE est un chapeau mince posé à part : un tableau de six matériaux sur chaque pan de
  // mur multipliait par six ses appels de dessin, et la vue de travail perdait la moitié de sa fluidité.
  const cap = (id: string, position: { x: number; z: number }, length: number, top: number) => cutTop
    ? <mesh key={`${id}:cap`} name={`${id}:cap`} position={[position.x, top + .006, position.z]} rotation={[0, -angle, 0]} material={sceneMaterial("wall-cut")} raycast={noRaycast}><boxGeometry args={[length, .012, dimensions.thickness + .002]} /></mesh>
    : null;
  // LE SOUBASSEMENT : une bande de parement de 2,5 cm posée contre la face extérieure, de la base
  // du mur à sa hauteur, sous chaque pan plein et sous l'allège des fenêtres — jamais devant une
  // porte. Aux extrémités du mur, la bande se prolonge pour retourner l'angle avec sa voisine.
  const plinthDefinition = plinth ? findMaterialDefinition(plinth.materialId) : undefined;
  const plinthMaterial = plinthDefinition ? surfaceMaterial(plinthDefinition, plinth?.override) : null;
  const plinthPieces = useMemo(() => {
    if (!plinth || !plinthDefinition) return [];
    const depth = .025, top = Math.min(plinth.height, dimensions.height), corner = dimensions.thickness / 2 + depth;
    const at = (a: { x: number; y: number }, b: { x: number; y: number }) => toMeters(Math.hypot(a.x - b.x, a.y - b.y), unit) < .005;
    const pieces: Array<{ key: string; center: { x: number; y: number }; length: number; shift: number; bottom: number; height: number }> = [];
    for (const segment of segmented.segments) {
      const before = at(segment.start, wall.start) ? corner : 0, after = at(segment.end, wall.end) ? corner : 0;
      pieces.push({ key: segment.id, center: segmentMidpoint(segment.start, segment.end), length: segment.length + before + after, shift: (after - before) / 2, bottom: 0, height: top });
    }
    for (const filler of fillers) if (filler.kind === "sill" && filler.elevationZ < top) pieces.push({ key: filler.id, center: filler.position, length: filler.width, shift: 0, bottom: filler.elevationZ, height: Math.min(top, filler.elevationZ + filler.height) - filler.elevationZ });
    const sides = plinth.face === "both" ? [1, -1] : [plinth.face === "front" ? 1 : -1];
    return pieces.filter((piece) => piece.height > .01 && piece.length > .01).flatMap((piece) => sides.map((side) => ({ ...piece, key: `${piece.key}:plinth:${side}`, offset: side * (dimensions.thickness / 2 + depth / 2), depth })));
  }, [plinth, plinthDefinition, segmented.segments, fillers, wall.start, wall.end, dimensions.height, dimensions.thickness, unit]);
  const selectedOpeningId = selection && selection.entityType !== "wall" ? selection.entityId : null;
  const pickWall = (event: ThreeEvent<MouseEvent>) => { event.stopPropagation(); onSelect({ entityId: wall.id, entityType: "wall", levelId: wall.levelId, wallFace: event.face && Math.abs(event.face.normal.z) > .5 ? (event.face.normal.z > 0 ? "front" : "back") : undefined }); };
  return <group name={wall.id} userData={{ entityId: wall.id, entityType: "wall", levelId: wall.levelId, surfaceFinish: wall.documentaryFinish }}>
    {cutTop && segmented.segments.map((segment) => { const position = planToWorldCoordinate(segmentMidpoint(segment.start, segment.end), unit, base + dimensions.height / 2); return cap(segment.id, position, segment.length, base + dimensions.height); })}
    {cutTop && fillers.filter((filler) => filler.kind !== "sill").map((filler) => { const position = planToWorldCoordinate(filler.position, unit, 0); return cap(filler.id, position, filler.width, base + filler.elevationZ + filler.height); })}
    {plinthMaterial && plinthPieces.map((piece) => { const position = planToWorldCoordinate(piece.center, unit, base + piece.bottom + piece.height / 2); return <group key={piece.key} position={[position.x, position.y, position.z]} rotation={[0, -angle, 0]}><mesh name={piece.key} position={[piece.shift, 0, piece.offset]} material={plinthMaterial} castShadow receiveShadow raycast={noRaycast}><boxGeometry args={[piece.length, piece.height, piece.depth]} /></mesh></group>; })}
    {segmented.segments.map((segment) => { const position = planToWorldCoordinate(segmentMidpoint(segment.start, segment.end), unit, base + dimensions.height / 2); return <mesh castShadow receiveShadow key={segment.id} name={segment.id} position={[position.x, position.y, position.z]} rotation={[0, -angle, 0]} material={materials} onClick={pickWall} userData={{ entityId: segment.id, sourceWallId: wall.id, entityType: "wall-segment", levelId: wall.levelId }}><MetricBox width={segment.length} height={dimensions.height} depth={dimensions.thickness} offset={Math.hypot(position.x-toMeters(wall.start.x,unit),position.z-toMeters(wall.start.y,unit))} /></mesh>; })}
    {fillers.map((filler) => { const position = planToWorldCoordinate(filler.position, unit, base + filler.elevationZ + filler.height / 2); return <mesh castShadow receiveShadow key={filler.id} name={filler.id} position={[position.x, position.y, position.z]} rotation={[0, -angle, 0]} material={materials} onClick={pickWall} userData={{ entityId: filler.id, sourceWallId: wall.id, sourceOpeningId: filler.sourceOpeningId, entityType: filler.kind === "sill" ? "wall-sill" : "wall-lintel", levelId: wall.levelId }}><MetricBox width={filler.width} height={filler.height} depth={dimensions.thickness} offset={Math.hypot(position.x-toMeters(wall.start.x,unit),position.z-toMeters(wall.start.y,unit))} /></mesh>; })}
    {segmented.validOpenings.filter(opening => openings.find(o => o.id === opening.id)?.hostWallId === wall.id && !openings.find(o => o.id === opening.id)?.suppressJoinery).map((opening) => {
      const position = planToWorldCoordinate(opening.position, unit, base + opening.elevationZ + opening.height / 2);
      const source = openings.find(o => o.id === opening.id)!;
      const joinery = openingDisplayFrame(source, opening.width, opening.height);
      const isSelected = selectedOpeningId === opening.id;
      const select = () => onSelect({ entityId: opening.id, entityType: opening.type, levelId: wall.levelId });
      const selectFromMarker = (event: ReactMouseEvent<HTMLButtonElement>) => { event.stopPropagation(); event.nativeEvent.stopPropagation(); select(); };
      return <group key={opening.id} name={opening.id} position={[position.x, position.y, position.z]} rotation={[0, -angle, 0]} userData={{ entityId: opening.id, entityType: opening.type, hostWallId: opening.sourceWallId, levelId: wall.levelId }}>
        {joinery ? <JoineryMesh color={openingOverrides?.[opening.id]?.color} model={joinery} selected={isSelected} onSelect={select} /> : <mesh name={`${opening.id}:pane`} material={sceneMaterial(openingMaterialKind(opening.type, isSelected))} onClick={(event: ThreeEvent<MouseEvent>) => { event.stopPropagation(); select(); }} userData={{ entityId: opening.id, entityType: opening.type, hostWallId: opening.sourceWallId, levelId: wall.levelId }}><boxGeometry args={[opening.width, opening.height, dimensions.thickness * 0.34]} />{openingOverrides?.[opening.id]?.color && <meshStandardMaterial color={openingOverrides[opening.id].color} transparent opacity={.2} depthWrite={false}/>}</mesh>}
        {(showOpeningMarkers || isSelected) && <Html center><button type="button" className={`opening-marker opening-${opening.type}${isSelected ? " is-selected" : ""}`} onClick={selectFromMarker} aria-pressed={isSelected} aria-label={ui("{0} {1}", ui(opening.type === "door" ? "Porte" : opening.type === "window" ? "Fenêtre" : "Ouverture à identifier"), opening.id)}>{ui(opening.type === "door" ? "Porte" : opening.type === "window" ? "Fenêtre" : "Ouverture à identifier")}</button></Html>}
      </group>;
    })}
  </group>;
}

export const WallMesh = memo(WallMeshComponent);
