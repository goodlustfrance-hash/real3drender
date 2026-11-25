// Roof geometry without a renderer. Explicit elevations reconciled from the plan and façades
// take precedence. Legacy roof traces retain the existing distance-to-outline approximation;
// that fallback does not establish the actual roof pitch or architectural conformity.
import type { CadRoof, Coordinate, PlanUnit } from "../../types/index.ts";
import { toMeters } from "./coordinates.ts";
import { distanceToRing } from "../cad/cad-roofs.ts";
import { ShapeUtils, Vector2, Vector3 } from 'three';

export interface RoofPaneGeometry { positions: number[]; indices: number[]; uvs?: number[] }

/** Metre-based planar UVs: textures keep their size on inclined roof panes. */
export function roofPaneUVs(positions: number[]): number[] {
  if (positions.length < 9) return positions.flatMap((_, i) => i % 3 === 0 ? [0, 0] : []);
  const origin = new Vector3().fromArray(positions);
  const u = new Vector3(), normal = new Vector3();
  for (let i = 3; i < positions.length; i += 3) {
    const edge = new Vector3().fromArray(positions, i).sub(origin);
    if (u.lengthSq() < 1e-12) { u.copy(edge); continue; }
    normal.crossVectors(u, edge);
    if (normal.lengthSq() > 1e-12) break;
  }
  if (normal.lengthSq() < 1e-12) return positions.flatMap((_, i) => i % 3 === 0 ? [positions[i], positions[i + 2]] : []);
  normal.normalize();
  // Follow the eave horizontally where possible, so courses don't run diagonally up a slope.
  u.crossVectors(new Vector3(0, 1, 0), normal);
  if (u.lengthSq() < 1e-12) u.set(1, 0, 0);
  u.normalize(); const v = new Vector3().crossVectors(normal, u).normalize();
  const result: number[] = [];
  for (let i = 0; i < positions.length; i += 3) {
    const point = new Vector3().fromArray(positions, i).sub(origin);
    result.push(point.dot(u), point.dot(v));
  }
  return result;
}

/** Triangulation en éventail d'un polygone simple : suffisante pour des pans (convexes ou presque). */
function fan(count: number, offset: number): number[] {
  const indices: number[] = [];
  for (let index = 1; index < count - 1; index += 1) indices.push(offset, offset + index, offset + index + 1);
  return indices;
}

/** Hauteur d'un point du toit au-dessus de sa base, en mètres. */
export function roofHeightAt(roof: Pick<CadRoof, "outline" | "pitchDegrees" | "kind">, point: Coordinate, unit: PlanUnit): number {
  if (roof.kind !== "pitched" || !roof.pitchDegrees) return 0;
  const outline = roof.outline.map((vertex) => ({ x: toMeters(vertex.x, unit), y: toMeters(vertex.y, unit) }));
  const metres = { x: toMeters(point.x, unit), y: toMeters(point.y, unit) };
  return distanceToRing(metres, outline) * Math.tan((roof.pitchDegrees * Math.PI) / 180);
}

/** Les pans d'un toit, en mètres monde (X = x plan, Y = altitude, Z = y plan). */
export function pitchedRoofGeometry(roof: CadRoof, unit: PlanUnit): RoofPaneGeometry {
  const positions: number[] = [];
  const indices: number[] = [];
  const uvs: number[] = [];
  const panes = roof.panes && roof.panes.length > 0 ? roof.panes : [roof.outline];
  const top = roof.elevationZ + roof.thickness;
  for (const [paneIndex, pane] of panes.entries()) {
    const offset = positions.length / 3;
    // Keep source vertices in a consistent plan order; triangle winding is reversed
    // below because plan XY becomes world XZ (its CCW normal points DOWN).
    let area = 0;
    for (let index = 0; index < pane.length; index += 1) { const a = pane[index], b = pane[(index + 1) % pane.length]; area += a.x * b.y - b.x * a.y; }
    const ring = area < 0 ? [...pane].reverse() : pane;
    const declared = roof.vertexElevations?.[paneIndex];
    const elevations = declared && declared.length === pane.length && declared.every(Number.isFinite) ? (area < 0 ? [...declared].reverse() : declared) : null;
    ring.forEach((vertex, i) => positions.push(toMeters(vertex.x, unit), elevations?.[i] ?? top + roofHeightAt(roof, vertex, unit), toMeters(vertex.y, unit)));
    uvs.push(...roofPaneUVs(positions.slice(offset * 3)));
    // The rear pan of an L-shaped house is concave: a fan would cover the terrace's cutout.
    indices.push(...ShapeUtils.triangulateShape(ring.map(p => new Vector2(p.x, p.y)), []).flatMap(([a, b, c]) => [offset + a, offset + c, offset + b]));
  }
  return { positions, indices, uvs };
}

/** Le point le plus haut du toit (faîtage), en mètres au-dessus de sa base : jamais une hauteur
 *  d'étage — un toit relevé n'est pas un mur. */
export function roofRidgeHeight(roof: CadRoof, unit: PlanUnit): number {
  if (roof.vertexElevations?.length && roof.vertexElevations.flat().every(Number.isFinite)) return Math.max(...roof.vertexElevations.flat()) - roof.elevationZ;
  const vertices = (roof.panes ?? [roof.outline]).flat();
  return vertices.reduce((best, vertex) => Math.max(best, roofHeightAt(roof, vertex, unit)), 0);
}

export function roofClosureGeometry(roof: CadRoof, unit: PlanUnit): RoofPaneGeometry {
  const positions: number[] = [], indices: number[] = [], uvs: number[] = [];
  for (const panel of roof.closures ?? []) {
    if (panel.length < 3 || panel.some(p => ![p.x, p.y, p.z].every(Number.isFinite))) continue;
    const offset = positions.length / 3;
    for (const p of panel) positions.push(toMeters(p.x, unit), p.z, toMeters(p.y, unit));
    uvs.push(...roofPaneUVs(positions.slice(offset * 3)));
    indices.push(...fan(panel.length, offset));
  }
  return { positions, indices, uvs };
}
