import assert from "node:assert/strict";
import test from "node:test";
import { EDITS_DOCUMENT_FORMAT, EDITS_DOCUMENT_VERSION, loadEditsDocument, restoreSceneEdits } from "../src/lib/3d/edit-persistence.ts";
import { SCENE_EDITS_VERSION, isSceneEdits } from "../src/lib/3d/scene-edits.ts";

// Couvre spécifiquement la migration d'un ancien SceneEditsDocument (version 1, sans
// addedFurniture/deletedFurniture/wallMaterials) vers la version courante — le mécanisme
// EDITS_MIGRATIONS existait depuis l'étape "persistance de SceneEdits" mais n'avait jamais été
// exercé (aucune migration n'était encore nécessaire à l'époque).

function v1Document(edits: Record<string, unknown> = { version: "1", furniture: {}, walls: {}, openings: {} }): string {
  return JSON.stringify({ format: EDITS_DOCUMENT_FORMAT, version: 1, planSchemaVersion: "1.0", edits, savedAt: "2026-01-01T00:00:00.000Z" });
}

test("un document version 1 sans les nouveaux champs est migré vers la version courante, avec des valeurs vides", () => {
  const result = loadEditsDocument(v1Document());
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.document.version, EDITS_DOCUMENT_VERSION);
  assert.equal(result.migratedFrom, 1);
  assert.equal(result.document.edits.version, SCENE_EDITS_VERSION);
  assert.deepEqual(result.document.edits.addedFurniture, []);
  assert.deepEqual(result.document.edits.deletedFurniture, []);
  assert.deepEqual(result.document.edits.wallMaterials, {});
  assert.equal(isSceneEdits(result.document.edits), true);
});

test("la migration conserve les overrides déjà présents (furniture/walls/openings) d'un document version 1", () => {
  const edits = { version: "1", furniture: { "furniture-1": { rotationZ: 1 } }, walls: { "wall-1": { height: 2.6 } }, openings: {} };
  const result = loadEditsDocument(v1Document(edits));
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.deepEqual(result.document.edits.furniture, { "furniture-1": { rotationZ: 1 } });
  assert.deepEqual(result.document.edits.walls, { "wall-1": { height: 2.6 } });
});

test("la migration préserve savedAt et planSchemaVersion", () => {
  const result = loadEditsDocument(v1Document());
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.document.savedAt, "2026-01-01T00:00:00.000Z");
  assert.equal(result.document.planSchemaVersion, "1.0");
});

test("restoreSceneEdits migre elle aussi silencieusement un document version 1 (chemin utilisé au chargement d'un projet)", () => {
  const edits = restoreSceneEdits(v1Document({ version: "1", furniture: {}, walls: {}, openings: { "door-1": { width: 1.1 } } }));
  assert.equal(edits.version, SCENE_EDITS_VERSION);
  assert.deepEqual(edits.openings, { "door-1": { width: 1.1 } });
  assert.deepEqual(edits.addedFurniture, []);
});

test("un document version 1 dont `edits` est absent ou malformé migre sans exception (fallback sûr)", () => {
  const missing = loadEditsDocument(JSON.stringify({ format: EDITS_DOCUMENT_FORMAT, version: 1, planSchemaVersion: "1.0" }));
  assert.equal(missing.ok, false);
  const malformed = restoreSceneEdits(JSON.stringify({ format: EDITS_DOCUMENT_FORMAT, version: 1, planSchemaVersion: "1.0", edits: "pas-un-objet" }));
  assert.equal(malformed.version, SCENE_EDITS_VERSION);
  assert.deepEqual(malformed.addedFurniture, []);
});

test("une version de document future et inconnue (> EDITS_DOCUMENT_VERSION) reste rejetée, jamais migrée à l'envers", () => {
  const result = loadEditsDocument(JSON.stringify({ format: EDITS_DOCUMENT_FORMAT, version: EDITS_DOCUMENT_VERSION + 1, planSchemaVersion: "1.0", edits: {} }));
  assert.equal(result.ok, false);
  assert.equal(result.ok ? "" : result.reason, "version d'édition inconnue");
});

