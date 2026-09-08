// Géométrie IFC : placements, profils, extrusions (ticket « IMPORT IFC BIM RÉEL UNIQUEMENT »).
//
// On ne lit ici QUE ce qui sert à reconstruire des objets PARAMÉTRIQUES Real3DRender : l'axe et
// l'épaisseur d'un mur, la position d'une porte, le contour d'une pièce, la hauteur d'un étage. Pas
// de triangulation, pas de B-Rep : un mur doit rester un mur qu'on peut déplacer, pas un maillage.
//
// Les transformations sont réduites au plan horizontal + une altitude : c'est exactement le modèle
// de Real3DRender (un plan par niveau, empilés en Z). Un objet posé sur un axe non vertical n'est
// donc pas trahi — il est simplement projeté, et le module le SIGNALE à l'appelant plutôt que de
// faire comme si de rien n'était.
import { asList, asNumber, entityAt, isRef, type IfcEntity, type IfcModel, type IfcValue } from "./ifc-step.ts";

export interface Point2D { x: number; y: number }

/** Repère plan : origine + rotation, plus l'altitude portée par le placement. */
export interface Placement { x: number; y: number; z: number; cos: number; sin: number; tilted: boolean }

export const IDENTITY: Placement = { x: 0, y: 0, z: 0, cos: 1, sin: 0, tilted: false };

export function applyPlacement(placement: Placement, point: Point2D): Point2D {
  return {
    x: placement.x + point.x * placement.cos - point.y * placement.sin,
    y: placement.y + point.x * placement.sin + point.y * placement.cos,
  };
}

/** Compose « parent puis enfant » : le repère de l'enfant est exprimé DANS celui du parent. */
export function composePlacements(parent: Placement, child: Placement): Placement {
  const origin = applyPlacement(parent, { x: child.x, y: child.y });
  return {
    x: origin.x, y: origin.y, z: parent.z + child.z,
    cos: parent.cos * child.cos - parent.sin * child.sin,
    sin: parent.sin * child.cos + parent.cos * child.sin,
    tilted: parent.tilted || child.tilted,
  };
}

function coordinatesOf(model: IfcModel, value: IfcValue): number[] {
  const point = entityAt(model, value);
  if (!point) return [];
  return asList(point.attrs[0]).map((coordinate) => asNumber(coordinate) ?? 0);
}

/** IfcAxis2Placement2D/3D -> repère plan. `RefDirection` donne l'axe X ; son absence signifie l'axe
 *  X du repère parent, jamais une rotation devinée. */
export function readAxisPlacement(model: IfcModel, value: IfcValue): Placement {
  const placement = entityAt(model, value);
  if (!placement) return IDENTITY;
  const location = coordinatesOf(model, placement.attrs[0]);
  const is3D = placement.type === "IFCAXIS2PLACEMENT3D";
  const axis = is3D ? coordinatesOf(model, placement.attrs[1]) : [];
  const reference = coordinatesOf(model, is3D ? placement.attrs[2] : placement.attrs[1]);
  const [dx, dy] = reference.length >= 2 ? reference : [1, 0];
  const length = Math.hypot(dx, dy) || 1;
  // Un axe Z qui n'est pas vertical (toiture inclinée modélisée à plat, objet basculé) est signalé :
  // la projection reste juste en plan, mais l'appelant doit pouvoir le dire.
  const tilted = axis.length >= 3 && Math.abs(Math.abs(axis[2]) - 1) > 1e-6;
  return { x: location[0] ?? 0, y: location[1] ?? 0, z: location[2] ?? 0, cos: dx / length, sin: dy / length, tilted };
}

/** Remonte la chaîne des IfcLocalPlacement jusqu'au repère du projet. */
export function resolvePlacement(model: IfcModel, value: IfcValue, depth = 0): Placement {
  const local = entityAt(model, value);
  if (!local || depth > 24) return IDENTITY;
  if (local.type !== "IFCLOCALPLACEMENT") return readAxisPlacement(model, value);
  const relative = readAxisPlacement(model, local.attrs[1]);
  const parent = local.attrs[0] === null ? IDENTITY : resolvePlacement(model, local.attrs[0], depth + 1);
  return composePlacements(parent, relative);
}

// --- Représentations ---------------------------------------------------------------------------

/** Les IfcShapeRepresentation d'un produit, par identifiant de représentation (« Axis », « Body »,
 *  « FootPrint »…). C'est cette étiquette qui dit ce que la géométrie représente. */
