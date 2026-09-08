import assert from "node:assert/strict";
import test from "node:test";
import { EXTERIOR_KINDS, createExteriorObject, findExteriorKind } from "../src/lib/3d/exterior-catalog.ts";
import { applySceneEditOperation, createSceneEdits } from "../src/lib/3d/scene-edits.ts";
import { availableCameraTemplates } from "../src/lib/3d/camera-catalog.ts";
import type { SceneEditContext, SceneEdits } from "../src/lib/3d/types.ts";

// Étape "FINAL PRODUCT PASS", points 14 et 15.

const CONTEXT: SceneEditContext = { walls: [{ id: "w-1" } as never], rooms: [{ id: "r-1" } as never], openings: [], furniture: [], catalog: [], unit: "m" } as unknown as SceneEditContext;

// --- Point 15 : végétation réellement disponible --------------------------------------------------

test("les natures de végétation demandées existent toutes dans le catalogue", () => {
  const kinds = EXTERIOR_KINDS.map((definition) => definition.kind);
  for (const kind of ["tree", "palm", "shrub", "hedge", "plant", "grass-tuft", "flower-bed", "pot", "rock", "green-wall"]) {
    assert.ok(kinds.includes(kind as never), `nature manquante : ${kind}`);
  }
});

test("chaque nouvelle nature est réellement créable, avec des dimensions dans ses propres bornes", () => {
  for (const kind of ["palm", "grass-tuft", "flower-bed", "green-wall"] as const) {
    const definition = findExteriorKind(kind);
    assert.ok(definition, `${kind} absent du catalogue`);
    const object = createExteriorObject(kind, `e-${kind}`, { x: 2, y: 3 });
    assert.ok(object, `${kind} n'est pas créable`);
    assert.equal(object!.kind, kind);
    for (const axis of ["width", "depth", "height"] as const) {
      const [min, max] = definition!.limits[axis];
      const value = object!.dimensions[axis];
      assert.ok(value >= min && value <= max, `${kind}.${axis} = ${value} hors de [${min}, ${max}]`);
    }
  }
});

test("un palmier a bien la silhouette d'un palmier : nettement plus haut que large", () => {
  const palm = createExteriorObject("palm", "e-palm", { x: 0, y: 0 })!;
  assert.ok(palm.dimensions.height > palm.dimensions.width, "un palmier doit être plus haut que large");
  assert.equal(findExteriorKind("palm")?.group, "Végétation");
});

// Le point 15 insiste : « Le mur architectural reste intact. La végétation est ajoutée SUR la
// façade. » Un mur végétal est donc un objet extérieur ordinaire — il vit dans `edits.exterior`,
// et n'a AUCUN moyen de toucher aux murs.
test("ajouter un mur végétal ne modifie jamais les murs du bâtiment", () => {
  const wall = createExteriorObject("green-wall", "e-green", { x: 1, y: 1 })!;
  const before: SceneEdits = { ...createSceneEdits(), walls: { "w-1": { height: 3 } }, addedWalls: [], deletedWalls: [] };
  const result = applySceneEditOperation(before, { kind: "exterior-add", object: wall }, CONTEXT);
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.deepEqual(result.edits.walls, before.walls, "les overrides de murs doivent être intacts");
  assert.deepEqual(result.edits.addedWalls, []);
  assert.deepEqual(result.edits.deletedWalls, []);
  assert.equal(result.edits.exterior.length, 1);
  assert.equal(result.edits.exterior[0].kind, "green-wall");
});