// Couvre spécifiquement la migration 2 -> 3, introduite par l'étape "Lighting / Environment /
// Camera" (environmentId/lightingId/cameraViews/activeCameraViewId) — le même mécanisme
// EDITS_MIGRATIONS que la migration 1 -> 2, jamais un chemin de migration parallèle.

function v2Document(edits: Record<string, unknown> = { version: "2", furniture: {}, walls: {}, openings: {}, addedFurniture: [], deletedFurniture: [], wallMaterials: {} }): string {
  return JSON.stringify({ format: EDITS_DOCUMENT_FORMAT, version: 2, planSchemaVersion: "1.0", edits, savedAt: "2026-02-01T00:00:00.000Z" });
}

test("un document version 2 sans les champs de caméra/ambiance est migré vers la version courante, avec des valeurs vides", () => {
  const result = loadEditsDocument(v2Document());
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.document.version, EDITS_DOCUMENT_VERSION);
  assert.equal(result.migratedFrom, 2);
  assert.equal(result.document.edits.version, SCENE_EDITS_VERSION);
  assert.equal(result.document.edits.environmentId, null);
  assert.equal(result.document.edits.lightingId, null);
  assert.deepEqual(result.document.edits.cameraViews, []);
  assert.equal(result.document.edits.activeCameraViewId, null);
  assert.equal(isSceneEdits(result.document.edits), true);
});

test("la migration 2 -> 3 conserve les overrides déjà présents (wallMaterials, addedFurniture)", () => {
  const edits = { version: "2", furniture: {}, walls: {}, openings: {}, addedFurniture: [], deletedFurniture: [], wallMaterials: { "wall-1": "paint-sage-green" } };
  const result = loadEditsDocument(v2Document(edits));
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.deepEqual(result.document.edits.wallMaterials, { "wall-1": "paint-sage-green" });
});

test("un document version 1 traverse automatiquement les deux migrations (1 -> 2 -> 3) jusqu'à la version courante", () => {
  const v1 = JSON.stringify({ format: EDITS_DOCUMENT_FORMAT, version: 1, planSchemaVersion: "1.0", edits: { version: "1", furniture: {}, walls: {}, openings: {} } });
  const result = loadEditsDocument(v1);
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.document.version, EDITS_DOCUMENT_VERSION);
  assert.equal(result.migratedFrom, 1);
  assert.equal(isSceneEdits(result.document.edits), true);
  assert.deepEqual(result.document.edits.cameraViews, []);
  assert.equal(result.document.edits.activeCameraViewId, null);
});

// Couvre spécifiquement la migration 3 -> 4, introduite par l'étape "Asset & Material Foundation"
// (Phase 4 — roomMaterials/furnitureVariants) — le même mécanisme EDITS_MIGRATIONS, jamais un
// chemin de migration parallèle.

function v3Document(edits: Record<string, unknown> = { version: "3", furniture: {}, walls: {}, openings: {}, addedFurniture: [], deletedFurniture: [], wallMaterials: {}, environmentId: null, lightingId: null, cameraViews: [], activeCameraViewId: null }): string {
  return JSON.stringify({ format: EDITS_DOCUMENT_FORMAT, version: 3, planSchemaVersion: "1.0", edits, savedAt: "2026-03-01T00:00:00.000Z" });
}

test("un document version 3 sans roomMaterials/furnitureVariants est migré vers la version courante, avec des valeurs vides", () => {
  const result = loadEditsDocument(v3Document());
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.document.version, EDITS_DOCUMENT_VERSION);
  assert.equal(result.migratedFrom, 3);
  assert.equal(result.document.edits.version, SCENE_EDITS_VERSION);
  assert.deepEqual(result.document.edits.roomMaterials, {});
  assert.deepEqual(result.document.edits.furnitureVariants, {});
  assert.equal(isSceneEdits(result.document.edits), true);
});

