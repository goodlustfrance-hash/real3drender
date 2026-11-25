import assert from "node:assert/strict";
import test from "node:test";
import { canRedo, canUndo, commitSceneEdit, createEditHistory, redo, undo } from "../src/lib/3d/edit-history.ts";
import { applyOpeningEdits, hasSceneEdits } from "../src/lib/3d/scene-edits.ts";
import { segmentWallWithOpenings } from "../src/lib/3d/geometry.ts";
import { growScale, nudgePosition, rotateBy } from "../src/lib/3d/simple-edit-actions.ts";
import { demoFurnitureCatalog } from "../src/lib/3d/furniture-catalog.ts";
import type { FurniturePlacement, SceneEditContext } from "../src/lib/3d/types.ts";
import type { Opening, Wall } from "../src/types/index.ts";

// Ces tests couvrent le moteur d'édition partagé par le Mode Simple et le Mode Pro (étape "UX
// d'édition 3D intuitive") : les boutons Déplacer/Tourner/Taille du Mode Simple ne sont qu'une
// autre façon de produire le même patch que l'édition numérique déjà fiable — ils passent par
// EXACTEMENT le même commitSceneEdit/applySceneEditOperation, jamais un chemin parallèle. Il
// n'existait aucun test direct de ce moteur avant cette étape (seule une vérification manuelle en
// navigateur avait eu lieu) : cette lacune est comblée ici.

const WALL: Wall = { id: "wall-1", start: { x: 0, y: 0 }, end: { x: 4, y: 0 }, thickness: 0.2, thicknessStatus: "known", height: 2.5, baseElevationZ: 0, confidence: 0.9 };
const DOOR: Opening = { id: "door-1", type: "door", position: { x: 2, y: 0 }, hostWallId: "wall-1", positionOnWall: 0.5, width: 0.9, height: 2.1, elevationZ: 0, confidence: 0.9 };
const PLACEMENT: FurniturePlacement = { entityId: "f1", entityType: "furniture", assetId: "asset-table-placeholder", transform: { position: { x: 1, y: 1 }, elevationZ: 0, rotationZ: 0, scale: { x: 1, y: 1, z: 1 } }, confidence: 0.8 };

function context(): SceneEditContext {
  return { placements: [PLACEMENT], levelIds: [], catalog: demoFurnitureCatalog, walls: [WALL], openings: [DOOR], rooms: [], unit: "m" };
}

test("agrandir une fenêtre jusqu'au sol valide hauteur et allège ensemble, avec un seul annuler", () => {
  const wall = { ...WALL, height: 2.73 };
  const window: Opening = { ...DOOR, id: 'window-resize', type: 'window', width: 1.55, height: 1.2, elevationZ: .9, provenance: { source: 'user' } };
  const ctx = { ...context(), walls: [wall], openings: [window] };
  const history = createEditHistory();
  const tooHigh = commitSceneEdit(history, { kind: 'opening-transform', entityId: window.id, patch: { height: 1.95 } }, ctx);
  assert.ok(tooHigh.rejected);
  assert.equal(tooHigh.history, history);
  const resized = commitSceneEdit(history, { kind: 'opening-transform', entityId: window.id, patch: { width: 1.55, height: 2.15, elevationZ: 0 } }, ctx);
  assert.equal(resized.rejected, null);
  assert.equal(resized.history.past.length, 1);
  const openings = applyOpeningEdits(ctx.openings, resized.history.present);
  const geometry = segmentWallWithOpenings(wall, openings, ctx.unit);
  assert.equal(geometry.validOpenings.length, 1);
  assert.equal(geometry.validOpenings[0].height, 2.15);
  assert.equal(geometry.validOpenings[0].elevationZ, 0);
  assert.deepEqual(applyOpeningEdits(ctx.openings, undo(resized.history).present), ctx.openings);
  assert.deepEqual(applyOpeningEdits(ctx.openings, redo(undo(resized.history)).present), openings);
  assert.equal(wall.height, 2.73);
  assert.equal(window.height, 1.2);
});

