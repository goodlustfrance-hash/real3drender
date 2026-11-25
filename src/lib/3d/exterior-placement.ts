import type { PlanUnit, Wall } from '../../types/index.ts';
import type { ExteriorObject } from './types.ts';
import { convertUnit, toMeters } from './coordinates.ts';

/** Place a new object outside the building; coordinates remain in the plan's unit.
 * Existing geometry is read only. Ground is centred using both bounds, including negative origins. */
export function placeExterior(object: ExteriorObject, walls: Pick<Wall, 'start' | 'end'>[], existing: ExteriorObject[], unit: PlanUnit): ExteriorObject {
  const points = walls.flatMap(wall => [wall.start, wall.end]);
  const xs = points.map(point => toMeters(point.x, unit)), ys = points.map(point => toMeters(point.y, unit));
  const minX = xs.length ? Math.min(...xs) : -2, maxX = xs.length ? Math.max(...xs) : 2;
  const minY = ys.length ? Math.min(...ys) : -2, maxY = ys.length ? Math.max(...ys) : 2;
  let x = (minX + maxX) / 2;
  const y = maxY + object.dimensions.depth / 2 + 2;
  if (object.kind === 'ground') return {
    ...object, position: { x: convertUnit(x, 'm', unit), y: convertUnit((minY + maxY) / 2, 'm', unit) },
    dimensions: { ...object.dimensions, width: Math.min(200, Math.max(20, maxX - minX + 12)), depth: Math.min(200, Math.max(20, maxY - minY + 12)) },
    elevationZ: object.elevationZ - object.dimensions.height,
  };
  // Search a finite row of free spaces. Use rotated footprints, not an arbitrary 3 m offset.
  const obstacles = existing.filter(item => item.kind !== 'ground' && Math.abs(item.elevationZ - object.elevationZ) < 1).map(item => ({
    x: toMeters(item.position.x, unit), y: toMeters(item.position.y, unit),
    width: Math.abs(Math.cos(item.rotationZ)) * item.dimensions.width + Math.abs(Math.sin(item.rotationZ)) * item.dimensions.depth,
    depth: Math.abs(Math.sin(item.rotationZ)) * item.dimensions.width + Math.abs(Math.cos(item.rotationZ)) * item.dimensions.depth,
  }));
  for (let attempt = 0; attempt <= obstacles.length; attempt++) {
    const collision = obstacles.find(item => Math.abs(x - item.x) < (object.dimensions.width + item.width) / 2 + 1 && Math.abs(y - item.y) < (object.dimensions.depth + item.depth) / 2 + 1);
    if (!collision) break;
    x = collision.x + (object.dimensions.width + collision.width) / 2 + 1;
  }
  return { ...object, position: { x: convertUnit(x, 'm', unit), y: convertUnit(y, 'm', unit) } };
}
