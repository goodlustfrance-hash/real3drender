"use client";
import { useEffect, useMemo } from 'react';
import { useStore } from '@react-three/fiber';
import { Color, Object3D, PMREMGenerator, Vector3 } from 'three';
import { daylightDirection, daylightTexture } from '@/lib/3d/daylight';
import type { WorldCoordinate } from '@/lib/3d/types';

export function ArchitecturalDaylight({ enabled, lightingId, target, sunIntensity, sunColor, mobile, backgroundColor }: {
  enabled: boolean; lightingId?: string | null; target?: WorldCoordinate; sunIntensity: number; sunColor: string; mobile: boolean; backgroundColor: string;
}) {
  const store = useStore();
  const centre = useMemo(() => { const object = new Object3D(); object.position.set(target?.x ?? 0, target?.y ?? 0, target?.z ?? 0); return object; }, [target?.x, target?.y, target?.z]);
  const position = daylightDirection(lightingId).multiplyScalar(70).add(centre.position);
  useEffect(() => {
    const { gl, scene, invalidate } = store.getState();
    const before = { environment: scene.environment, background: scene.background, intensity: scene.environmentIntensity };
    if (!enabled) {
      scene.background = new Color(backgroundColor); invalidate();
      return () => { scene.background = before.background; invalidate(); };
    }
    const sky = daylightTexture(lightingId), generator = new PMREMGenerator(gl);
    let radiance: ReturnType<PMREMGenerator['fromEquirectangular']> | undefined;
    try {
      radiance = generator.fromEquirectangular(sky);
      scene.environment = radiance.texture; scene.background = sky; scene.environmentIntensity = .55;
      invalidate();
    } catch (error) { sky.dispose(); radiance?.dispose(); generator.dispose(); throw error; }
    return () => {
      scene.environment = before.environment; scene.background = before.background; scene.environmentIntensity = before.intensity;
      sky.dispose(); radiance?.dispose(); generator.dispose(); invalidate();
    };
  }, [enabled, lightingId, store, backgroundColor]);
  return <>
    <primitive object={centre} />
    <directionalLight name="architectural-sun" target={centre} userData={{ chosenIntensity: sunIntensity }} castShadow position={enabled ? position : new Vector3(30, 45, 25)} intensity={sunIntensity} color={sunColor}
      shadow-mapSize={[mobile ? 1024 : 2048, mobile ? 1024 : 2048]} shadow-camera-left={-40} shadow-camera-right={40} shadow-camera-top={40} shadow-camera-bottom={-40} shadow-camera-near={.5} shadow-camera-far={180} shadow-normalBias={.025} />
  </>;
}
