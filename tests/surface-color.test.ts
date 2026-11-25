import test from "node:test";
import assert from "node:assert/strict";
import { surfaceColorOperation } from "../src/lib/3d/surface-color.ts";
import { createEditHistory, commitSceneEdit, undo } from "../src/lib/3d/edit-history.ts";
import { createEditsDocument, serializeEditsDocument, loadEditsDocument } from "../src/lib/3d/edit-persistence.ts";
import type { SceneEditContext, RoofDefinition } from "../src/lib/3d/types.ts";

const context: SceneEditContext = { placements: [], catalog: [], walls: [], rooms: [], openings: [], levelIds: ["rdc"], unit: "m" };

test("a first surface colour is immediate, saved and undone in one gesture", () => {
  const before = createEditHistory();
  const op = surfaceColorOperation({ entityId: "documented-roof", entityType: "surface", surfaceKind: "roof" }, "#3268a2");
  assert.ok(op);
  const result = commitSceneEdit(before, op, context);
  assert.equal(result.rejected, null);
  assert.equal(result.history.present.surfaceMaterials?.["documented-roof"], "paint-warm-white");
  assert.deepEqual(result.history.present.materialOverrides?.["documented-roof"], { color: "#3268a2" });
  const loaded = loadEditsDocument(serializeEditsDocument(createEditsDocument(result.history.present)));
  assert.ok(loaded.ok);
  assert.deepEqual(loaded.document.edits.materialOverrides, result.history.present.materialOverrides);
  assert.deepEqual(undo(result.history).present, before.present);
});

test("only the selected wall face is painted; its opposite face is untouched", () => {
  const op = surfaceColorOperation({ entityId: "facade", entityType: "wall", wallFace: "back" }, "#c07a52");
  assert.ok(op && op.kind === "review-batch");
  assert.deepEqual(op.operations[0], { kind: "wall-material", entityId: "facade", face: "back", materialId: "paint-warm-white" });
  assert.deepEqual(op.operations[2], { kind: "material-override", entityId: "facade:face:back", patch: { color: "#c07a52" } });
});

test("tintable finishes keep their material and texture; invalid selections do nothing", () => {
  const selection = { entityId: "floor", entityType: "room" as const };
  assert.deepEqual(surfaceColorOperation(selection, "#3268a2", "paint-warm-white"), { kind: "material-override", entityId: "floor", patch: { color: "#3268a2" } });
  assert.equal(surfaceColorOperation(null, "#3268a2"), null);
  assert.equal(surfaceColorOperation(selection, "invalid"), null);
  assert.equal(surfaceColorOperation({ entityId: "window", entityType: "window" }, "#3268a2"), null);
});

test("painting a roof preserves its complete measured definition, including sections", () => {
  const roof: RoofDefinition = { kind: "flat", levelId: "rdc", footprint: { minX: 0, maxX: 8, minY: 0, maxY: 6 }, baseElevationZ: 3, ridgeHeight: 0, ridgeAxis: "x", thickness: .2, overhang: .1, materialId: null };
  const copy = structuredClone(roof);
  const op = surfaceColorOperation({ entityId: "roof", entityType: "roof" }, "#3268a2", null, roof);
  assert.ok(op?.kind === "review-batch");
  assert.deepEqual(op.operations[0], { kind: "roof-set", roof: { ...roof, materialId: "paint-warm-white" } });
  assert.deepEqual(roof, copy);
  assert.equal(surfaceColorOperation({ entityId: "roof", entityType: "roof" }, "#3268a2"), null);
});
