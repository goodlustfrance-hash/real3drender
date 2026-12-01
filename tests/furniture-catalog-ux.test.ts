import assert from "node:assert/strict";
import test from "node:test";
import { canUndo, commitSceneEdit, createEditHistory, redo, undo } from "../src/lib/3d/edit-history.ts";
import { hasSceneEdits, editedEntityIds } from "../src/lib/3d/scene-edits.ts";
import { assetCatalog, assetCountByCategory, ASSET_CATEGORIES, findAssetDefinition, filterAssets } from "../src/lib/3d/asset-catalog.ts";
import { demoFurnitureCatalog } from "../src/lib/3d/furniture-catalog.ts";
import { planToWorldCoordinate, worldToPlanCoordinate } from "../src/lib/3d/coordinates.ts";
import type { FurniturePlacement, SceneEditContext } from "../src/lib/3d/types.ts";
import type { Opening, Wall } from "../src/types/index.ts";

// Couvre le catalogue visuel premium (recherche, filtre catégorie, glisser-déposer) : "Ajouter"
// et "Remplacer" réutilisent EXACTEMENT furniture-add/furniture-replace déjà validés (voir
// furniture-smart-placement.test.ts) — ces tests portent sur ce qui est NOUVEAU : filterAssets,
// assetCountByCategory, worldToPlanCoordinate (résolution du point de dépôt), et la garantie que
// le chemin catalogue -> commit reste undoable/autosaved/non destructif pour le ProjectPlan.

const WALL: Wall = { id: "wall-1", start: { x: 0, y: 0 }, end: { x: 4, y: 0 }, thickness: 0.2, thicknessStatus: "known", height: 2.5, baseElevationZ: 0, confidence: 0.9 };
const DOOR: Opening = { id: "door-1", type: "door", position: { x: 2, y: 0 }, hostWallId: "wall-1", positionOnWall: 0.5, width: 0.9, height: 2.1, elevationZ: 0, confidence: 0.9 };
const TABLE_PLACEMENT: FurniturePlacement = { entityId: "f1", entityType: "furniture", assetId: "asset-table-placeholder", transform: { position: { x: 1, y: 2 }, elevationZ: 0, rotationZ: 0, scale: { x: 1, y: 1, z: 1 } }, confidence: 0.8 };

function context(furniture: FurniturePlacement[]): SceneEditContext {
  return { placements: furniture, levelIds: [], catalog: demoFurnitureCatalog, walls: [WALL], openings: [DOOR], rooms: [], unit: "m" };
}

// --- filterAssets (recherche + filtre catégorie) ---

test("filterAssets sans critère renvoie tout le catalogue", () => {
  assert.deepEqual(filterAssets(assetCatalog, {}), assetCatalog);
});

test("filterAssets filtre par catégorie exacte", () => {
  const result = filterAssets(assetCatalog, { category: "Tables" });
  assert.ok(result.length > 0);
  assert.ok(result.every((asset) => asset.category === "Tables"));
});

test("filterAssets par catégorie renvoie exactement les assets réels de cette catégorie, jamais une entrée inventée", () => {
  const result = filterAssets(assetCatalog, { category: "Luminaires" });
  // Les luminaires historiques, plus ceux des collections ajoutées par lots (lampadaires et lampes
  // Kenney, lampe industrielle et lampadaire de rue Poly Haven… rangés par leur nom).
  for (const id of ["asset-ceiling-lamp-modern-01", "asset-chandelier-02", "asset-desk-lamp-01", "asset-floor-lamp-placeholder", "asset-pendant-lamp-modern-01", "asset-pendant-light-placeholder", "asset-kenney-lamproundfloor"]) assert.ok(result.some((asset) => asset.id === id), id);
  assert.ok(result.every((asset) => asset.category === "Luminaires" && demoFurnitureCatalog.some((source) => source.id === asset.id)));
  // La collection Premium passe devant (étape "CONSOLIDATION PRODUIT", point 19), puis la
  // collection contemporaine : premier résultat non trié = modèle Premium.
  assert.equal(filterAssets(assetCatalog, { category: "Luminaires" })[0].id, "asset-ceiling-lamp-modern-01");
});

test("filterAssets recherche insensible à la casse sur le nom", () => {
  const result = filterAssets(assetCatalog, { query: "CANAPÉ" });
  assert.ok(result.some((asset) => asset.id === "asset-sofa-placeholder"));
});

test("filterAssets recherche sur la catégorie", () => {
  const result = filterAssets(assetCatalog, { query: "lits" });
  for (const id of ["asset-bed-frame-01", "asset-bed-placeholder", "asset-nightstand-classic-01", "asset-generic-bed-160", "asset-kenney-beddouble"]) assert.ok(result.some((asset) => asset.id === id), id);
});

test("filterAssets combine recherche et catégorie (ET logique, pas OU)", () => {
  const result = filterAssets(assetCatalog, { category: "Tables", query: "canapé" });
  assert.deepEqual(result, []);
});

test("filterAssets recherche sans résultat renvoie un tableau vide, pas une erreur", () => {
  assert.deepEqual(filterAssets(assetCatalog, { query: "meuble-qui-n-existe-pas" }), []);
});

