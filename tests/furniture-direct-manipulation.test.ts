import assert from "node:assert/strict";
import test from "node:test";
import { canRedo, canUndo, commitSceneEdit, createEditHistory, redo, undo } from "../src/lib/3d/edit-history.ts";
import { hasSceneEdits } from "../src/lib/3d/scene-edits.ts";
import { furnitureTransformFromWorld, furnitureWorldTransform } from "../src/lib/3d/furniture.ts";
import { demoFurnitureCatalog } from "../src/lib/3d/furniture-catalog.ts";
import type { FurniturePlacement, FurnitureTransform, FurnitureTransformOverride, SceneEditContext } from "../src/lib/3d/types.ts";
import type { Opening, Wall } from "../src/types/index.ts";

// Ces tests couvrent la manipulation directe (Real3D Studio — Direct Manipulation V1) : le gizmo
// (FurnitureGizmo.tsx) ne fait rien de plus, au relâchement du geste, que convertir la transformation
// Three.js de l'objet en FurnitureTransformOverride via furnitureTransformFromWorld, puis appeler
// EXACTEMENT le même commitSceneEdit/applySceneEditOperation que le Mode Simple (nudgePosition,
// rotateBy, growScale, déjà couverts par scene-edits-engine.test.ts) ou le Mode Pro (NumberField).
// Aucun code React Three Fiber n'est instancié ici (pas de WebGL en environnement de test) : ce
// fichier vérifie la conversion de repère et le fait que son résultat traverse le moteur d'édition
// partagé sans chemin parallèle — la partie Three.js elle-même (recherche de l'objet par nom,
// attache/détache de TransformControls, désactivation d'OrbitControls) est vérifiée par lecture de
// code, comme le reste des composants 3D de ce projet, qui n'ont pas de test automatisé dédié.

const WALL: Wall = { id: "wall-1", start: { x: 0, y: 0 }, end: { x: 4, y: 0 }, thickness: 0.2, thicknessStatus: "known", height: 2.5, baseElevationZ: 0, confidence: 0.9 };
const DOOR: Opening = { id: "door-1", type: "door", position: { x: 2, y: 0 }, hostWallId: "wall-1", positionOnWall: 0.5, width: 0.9, height: 2.1, elevationZ: 0, confidence: 0.9 };
const PLACEMENT: FurniturePlacement = { entityId: "f1", entityType: "furniture", assetId: "asset-table-placeholder", transform: { position: { x: 1, y: 1 }, elevationZ: 0, rotationZ: Math.PI / 6, scale: { x: 1, y: 1.2, z: 0.9 } }, confidence: 0.8 };

function context(): SceneEditContext {
  return { placements: [PLACEMENT], levelIds: [], catalog: demoFurnitureCatalog, walls: [WALL], openings: [DOOR], rooms: [], unit: "m" };
}

/** Simule ce que fait le gizmo au relâchement du geste : lit la transformation Three.js "courante"
 *  de l'objet (ici calculée directement, sans scène réelle) et la convertit en override métier —
 *  le même calcul que FurnitureGizmo.tsx, extrait pour être testable sans WebGL. */
function worldPatchFor(transform: FurnitureTransform, mode: "translate" | "rotate" | "scale"): FurnitureTransformOverride {
  const world = furnitureWorldTransform({ ...PLACEMENT, transform }, "m");
  const back = furnitureTransformFromWorld(world, "m");
  return mode === "translate" ? { position: back.position } : mode === "rotate" ? { rotationZ: back.rotationZ } : { scale: back.scale };
}

test("furnitureTransformFromWorld est l'inverse exacte de furnitureWorldTransform (position, rotation, échelle non uniforme)", () => {
  const world = furnitureWorldTransform(PLACEMENT, "m");
  const back = furnitureTransformFromWorld(world, "m");
  assert.ok(Math.abs(back.position.x - PLACEMENT.transform.position.x) < 1e-9);
  assert.ok(Math.abs(back.position.y - PLACEMENT.transform.position.y) < 1e-9);
  assert.ok(Math.abs(back.elevationZ - PLACEMENT.transform.elevationZ) < 1e-9);
  assert.ok(Math.abs(back.rotationZ - PLACEMENT.transform.rotationZ) < 1e-9);
  assert.deepEqual(back.scale, PLACEMENT.transform.scale);
});

test("furnitureTransformFromWorld round-trip aussi pour une rotation nulle et une position négative (pas de -0 qui casserait une comparaison stricte)", () => {
  const transform: FurnitureTransform = { position: { x: -2.5, y: 3 }, elevationZ: 0, rotationZ: 0, scale: { x: 1, y: 1, z: 1 } };
  const world = furnitureWorldTransform({ ...PLACEMENT, transform }, "m");
  const back = furnitureTransformFromWorld(world, "m");
  assert.equal(Object.is(back.rotationZ, 0), true);
  assert.ok(Math.abs(back.position.x - transform.position.x) < 1e-9);
  assert.ok(Math.abs(back.position.y - transform.position.y) < 1e-9);
});

