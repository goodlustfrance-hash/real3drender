import assert from "node:assert/strict";
import test from "node:test";
import { canUndo, commitSceneEdit, createEditHistory, redo, undo } from "../src/lib/3d/edit-history.ts";
import { applyFurnitureEdits, hasSceneEdits, editedEntityIds } from "../src/lib/3d/scene-edits.ts";
import { demoFurnitureCatalog } from "../src/lib/3d/furniture-catalog.ts";
import { snapPositionNearWalls } from "../src/lib/3d/furniture-snap.ts";
import type { FurnitureAssetRef, FurniturePlacement, SceneEditContext } from "../src/lib/3d/types.ts";
import type { Opening, Wall } from "../src/types/index.ts";

// Couvre "Smart Placement + Duplication + Replace" : Dupliquer réutilise furniture-add (aucune
// nouvelle opération d'édition) ; Remplacer est la nouvelle opération furniture-replace ; le snap
// mur est une aide de placement pure, sans WebGL, testée indépendamment de FurnitureGizmo.tsx.

const WALL: Wall = { id: "wall-1", start: { x: 0, y: 0 }, end: { x: 4, y: 0 }, thickness: 0.2, thicknessStatus: "known", height: 2.5, baseElevationZ: 0, confidence: 0.9 };
const DOOR: Opening = { id: "door-1", type: "door", position: { x: 2, y: 0 }, hostWallId: "wall-1", positionOnWall: 0.5, width: 0.9, height: 2.1, elevationZ: 0, confidence: 0.9 };
const TABLE_PLACEMENT: FurniturePlacement = { entityId: "f1", entityType: "furniture", assetId: "asset-table-placeholder", transform: { position: { x: 1, y: 2 }, elevationZ: 0, rotationZ: 0.5, scale: { x: 1.3, y: 1, z: 1 } }, confidence: 0.8 };
const SOFA_PLACEMENT: FurniturePlacement = { entityId: "f2", entityType: "furniture", assetId: "asset-sofa-placeholder", variant: "lin-naturel", transform: { position: { x: 3, y: 1 }, elevationZ: 0, rotationZ: 0, scale: { x: 1, y: 1, z: 1 } }, confidence: 0.8 };
const GLTF_ASSET: FurnitureAssetRef = { id: "asset-gltf-test", kind: "gltf", name: "Modèle test", modelRef: "models/test.glb", format: "glb" };

function context(): SceneEditContext {
  return { placements: [TABLE_PLACEMENT, SOFA_PLACEMENT], levelIds: [], catalog: [...demoFurnitureCatalog, GLTF_ASSET], walls: [WALL], openings: [DOOR], rooms: [], unit: "m" };
}

// --- Remplacer ---

test("furniture-replace conserve position et rotation, et l'échelle si les deux assets sont structurellement comparables", () => {
  const history = createEditHistory();
  const commit = commitSceneEdit(history, { kind: "furniture-replace", entityId: "f1", assetId: "asset-sofa-placeholder" }, context());
  assert.equal(commit.rejected, null);
  assert.equal(commit.history.present.furnitureAssets.f1, "asset-sofa-placeholder");
  // Aucun override de transformation n'a été introduit : position/rotation/échelle restent celles
  // du placement d'origine, ce que confirme applyFurnitureEdits (transform inchangée).
  const [merged] = applyFurnitureEdits([TABLE_PLACEMENT], commit.history.present);
  assert.deepEqual(merged.transform, TABLE_PLACEMENT.transform);
  assert.equal(merged.assetId, "asset-sofa-placeholder");
});

test("furniture-replace vers un asset structurellement différent (gltf vs placeholder) réinitialise l'échelle, jamais la position ni la rotation", () => {
  const history = createEditHistory();
  const commit = commitSceneEdit(history, { kind: "furniture-replace", entityId: "f1", assetId: "asset-gltf-test" }, context());
  assert.equal(commit.rejected, null);
  const [merged] = applyFurnitureEdits([TABLE_PLACEMENT], commit.history.present);
  assert.equal(merged.assetId, "asset-gltf-test");
  assert.deepEqual(merged.transform.scale, { x: 1, y: 1, z: 1 });
  assert.deepEqual(merged.transform.position, TABLE_PLACEMENT.transform.position);
  assert.equal(merged.transform.rotationZ, TABLE_PLACEMENT.transform.rotationZ);
});

