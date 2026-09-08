// Lecture SÉMANTIQUE d'un modèle IFC (ticket « IMPORT IFC BIM RÉEL UNIQUEMENT »).
//
// C'est ici que le BIM devient un bâtiment Real3DRender : des étages avec leur altitude réelle, des
// murs paramétriques (axe, épaisseur, hauteur), des portes et fenêtres RATTACHÉES à leur mur par la
// relation que le fichier déclare, des pièces nommées avec leur surface, et les autres objets
// (dalles, toiture, escaliers, poteaux, poutres) conservés avec leur provenance.
//
// Trois règles tenues partout :
//   - ce qui n'est pas dans le fichier n'apparaît pas. Une hauteur absente reste absente ;
//   - rien n'est réduit à un maillage : on lit les objets paramétriques, pas leur triangulation ;
//   - la provenance (GlobalId, type IFC, étage, matériau, propriétés) suit chaque objet.
import type { CADBimSource, CADBuildingElement, CADLevel, CADOpening, CADPoint, CADSpace2, CADUnit, CADWall } from "../canonical-cad.ts";
import { applyPlacement, centroidOf, findExtrusion, footprintFromFaces, polygonArea, polylinePoints, refsOf, representationItems, resolvePlacement, shapeRepresentations, type Placement, type Point2D } from "./ifc-geometry.ts";
import { asList, asNumber, asText, entitiesOfTypes, entityAt, type IfcEntity, type IfcModel } from "./ifc-step.ts";

// Index d'attributs communs à tout IfcRoot / IfcProduct (identiques en IFC2X3 et IFC4).
const GLOBAL_ID = 0, NAME = 2, OBJECT_PLACEMENT = 5, REPRESENTATION = 6;

export interface IfcReadResult {
  units: CADUnit;
  /** Facteur d'échelle vers le mètre, tel que DÉCLARÉ par le fichier. */
  scaleToMetre: number;
  projectName: string | null;
  siteName: string | null;
  buildingName: string | null;
  levels: CADLevel[];
  walls: CADWall[];
  doors: CADOpening[];
  windows: CADOpening[];
  spaces: CADSpace2[];
  elements: CADBuildingElement[];
  warnings: string[];
}

// --- Unités -------------------------------------------------------------------------------------

const SI_LENGTH: Record<string, CADUnit> = { METRE: "m", METER: "m" };
const PREFIX_SCALE: Record<string, number> = { MILLI: 0.001, CENTI: 0.01, DECI: 0.1, KILO: 1000 };

/** Facteur vers le MÈTRE CARRÉ de l'unité d'aire déclarée. En IFC, l'unité d'aire est indépendante
 *  de l'unité de longueur : un fichier en millimètres publie couramment ses surfaces en m². Les
 *  confondre divise les surfaces par un million — c'est ce qui rendait un modèle en mm illisible. */
function readAreaScale(model: IfcModel): number {
  for (const assignment of model.byType.get("IFCUNITASSIGNMENT") ?? []) {
    for (const value of asList(assignment.attrs[0])) {
      const unit = entityAt(model, value);
      if (!unit || asText(unit.attrs[1]) !== "AREAUNIT") continue;
      if (unit.type === "IFCSIUNIT") {
        const prefix = asText(unit.attrs[2]);
        const linear = prefix ? PREFIX_SCALE[prefix] ?? 1 : 1;
        return linear * linear;
      }
      if (unit.type === "IFCCONVERSIONBASEDUNIT") {
        const measure = entityAt(model, unit.attrs[3]);
        const factor = measure ? asNumber(measure.attrs[0]) : null;
        if (factor) return factor;
      }
    }
  }
  return 1;
}

