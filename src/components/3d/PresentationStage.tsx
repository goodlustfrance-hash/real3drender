"use client";
import type { SceneFraming } from '@/lib/3d/types';

/** A neutral presentation background, never saved or added to architectural geometry. */
export function PresentationStage({ framing, elevation }: { framing: SceneFraming; elevation: number }) {
  return <mesh name="presentation-stage" userData={{ renderHelper: true }} rotation={[-Math.PI / 2, 0, 0]} position={[framing.target.x, elevation - .02, framing.target.z]} receiveShadow raycast={() => {}}>
    <planeGeometry args={[Math.max(2000, framing.radius * 12), Math.max(2000, framing.radius * 12)]} />
    <shadowMaterial transparent opacity={.3} color="#333a40" depthWrite={false} />
  </mesh>;
}
