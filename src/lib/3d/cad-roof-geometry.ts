// GÉOMÉTRIE 3D D'UN TOIT LU SUR LE PLAN (ticket « DERET COMPLET »). Pur, testable sans Three.
//
// Un toit à pans dessiné en plan donne ses pans et ses arêtiers ; il ne donne pas sa pente. À pente
// égale sur tous les pans (l'hypothèse de tout toit à pans régulier), l'altitude d'un sommet est
// proportionnelle à sa distance au bord du toit : les sommets d'égout sont à 0, les arêtiers montent
// vers le faîtage. C'est exactement la construction que l'architecte a dessinée — on la relève, on
// n'invente que la pente, qui reste annoncée « supposée ».
import type { CadRoof, Coordinate, PlanUnit } from "../../types/index.ts";
import { toMeters } from "./coordinates.ts";
import { distanceToRing } from "../cad/cad-roofs.ts";

export interface RoofPaneGeometry { positions: number[]; indices: number[] }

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
  const panes = roof.panes && roof.panes.length > 0 ? roof.panes : [roof.outline];
  const top = roof.elevationZ + roof.thickness;
  for (const pane of panes) {
    const offset = positions.length / 3;
    // Orientation cohérente (sens trigonométrique en plan) pour que la face regarde vers le haut.
    let area = 0;
    for (let index = 0; index < pane.length; index += 1) { const a = pane[index], b = pane[(index + 1) % pane.length]; area += a.x * b.y - b.x * a.y; }
    const ring = area < 0 ? [...pane].reverse() : pane;
    for (const vertex of ring) positions.push(toMeters(vertex.x, unit), top + roofHeightAt(roof, vertex, unit), toMeters(vertex.y, unit));
    indices.push(...fan(ring.length, offset));
  }
  return { positions, indices };
}

/** Le point le plus haut du toit (faîtage), en mètres au-dessus de sa base : jamais une hauteur
 *  d'étage — un toit relevé n'est pas un mur. */
export function roofRidgeHeight(roof: CadRoof, unit: PlanUnit): number {
  const vertices = (roof.panes ?? [roof.outline]).flat();
  return vertices.reduce((best, vertex) => Math.max(best, roofHeightAt(roof, vertex, unit)), 0);
}
