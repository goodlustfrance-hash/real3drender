"use client";
import { useEffect, useRef } from 'react';
import { useThree } from '@react-three/fiber';
import { Html, TransformControls } from '@react-three/drei';
import { Group } from 'three';
import type { CadRoof, PlanUnit } from '@/types';
import { roofDimensions, roofEditFrame, type CadRoofDimensions } from '@/lib/3d/roof-dimensions';
import styles from './WallEditing.module.css';

/** A proxy places the handle at the roof centre; imported geometry remains in project coordinates. */
export function CadRoofManipulator({ roof, unit, value, onCommit, onInteraction }: {
  roof: CadRoof; unit: PlanUnit; value?: CadRoofDimensions;
  onCommit: (value: CadRoofDimensions) => boolean; onInteraction: (dragging: boolean) => void;
}) {
  const { scene } = useThree();
  const proxy = useRef<Group>(null!);
  const d = value ?? roofDimensions(roof, unit), { center, edges } = roofEditFrame(roof, unit, d);
  const origin = [center.x, d.elevationZ + d.thickness, center.y] as const;
  const dragging = useRef(false);
  useEffect(() => () => { const target = scene.getObjectByName(roof.id); if (target) target.position.set(0,0,0); }, [scene, roof.id]);
  const delta = () => proxy.current ? { x: proxy.current.position.x - origin[0], y: proxy.current.position.y - origin[1], z: proxy.current.position.z - origin[2] } : {x:0,y:0,z:0};
  return <group userData={{ renderHelper: true }}>
    {edges.map(edge => <Html key={edge.label} position={[edge.x, origin[1]+.02, edge.y]} center style={{ pointerEvents: 'none' }}><span className={styles.roofEdge}>{edge.label}</span></Html>)}
    <TransformControls object={proxy} mode="translate" size={.8} translationSnap={.01}
      onMouseDown={() => { dragging.current = true; onInteraction(true); }}
      onObjectChange={() => { if (!dragging.current) return; const target = scene.getObjectByName(roof.id), change = delta(); target?.position.set(change.x,change.y,change.z); }}
      onMouseUp={() => {
        if (!dragging.current) return;
        dragging.current = false; const change = delta();
        scene.getObjectByName(roof.id)?.position.set(0,0,0);
        onCommit({ ...d, offsetX: (d.offsetX ?? 0)+change.x, offsetY: (d.offsetY ?? 0)+change.z, elevationZ: d.elevationZ+change.y });
        proxy.current?.position.set(...origin); onInteraction(false);
      }}>
      <group ref={proxy} position={origin} />
    </TransformControls>
  </group>;
}