export function shapeRepresentations(model: IfcModel, product: IfcEntity, representationIndex: number): Map<string, IfcEntity> {
  const shape = entityAt(model, product.attrs[representationIndex]);
  const found = new Map<string, IfcEntity>();
  if (!shape || shape.type !== "IFCPRODUCTDEFINITIONSHAPE") return found;
  for (const value of asList(shape.attrs[2])) {
    const representation = entityAt(model, value);
    if (!representation) continue;
    const identifier = typeof representation.attrs[1] === "string" ? representation.attrs[1] : "";
    if (!found.has(identifier)) found.set(identifier, representation);
  }
  return found;
}

export function representationItems(model: IfcModel, representation: IfcEntity | undefined): IfcEntity[] {
  if (!representation) return [];
  return asList(representation.attrs[3]).map((value) => entityAt(model, value)).filter((entity): entity is IfcEntity => entity !== null);
}

/** Les points d'une IfcPolyline (ou d'un IfcIndexedPolyCurve simple), dans son repère local. */
export function polylinePoints(model: IfcModel, entity: IfcEntity | null): Point2D[] {
  if (!entity) return [];
  if (entity.type === "IFCPOLYLINE") {
    return asList(entity.attrs[0]).map((value) => {
      const coordinates = coordinatesOf(model, value);
      return { x: coordinates[0] ?? 0, y: coordinates[1] ?? 0 };
    });
  }
  if (entity.type === "IFCTRIMMEDCURVE" || entity.type === "IFCCOMPOSITECURVE") {
    // Courbe composée : on ne suit que ses segments droits — jamais une approximation inventée pour
    // les arcs, qui serait une géométrie que le fichier ne contient pas.
    return asList(entity.attrs[0]).flatMap((value) => {
      const segment = entityAt(model, value);
      const parent = segment ? entityAt(model, segment.attrs[2]) : null;
      return polylinePoints(model, parent);
    });
  }
  return [];
}

export interface ExtrudedProfile {
  /** Contour du profil dans le repère de l'objet, quand il est explicite. */
  outline: Point2D[];
  /** Dimensions d'un profil rectangulaire : c'est la forme la plus courante d'un mur. */
  rectangle?: { xDim: number; yDim: number; placement: Placement };
  /** Hauteur d'extrusion : la hauteur réelle d'un mur, d'un espace, d'une dalle. */
  depth: number | null;
  /** L'extrusion est-elle verticale ? Une extrusion horizontale (poutre couchée) ne donne PAS une
   *  hauteur d'objet, et le dire évite de prendre une longueur pour une hauteur. */
  vertical: boolean;
  placement: Placement;
}

export function readExtrudedAreaSolid(model: IfcModel, solid: IfcEntity | null): ExtrudedProfile | null {
  if (!solid || solid.type !== "IFCEXTRUDEDAREASOLID") return null;
  const profile = entityAt(model, solid.attrs[0]);
  const placement = readAxisPlacement(model, solid.attrs[1]);
  const direction = entityAt(model, solid.attrs[2]);
  const components = direction ? asList(direction.attrs[0]).map((value) => asNumber(value) ?? 0) : [0, 0, 1];
  const depth = asNumber(solid.attrs[3]);
  const vertical = Math.abs(Math.abs(components[2] ?? 0) - 1) < 1e-6;
  const result: ExtrudedProfile = { outline: [], depth, vertical, placement };
  if (!profile) return result;
  if (profile.type === "IFCRECTANGLEPROFILEDEF" || profile.type === "IFCROUNDEDRECTANGLEPROFILEDEF") {
    const xDim = asNumber(profile.attrs[3]) ?? 0;
    const yDim = asNumber(profile.attrs[4]) ?? 0;
    result.rectangle = { xDim, yDim, placement: readAxisPlacement(model, profile.attrs[2]) };
    return result;
  }
  if (profile.type === "IFCARBITRARYCLOSEDPROFILEDEF" || profile.type === "IFCARBITRARYPROFILEDEFWITHVOIDS") {
    result.outline = polylinePoints(model, entityAt(model, profile.attrs[2]));
    return result;
  }
  if (profile.type === "IFCCIRCLEPROFILEDEF") {
    const radius = asNumber(profile.attrs[3]) ?? 0;
    const centre = readAxisPlacement(model, profile.attrs[2]);
    result.rectangle = { xDim: radius * 2, yDim: radius * 2, placement: centre };
    return result;
  }
  return result;
}