test("furniture-replace efface une variante devenue incompatible avec le nouvel asset", () => {
  const history = createEditHistory();
  const withVariant = commitSceneEdit(history, { kind: "furniture-variant", entityId: "f2", variantId: "velours-ocre" }, context());
  assert.equal(withVariant.rejected, null);
  assert.equal(withVariant.history.present.furnitureVariants.f2, "velours-ocre");
  const replaced = commitSceneEdit(withVariant.history, { kind: "furniture-replace", entityId: "f2", assetId: "asset-table-placeholder" }, context());
  assert.equal(replaced.rejected, null);
  assert.equal("f2" in replaced.history.present.furnitureVariants, false);
});

test("furniture-replace refuse un asset inconnu (jamais inventé), sans modifier l'historique", () => {
  const history = createEditHistory();
  const commit = commitSceneEdit(history, { kind: "furniture-replace", entityId: "f1", assetId: "asset-inexistant" }, context());
  assert.notEqual(commit.rejected, null);
  assert.equal(hasSceneEdits(commit.history.present), false);
  assert.equal(commit.history, history);
});

test("furniture-replace refuse un meuble inconnu", () => {
  const history = createEditHistory();
  const commit = commitSceneEdit(history, { kind: "furniture-replace", entityId: "inconnu", assetId: "asset-table-placeholder" }, context());
  assert.deepEqual(commit, { history, rejected: "meuble inconnu" });
});

test("remplacer par l'asset déjà actif est un no-op stable (même référence d'edits)", () => {
  const history = createEditHistory();
  const first = commitSceneEdit(history, { kind: "furniture-replace", entityId: "f1", assetId: "asset-sofa-placeholder" }, context()).history;
  const second = commitSceneEdit(first, { kind: "furniture-replace", entityId: "f1", assetId: "asset-sofa-placeholder" }, context());
  assert.equal(second.rejected, null);
  assert.equal(second.history, first);
});

test("furniture-replace est undoable/redoable comme toute autre opération d'édition", () => {
  const history = createEditHistory();
  const commit = commitSceneEdit(history, { kind: "furniture-replace", entityId: "f1", assetId: "asset-sofa-placeholder" }, context());
  assert.equal(canUndo(commit.history), true);
  const undone = undo(commit.history);
  assert.equal(hasSceneEdits(undone.present), false);
  const redone = redo(undone);
  assert.equal(redone.present.furnitureAssets.f1, "asset-sofa-placeholder");
});

// --- Dupliquer (réutilise furniture-add, voir Real3DScene.tsx duplicateFurniture) ---

function duplicateOf(placement: FurniturePlacement, offset: number, newId: string): FurniturePlacement {
  return { ...placement, entityId: newId, transform: { ...placement.transform, position: { x: placement.transform.position.x + offset, y: placement.transform.position.y + offset } }, provenance: { source: "user" } };
}

test("dupliquer un meuble crée un placement avec un nouvel id, un léger décalage, et est undoable/redoable", () => {
  const history = createEditHistory();
  const duplicate = duplicateOf(TABLE_PLACEMENT, 0.3, "furniture-dup-1");
  const commit = commitSceneEdit(history, { kind: "furniture-add", placement: duplicate }, context());
  assert.equal(commit.rejected, null);
  assert.deepEqual(commit.history.present.addedFurniture, [duplicate]);
  assert.ok(Math.abs(duplicate.transform.position.x - (TABLE_PLACEMENT.transform.position.x + 0.3)) < 1e-9);
  assert.equal(canUndo(commit.history), true);
  const undone = undo(commit.history);
  assert.deepEqual(undone.present.addedFurniture, []);
  const redone = redo(undone);
  assert.deepEqual(redone.present.addedFurniture, [duplicate]);
});