test("assetCountByCategory couvre les 15 catégories, chacune avec au moins une entrée réelle, sans jamais fabriquer d'asset", () => {
  const counts = assetCountByCategory();
  assert.deepEqual(Object.keys(counts).sort(), [...ASSET_CATEGORIES].sort());
  assert.equal(Object.values(counts).reduce((total, value) => total + value, 0), assetCatalog.length);
  assert.ok(ASSET_CATEGORIES.every((category) => counts[category] > 0));
  assert.equal(counts["Luminaires"], 11);
  assert.equal(counts["Tables"], 31);
  assert.equal(counts["Électroménager"], 18);
  assert.equal(counts["Salle de bain"], 14);
  // Végétation et paysagisme RÉELS ajoutés à l'étape "CONSOLIDATION PRODUIT" (point 20) : la
  // catégorie Plantes n'est plus une catégorie de démonstration à deux entrées.
  assert.equal(counts["Plantes"], 21);
});

// --- worldToPlanCoordinate (résolution du point de dépôt, voir SceneDropTarget.tsx) ---

test("worldToPlanCoordinate est l'inverse exacte de planToWorldCoordinate sur le plan horizontal", () => {
  const plan = { x: 2.4, y: -1.1 };
  const world = planToWorldCoordinate(plan, "m", 0);
  const back = worldToPlanCoordinate({ x: world.x, z: world.z }, "m");
  assert.ok(Math.abs(back.x - plan.x) < 1e-9);
  assert.ok(Math.abs(back.y - plan.y) < 1e-9);
});

test("worldToPlanCoordinate convertit vers une unité de plan non-mètre", () => {
  const result = worldToPlanCoordinate({ x: 1, z: 2 }, "cm");
  assert.ok(Math.abs(result.x - 100) < 1e-9);
  assert.ok(Math.abs(result.y - 200) < 1e-9);
});

// --- Ajout depuis le catalogue (réutilise furniture-add, jamais une nouvelle opération) ---

test("ajouter un objet du catalogue trouvé via filterAssets crée un placement undoable/redoable", () => {
  const [sofa] = filterAssets(assetCatalog, { category: "Canapés" });
  assert.ok(sofa);
  const history = createEditHistory();
  const placement: FurniturePlacement = { entityId: "furniture-catalog-1", entityType: "furniture", assetId: sofa.id, transform: { position: { x: 0.5, y: 0.5 }, elevationZ: 0, rotationZ: 0, scale: { x: 1, y: 1, z: 1 } }, provenance: { source: "user" } };
  const commit = commitSceneEdit(history, { kind: "furniture-add", placement }, context([]));
  assert.equal(commit.rejected, null);
  assert.deepEqual(commit.history.present.addedFurniture, [placement]);
  assert.equal(canUndo(commit.history), true);
  const undone = undo(commit.history);
  assert.deepEqual(undone.present.addedFurniture, []);
  assert.deepEqual(redo(undone).present.addedFurniture, [placement]);
});

test("ajouter un asset inconnu (introuvable dans le catalogue réel) est refusé, jamais inventé", () => {
  const history = createEditHistory();
  const placement: FurniturePlacement = { entityId: "furniture-catalog-2", entityType: "furniture", assetId: "asset-inexistant", transform: { position: { x: 0, y: 0 }, elevationZ: 0, rotationZ: 0, scale: { x: 1, y: 1, z: 1 } }, provenance: { source: "user" } };
  const commit = commitSceneEdit(history, { kind: "furniture-add", placement }, context([]));
  assert.notEqual(commit.rejected, null);
  assert.equal(commit.history, history);
});

test("le signal d'autosave (hasSceneEdits/editedEntityIds) reflète l'ajout catalogue exactement comme tout autre commit", () => {
  const history = createEditHistory();
  assert.equal(hasSceneEdits(history.present), false);
  const placement: FurniturePlacement = { entityId: "furniture-catalog-3", entityType: "furniture", assetId: "asset-table-placeholder", transform: { position: { x: 0, y: 0 }, elevationZ: 0, rotationZ: 0, scale: { x: 1, y: 1, z: 1 } }, provenance: { source: "user" } };
  const commit = commitSceneEdit(history, { kind: "furniture-add", placement }, context([]));
  assert.equal(hasSceneEdits(commit.history.present), true);
  assert.ok(editedEntityIds(commit.history.present).includes("furniture-catalog-3"));
});

test("ajouter depuis le catalogue ne mute jamais les placements existants du ProjectPlan (context.placements)", () => {
  const original = structuredClone([TABLE_PLACEMENT]);
  const placement: FurniturePlacement = { entityId: "furniture-catalog-4", entityType: "furniture", assetId: "asset-sofa-placeholder", transform: { position: { x: 3, y: 3 }, elevationZ: 0, rotationZ: 0, scale: { x: 1, y: 1, z: 1 } }, provenance: { source: "user" } };
  const commit = commitSceneEdit(createEditHistory(), { kind: "furniture-add", placement }, context([TABLE_PLACEMENT]));
  assert.equal(commit.rejected, null);
  assert.deepEqual([TABLE_PLACEMENT], original);
});

// --- Remplacement depuis le catalogue (réutilise furniture-replace, déjà validé) ---

test("remplacer par une alternative trouvée dans le catalogue réel fonctionne exactement comme furniture-replace déjà testé", () => {
  const alternative = findAssetDefinition("asset-sofa-placeholder");
  assert.ok(alternative);
  const history = createEditHistory();
  const commit = commitSceneEdit(history, { kind: "furniture-replace", entityId: "f1", assetId: alternative!.id }, context([TABLE_PLACEMENT]));
  assert.equal(commit.rejected, null);
  assert.equal(commit.history.present.furnitureAssets.f1, "asset-sofa-placeholder");
  assert.equal(canUndo(commit.history), true);
});