test("furnitureTransformFromWorld rejette une position monde non finie, comme furnitureWorldTransform rejette une entrée invalide", () => {
  assert.throws(() => furnitureTransformFromWorld({ position: { x: NaN, y: 0, z: 0 }, rotationY: 0, scale: { x: 1, y: 1, z: 1 } }, "m"), RangeError);
});

test("un déplacement au gizmo (Déplacer) produit un seul commit accepté, undoable et redoable", () => {
  const history = createEditHistory();
  // Cible hors du mur : à y = 0,4 la table tournée de 30° dépassait de 0,31 m la face du mur, ce que
  // le contrat de placement refuse désormais (le gizmo la ramène contre la face avant de valider).
  const dragged: FurnitureTransform = { ...PLACEMENT.transform, position: { x: 1.6, y: 1.4 } };
  const patch = worldPatchFor(dragged, "translate");
  const commit = commitSceneEdit(history, { kind: "furniture-transform", entityId: "f1", patch }, context());
  assert.equal(commit.rejected, null);
  assert.equal(hasSceneEdits(commit.history.present), true);
  assert.ok(Math.abs(commit.history.present.furniture.f1.position!.x - 1.6) < 1e-9);
  assert.ok(Math.abs(commit.history.present.furniture.f1.position!.y - 1.4) < 1e-9);
  // Un seul geste = une seule entrée d'historique : un undo suffit à tout annuler.
  assert.equal(canUndo(commit.history), true);
  const undone = undo(commit.history);
  assert.equal(hasSceneEdits(undone.present), false);
  assert.equal(canRedo(undone), true);
  const redone = redo(undone);
  assert.deepEqual(redone.present.furniture.f1.position, commit.history.present.furniture.f1.position);
});

test("une rotation au gizmo (Tourner) ne produit qu'un override rotationZ, jamais position ni échelle", () => {
  const history = createEditHistory();
  const rotated: FurnitureTransform = { ...PLACEMENT.transform, rotationZ: Math.PI / 2 };
  const patch = worldPatchFor(rotated, "rotate");
  assert.deepEqual(Object.keys(patch), ["rotationZ"]);
  const commit = commitSceneEdit(history, { kind: "furniture-transform", entityId: "f1", patch }, context());
  assert.equal(commit.rejected, null);
  assert.ok(Math.abs(commit.history.present.furniture.f1.rotationZ! - Math.PI / 2) < 1e-9);
});

test("un redimensionnement au gizmo (Taille) accepte une échelle non uniforme, comme le Mode Pro (Échelle X/Y/Z)", () => {
  const history = createEditHistory();
  const scaled: FurnitureTransform = { ...PLACEMENT.transform, scale: { x: 1.4, y: 1.2, z: 0.9 } };
  const patch = worldPatchFor(scaled, "scale");
  const commit = commitSceneEdit(history, { kind: "furniture-transform", entityId: "f1", patch }, context());
  assert.equal(commit.rejected, null);
  assert.deepEqual(commit.history.present.furniture.f1.scale, { x: 1.4, y: 1.2, z: 0.9 });
});

test("une transformation invalide (échelle nulle, ex. un geste dégénéré) est refusée sans modifier l'historique — le gizmo doit revenir à la dernière valeur valide", () => {
  // furnitureWorldTransform (utilisée par worldPatchFor pour un geste normal) exige déjà une
  // échelle strictement positive en ENTRÉE : elle ne peut donc pas servir à fabriquer ce cas — un
  // geste dégénéré au gizmo produit directement des nombres bruts côté Three.js (l'objet manipulé
  // ne valide rien lui-même), convertis tels quels par furnitureTransformFromWorld, exactement
  // comme le fait FurnitureGizmo.tsx au relâchement.
  const history = createEditHistory();
  const degenerateWorld = { position: { x: 1.5, y: 0, z: 0.4 }, rotationY: 0, scale: { x: 0, y: 1, z: 1 } };
  const patch: FurnitureTransformOverride = { scale: furnitureTransformFromWorld(degenerateWorld, "m").scale };
  const commit = commitSceneEdit(history, { kind: "furniture-transform", entityId: "f1", patch }, context());
  assert.notEqual(commit.rejected, null);
  assert.equal(hasSceneEdits(commit.history.present), false);
  assert.equal(commit.history, history);
});

test("le placement d'origine (équivalent du ProjectPlan) n'est jamais modifié par une série de gestes au gizmo", () => {
  const originalPlacement = structuredClone(PLACEMENT);
  let history = createEditHistory();
  const ctx = context();
  history = commitSceneEdit(history, { kind: "furniture-transform", entityId: "f1", patch: worldPatchFor({ ...PLACEMENT.transform, position: { x: 2, y: 2 } }, "translate") }, ctx).history;
  history = commitSceneEdit(history, { kind: "furniture-transform", entityId: "f1", patch: worldPatchFor({ ...PLACEMENT.transform, rotationZ: 1 }, "rotate") }, ctx).history;
  history = commitSceneEdit(history, { kind: "furniture-transform", entityId: "f1", patch: worldPatchFor({ ...PLACEMENT.transform, scale: { x: 2, y: 2, z: 2 } }, "scale") }, ctx).history;
  assert.equal(hasSceneEdits(history.present), true);
  assert.deepEqual(PLACEMENT, originalPlacement);
});