function readLengthUnit(model: IfcModel): { unit: CADUnit; scale: number } {
  for (const assignment of model.byType.get("IFCUNITASSIGNMENT") ?? []) {
    for (const value of asList(assignment.attrs[0])) {
      const unit = entityAt(model, value);
      if (!unit) continue;
      if (unit.type === "IFCSIUNIT" && asText(unit.attrs[1]) === "LENGTHUNIT") {
        const prefix = asText(unit.attrs[2]);
        const name = asText(unit.attrs[3]) ?? "";
        const base = SI_LENGTH[name] ?? "m";
        if (prefix === "MILLI") return { unit: "mm", scale: 0.001 };
        if (prefix === "CENTI") return { unit: "cm", scale: 0.01 };
        return { unit: base, scale: prefix ? PREFIX_SCALE[prefix] ?? 1 : 1 };
      }
      if (unit.type === "IFCCONVERSIONBASEDUNIT" && asText(unit.attrs[1]) === "LENGTHUNIT") {
        // Pied / pouce : le facteur est écrit dans le fichier, on le lit au lieu de le supposer.
        const measure = entityAt(model, unit.attrs[3]);
        const factor = measure ? asNumber(measure.attrs[0]) : null;
        const name = (asText(unit.attrs[2]) ?? "").toUpperCase();
        if (factor) return { unit: name.includes("FOOT") ? "ft" : name.includes("INCH") ? "in" : "m", scale: factor };
      }
    }
  }
  return { unit: "unknown", scale: 1 };
}

// --- Relations ----------------------------------------------------------------------------------

interface Relations {
  /** élément -> étage qui le contient (IfcRelContainedInSpatialStructure et IfcRelAggregates). */
  storeyOf: Map<number, number>;
  /** ouverture (IfcOpeningElement) -> mur percé. */
  wallOfOpening: Map<number, number>;
  /** porte/fenêtre -> ouverture qu'elle remplit. */
  openingOfFilling: Map<number, number>;
  /** objet -> nom de matériau lu. */
  materialOf: Map<number, string>;
  /** objet -> propriétés et quantités réellement lues. */
  propertiesOf: Map<number, Record<string, string | number>>;
}

function readMaterialName(model: IfcModel, entity: IfcEntity | null, depth = 0): string | null {
  if (!entity || depth > 4) return null;
  if (entity.type === "IFCMATERIAL") return asText(entity.attrs[0]);
  if (entity.type === "IFCMATERIALLAYERSETUSAGE") return readMaterialName(model, entityAt(model, entity.attrs[0]), depth + 1);
  if (entity.type === "IFCMATERIALLAYERSET") {
    const declared = asText(entity.attrs[1]);
    if (declared) return declared;
    const layers = asList(entity.attrs[0]).map((value) => readMaterialName(model, entityAt(model, value), depth + 1)).filter(Boolean);
    return layers.length > 0 ? layers.join(" / ") : null;
  }
  if (entity.type === "IFCMATERIALLAYER") return readMaterialName(model, entityAt(model, entity.attrs[0]), depth + 1);
  if (entity.type === "IFCMATERIALLIST") {
    const names = asList(entity.attrs[0]).map((value) => readMaterialName(model, entityAt(model, value), depth + 1)).filter(Boolean);
    return names.length > 0 ? names.join(" / ") : null;
  }
  return null;
}

/** Épaisseur totale d'un IfcMaterialLayerSet : c'est l'épaisseur RÉELLE d'un mur composite, bien
 *  plus fiable que la largeur du profil d'extrusion. */
function layerSetThickness(model: IfcModel, entity: IfcEntity | null, depth = 0): number | null {
  if (!entity || depth > 4) return null;
  if (entity.type === "IFCMATERIALLAYERSETUSAGE") return layerSetThickness(model, entityAt(model, entity.attrs[0]), depth + 1);
  if (entity.type === "IFCMATERIALLAYERSET") {
    const total = asList(entity.attrs[0]).reduce((sum: number, value) => {
      const layer = entityAt(model, value);
      return sum + (layer ? asNumber(layer.attrs[1]) ?? 0 : 0);
    }, 0);
    return total > 0 ? total : null;
  }
  return null;
}

const USEFUL_PROPERTIES = /^(IsExternal|LoadBearing|FireRating|ThermalTransmittance|AcousticRating|Reference|Category|NetFloorArea|GrossFloorArea|NetArea|GrossArea|NetSideArea|GrossSideArea|Height|Width|Length|Depth|Perimeter|NetPerimeter|GrossPerimeter|NetVolume|GrossVolume|NominalHeight|NominalWidth|GSA BIM Area)$/i;