/** Première extrusion trouvée dans une représentation, y compris à travers les opérations
 *  booléennes (un mur percé est un IfcBooleanClippingResult dont le premier opérande est le mur). */
export function findExtrusion(model: IfcModel, representation: IfcEntity | undefined, depth = 0): ExtrudedProfile | null {
  if (!representation || depth > 6) return null;
  for (const item of representationItems(model, representation)) {
    const direct = readExtrudedAreaSolid(model, item);
    if (direct) return direct;
    if (item.type === "IFCBOOLEANCLIPPINGRESULT" || item.type === "IFCBOOLEANRESULT") {
      const operand = entityAt(model, item.attrs[1]);
      const nested = readExtrudedAreaSolid(model, operand)
        ?? findExtrusion(model, { ...item, attrs: [null, null, null, [item.attrs[1]]] } as IfcEntity, depth + 1);
      if (nested) return nested;
    }
    if (item.type === "IFCMAPPEDITEM") {
      const source = entityAt(model, item.attrs[0]);
      const mapped = source ? entityAt(model, source.attrs[1]) : null;
      const nested = findExtrusion(model, mapped ?? undefined, depth + 1);
      if (nested) return nested;
    }
  }
  return null;
}

/** Contour au sol d'un modèle de SURFACES (IfcFaceBasedSurfaceModel / IfcShellBasedSurfaceModel /
 *  IfcFacetedBrep) : la face horizontale la plus BASSE et la plus grande. C'est de la géométrie
 *  réellement présente dans le fichier — le dernier recours quand l'objet n'a pas de profil
 *  paramétrique, et jamais une forme inventée. */
export function footprintFromFaces(model: IfcModel, entity: IfcEntity | null, depth = 0): Point3D[] {
  if (!entity || depth > 6) return [];
  const loops: Point3D[][] = [];
  const collectLoop = (loopEntity: IfcEntity | null): void => {
    if (!loopEntity || loopEntity.type !== "IFCPOLYLOOP") return;
    const points = asList(loopEntity.attrs[0]).map((value) => {
      const item = entityAt(model, value);
      const coordinates = item ? asList(item.attrs[0]).map((coordinate) => asNumber(coordinate) ?? 0) : [];
      return { x: coordinates[0] ?? 0, y: coordinates[1] ?? 0, z: coordinates[2] ?? 0 };
    });
    if (points.length >= 3) loops.push(points);
  };
  const walk = (current: IfcEntity | null, level: number): void => {
    if (!current || level > 6) return;
    if (current.type === "IFCPOLYLOOP") { collectLoop(current); return; }
    for (const reference of refsOf(current.attrs as unknown as IfcValue)) walk(model.entities.get(reference) ?? null, level + 1);
  };
  walk(entity, 0);
  if (loops.length === 0) return [];
  // Faces HORIZONTALES seulement : un mur de la pièce est vertical, il ne décrit pas son sol.
  const horizontal = loops.filter((loop) => Math.max(...loop.map((point) => point.z)) - Math.min(...loop.map((point) => point.z)) < 1e-6);
  if (horizontal.length === 0) return [];
  const lowest = Math.min(...horizontal.map((loop) => loop[0].z));
  const floor = horizontal.filter((loop) => Math.abs(loop[0].z - lowest) < 1e-6);
  return floor.reduce((best, loop) => (polygonArea(loop) > polygonArea(best) ? loop : best), floor[0]);
}

export interface Point3D extends Point2D { z: number }

export function polygonArea(points: Point2D[]): number {
  if (points.length < 3) return 0;
  let sum = 0;
  for (let index = 0; index < points.length; index += 1) {
    const current = points[index];
    const next = points[(index + 1) % points.length];
    sum += current.x * next.y - next.x * current.y;
  }
  return Math.abs(sum) / 2;
}

export function centroidOf(points: Point2D[]): Point2D | null {
  if (points.length === 0) return null;
  const sum = points.reduce((accumulator, point) => ({ x: accumulator.x + point.x, y: accumulator.y + point.y }), { x: 0, y: 0 });
  return { x: sum.x / points.length, y: sum.y / points.length };
}

/** Les références contenues dans une valeur, à plat — utilitaire des relations IFC. */
export function refsOf(value: IfcValue): number[] {
  if (isRef(value)) return [value.ref];
  if (Array.isArray(value)) return value.flatMap(refsOf);
  return [];
}
