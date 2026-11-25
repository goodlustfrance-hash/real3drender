import type { CadRoof, Coordinate, PlanUnit } from '../../types/index.ts';

/** Dimensions in metres, angle in radians; kept separate from the imported evidence. */
export interface CadRoofDimensions {
  length: number;
  width: number;
  thickness: number;
  elevationZ: number;
  axisAngle: number;
  /** Translation from the imported centre, in world/plan metres (independent of plan units). */
  offsetX?: number;
  offsetY?: number;
}

export function validRoofDimensions(value: unknown): value is CadRoofDimensions {
  if (!value || typeof value !== 'object') return false;
  const d = value as CadRoofDimensions;
  return [d.length, d.width, d.thickness, d.elevationZ, d.axisAngle].every(Number.isFinite)
    && d.length >= .1 && d.length <= 1000 && d.width >= .1 && d.width <= 1000
    && d.thickness >= .01 && d.thickness <= 5 && Math.abs(d.elevationZ) <= 1000
    && Math.abs(d.axisAngle) <= Math.PI * 2
    && [d.offsetX, d.offsetY].every(v => v === undefined || (Number.isFinite(v) && Math.abs(v) <= 1000));
}

export function canResizeRoof(roof: CadRoof): boolean {
  return roof.status === 'kept' && roof.kind !== 'pitched' && !roof.vertexElevations?.length
    && roof.outline.length >= 3 && roof.outline.every(p => Number.isFinite(p.x) && Number.isFinite(p.y));
}

const metres = (unit: PlanUnit) => unit === 'mm' ? .001 : unit === 'cm' ? .01 : 1;
function frame(roof: CadRoof, angle?: number) {
  if (angle === undefined) {
    let longest = 0; angle = 0;
    roof.outline.forEach((a, i) => {
      const b = roof.outline[(i + 1) % roof.outline.length], distance = Math.hypot(b.x - a.x, b.y - a.y);
      if (distance > longest) { longest = distance; angle = Math.atan2(b.y - a.y, b.x - a.x); }
    });
  }
  const cos = Math.cos(angle), sin = Math.sin(angle);
  const points = roof.outline.map(p => ({ x: p.x * cos + p.y * sin, y: -p.x * sin + p.y * cos }));
  const minX = Math.min(...points.map(p => p.x)), maxX = Math.max(...points.map(p => p.x));
  const minY = Math.min(...points.map(p => p.y)), maxY = Math.max(...points.map(p => p.y));
  return { angle, cos, sin, length: maxX - minX, width: maxY - minY, x: (minX + maxX) / 2, y: (minY + maxY) / 2 };
}

export function roofDimensions(roof: CadRoof, unit: PlanUnit, angle?: number): CadRoofDimensions {
  const f = frame(roof, angle), factor = metres(unit);
  return { length: f.length * factor, width: f.width * factor, thickness: roof.thickness, elevationZ: roof.elevationZ, axisAngle: f.angle };
}

/** Scale around the original centre in the roof's own axes, including openings in the slab. */
export function resizeCadRoof(roof: CadRoof, dimensions: CadRoofDimensions, unit: PlanUnit): CadRoof {
  if (!canResizeRoof(roof) || !validRoofDimensions(dimensions)) return roof;
  const f = frame(roof, dimensions.axisAngle), factor = metres(unit);
  if (f.length < 1e-8 || f.width < 1e-8) return roof;
  const sx = dimensions.length / (f.length * factor), sy = dimensions.width / (f.width * factor);
  const transform = (p: Coordinate): Coordinate => {
    const x = f.x + (p.x * f.cos + p.y * f.sin - f.x) * sx;
    const y = f.y + (-p.x * f.sin + p.y * f.cos - f.y) * sy;
    return { ...p, x: x * f.cos - y * f.sin + (dimensions.offsetX ?? 0) / factor, y: x * f.sin + y * f.cos + (dimensions.offsetY ?? 0) / factor };
  };
  return { ...roof, outline: roof.outline.map(transform), holes: roof.holes?.map(ring => ring.map(transform)),
    panes: roof.panes?.map(ring => ring.map(transform)),
    closures: roof.closures?.map(ring => ring.map(p => ({ ...transform(p), z: p.z + dimensions.elevationZ - roof.elevationZ }))),
    thickness: dimensions.thickness, elevationZ: dimensions.elevationZ, areaM2: roof.areaM2 * sx * sy };
}

export type RoofEdge = 'A' | 'B' | 'C' | 'D';

/** Move one edge while keeping its opposite fixed, including after earlier edits/translations. */
export function resizeRoofToward(d: CadRoofDimensions, axis: 'length' | 'width', next: number, direction: -1 | 0 | 1): CadRoofDimensions {
  const delta = (next - d[axis]) * direction / 2;
  const angle = d.axisAngle + (axis === 'width' ? Math.PI / 2 : 0);
  return { ...d, [axis]: next, offsetX: (d.offsetX ?? 0) + delta * Math.cos(angle), offsetY: (d.offsetY ?? 0) + delta * Math.sin(angle) };
}

export function roofEditFrame(roof: CadRoof, unit: PlanUnit, d: CadRoofDimensions) {
  const f = frame(roof, d.axisAngle), factor = metres(unit);
  const center = { x: (f.x * f.cos - f.y * f.sin) * factor + (d.offsetX ?? 0), y: (f.x * f.sin + f.y * f.cos) * factor + (d.offsetY ?? 0) };
  const edges = (['A', 'B', 'C', 'D'] as const).map((label, i) => {
    const angle = d.axisAngle + (i > 1 ? Math.PI / 2 : 0), half = (i < 2 ? d.length : d.width) / 2 * (i % 2 ? 1 : -1);
    return { label, x: center.x + Math.cos(angle) * half, y: center.y + Math.sin(angle) * half };
  });
  return { center, edges };
}
