import type { Coordinate, PlanUnit, Wall } from "../../types";
import { convertUnit } from "./coordinates.ts";

export type WallSegment = Pick<Wall, "start" | "end">;
export const wallCenter = ({ start, end }: WallSegment): Coordinate => ({ x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 });

export function resizeWallSegment(wall: WallSegment, length: number, fromCenter = false): WallSegment {
  const dx = wall.end.x - wall.start.x, dy = wall.end.y - wall.start.y, previous = Math.hypot(dx, dy);
  if (!previous || !Number.isFinite(length) || length <= 0) return wall;
  const resized = { start: wall.start, end: { x: wall.start.x + dx * length / previous, y: wall.start.y + dy * length / previous } };
  return fromCenter ? moveWallTo(resized, wallCenter(wall)) : resized;
}

/** Translate both endpoints together: length and hosted openings keep their proportions. */
export function moveWallTo(wall: WallSegment, center: Coordinate): WallSegment {
  const old = wallCenter(wall), dx = center.x - old.x, dy = center.y - old.y;
  return { start: { x: wall.start.x + dx, y: wall.start.y + dy }, end: { x: wall.end.x + dx, y: wall.end.y + dy } };
}

export function rotateWallTo(wall: WallSegment, degrees: number): WallSegment {
  const center = wallCenter(wall), half = Math.hypot(wall.end.x - wall.start.x, wall.end.y - wall.start.y) / 2;
  const dx = Math.cos(degrees * Math.PI / 180) * half, dy = Math.sin(degrees * Math.PI / 180) * half;
  return { start: { x: center.x - dx, y: center.y - dy }, end: { x: center.x + dx, y: center.y + dy } };
}

/** Caller supplies only walls of the active level. Endpoint snap wins over segment/grid snap. */
export function snapWallPoint(point: Coordinate, walls: readonly WallSegment[], unit: PlanUnit, start?: Coordinate): { point: Coordinate; joined: boolean } {
  const tolerance = convertUnit(.15, "m", unit), grid = convertUnit(.01, "m", unit);
  let nearest: Coordinate | undefined, distance = tolerance;
  for (const wall of walls) for (const end of [wall.start, wall.end]) {
    const d = Math.hypot(point.x - end.x, point.y - end.y);
    if (d <= distance) { nearest = end; distance = d; }
  }
  if (nearest) return { point: { x: nearest.x, y: nearest.y }, joined: true };
  for (const wall of walls) {
    const dx = wall.end.x - wall.start.x, dy = wall.end.y - wall.start.y, squared = dx * dx + dy * dy;
    if (!squared) continue;
    const t = Math.max(0, Math.min(1, ((point.x - wall.start.x) * dx + (point.y - wall.start.y) * dy) / squared));
    const projected = { x: wall.start.x + dx * t, y: wall.start.y + dy * t };
    const d = Math.hypot(point.x - projected.x, point.y - projected.y);
    if (d <= distance) { nearest = projected; distance = d; }
  }
  if (nearest) return { point: nearest, joined: true };
  const snapped = { x: Math.round(point.x / grid) * grid, y: Math.round(point.y / grid) * grid };
  if (start) {
    if (Math.abs(point.x - start.x) < tolerance) snapped.x = start.x;
    else if (Math.abs(point.y - start.y) < tolerance) snapped.y = start.y;
  }
  return { point: snapped, joined: false };
}

/** Reject drawing on top of an existing collinear wall, but allow touching endpoints/T joins. */
export function wallOverlaps(wall: WallSegment, others: readonly WallSegment[], unit: PlanUnit): boolean {
  const dx = wall.end.x - wall.start.x, dy = wall.end.y - wall.start.y, length = Math.hypot(dx, dy);
  if (!length) return false;
  const epsilon = convertUnit(.01, "m", unit);
  return others.some(other => {
    const points = [other.start, other.end];
    if (points.some(p => Math.abs(dx * (p.y - wall.start.y) - dy * (p.x - wall.start.x)) / length > epsilon)) return false;
    const positions = points.map(p => ((p.x - wall.start.x) * dx + (p.y - wall.start.y) * dy) / length);
    return Math.min(length, Math.max(...positions)) - Math.max(0, Math.min(...positions)) > epsilon;
  });
}
