// MATÉRIAUX SUR TOUTE SURFACE DE LA SCÈNE (ticket « DERET COMPLET + MATÉRIAUX + TACTILE »).
//
// 1. Une surface de la scène — terrain, jardin, terrasse, dalle, toit — est une ENTITÉ : elle se
//    sélectionne, dit ce qu'elle est, et reçoit un matériau par la MÊME commande à la souris et au
//    doigt (`surface-material`), enregistrée avec le projet. Avant, ces maillages n'avaient pas de
//    gestionnaire de clic : le pointeur les traversait et sélectionnait ce qu'il y avait derrière.
// Le sens du glisser, lui, est testé dans tests/pointer-drag.test.ts.
import assert from "node:assert/strict";
import test from "node:test";
import { commitSceneEdit, createEditHistory, undo } from "../src/lib/3d/edit-history.ts";
import { hasSceneEdits, editedEntityIds } from "../src/lib/3d/scene-edits.ts";
import { resolveSelection, isSelectableEntityType } from "../src/lib/3d/selection.ts";
import { preferredMaterialCategory, sceneSurfaces } from "../src/lib/3d/scene-surfaces.ts";
import { materialsByCategory, findMaterialDefinition } from "../src/lib/3d/material-catalog.ts";
import { demoFurnitureCatalog } from "../src/lib/3d/furniture-catalog.ts";
import { createEditsDocument, loadEditsDocument, serializeEditsDocument } from "../src/lib/3d/edit-persistence.ts";
import type { SceneEditContext } from "../src/lib/3d/types.ts";
import type { ProjectPlan } from "../src/types/index.ts";

const square = (x: number, y: number, size: number) => [{ x, y }, { x: x + size, y }, { x: x + size, y: y + size }, { x, y: y + size }];
const PLAN = {
  schemaVersion: "1.0", unit: "m", coordinateSystem: { unit: "m", origin: { x: 0, y: 0 }, axisX: { x: 1, y: 0 }, axisY: { x: 0, y: 1 }, positiveX: "right", positiveY: "up", documentOrientation: "landscape" },
  levels: [{ id: "level-0", name: "RDC", index: 0, elevationZ: 0, height: 2.5, unit: "m" }], rooms: [], walls: [], doors: [], windows: [], openings: [], stairs: [], detectedElements: [], confidence: 0.8,
  site: {
    documentId: "d", documentName: "villa.dwg", page: 1, metresPerPoint: 1, scaleMatches: 0, nominalMetresPerPoint: null, nominalDeviation: null, datumOffset: 0,
    registration: { offset: { x: 0, y: 0 }, matchRatio: 1, margin: 1, drawn: { width: 0, height: 0 }, built: { width: 0, height: 0 } },
    parcel: { polygon: square(-20, -20, 60), holes: [], areaM2: 3600, elevationZ: 0, platform: null, boundaryThickness: null, sourceDocument: "villa.dwg", page: 1, confidence: 0.7 },
    pools: [{ id: "site-pool-0", polygon: square(30, 0, 8), length: 8, width: 8, depth: null, depthStatus: "undocumented", depthMarks: [], waterElevationZ: 0, label: "Piscine", confidence: 0.8 }],
    surfaces: [{ id: "site-surface-0", kind: "lawn", polygon: square(0, 20, 10), elevationZ: 0, label: "Jardin", confidence: 0.8 }, { id: "site-surface-1", kind: "terrace", polygon: square(12, 20, 5), elevationZ: 0, label: "Terrasse", confidence: 0.8 }],
    landscape: [], pergolas: [], refused: [],
  },
  cadRoofs: [{ id: "level-1:cad-roof-0", kind: "pitched", levelId: "level-0", outline: square(0, 0, 8), elevationZ: 2.75, thickness: 0.25, pitchDegrees: 30, pitchStatus: "assumed", label: null, areaM2: 64, status: "kept", reason: "lu sur le plan d'étage", confidence: 0.7 }],
} as unknown as ProjectPlan;
const context = (): SceneEditContext => ({ placements: [], levelIds: ["level-0"], catalog: demoFurnitureCatalog, walls: [], openings: [], rooms: [], unit: "m" });