test("un mur végétal est déplaçable, redimensionnable et supprimable comme tout objet extérieur", () => {
  const wall = createExteriorObject("green-wall", "e-green", { x: 1, y: 1 })!;
  let edits = createSceneEdits();
  const added = applySceneEditOperation(edits, { kind: "exterior-add", object: wall }, CONTEXT);
  assert.equal(added.ok, true);
  if (!added.ok) return;
  edits = added.edits;

  const moved = applySceneEditOperation(edits, { kind: "exterior-transform", entityId: "e-green", patch: { position: { x: 6, y: 2 } } }, CONTEXT);
  assert.equal(moved.ok, true);
  if (!moved.ok) return;
  assert.deepEqual(moved.edits.exterior[0].position, { x: 6, y: 2 });

  const resized = applySceneEditOperation(moved.edits, { kind: "exterior-transform", entityId: "e-green", patch: { dimensions: { width: 8, depth: 0.4, height: 3 } } }, CONTEXT);
  assert.equal(resized.ok, true);
  if (!resized.ok) return;
  assert.equal(resized.edits.exterior[0].dimensions.width, 8);

  const deleted = applySceneEditOperation(resized.edits, { kind: "exterior-delete", entityId: "e-green" }, CONTEXT);
  assert.equal(deleted.ok, true);
  if (!deleted.ok) return;
  assert.deepEqual(deleted.edits.exterior, []);
});

test("une scène plantée uniquement de palmiers propose bien la vue « jardin »", () => {
  const palm = createExteriorObject("palm", "e-palm", { x: 3, y: 3 })!;
  const ids = availableCameraTemplates([palm]).map((template) => template.id);
  assert.equal(ids.includes("garden"), true);
});

// --- Point 14 : couleur libre, finition, échelle ---------------------------------------------------

function apply(edits: SceneEdits, patch: Parameters<typeof applySceneEditOperation>[1]) {
  return applySceneEditOperation(edits, patch, CONTEXT);
}

test("une couleur libre est enregistrée pour la surface visée, et pour elle seule", () => {
  const result = apply(createSceneEdits(), { kind: "material-override", entityId: "w-1", patch: { color: "#3f5a4a" } });
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.deepEqual(result.edits.materialOverrides, { "w-1": { color: "#3f5a4a" } });
});

test("les réglages successifs se cumulent au lieu de s'écraser", () => {
  let edits = createSceneEdits();
  for (const patch of [{ color: "#c07a52" }, { roughness: 0.25 }, { scale: 2 }, { rotationDegrees: 45 }]) {
    const step = apply(edits, { kind: "material-override", entityId: "r-1", patch });
    assert.equal(step.ok, true);
    if (!step.ok) return;
    edits = step.edits;
  }
  assert.deepEqual(edits.materialOverrides?.["r-1"], { color: "#c07a52", roughness: 0.25, scale: 2, rotationDegrees: 45 });
});

test("les valeurs aberrantes sont refusées, jamais enregistrées silencieusement", () => {
  const base = createSceneEdits();
  for (const patch of [{ color: "rouge" }, { color: "#ff" }, { roughness: 2 }, { roughness: -0.1 }, { scale: 0 }, { scale: 99 }, { rotationDegrees: 400 }]) {
    const result = apply(base, { kind: "material-override", entityId: "w-1", patch });
    assert.equal(result.ok, false, `${JSON.stringify(patch)} aurait dû être refusé`);
  }
});

test("réinitialiser retire réellement l'override, il ne reste pas d'entrée vide", () => {
  const withColor = apply(createSceneEdits(), { kind: "material-override", entityId: "w-1", patch: { color: "#ffffff" } });
  assert.equal(withColor.ok, true);
  if (!withColor.ok) return;
  const cleared = apply(withColor.edits, { kind: "material-override", entityId: "w-1", patch: null });
  assert.equal(cleared.ok, true);
  if (!cleared.ok) return;
  assert.deepEqual(cleared.edits.materialOverrides, {});
});

test("un document enregistré AVANT cette étape reste valide : le champ est facultatif", () => {
  const legacy = createSceneEdits();
  delete (legacy as { materialOverrides?: unknown }).materialOverrides;
  const result = apply(legacy, { kind: "material-override", entityId: "w-1", patch: { roughness: 0.5 } });
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.deepEqual(result.edits.materialOverrides, { "w-1": { roughness: 0.5 } });
});
