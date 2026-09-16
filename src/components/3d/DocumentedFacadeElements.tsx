'use client';
import { Edges } from '@react-three/drei';
import { DoubleSide } from 'three';
import type { PlanUnit } from '@/types';
import { toMeters } from '@/lib/3d/coordinates';
import { validFacadeElement, validReferences, type FacadeElement, type SurfaceFinish } from '@/lib/architecture/documented-presentation';

export function DocumentedFacadeElements({ elements, finishes, unit }: { elements: FacadeElement[]; finishes: SurfaceFinish[]; unit: PlanUnit }) {
  return <group name="documented-facade-elements">
    {elements.filter(validFacadeElement).map(element => {
      const length = toMeters(Math.hypot(element.end.x-element.start.x,element.end.y-element.start.y), unit);
      const finish = finishes.find(f => f.targetSurface.kind === 'facade-element' && f.targetSurface.id === element.id && f.confidence >= .8 && validReferences(f.sources));
      const glass = element.kind === 'guardrail';
      return <mesh key={element.id} name={element.id}
        position={[toMeters((element.start.x+element.end.x)/2,unit),(element.bottomZ+element.topZ)/2,toMeters((element.start.y+element.end.y)/2,unit)]}
        rotation={[0,-Math.atan2(element.end.y-element.start.y,element.end.x-element.start.x),0]}
        castShadow={!glass} receiveShadow
        userData={{ entityId:element.id, entityType:element.kind, documentarySources:element.sources, surfaceFinish:finish, thicknessStatus:element.thicknessStatus }}>
        <boxGeometry args={[length,element.topZ-element.bottomZ,element.thickness]} />
        <meshStandardMaterial color={glass ? '#bbdce4' : finish?.presentationColour ?? '#ded9cf'} transparent={glass} opacity={glass ? .28 : 1} depthWrite={!glass} roughness={glass ? .12 : .8} side={DoubleSide} />
        {glass && <Edges userData={{pathtracingOmit:"Traits de contour d’édition exclus ; la géométrie correspondante est conservée."}} color="#94b7c0" />}
      </mesh>;
    })}
  </group>;
}