function readRelations(model: IfcModel): Relations {
  const storeyOf = new Map<number, number>();
  const wallOfOpening = new Map<number, number>();
  const openingOfFilling = new Map<number, number>();
  const materialOf = new Map<number, string>();
  const propertiesOf = new Map<number, Record<string, string | number>>();

  for (const relation of model.byType.get("IFCRELCONTAINEDINSPATIALSTRUCTURE") ?? []) {
    const structure = entityAt(model, relation.attrs[5]);
    if (!structure) continue;
    for (const id of refsOf(relation.attrs[4])) storeyOf.set(id, structure.id);
  }
  for (const relation of model.byType.get("IFCRELAGGREGATES") ?? []) {
    const parent = entityAt(model, relation.attrs[4]);
    if (!parent || parent.type !== "IFCBUILDINGSTOREY") continue;
    for (const id of refsOf(relation.attrs[5])) storeyOf.set(id, parent.id);
  }
  for (const relation of model.byType.get("IFCRELVOIDSELEMENT") ?? []) {
    const wall = entityAt(model, relation.attrs[4]);
    const opening = entityAt(model, relation.attrs[5]);
    if (wall && opening) wallOfOpening.set(opening.id, wall.id);
  }
  for (const relation of model.byType.get("IFCRELFILLSELEMENT") ?? []) {
    const opening = entityAt(model, relation.attrs[4]);
    const filling = entityAt(model, relation.attrs[5]);
    if (opening && filling) openingOfFilling.set(filling.id, opening.id);
  }
  for (const relation of model.byType.get("IFCRELASSOCIATESMATERIAL") ?? []) {
    const material = readMaterialName(model, entityAt(model, relation.attrs[5]));
    if (!material) continue;
    for (const id of refsOf(relation.attrs[4])) materialOf.set(id, material);
  }
  for (const relation of model.byType.get("IFCRELDEFINESBYPROPERTIES") ?? []) {
    const definition = entityAt(model, relation.attrs[5]);
    if (!definition) continue;
    const collected: Record<string, string | number> = {};
    if (definition.type === "IFCPROPERTYSET") {
      for (const value of asList(definition.attrs[4])) {
        const property = entityAt(model, value);
        if (!property || property.type !== "IFCPROPERTYSINGLEVALUE") continue;
        const name = asText(property.attrs[0]) ?? "";
        if (!USEFUL_PROPERTIES.test(name)) continue;
        const numeric = asNumber(property.attrs[2]);
        const text = asText(property.attrs[2]);
        if (numeric !== null) collected[name] = numeric;
        else if (text) collected[name] = text;
      }
    } else if (definition.type === "IFCELEMENTQUANTITY") {
      for (const value of asList(definition.attrs[5])) {
        const quantity = entityAt(model, value);
        if (!quantity) continue;
        const name = asText(quantity.attrs[0]) ?? "";
        // Même filtre que les propriétés : certains exports (ArchiCAD) publient des dizaines de
        // quantités propres au logiciel. On garde celles qui ont un sens ici, telles quelles —
        // recopier tout le reste alourdirait chaque objet du projet sans rien apporter.
        if (!USEFUL_PROPERTIES.test(name)) continue;
        const numeric = asNumber(quantity.attrs[3]);
        if (numeric === null) continue;
        collected[name] = numeric;
      }
    }
    if (Object.keys(collected).length === 0) continue;
    for (const id of refsOf(relation.attrs[4])) propertiesOf.set(id, { ...(propertiesOf.get(id) ?? {}), ...collected });
  }
  return { storeyOf, wallOfOpening, openingOfFilling, materialOf, propertiesOf };
}

// --- Lecture ------------------------------------------------------------------------------------

