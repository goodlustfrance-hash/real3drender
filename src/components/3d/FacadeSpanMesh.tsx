"use client";
import { memo } from "react";
import { planToWorldCoordinate, toMeters } from "@/lib/3d/coordinates";
import { segmentMidpoint, segmentOrientation } from "@/lib/3d/geometry";
import { sceneMaterial } from "@/components/3d/materials";
import type { FacadeSpan, PlanUnit } from "@/types";
import { JoineryMesh } from './JoineryMesh';
import { joineryRepresentation } from '@/lib/3d/joinery-representation';

// UNE TRAVÉE DE FAÇADE, ET RIEN D'AUTRE (ticket « BAIES DE FAÇADE SANS MUR MAÇONNÉ »).
//
// Ce composant dessine le VITRAGE, et strictement lui : la largeur vient du plan, la hauteur et
// l'allège de la fiche menuiserie. Aucun volume plein n'est posé derrière ni au-dessus — il n'y a
// pas de maçonnerie à cet endroit, et en inventer une pour « fermer proprement » reviendrait
// exactement à fabriquer le faux mur que ce ticket interdit.
//
// Une travée sans hauteur ne se dessine pas : c'est une candidate que le repérage menuiserie n'a pas
// confirmée. Le filtre est donc ici ET dans buildSceneModel — une baie ne peut pas apparaître sans
// sa fiche par un chemin détourné.
//
// LA RETOMBÉE, EN REVANCHE, N'EST PAS UN MUR INVENTÉ. Un châssis de 3 m sous une dalle à 4,20 m laisse
// 1,20 m au-dessus de lui, et une façade fermée a nécessairement quelque chose là : sans elle, la
// façade avait une fente sur toute la largeur de la baie et, vue de l'intérieur, la baie flottait
// comme une vitrine posée au milieu de la pièce. Rien n'est posé DERRIÈRE le vitrage ; seule la
// hauteur qui manque entre le haut du châssis et la dalle est fermée, au nu de la baie.
function FacadeSpanMeshComponent({ span, unit, storeyHeight }: { span: FacadeSpan; unit: PlanUnit; /** Hauteur de l'étage (m) : au-dessus du châssis, la retombée jusqu'à la dalle. */ storeyHeight?: number }) {
  if (span.height === undefined || span.height <= 0) return null;
  const start = { x: toMeters(span.start.x, unit), y: toMeters(span.start.y, unit) };
  const end = { x: toMeters(span.end.x, unit), y: toMeters(span.end.y, unit) };
  const length = Math.hypot(end.x - start.x, end.y - start.y);
  if (length <= 0) return null;
  const height = toMeters(span.height, unit);
  const sill = toMeters(span.sillHeight ?? 0, unit);
  const thickness = toMeters(span.thickness, unit);
  const angle = segmentOrientation(span.start, span.end);
  const position = planToWorldCoordinate(segmentMidpoint(span.start, span.end), unit, sill + height / 2);
  const joinery = joineryRepresentation({ id: span.id, type: 'window', position: segmentMidpoint(span.start, span.end), joinery: span.joinery, confidence: span.confidence }, length, height);
  const header = storeyHeight !== undefined ? storeyHeight - (sill + height) : 0;
  const lintel = header > .05 ? (() => {
    const at = planToWorldCoordinate(segmentMidpoint(span.start, span.end), unit, sill + height + header / 2);
    return <mesh name={`${span.id}:lintel`} position={[at.x, at.y, at.z]} rotation={[0, -angle, 0]} material={sceneMaterial("wall")} castShadow receiveShadow
      userData={{ entityType: "facade-span-lintel", sourceSpanId: span.id, levelId: span.levelId, reconstructionStatus: "inferred" }}>
      <boxGeometry args={[length, header, Math.max(thickness, .2)]} />
    </mesh>;
  })() : null;
  if (joinery) return <>
    <group name={span.id} position={[position.x, position.y, position.z]} rotation={[0, -angle, 0]} userData={{ entityId: span.id, entityType: 'facade-span', reference: span.reference, levelId: span.levelId }}>
      <JoineryMesh model={joinery} selected={false} onSelect={() => {}} />
    </group>
    {lintel}
  </>;
  return <>{lintel}<mesh
    name={span.id}
    position={[position.x, position.y, position.z]}
    rotation={[0, -angle, 0]}
    material={sceneMaterial("opening-window")}
    userData={{ entityId: span.id, entityType: "facade-span", reference: span.reference, levelId: span.levelId }}
  >
    <boxGeometry args={[length, height, thickness]} />
  </mesh></>;
}

export const FacadeSpanMesh = memo(FacadeSpanMeshComponent);
