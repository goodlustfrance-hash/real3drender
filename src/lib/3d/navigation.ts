import type { NavigationClamp, NavigationLimits, WorldCoordinate } from "./types";

export const GROUND_CLEARANCE = 0.05;

const finite = (value: number, label: string) => { if (!Number.isFinite(value)) throw new RangeError(`${label} doit être fini.`); return value; };

export function clampAboveGround(camera: WorldCoordinate, target: WorldCoordinate, minimumY: number = GROUND_CLEARANCE): NavigationClamp {
  finite(camera.y, "camera.y"); finite(target.y, "target.y"); finite(minimumY, "minimumY");
  const deficit = Math.max(minimumY - camera.y, minimumY - target.y, 0);
  if (deficit === 0) return { camera, target, adjusted: false };
  return { camera: { ...camera, y: camera.y + deficit }, target: { ...target, y: target.y + deficit }, adjusted: true };
}

export function navigationLimits(radius: number): NavigationLimits { if (!Number.isFinite(radius) || radius <= 0) throw new RangeError("Le rayon de cadrage doit être strictement positif."); return { minDistance: Math.max(radius * 0.12, 0.4), maxDistance: radius * 12 }; }