test("un déplacement (Mode Simple, nudgePosition) est accepté, apparaît dans l'historique, et peut être annulé puis rétabli", () => {
  const history = createEditHistory();
  const moved = nudgePosition(PLACEMENT.transform.position, "right");
  const commit = commitSceneEdit(history, { kind: "furniture-transform", entityId: "f1", patch: { position: moved } }, context());
  assert.equal(commit.rejected, null);
  assert.equal(hasSceneEdits(commit.history.present), true);
  assert.deepEqual(commit.history.present.furniture.f1.position, moved);

  assert.equal(canUndo(commit.history), true);
  const undone = undo(commit.history);
  assert.equal(hasSceneEdits(undone.present), false);
  assert.equal(canRedo(undone), true);

  const redone = redo(undone);
  assert.deepEqual(redone.present.furniture.f1.position, moved);
});

test("une rotation (Mode Simple, rotateBy) est accumulable sur plusieurs commits successifs", () => {
  const history = createEditHistory();
  const first = commitSceneEdit(history, { kind: "furniture-transform", entityId: "f1", patch: { rotationZ: rotateBy(0, 15) } }, context());
  assert.equal(first.rejected, null);
  const currentRotation = first.history.present.furniture.f1.rotationZ!;
  const second = commitSceneEdit(first.history, { kind: "furniture-transform", entityId: "f1", patch: { rotationZ: rotateBy(currentRotation, 15) } }, context());
  assert.equal(second.rejected, null);
  assert.ok(Math.abs(second.history.present.furniture.f1.rotationZ! - (Math.PI / 6)) < 1e-9);
});

test("un agrandissement uniforme (Mode Simple, growScale) produit une transformation acceptée", () => {
  const history = createEditHistory();
  const commit = commitSceneEdit(history, { kind: "furniture-transform", entityId: "f1", patch: { scale: growScale(PLACEMENT.transform.scale) } }, context());
  assert.equal(commit.rejected, null);
  assert.ok(commit.history.present.furniture.f1.scale!.x > 1);
});

test("le mur et le meuble d'origine (équivalents du ProjectPlan) ne sont jamais modifiés par une série d'éditions", () => {
  const originalWall = structuredClone(WALL);
  const originalPlacement = structuredClone(PLACEMENT);
  let history = createEditHistory();
  const ctx = context();
  history = commitSceneEdit(history, { kind: "furniture-transform", entityId: "f1", patch: { position: nudgePosition(PLACEMENT.transform.position, "up") } }, ctx).history;
  history = commitSceneEdit(history, { kind: "wall-transform", entityId: "wall-1", patch: { height: 2.7 } }, ctx).history;
  history = commitSceneEdit(history, { kind: "opening-transform", entityId: "door-1", patch: { positionOnWall: 0.3 } }, ctx).history;
  assert.equal(hasSceneEdits(history.present), true);
  assert.deepEqual(WALL, originalWall);
  assert.deepEqual(PLACEMENT, originalPlacement);
});

test("une position sur le mur hors bornes (0..1) est refusée quelle que soit l'interface qui l'a produite, sans modifier l'historique", () => {
  const history = createEditHistory();
  const commit = commitSceneEdit(history, { kind: "opening-transform", entityId: "door-1", patch: { positionOnWall: 5 } }, context());
  assert.notEqual(commit.rejected, null);
  assert.equal(hasSceneEdits(commit.history.present), false);
  assert.equal(commit.history, history);
});

test("undo puis redo restituent exactement le même état après plusieurs éditions différentes (mobilier, mur, ouverture)", () => {
  let history = createEditHistory();
  const ctx = context();
  history = commitSceneEdit(history, { kind: "furniture-transform", entityId: "f1", patch: { position: nudgePosition(PLACEMENT.transform.position, "left") } }, ctx).history;
  history = commitSceneEdit(history, { kind: "wall-transform", entityId: "wall-1", patch: { height: 2.6 } }, ctx).history;
  const beforeUndo = history.present;
  history = undo(history);
  history = undo(history);
  assert.equal(hasSceneEdits(history.present), false);
  history = redo(history);
  history = redo(history);
  assert.deepEqual(history.present, beforeUndo);
});
