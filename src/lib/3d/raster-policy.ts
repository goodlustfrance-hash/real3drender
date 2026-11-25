import type { DeviceFacts } from './pathtracing/policy.ts';
import { gpuKind } from './pathtracing/preflight.ts';

/** Raster exports must not bypass the precautions applied to physical rendering. */
export function rasterSettings(device:DeviceFacts,longEdge:number,quality:'studio'|'presentation') {
  const limited=gpuKind(device.renderer)!=='dedicated'||(device.memoryGB!==undefined&&device.memoryGB<=4);
  const edge=limited?Math.min(longEdge,1200):longEdge;
  const mode=limited?'studio':quality;
  const warning=limited&&(quality!==mode||longEdge!==edge)
    ? 'Votre appareil utilise le mode léger : image Studio limitée à 1 200 px, sans calcul physique ni reflets supplémentaires. Le rendu demandé serait trop exigeant ou ses ressources ne peuvent pas être vérifiées.'
    : undefined;
  return {longEdge:edge,quality:mode,warning};
}
