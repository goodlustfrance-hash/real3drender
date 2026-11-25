import assert from "node:assert/strict";
import test from "node:test";
import { sceneSurfaces, preferredMaterialCategory } from "../src/lib/3d/scene-surfaces.ts";
import { surfaceColorOperation } from "../src/lib/3d/surface-color.ts";
import { commitSceneEdit, createEditHistory, undo } from "../src/lib/3d/edit-history.ts";
import { createEditsDocument, serializeEditsDocument, loadEditsDocument } from "../src/lib/3d/edit-persistence.ts";
import type { ProjectPlan } from "../src/types/index.ts";
import type { SceneEditContext } from "../src/lib/3d/types.ts";
import type { FacadeElement } from "../src/lib/architecture/documented-presentation.ts";

const sources = [{ documentId: "facade", page: 1, sha256: "a".repeat(64), label: "Façade" }];
const element: FacadeElement = { id: "wood-screen", kind: "screen", start: { x: 0, y: 0 }, end: { x: 400, y: 0 }, bottomZ: 3, topZ: 6, thickness: .12, thicknessStatus: "presentation", sources };
const plan = { unit: "cm", levels: [], walls: [], facadeElements: [element], surfaceFinishes: [{ id: "wood", type: "wood", targetSurface: { kind: "facade-element", id: element.id }, sourceLabel: "Bois", presentationColour: "#795334", confidence: .9, sources }] } as unknown as ProjectPlan;

test("documented facade panels are named surfaces with their actual finish and metric area", () => {
  const before = structuredClone(plan);
  const surfaces = sceneSurfaces(plan);
  assert.equal(surfaces.length, 1);
  assert.equal(surfaces[0].id, element.id);
  assert.equal(surfaces[0].label, "Panneau de façade");
  assert.equal(surfaces[0].defaultColor, "#795334");
  assert.equal(surfaces[0].areaM2, 12);
  assert.equal(preferredMaterialCategory(surfaces[0].kind), "Peinture");
  assert.deepEqual(plan, before);
});

test("invalid or unattached facade evidence never creates a selectable surface", () => {
  assert.equal(sceneSurfaces({ ...plan, facadeElements: [{ ...element, sources: [] }] }).length, 0);
  assert.equal(sceneSurfaces({ ...plan, facadeElements: [{ ...element, mount: { wallId: "missing", side: "left" } }] }).length, 0);
});

test("facade colour is independent from its host wall, persisted and undoable", () => {
  const context: SceneEditContext = { walls: [], rooms: [], openings: [], placements: [], catalog: [], levelIds: [], unit: "cm" };
  const before = createEditHistory();
  const operation = surfaceColorOperation({ entityType: "surface", entityId: element.id, surfaceKind: "facade" }, "#3268a2");
  assert.ok(operation);
  const result = commitSceneEdit(before, operation, context);
  assert.equal(result.rejected, null);
  assert.equal(result.history.present.materialOverrides?.[element.id]?.color, "#3268a2");
  assert.deepEqual(result.history.present.wallMaterials, before.present.wallMaterials);
  const loaded = loadEditsDocument(serializeEditsDocument(createEditsDocument(result.history.present)));
  assert.ok(loaded.ok);
  assert.equal(loaded.document.edits.surfaceMaterials?.[element.id], "paint-warm-white");
  assert.equal(loaded.document.edits.materialOverrides?.[element.id]?.color, "#3268a2");
  assert.deepEqual(undo(result.history).present, before.present);
});