test("deux duplications successives obtiennent des ids uniques et coexistent toutes les deux", () => {
  let history = createEditHistory();
  const ctx = context();
  const first = duplicateOf(TABLE_PLACEMENT, 0.3, "furniture-dup-a");
  const second = duplicateOf(TABLE_PLACEMENT, 0.3, "furniture-dup-b");
  history = commitSceneEdit(history, { kind: "furniture-add", placement: first }, ctx).history;
  history = commitSceneEdit(history, { kind: "furniture-add", placement: second }, ctx).history;
  assert.notEqual(first.entityId, second.entityId);
  assert.equal(history.present.addedFurniture.length, 2);
  assert.deepEqual(editedEntityIds(history.present).filter((id) => id.startsWith("furniture-dup-")).sort(), ["furniture-dup-a", "furniture-dup-b"]);
});

test("dupliquer avec un id déjà utilisé est refusé (unicité déjà garantie par furniture-add)", () => {
  const history = createEditHistory();
  const duplicate = duplicateOf(TABLE_PLACEMENT, 0.3, "f1"); // collision volontaire avec TABLE_PLACEMENT
  const commit = commitSceneEdit(history, { kind: "furniture-add", placement: duplicate }, context());
  assert.deepEqual(commit, { history, rejected: "identifiant déjà utilisé" });
});

test("dupliquer un meuble ne modifie jamais le placement d'origine (équivalent du ProjectPlan), et le nouvel identifiant apparaît bien parmi les entités éditées (signal utilisé par l'autosave)", () => {
  const originalPlacement = structuredClone(TABLE_PLACEMENT);
  const duplicate = duplicateOf(TABLE_PLACEMENT, 0.3, "furniture-dup-c");
  const commit = commitSceneEdit(createEditHistory(), { kind: "furniture-add", placement: duplicate }, context());
  assert.equal(commit.rejected, null);
  assert.deepEqual(TABLE_PLACEMENT, originalPlacement);
  assert.equal(hasSceneEdits(commit.history.present), true);
  assert.ok(editedEntityIds(commit.history.present).includes("furniture-dup-c"));
});

// --- Snap mur (aide de placement pure, sans WebGL) ---

test("snapPositionNearWalls ne change rien si aucun mur n'est à portée (même référence renvoyée)", () => {
  const position = { x: 10, y: 10 };
  const result = snapPositionNearWalls(position, [WALL], "m");
  assert.equal(result.position, position);
  assert.equal(result.snappedWallId, null);
});

test("snapPositionNearWalls aligne perpendiculairement au mur quand la position est déjà proche, dans la limite du dégagement", () => {
  // WALL va de (0,0) à (4,0) : une position à (2, 0.1) est à 0.1m de la ligne, avec une projection
  // bien à l'intérieur du segment (t=0.5) — un cas de snap net.
  const result = snapPositionNearWalls({ x: 2, y: 0.1 }, [WALL], "m");
  assert.equal(result.snappedWallId, "wall-1");
  assert.ok(Math.abs(result.position.x - 2) < 1e-9); // composante le long du mur inchangée
  const expectedClearance = WALL.thickness! / 2 + 0.03;
  assert.ok(Math.abs(result.position.y - expectedClearance) < 1e-9);
});

test("snapPositionNearWalls ignore un mur si la position est hors du seuil", () => {
  const position = { x: 2, y: 1 }; // 1m du mur, largement hors du seuil par défaut (0.25m)
  const result = snapPositionNearWalls(position, [WALL], "m");
  assert.equal(result.snappedWallId, null);
  assert.deepEqual(result.position, position);
});

test("snapPositionNearWalls n'aligne jamais 'au coin' : une projection hors de l'étendue réelle du mur est ignorée", () => {
  const position = { x: 4.1, y: 0.05 }; // au-delà de l'extrémité (4,0) du mur
  const result = snapPositionNearWalls(position, [WALL], "m");
  assert.equal(result.snappedWallId, null);
});

test("snapPositionNearWalls est désactivable en passant un seuil <= 0", () => {
  const position = { x: 2, y: 0.05 };
  const result = snapPositionNearWalls(position, [WALL], "m", undefined, 0);
  assert.equal(result.snappedWallId, null);
  assert.equal(result.position, position);
});

test("snapPositionNearWalls ignore un mur d'un autre niveau", () => {
  const otherLevelWall: Wall = { ...WALL, id: "wall-upper", levelId: "level-1" };
  const result = snapPositionNearWalls({ x: 2, y: 0.05 }, [otherLevelWall], "m", "level-0");
  assert.equal(result.snappedWallId, null);
});
