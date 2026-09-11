import test from "node:test";
import assert from "node:assert/strict";
import { routeAssetToPanel, isExteriorAsset } from "../src/lib/3d/asset-panel-routing.ts";
import { bridgeToAssetDefinition, bridgeToFurnitureAssetRef } from "../src/lib/catalog/catalog-product-bridge.ts";
import { findExteriorKind, createExteriorObject, describeExteriorProblem } from "../src/lib/3d/exterior-catalog.ts";
import type { CatalogProduct } from "../src/lib/catalog/catalog-product-types.ts";

const product = (over: Partial<CatalogProduct>): CatalogProduct => ({
  id: "p1", ownerId: "u1", name: "Objet", category: "autre", status: "draft",
  files: { gallery: [], model: { file: "m.glb", format: "glb" } },
  createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z",
  ...over,
} as CatalogProduct);

test("le type de l'asset détermine son panneau — les six cas du ticket", () => {
  assert.deepEqual(routeAssetToPanel({ name: "Palmier Kentia", category: "Plantes" }), { panel: "vegetation", exteriorKind: "palm" });
  assert.deepEqual(routeAssetToPanel({ name: "Piscine 8x4", category: "Extérieur" }), { panel: "exterieur", exteriorKind: "pool" });
  assert.deepEqual(routeAssetToPanel({ name: "Pergola bioclimatique" }), { panel: "exterieur", exteriorKind: "pergola" });
  assert.deepEqual(routeAssetToPanel({ name: "Canapé 3 places", category: "Canapés" }), { panel: "mobilier" });
  assert.equal(routeAssetToPanel({ name: "Suspension laiton", category: "Luminaires" }).panel, "eclairage");
  assert.deepEqual(routeAssetToPanel({ name: "Mur végétal extérieur" }), { panel: "facade", exteriorKind: "green-wall" });
});

test("le routage n'invente jamais un classement : par défaut, Mobilier", () => {
  assert.deepEqual(routeAssetToPanel({ name: "Objet sans indice" }), { panel: "mobilier" });
  assert.equal(isExteriorAsset({ name: "Objet sans indice" }), false);
  assert.equal(isExteriorAsset({ name: "Palmier" }), true);
  // « Mur végétal » doit gagner sur « végétal » seul : l'ordre des règles est significatif.
  assert.equal(routeAssetToPanel({ name: "Mur végétalisé" }).panel, "facade");
  assert.equal(routeAssetToPanel({ name: "Plante verte" }).panel, "vegetation");
});

test("chaque nature produite par le routage EXISTE réellement dans le catalogue d'extérieur", () => {
  for (const name of ["Palmier", "Piscine", "Pergola", "Mur végétal", "Haie", "Arbre", "Terrasse bois", "Garde-corps verre", "Rocher"]) {
    const route = routeAssetToPanel({ name });
    assert.notEqual(route.exteriorKind, undefined, name);
    assert.notEqual(findExteriorKind(route.exteriorKind as never), undefined, `${name} -> ${route.exteriorKind}`);
  }
});

test("un asset posé en extérieur est un objet VALIDE, avec son modèle réel attaché", () => {
  const route = routeAssetToPanel({ name: "Piscine 8x4" });
  const object = createExteriorObject(route.exteriorKind as never, "exterior-1", { x: 2, y: 3 });
  assert.notEqual(object, null);
  if (!object) return;
  object.assetId = "catalog:p1";
  object.name = "Piscine 8x4";
  assert.equal(describeExteriorProblem(object), null);
  assert.equal(object.kind, "pool");
});

test("un palmier importé devient RÉELLEMENT plaçable (catégorie plante désormais reconnue)", () => {
  const palm = product({ name: "Palmier Kentia", category: "plante" });
  const definition = bridgeToAssetDefinition(palm);
  assert.notEqual(definition, null, "sans mapping, le palmier n'atteignait jamais le Studio");
  assert.equal(definition?.category, "Plantes");
  assert.equal(bridgeToFurnitureAssetRef(palm)?.kind, "gltf");
  // Et il part bien vers le panneau Végétation, pas vers le Mobilier.
  assert.equal(routeAssetToPanel({ name: definition!.name, category: definition!.category }).panel, "vegetation");
});

test("un tapis importé est plaçable, un produit matériau ne l'est pas", () => {
  assert.equal(bridgeToAssetDefinition(product({ name: "Tapis berbère", category: "tapis" }))?.category, "Tapis");
  assert.equal(bridgeToAssetDefinition(product({ name: "Parquet chêne", category: "sol" })), null);
  assert.equal(bridgeToFurnitureAssetRef(product({ name: "Parquet chêne", category: "sol" })), null);
});

test("un produit SANS modèle 3D réel n'est jamais proposé comme plaçable", () => {
  const photoOnly = product({ name: "Palmier photo", category: "plante", files: { gallery: [], thumbnail: "t.jpg" } });
  assert.equal(bridgeToAssetDefinition(photoOnly), null);
  assert.equal(bridgeToFurnitureAssetRef(photoOnly), null);
  // OBJ : accepté à l'import bâtiment, jamais plaçable en scène (FurnitureMesh ne charge que glTF).
  assert.equal(bridgeToFurnitureAssetRef(product({ category: "plante", files: { gallery: [], model: { file: "m.obj", format: "obj" } } })), null);
});

test("le catalogue et le rendu reçoivent les mêmes dimensions en mètres ; OBJ reste indisponible", () => {
  const table = product({ category: "table", dimensions: { width: 130, depth: 130, height: 49, unit: "cm" } });
  assert.deepEqual(bridgeToAssetDefinition(table)?.defaultDimensions, { width: 1.3, depth: 1.3, height: 0.49 });
  assert.deepEqual(bridgeToAssetDefinition(table)?.defaultDimensions, bridgeToFurnitureAssetRef(table)?.nominalDimensions);
  assert.deepEqual(bridgeToAssetDefinition({ ...table, dimensions: { width: 130, depth: 130, height: 49 } })?.defaultDimensions, { width: 1.3, depth: 1.3, height: 0.49 });
  const obj = product({ category: "table", files: { gallery: [], model: { format: "obj", file: "table.obj" } } });
  assert.equal(bridgeToAssetDefinition(obj), null);
  assert.equal(bridgeToFurnitureAssetRef(obj), null);
});
