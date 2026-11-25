'use client';
import { Edges } from '@react-three/drei';
import { DoubleSide } from 'three';
import type { ThreeEvent } from '@react-three/fiber';
import type { SceneSelection, SurfaceMaterialOverride } from '@/lib/3d/types';
import { findMaterialDefinition } from '@/lib/3d/material-catalog';
import { surfaceMaterial } from './materials';
import type { PlanUnit } from '@/types';
import { toMeters } from '@/lib/3d/coordinates';
import { validFacadeElement, validReferences, type FacadeElement, type SurfaceFinish } from '@/lib/architecture/documented-presentation';

export function DocumentedFacadeElements({ elements, finishes, unit, selection, onSelect, surfaceMaterials, materialOverrides }: {
  elements: FacadeElement[]; finishes: SurfaceFinish[]; unit: PlanUnit;
  selection?: SceneSelection | null; onSelect?: (selection: SceneSelection) => void;
  surfaceMaterials?: Record<string, string>; materialOverrides?: Record<string, SurfaceMaterialOverride>;
}) {
  return <group name="documented-facade-elements">
    {elements.filter(validFacadeElement).map(element => {
      const length = toMeters(Math.hypot(element.end.x-element.start.x,element.end.y-element.start.y), unit);
      const finish = finishes.find(f => f.targetSurface.kind === 'facade-element' && f.targetSurface.id === element.id && f.confidence >= .8 && validReferences(f.sources));
      const glass = element.kind === 'guardrail';
      const definition = findMaterialDefinition(surfaceMaterials?.[element.id] ?? '');
      const selected = selection?.entityType === 'surface' && selection.entityId === element.id;
      const pick = onSelect ? (event: ThreeEvent<MouseEvent>) => {
        event.stopPropagation();
        onSelect({ entityId: element.id, entityType: 'surface', surfaceKind: 'facade', levelId: element.levelId });
      } : undefined;
      return <mesh key={element.id} name={element.id}
        onClick={pick} material={definition ? surfaceMaterial(definition, materialOverrides?.[element.id]) : undefined}
        position={[toMeters((element.start.x+element.end.x)/2,unit),(element.bottomZ+element.topZ)/2,toMeters((element.start.y+element.end.y)/2,unit)]}
        rotation={[0,-Math.atan2(element.end.y-element.start.y,element.end.x-element.start.x),0]}
        castShadow={!glass} receiveShadow
        userData={{ entityId:element.id, entityType:element.kind, documentarySources:element.sources, surfaceFinish:finish, thicknessStatus:element.thicknessStatus }}>
        <boxGeometry args={[length,element.topZ-element.bottomZ,element.thickness]} />
        {!definition && <meshStandardMaterial color={glass ? '#bbdce4' : finish?.presentationColour ?? '#ded9cf'} transparent={glass} opacity={glass ? .28 : 1} depthWrite={!glass} roughness={glass ? .12 : .8} side={DoubleSide} />}
        {(glass || selected) && <Edges raycast={() => {}} userData={{pathtracingOmit:"Traits de contour d’édition exclus ; la géométrie correspondante est conservée."}} color={selected ? '#e8c887' : '#94b7c0'} />}
      </mesh>;
    })}
  </group>;
}