const WALL_TYPES = ["IFCWALLSTANDARDCASE", "IFCWALL", "IFCWALLELEMENTEDCASE", "IFCCURTAINWALL"];
const ELEMENT_TYPES: Array<{ types: string[]; category: CADBuildingElement["category"] }> = [
  { types: ["IFCSLAB", "IFCSLABSTANDARDCASE"], category: "slab" },
  { types: ["IFCROOF"], category: "roof" },
  { types: ["IFCSTAIR", "IFCSTAIRFLIGHT", "IFCRAMP"], category: "stair" },
  { types: ["IFCCOLUMN", "IFCCOLUMNSTANDARDCASE"], category: "column" },
  { types: ["IFCBEAM", "IFCBEAMSTANDARDCASE"], category: "beam" },
];

function bimSourceOf(entity: IfcEntity, relations: Relations, storeyName: string | undefined): CADBimSource {
  const properties = relations.propertiesOf.get(entity.id);
  const material = relations.materialOf.get(entity.id);
  const name = asText(entity.attrs[NAME]);
  return {
    ...(typeof entity.attrs[GLOBAL_ID] === "string" ? { globalId: entity.attrs[GLOBAL_ID] } : {}),
    ifcType: entity.type,
    ...(name ? { name } : {}),
    ...(storeyName ? { storey: storeyName } : {}),
    ...(material ? { material } : {}),
    ...(properties ? { properties } : {}),
  };
}

/** Contour d'un objet dans le repère du projet, quand le fichier en porte un. */
function outlineOf(model: IfcModel, entity: IfcEntity, placement: Placement): Point2D[] {
  const shapes = shapeRepresentations(model, entity, REPRESENTATION);
  const footprint = shapes.get("FootPrint") ?? shapes.get("Footprint") ?? shapes.get("Annotation");
  if (footprint) {
    const points = representationItems(model, footprint).flatMap((item) => polylinePoints(model, item));
    if (points.length >= 3) return points.map((point) => applyPlacement(placement, point));
  }
  const extrusion = findExtrusion(model, shapes.get("Body") ?? shapes.get("body"));
  if (extrusion && extrusion.outline.length >= 3) {
    const local = composeLocal(placement, extrusion.placement);
    return extrusion.outline.map((point) => applyPlacement(local, point));
  }
  if (extrusion?.rectangle) {
    const { xDim, yDim, placement: profilePlacement } = extrusion.rectangle;
    const local = composeLocal(composeLocal(placement, extrusion.placement), profilePlacement);
    return [
      { x: -xDim / 2, y: -yDim / 2 }, { x: xDim / 2, y: -yDim / 2 },
      { x: xDim / 2, y: yDim / 2 }, { x: -xDim / 2, y: yDim / 2 },
    ].map((point) => applyPlacement(local, point));
  }
  // Dernier recours : l'objet n'est décrit que par ses SURFACES (fréquent pour les pièces exportées
  // par Revit). On prend alors sa face horizontale la plus basse — de la géométrie réelle du
  // fichier, pas une forme reconstituée.
  const faces = footprintFromFaces(model, shapes.get("Body") ?? shapes.get("body") ?? null);
  if (faces.length >= 3) return faces.map((corner) => applyPlacement(placement, corner));
  return [];
}

function composeLocal(parent: Placement, child: Placement): Placement {
  const origin = applyPlacement(parent, { x: child.x, y: child.y });
  return {
    x: origin.x, y: origin.y, z: parent.z + child.z,
    cos: parent.cos * child.cos - parent.sin * child.sin,
    sin: parent.sin * child.cos + parent.cos * child.sin,
    tilted: parent.tilted || child.tilted,
  };
}

const point = (value: Point2D): CADPoint => ({ x: value.x, y: value.y });