test("les surfaces de la scène sont des entités stables : terrain, jardin, terrasse, piscine, toit", () => {
  const surfaces = sceneSurfaces(PLAN);
  assert.deepEqual(surfaces.map((surface) => `${surface.id}:${surface.kind}`), ["site-ground-parcel:ground", "site-surface-0:lawn", "site-surface-1:terrace", "site-pool-0:pool", "level-1:cad-roof-0:roof"]);
  assert.equal(surfaces[1].areaM2, 100);
  assert.equal(surfaces[1].defaultMaterialId, "outdoor-grass-natural", "un jardin est en gazon tant que rien n'est choisi");
  assert.ok(isSelectableEntityType("surface"));
});

test("sélectionner une surface dit ce qu'elle est, et ouvre la bonne famille de matériaux (gazon pour un jardin)", () => {
  const surfaces = sceneSurfaces(PLAN);
  const lawn = resolveSelection(PLAN, { entityId: "site-surface-0", entityType: "surface", surfaceKind: "lawn" }, { surfaces, surfaceMaterials: {} });
  assert.equal(lawn?.name, "Jardin");
  assert.equal(lawn?.estimatedArea, 100);
  assert.equal(lawn?.materialId, "outdoor-grass-natural");
  assert.equal(preferredMaterialCategory("lawn"), "Extérieur");
  assert.ok(materialsByCategory("Extérieur").some((material) => /gazon/i.test(material.name)), "le gazon est dans la famille ouverte");
  const roof = resolveSelection(PLAN, { entityId: "level-1:cad-roof-0", entityType: "surface", surfaceKind: "roof" }, { surfaces });
  assert.equal(roof?.levelName, "RDC", "le toit dit quel niveau il couvre");
  // Une surface inconnue de la liste reste nommée par sa nature : jamais un clic sans réponse.
  assert.equal(resolveSelection(PLAN, { entityId: "slab-x", entityType: "surface", surfaceKind: "slab" }, { surfaces })?.name, "Dalle");
});

test("appliquer un matériau à une surface : une commande, enregistrée, annulable, relue à l'identique", () => {
  let history = createEditHistory();
  const applied = commitSceneEdit(history, { kind: "surface-material", entityId: "site-ground-parcel", materialId: "outdoor-grass-natural" }, context());
  assert.equal(applied.rejected, null);
  history = applied.history;
  history = commitSceneEdit(history, { kind: "surface-material", entityId: "site-surface-1", materialId: "outdoor-travertine" }, context()).history;
  assert.deepEqual(history.present.surfaceMaterials, { "site-ground-parcel": "outdoor-grass-natural", "site-surface-1": "outdoor-travertine" });
  assert.ok(hasSceneEdits(history.present));
  assert.ok(editedEntityIds(history.present).includes("site-ground-parcel"));
  assert.ok(findMaterialDefinition("outdoor-grass-natural"));
  // Enregistré puis rouvert : le même revêtement sur la même surface.
  const reopened = loadEditsDocument(serializeEditsDocument(createEditsDocument(history.present)));
  assert.ok(reopened.ok);
  assert.deepEqual(reopened.ok && reopened.document.edits.surfaceMaterials, history.present.surfaceMaterials);
  // Retirer le revêtement, puis annuler : l'historique est celui de toute autre édition.
  const cleared = commitSceneEdit(history, { kind: "surface-material", entityId: "site-surface-1", materialId: null }, context());
  assert.deepEqual(cleared.history.present.surfaceMaterials, { "site-ground-parcel": "outdoor-grass-natural" });
  assert.deepEqual(undo(cleared.history).present.surfaceMaterials, history.present.surfaceMaterials);
  assert.notEqual(commitSceneEdit(history, { kind: "surface-material", entityId: "", materialId: "x" }, context()).rejected, null);
});
