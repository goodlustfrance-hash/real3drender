import { ShapeUtils, Vector2 } from "three";
import type { Coordinate } from "../../types/index.ts";
import type { BuildingSurface } from "../building/building-model.ts";
import { validDocumentedSurface, type DocumentedSurface } from "./documented-surfaces.ts";
import { subtractSiteCutout } from "./site-surface-cutouts.ts";

function triangles(outer: Coordinate[], holes: Coordinate[][]): Coordinate[][] {
  const points = [...outer, ...holes.flat()];
  return ShapeUtils.triangulateShape(outer.map(p => new Vector2(p.x, p.y)), holes.map(ring => ring.map(p => new Vector2(p.x, p.y))))
    .map(indices => indices.map(i => points[i]));
}

/** Documentary roofs win over inferred covers at the same height. Clip only their overlap;
 * keep the remainder and documentary holes. Source architecture is never modified. */
export function visibleCoverPolygons(cover: BuildingSurface, top: number, surfaces: DocumentedSurface[]): Coordinate[][] | null {
  const replacements = surfaces.filter(surface => validDocumentedSurface(surface)
    && (surface.kind === "roof-slab" || surface.kind === "roof-terrace")
    && Math.abs(surface.elevationZ - top) < .02);
  if (!replacements.length) return null;
  const cutters = replacements.flatMap(surface => triangles(surface.polygon, surface.holes ?? []));
  return cutters.reduce((pieces, cutter) => pieces.flatMap(piece => subtractSiteCutout(piece, cutter)), triangles(cover.outer, cover.holes));
}