export function readIfcModel(model: IfcModel): IfcReadResult {
  const warnings: string[] = [];
  const { unit, scale } = readLengthUnit(model);
  const areaScale = readAreaScale(model);
  if (unit === "unknown") warnings.push("Aucune unité de longueur déclarée dans le fichier IFC : les coordonnées sont reprises telles quelles.");
  const relations = readRelations(model);

  const project = (model.byType.get("IFCPROJECT") ?? [])[0];
  const site = (model.byType.get("IFCSITE") ?? [])[0];
  const building = (model.byType.get("IFCBUILDING") ?? [])[0];

  // --- Étages ---------------------------------------------------------------------------------
  const storeys = [...(model.byType.get("IFCBUILDINGSTOREY") ?? [])]
    .map((entity) => ({ entity, elevation: asNumber(entity.attrs[9]) ?? resolvePlacement(model, entity.attrs[OBJECT_PLACEMENT]).z }))
    .sort((first, second) => first.elevation - second.elevation);
  const levelIdOf = new Map<number, string>();
  const storeyNameOf = new Map<number, string>();
  const levels: CADLevel[] = storeys.map(({ entity, elevation }, index) => {
    const name = asText(entity.attrs[NAME]) ?? `Niveau ${index}`;
    const id = `ifc-level-${entity.id}`;
    levelIdOf.set(entity.id, id);
    storeyNameOf.set(entity.id, name);
    const next = storeys[index + 1];
    return {
      id, name, elevation,
      // La hauteur d'un niveau est l'écart avec le niveau SUIVANT — une mesure, pas une convention.
      // Le dernier niveau n'en a pas : on ne lui en invente pas.
      ...(next ? { height: next.elevation - elevation } : {}),
      bim: bimSourceOf(entity, relations, name),
    };
  });
  const levelOf = (entity: IfcEntity): { id?: string; name?: string } => {
    const storeyId = relations.storeyOf.get(entity.id);
    if (storeyId === undefined) return {};
    return { id: levelIdOf.get(storeyId), name: storeyNameOf.get(storeyId) };
  };

  // --- Murs -----------------------------------------------------------------------------------
  const walls: CADWall[] = [];
  const wallIdOf = new Map<number, string>();
  /** Murs dont l'axe n'a pas pu être reconstruit : conservés comme objets, jamais inventés. */
  const unreconstructed: Array<{ type: string; reason: string }> = [];
  const elements: CADBuildingElement[] = [];
  for (const entity of entitiesOfTypes(model, WALL_TYPES)) {
    const placement = resolvePlacement(model, entity.attrs[OBJECT_PLACEMENT]);
    const shapes = shapeRepresentations(model, entity, REPRESENTATION);
    const extrusion = findExtrusion(model, shapes.get("Body") ?? shapes.get("body"));
    const axisPoints = representationItems(model, shapes.get("Axis")).flatMap((item) => polylinePoints(model, item));

    let start: Point2D | null = null;
    let end: Point2D | null = null;
    if (axisPoints.length >= 2) {
      // L'AXE déclaré du mur : c'est exactement la ligne que Real3DRender manipule.
      start = applyPlacement(placement, axisPoints[0]);
      end = applyPlacement(placement, axisPoints[axisPoints.length - 1]);
    } else if (extrusion?.rectangle) {
      // À défaut, l'axe long du profil rectangulaire, dans son propre repère.
      const { xDim, placement: profilePlacement } = extrusion.rectangle;
      const local = composeLocal(composeLocal(placement, extrusion.placement), profilePlacement);
      start = applyPlacement(local, { x: -xDim / 2, y: 0 });
      end = applyPlacement(local, { x: xDim / 2, y: 0 });
    }
    const level0 = levelOf(entity);
    if (!start || !end || Math.hypot(end.x - start.x, end.y - start.y) < 1e-9) {
      // GÉOMÉTRIE NON PRISE EN CHARGE. Un mur-rideau (IfcCurtainWall) ne porte pas de géométrie
      // propre : elle vit dans ses meneaux et ses panneaux. D'autres murs sont extrudés sur un
      // profil libre dont l'axe n'est pas déclaré. Dans les deux cas on NE FABRIQUE PAS d'axe : le
      // mur est conservé comme objet, avec sa provenance complète, et l'appelant est averti de ce
      // qui n'a pas pu être reconstruit — plutôt que de le voir disparaître sans un mot.
      const shape = shapeRepresentations(model, entity, REPRESENTATION);
      unreconstructed.push({ type: entity.type, reason: shape.has("Body") || shape.has("body") ? "profil d'extrusion sans axe déclaré" : "aucune géométrie propre (assemblage de panneaux)" });
      elements.push({
        id: `ifc-wall-${entity.id}`,
        category: "other",
        name: asText(entity.attrs[NAME]) ?? entity.type,
        ...(level0.id ? { levelId: level0.id } : {}),
        position: { x: placement.x, y: placement.y },
        bim: bimSourceOf(entity, relations, level0.name),
      });
      continue;
    }

    const material = entitiesOfTypes(model, ["IFCRELASSOCIATESMATERIAL"]).length > 0 ? relations.materialOf.get(entity.id) : undefined;
    const associated = (model.byType.get("IFCRELASSOCIATESMATERIAL") ?? []).find((relation) => refsOf(relation.attrs[4]).includes(entity.id));
    const thickness = layerSetThickness(model, associated ? entityAt(model, associated.attrs[5]) : null)
      ?? (extrusion?.rectangle ? extrusion.rectangle.yDim : undefined);
    const level = levelOf(entity);
    const id = `ifc-wall-${entity.id}`;
    wallIdOf.set(entity.id, id);
    walls.push({
      id, layer: entity.type,
      start: point(start), end: point(end),
      ...(thickness && thickness > 0 ? { thickness } : {}),
      ...(extrusion?.vertical && extrusion.depth ? { height: extrusion.depth } : {}),
      ...(level.id ? { levelId: level.id } : {}),
      bim: { ...bimSourceOf(entity, relations, level.name), ...(material ? { material } : {}) },
    });
  }

  // --- Portes et fenêtres -----------------------------------------------------------------------
  const doors: CADOpening[] = [];
  const windows: CADOpening[] = [];
  for (const kind of ["door", "window"] as const) {
    for (const entity of entitiesOfTypes(model, kind === "door" ? ["IFCDOOR", "IFCDOORSTANDARDCASE"] : ["IFCWINDOW", "IFCWINDOWSTANDARDCASE"])) {
      const placement = resolvePlacement(model, entity.attrs[OBJECT_PLACEMENT]);
      const level = levelOf(entity);
      // Rattachement au mur PAR LA RELATION DU FICHIER : porte -> ouverture -> mur percé. Jamais
      // par proximité géométrique tant que le fichier porte l'information.
      const openingId = relations.openingOfFilling.get(entity.id);
      const wallId = openingId === undefined ? undefined : relations.wallOfOpening.get(openingId);
      const hostWallId = wallId === undefined ? undefined : wallIdOf.get(wallId);
      const height = asNumber(entity.attrs[8]);
      const width = asNumber(entity.attrs[9]);
      const storeyElevation = (() => {
        const storeyId = relations.storeyOf.get(entity.id);
        const storey = storeyId === undefined ? undefined : storeys.find((candidate) => candidate.entity.id === storeyId);
        return storey?.elevation ?? 0;
      })();
      const sill = placement.z - storeyElevation;
      const opening: CADOpening = {
        id: `ifc-${kind}-${entity.id}`, kind, layer: entity.type,
        position: { x: placement.x, y: placement.y },
        ...(width && width > 0 ? { width } : {}),
        ...(height && height > 0 ? { height } : {}),
        ...(Number.isFinite(sill) && sill > 0.001 ? { sillHeight: sill } : {}),
        ...(hostWallId ? { hostWallId } : {}),
        ...(level.id ? { levelId: level.id } : {}),
        bim: bimSourceOf(entity, relations, level.name),
      };
      if (kind === "door") doors.push(opening); else windows.push(opening);
    }
  }
  const orphans = [...doors, ...windows].filter((opening) => opening.hostWallId === undefined).length;
  if (orphans > 0) warnings.push(`${orphans} ouverture(s) sans mur hôte déclaré dans le fichier : elles sont conservées telles quelles, jamais rattachées à un mur au jugé.`);

  // --- Espaces ---------------------------------------------------------------------------------
  const spaces: CADSpace2[] = [];
  for (const entity of model.byType.get("IFCSPACE") ?? []) {
    const placement = resolvePlacement(model, entity.attrs[OBJECT_PLACEMENT]);
    const outline = outlineOf(model, entity, placement);
    const level = levelOf(entity);
    const properties = relations.propertiesOf.get(entity.id) ?? {};
    const declaredArea = ["NetFloorArea", "GrossFloorArea", "NetArea", "GSA BIM Area", "Area"]
      .map((key) => properties[key]).find((value) => typeof value === "number") as number | undefined;
    const shapes = shapeRepresentations(model, entity, REPRESENTATION);
    const extrusion = findExtrusion(model, shapes.get("Body") ?? shapes.get("body"));
    const name = asText(entity.attrs[7]) ?? asText(entity.attrs[NAME]) ?? "Espace";
    spaces.push({
      id: `ifc-space-${entity.id}`,
      name,
      ...(asText(entity.attrs[NAME]) ? { reference: asText(entity.attrs[NAME]) as string } : {}),
      ...(level.id ? { levelId: level.id } : {}),
      // La surface DÉCLARÉE prime ; sinon celle du contour lu, qui reste une mesure du fichier.
      // Surface en MÈTRES CARRÉS, toujours : la valeur déclarée avec son unité d'aire, celle du
      // contour avec l'unité de longueur du fichier. Le canonique n'a ainsi qu'une seule unité de
      // surface, quel que soit le fichier d'origine.
      ...(declaredArea ? { area: declaredArea * areaScale } : outline.length >= 3 ? { area: polygonArea(outline) * scale * scale } : {}),
      ...(extrusion?.vertical && extrusion.depth ? { height: extrusion.depth } : {}),
      polygon: outline.map(point),
      // Position : le centre du contour lu, sinon l'origine du placement de l'espace. Dans les deux
      // cas une valeur du fichier — une pièce sans position ne pourrait pas être affichée.
      position: point(centroidOf(outline) ?? { x: placement.x, y: placement.y }),
      bim: bimSourceOf(entity, relations, level.name),
    });
  }

  // --- Autres objets de bâtiment ----------------------------------------------------------------
  for (const { types, category } of ELEMENT_TYPES) {
    for (const entity of entitiesOfTypes(model, types)) {
      const placement = resolvePlacement(model, entity.attrs[OBJECT_PLACEMENT]);
      const outline = outlineOf(model, entity, placement);
      const level = levelOf(entity);
      const shapes = shapeRepresentations(model, entity, REPRESENTATION);
      const extrusion = findExtrusion(model, shapes.get("Body") ?? shapes.get("body"));
      const centre = centroidOf(outline) ?? { x: placement.x, y: placement.y };
      elements.push({
        id: `ifc-element-${entity.id}`,
        category,
        name: asText(entity.attrs[NAME]) ?? entity.type,
        ...(level.id ? { levelId: level.id } : {}),
        position: point(centre),
        ...(outline.length >= 3 ? { polygon: outline.map(point) } : {}),
        ...(extrusion?.vertical && extrusion.depth ? (category === "slab" || category === "roof" ? { thickness: extrusion.depth } : { height: extrusion.depth }) : {}),
        bim: bimSourceOf(entity, relations, level.name),
      });
    }
  }

  if (unreconstructed.length > 0) {
    const byKind = unreconstructed.reduce<Record<string, number>>((accumulator, entry) => {
      const key = `${entry.type} (${entry.reason})`;
      return { ...accumulator, [key]: (accumulator[key] ?? 0) + 1 };
    }, {});
    warnings.push(`${unreconstructed.length} mur(s) NON reconstruits en géométrie : ${Object.entries(byKind).map(([kind, count]) => `${count} × ${kind}`).join(", ")}. Ils sont conservés comme objets du projet, avec leur identifiant IFC, leur étage et leur matériau — aucun axe n'a été inventé.`);
  }
  const tilted = walls.filter((wall) => wall.height === undefined).length;
  if (tilted > 0) warnings.push(`${tilted} mur(s) sans hauteur d'extrusion lisible : leur hauteur reste celle du niveau, jamais une valeur inventée.`);

  return {
    units: unit, scaleToMetre: scale,
    projectName: project ? asText(project.attrs[5]) ?? asText(project.attrs[NAME]) : null,
    siteName: site ? asText(site.attrs[NAME]) : null,
    buildingName: building ? asText(building.attrs[NAME]) : null,
    levels, walls, doors, windows, spaces, elements, warnings,
  };
}
