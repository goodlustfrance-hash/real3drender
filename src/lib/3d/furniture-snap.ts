import type { Coordinate, PlanUnit, Wall } from "../../types";
import { convertUnit, toMeters } from "./coordinates.ts";

// Aide de placement légère (Real3D Studio — Smart Placement) : PAS un moteur de collision. Un seul
// mur "gagne" (le plus proche, dans le seuil), le déplacement appliqué reste borné par construction
// (au plus threshold + dégagement), et rien ne bouge hors du seuil — jamais un saut brutal.
// "Désactivable facilement plus tard" : passer thresholdMeters=0 (ou une valeur négative) désactive
// tout snap, sans changer l'appelant.
export const WALL_SNAP_THRESHOLD_METERS = 0.25;
export const WALL_SNAP_CLEARANCE_METERS = 0.03;

/** Si `position` (coordonnées plan) est proche de la ligne d'un mur du même niveau, la déplace
 *  perpendiculairement à cette ligne pour affleurer le mur avec un petit dégagement — jamais le
 *  long du mur (la composante tangentielle du geste de l'utilisateur n'est jamais touchée), jamais
 *  au-delà de l'étendue réelle du segment (une marge de 2% évite un magnétisme "au coin"), jamais de
 *  rotation. Sans mur suffisamment proche, `position` est renvoyée inchangée (même référence). */
export function snapPositionNearWalls(position: Coordinate, walls: Wall[], unit: PlanUnit, levelId?: string, thresholdMeters: number = WALL_SNAP_THRESHOLD_METERS): { position: Coordinate; snappedWallId: string | null } {
  if (thresholdMeters <= 0) return { position, snappedWallId: null };
  const point = { x: toMeters(position.x, unit), y: toMeters(position.y, unit) };
  let best: { wallId: string; distance: number; x: number; y: number } | null = null;
  for (const wall of walls) {
    if (wall.levelId !== undefined && levelId !== undefined && wall.levelId !== levelId) continue;
    const start = { x: toMeters(wall.start.x, unit), y: toMeters(wall.start.y, unit) };
    const end = { x: toMeters(wall.end.x, unit), y: toMeters(wall.end.y, unit) };
    const dx = end.x - start.x;
    const dy = end.y - start.y;
    const lengthSquared = dx * dx + dy * dy;
    if (lengthSquared === 0) continue;
    const t = ((point.x - start.x) * dx + (point.y - start.y) * dy) / lengthSquared;
    if (t <= 0.02 || t >= 0.98) continue;
    const length = Math.sqrt(lengthSquared);
    const nx = -dy / length;
    const ny = dx / length;
    const signedDistance = (point.x - start.x) * nx + (point.y - start.y) * ny;
    const distance = Math.abs(signedDistance);
    if (distance > thresholdMeters) continue;
    if (best && distance >= best.distance) continue;
    const clearance = toMeters(wall.thickness ?? 0, unit) / 2 + WALL_SNAP_CLEARANCE_METERS;
    const targetSigned = (signedDistance < 0 ? -1 : 1) * clearance;
    const delta = targetSigned - signedDistance;
    best = { wallId: wall.id, distance, x: point.x + nx * delta, y: point.y + ny * delta };
  }
  if (!best) return { position, snappedWallId: null };
  return { position: { x: convertUnit(best.x, "m", unit), y: convertUnit(best.y, "m", unit) }, snappedWallId: best.wallId };
}