test("la migration 3 -> 4 conserve les overrides déjà présents (wallMaterials, cameraViews)", () => {
  const edits = { version: "3", furniture: {}, walls: {}, openings: {}, addedFurniture: [], deletedFurniture: [], wallMaterials: { "wall-1": "paint-sage-green" }, environmentId: "env-day-natural", lightingId: null, cameraViews: [], activeCameraViewId: null };
  const result = loadEditsDocument(v3Document(edits));
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.deepEqual(result.document.edits.wallMaterials, { "wall-1": "paint-sage-green" });
  assert.equal(result.document.edits.environmentId, "env-day-natural");
});

test("un document version 1 traverse automatiquement les trois migrations (1 -> 2 -> 3 -> 4) jusqu'à la version courante", () => {
  const v1 = JSON.stringify({ format: EDITS_DOCUMENT_FORMAT, version: 1, planSchemaVersion: "1.0", edits: { version: "1", furniture: {}, walls: {}, openings: {} } });
  const result = loadEditsDocument(v1);
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.document.version, EDITS_DOCUMENT_VERSION);
  assert.equal(result.migratedFrom, 1);
  assert.equal(isSceneEdits(result.document.edits), true);
  assert.deepEqual(result.document.edits.roomMaterials, {});
  assert.deepEqual(result.document.edits.furnitureVariants, {});
});

// Couvre spécifiquement la migration 4 -> 5, introduite par l'étape "Smart Placement +
// Duplication + Replace" (furnitureAssets) — le même mécanisme EDITS_MIGRATIONS, jamais un chemin
// de migration parallèle.

function v4Document(edits: Record<string, unknown> = { version: "4", furniture: {}, walls: {}, openings: {}, addedFurniture: [], deletedFurniture: [], wallMaterials: {}, roomMaterials: {}, furnitureVariants: {}, environmentId: null, lightingId: null, cameraViews: [], activeCameraViewId: null }): string {
  return JSON.stringify({ format: EDITS_DOCUMENT_FORMAT, version: 4, planSchemaVersion: "1.0", edits, savedAt: "2026-06-01T00:00:00.000Z" });
}

test("un document version 4 sans furnitureAssets est migré vers la version courante, avec une valeur vide", () => {
  const result = loadEditsDocument(v4Document());
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.document.version, EDITS_DOCUMENT_VERSION);
  assert.equal(result.migratedFrom, 4);
  assert.equal(result.document.edits.version, SCENE_EDITS_VERSION);
  assert.deepEqual(result.document.edits.furnitureAssets, {});
  assert.equal(isSceneEdits(result.document.edits), true);
});

test("la migration 4 -> 5 conserve les overrides déjà présents (furnitureVariants, roomMaterials)", () => {
  const edits = { version: "4", furniture: {}, walls: {}, openings: {}, addedFurniture: [], deletedFurniture: [], wallMaterials: {}, roomMaterials: { "room-1": "parquet-chene" }, furnitureVariants: { "furniture-1": "velours-ocre" }, environmentId: null, lightingId: null, cameraViews: [], activeCameraViewId: null };
  const result = loadEditsDocument(v4Document(edits));
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.deepEqual(result.document.edits.roomMaterials, { "room-1": "parquet-chene" });
  assert.deepEqual(result.document.edits.furnitureVariants, { "furniture-1": "velours-ocre" });
});

test("un document version 1 traverse automatiquement les quatre migrations (1 -> 2 -> 3 -> 4 -> 5) jusqu'à la version courante", () => {
  const v1 = JSON.stringify({ format: EDITS_DOCUMENT_FORMAT, version: 1, planSchemaVersion: "1.0", edits: { version: "1", furniture: {}, walls: {}, openings: {} } });
  const result = loadEditsDocument(v1);
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.document.version, EDITS_DOCUMENT_VERSION);
  assert.equal(result.migratedFrom, 1);
  assert.equal(isSceneEdits(result.document.edits), true);
  assert.deepEqual(result.document.edits.furnitureAssets, {});
});
