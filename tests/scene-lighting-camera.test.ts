import assert from "node:assert/strict";
import test from "node:test";
import { canRedo, commitSceneEdit, createEditHistory, redo, undo } from "../src/lib/3d/edit-history.ts";
import { createSceneEdits, hasSceneEdits, isSceneEdits } from "../src/lib/3d/scene-edits.ts";
import { AMBIANCE_PRESETS } from "../src/lib/3d/ambiance-presets.ts";
import { environmentCatalog, findEnvironmentPreset } from "../src/lib/3d/environment-catalog.ts";
import { findLightingPreset, lightingCatalog, temperatureToLightColor } from "../src/lib/3d/lighting-catalog.ts";
import { CAMERA_PRESET_TEMPLATES, resolveActiveCameraPreset, resolveCameraPreset } from "../src/lib/3d/camera-catalog.ts";
import { buildRenderSnapshot } from "../src/lib/3d/render-snapshot.ts";
import type { CameraPreset, FurniturePlacement, SceneEditContext, SceneFraming } from "../src/lib/3d/types.ts";
import type { ProjectPlan, Wall } from "../src/types/index.ts";

// Couvre l'étape "Lighting / Environment / Camera" : ambiance (environnement + lumière), vues de
// caméra (presets prédéfinis + vues enregistrées) et l'objet RenderSnapshot préparant un futur
// ImageRenderProvider. Tous les commits passent par le moteur d'édition réel
// (commitSceneEdit/applySceneEditOperation), jamais un chemin parallèle.

const WALL: Wall = { id: "wall-1", start: { x: 0, y: 0 }, end: { x: 4, y: 0 }, thickness: 0.2, thicknessStatus: "known", height: 2.5, baseElevationZ: 0, confidence: 0.9 };

function context(): SceneEditContext {
  return { placements: [], levelIds: [], catalog: [], walls: [WALL], openings: [], rooms: [], unit: "m" };
}

const FRAMING: SceneFraming = { target: { x: 2, y: 1.25, z: 1.5 }, position: { x: 10, y: 8.75, z: 11.5 }, radius: 5 };

function samplePreset(id = "camera-view-1"): CameraPreset {
  return { id, name: "Vue personnalisée 1", position: { x: 3, y: 2, z: 4 }, target: { x: 0, y: 1, z: 0 }, fov: 42 };
}

// --- Catalogues ---

test("le catalogue d'environnements couvre les ambiances intérieures ET extérieures, sans HDRI (couleur unie)", () => {
  assert.deepEqual(environmentCatalog.map((preset) => preset.id).sort(), ["env-clear-day", "env-day-natural", "env-evening-interior", "env-golden-hour", "env-night-soft", "env-overcast", "env-studio-neutral", "env-sunset"]);
  assert.ok(environmentCatalog.every((preset) => typeof preset.background === "string" && preset.background.startsWith("#")));
});

test("findEnvironmentPreset renvoie undefined pour un identifiant inconnu, jamais une exception", () => {
  assert.equal(findEnvironmentPreset("environnement-inconnu"), undefined);
});

test("le catalogue de lumières couvre les ambiances intérieures et extérieures ; « Jour » reproduit exactement les intensités par défaut d'avant cette étape", () => {
  assert.deepEqual(lightingCatalog.map((preset) => preset.id).sort(), ["light-clear-day", "light-day", "light-evening", "light-golden-hour", "light-night-soft", "light-overcast", "light-studio", "light-summer", "light-warm-sunset"]);
  const day = findLightingPreset("light-day");
  assert.equal(day?.ambientIntensity, 1.1);
  assert.equal(day?.sunIntensity, 1.5);
});

test("findLightingPreset renvoie undefined pour un identifiant inconnu, jamais une exception", () => {
  assert.equal(findLightingPreset("lumiere-inconnue"), undefined);
});

test("chaque bouton d'ambiance (intérieure comme extérieure) référence un environnement et une lumière réellement présents dans les catalogues", () => {
  assert.equal(AMBIANCE_PRESETS.length, 8);
  assert.equal(AMBIANCE_PRESETS.filter((choice) => choice.group === "Intérieur").length, 4);
  assert.equal(AMBIANCE_PRESETS.filter((choice) => choice.group === "Extérieur").length, 4);
  for (const choice of AMBIANCE_PRESETS) {
    assert.ok(findEnvironmentPreset(choice.environmentId), `environnement manquant pour ${choice.id}`);
    assert.ok(findLightingPreset(choice.lightingId), `lumière manquante pour ${choice.id}`);
  }
});

test("temperatureToLightColor : blanc pur sans preset, teinte chaude/froide cohérente aux extrêmes", () => {
  assert.equal(temperatureToLightColor(undefined), "#ffffff");
  assert.equal(temperatureToLightColor(2700), "#ffb066");
  assert.equal(temperatureToLightColor(6500), "#dce8ff");
  // Une température hors bornes est simplement bornée (clampée), jamais une exception.
  assert.equal(temperatureToLightColor(1000), temperatureToLightColor(2700));
  assert.equal(temperatureToLightColor(9000), temperatureToLightColor(6500));
});

// --- Ambiance (ambiance-set) ---

test("ambiance-set : choisir une ambiance règle environnement et lumière ensemble, undoable/redoable", () => {
  const history = createEditHistory();
  const commit = commitSceneEdit(history, { kind: "ambiance-set", environmentId: "env-evening-interior", lightingId: "light-evening" }, context());
  assert.equal(commit.rejected, null);
  assert.equal(commit.history.present.environmentId, "env-evening-interior");
  assert.equal(commit.history.present.lightingId, "light-evening");
  assert.equal(hasSceneEdits(commit.history.present), true);

  const undone = undo(commit.history);
  assert.equal(undone.present.environmentId, null);
  assert.equal(undone.present.lightingId, null);
  assert.equal(canRedo(undone), true);

  const redone = redo(undone);
  assert.equal(redone.present.environmentId, "env-evening-interior");
  assert.equal(redone.present.lightingId, "light-evening");
});

test("ambiance-set : un identifiant vide est refusé, la valeur `null` (aucune ambiance) est toujours acceptée", () => {
  const history = createEditHistory();
  const invalid = commitSceneEdit(history, { kind: "ambiance-set", environmentId: "", lightingId: "light-day" }, context());
  assert.notEqual(invalid.rejected, null);
  const cleared = commitSceneEdit(history, { kind: "ambiance-set", environmentId: null, lightingId: null }, context());
  assert.equal(cleared.rejected, null);
  assert.equal(cleared.history.present.environmentId, null);
});

test("ambiance-set : un identifiant inconnu du catalogue est accepté au commit (forme valide) — le repli sûr a lieu au rendu, pas ici", () => {
  const history = createEditHistory();
  const commit = commitSceneEdit(history, { kind: "ambiance-set", environmentId: "environnement-jamais-catalogue", lightingId: "light-day" }, context());
  assert.equal(commit.rejected, null);
  assert.equal(findEnvironmentPreset("environnement-jamais-catalogue"), undefined);
});

// --- Vues de caméra (camera-select / camera-save) ---

test("camera-select : sélectionner un preset prédéfini, undoable/redoable", () => {
  const history = createEditHistory();
  const commit = commitSceneEdit(history, { kind: "camera-select", presetId: "wide" }, context());
  assert.equal(commit.rejected, null);
  assert.equal(commit.history.present.activeCameraViewId, "wide");
  const undone = undo(commit.history);
  assert.equal(undone.present.activeCameraViewId, null);
  assert.equal(redo(undone).present.activeCameraViewId, "wide");
});

test("camera-select : `null` revient à la vue par défaut", () => {
  const history = createEditHistory();
  const selected = commitSceneEdit(history, { kind: "camera-select", presetId: "close" }, context()).history;
  const cleared = commitSceneEdit(selected, { kind: "camera-select", presetId: null }, context());
  assert.equal(cleared.rejected, null);
  assert.equal(cleared.history.present.activeCameraViewId, null);
});

test("camera-select : un identifiant vide est refusé", () => {
  const history = createEditHistory();
  const commit = commitSceneEdit(history, { kind: "camera-select", presetId: "" }, context());
  assert.notEqual(commit.rejected, null);
});

test("camera-save : une vue valide est ajoutée à cameraViews et sélectionnée aussitôt, undoable/redoable", () => {
  const history = createEditHistory();
  const preset = samplePreset();
  const commit = commitSceneEdit(history, { kind: "camera-save", preset }, context());
  assert.equal(commit.rejected, null);
  assert.deepEqual(commit.history.present.cameraViews, [preset]);
  assert.equal(commit.history.present.activeCameraViewId, preset.id);

  const undone = undo(commit.history);
  assert.deepEqual(undone.present.cameraViews, []);
  assert.equal(undone.present.activeCameraViewId, null);
  const redone = redo(undone);
  assert.deepEqual(redone.present.cameraViews, [preset]);
});

test("camera-save : un identifiant déjà utilisé (collision) est refusé", () => {
  const history = createEditHistory();
  const saved = commitSceneEdit(history, { kind: "camera-save", preset: samplePreset("camera-view-dup") }, context()).history;
  const collided = commitSceneEdit(saved, { kind: "camera-save", preset: samplePreset("camera-view-dup") }, context());
  assert.notEqual(collided.rejected, null);
});

test("camera-save : une vue avec des coordonnées non finies est refusée", () => {
  const history = createEditHistory();
  const preset = { ...samplePreset(), position: { x: Number.NaN, y: 0, z: 0 } };
  const commit = commitSceneEdit(history, { kind: "camera-save", preset }, context());
  assert.notEqual(commit.rejected, null);
});

test("camera-save : un fov négatif ou nul est refusé", () => {
  const history = createEditHistory();
  const commit = commitSceneEdit(history, { kind: "camera-save", preset: { ...samplePreset(), fov: 0 } }, context());
  assert.notEqual(commit.rejected, null);
});

// --- Résolution pure des presets (camera-catalog.ts) ---

test("resolveCameraPreset conserve l'azimut du cadrage automatique, seules distance/hauteur varient selon le gabarit", () => {
  const template = CAMERA_PRESET_TEMPLATES.find((item) => item.id === "close")!;
  const resolved = resolveCameraPreset(template, FRAMING, 45);
  assert.deepEqual(resolved.target, FRAMING.target);
  const dxBefore = FRAMING.position.x - FRAMING.target.x;
  const dzBefore = FRAMING.position.z - FRAMING.target.z;
  const dxAfter = resolved.position.x - resolved.target.x;
  const dzAfter = resolved.position.z - resolved.target.z;
  // Même direction horizontale (rapport x/z conservé), distance réduite (facteur < 1 pour "close").
  assert.ok(Math.abs(dxAfter / dzAfter - dxBefore / dzBefore) < 1e-9);
  assert.ok(Math.hypot(dxAfter, dzAfter) < Math.hypot(dxBefore, dzBefore));
});

// --- "Dessus"/"Axonométrique" (étape "FINITION DU WORKFLOW CORE", point 3) ------------------------

test("CAMERA_PRESET_TEMPLATES inclut 'top' et 'axonometric', résolubles comme n'importe quel autre preset", () => {
  const topTemplate = CAMERA_PRESET_TEMPLATES.find((item) => item.id === "top");
  const axoTemplate = CAMERA_PRESET_TEMPLATES.find((item) => item.id === "axonometric");
  assert.ok(topTemplate);
  assert.ok(axoTemplate);
  const resolvedTop = resolveCameraPreset(topTemplate!, FRAMING, 45);
  assert.deepEqual(resolvedTop.target, FRAMING.target);
  assert.ok(resolvedTop.position.y > FRAMING.position.y, "la vue 'Dessus' doit être nettement plus haute que la vue par défaut");
});

test("resolveActiveCameraPreset('top') calcule bien une vue haute depuis le cadrage réel, jamais une coordonnée fixe", () => {
  const base = { ...createSceneEdits(), activeCameraViewId: "top" };
  const resolved = resolveActiveCameraPreset(base, FRAMING, 45);
  assert.equal(resolved?.id, "top");
  assert.ok(resolved!.position.y > FRAMING.position.y);
});

test("resolveActiveCameraPreset : aucune sélection -> null ; preset prédéfini connu -> calculé depuis le cadrage ; vue enregistrée connue -> renvoyée telle quelle ; identifiant inconnu -> null (repli sûr)", () => {
  const base = createSceneEdits();
  assert.equal(resolveActiveCameraPreset(base, FRAMING, 45), null);

  const withTemplate = { ...base, activeCameraViewId: "living-room" };
  const resolvedTemplate = resolveActiveCameraPreset(withTemplate, FRAMING, 45);
  assert.equal(resolvedTemplate?.id, "living-room");

  const saved = samplePreset("camera-view-saved");
  const withSaved = { ...base, cameraViews: [saved], activeCameraViewId: saved.id };
  assert.deepEqual(resolveActiveCameraPreset(withSaved, FRAMING, 45), saved);

  const withUnknown = { ...base, activeCameraViewId: "vue-jamais-connue" };
  assert.equal(resolveActiveCameraPreset(withUnknown, FRAMING, 45), null);
  // Sans cadrage disponible (plan sans mur), un preset prédéfini ne peut pas être calculé.
  assert.equal(resolveActiveCameraPreset(withTemplate, null, 45), null);
});

// --- Validation isSceneEdits ---

test("isSceneEdits rejette un document dont une vue enregistrée est malformée, ou dont environmentId/activeCameraViewId a un type invalide", () => {
  const base = createSceneEdits();
  assert.equal(isSceneEdits({ ...base, cameraViews: [{ id: "x" }] }), false);
  assert.equal(isSceneEdits({ ...base, environmentId: 42 }), false);
  assert.equal(isSceneEdits({ ...base, activeCameraViewId: 42 }), false);
  assert.equal(isSceneEdits({ ...base, cameraViews: "pas-un-tableau" }), false);
  assert.equal(isSceneEdits(base), true);
});

// --- RenderSnapshot ---

const PLAN: ProjectPlan = {
  schemaVersion: "1.0", unit: "m",
  coordinateSystem: { unit: "m", origin: { x: 0, y: 0 }, axisX: { x: 1, y: 0 }, axisY: { x: 0, y: 1 }, positiveX: "right", positiveY: "up", documentOrientation: "landscape" },
  levels: [{ id: "level-1", name: "RDC", index: 0, elevationZ: 0, height: 2.5, unit: "m" }],
  walls: [WALL],
  rooms: [],
  doors: [], windows: [], openings: [], stairs: [], detectedElements: [],
  confidence: 0.9,
};

const PLACEMENT: FurniturePlacement = { entityId: "furniture-1", entityType: "furniture", levelId: "level-1", assetId: "asset-sofa-placeholder", transform: { position: { x: 1, y: 1 }, elevationZ: 0, rotationZ: 0, scale: { x: 1, y: 1, z: 1 } } };

test("buildRenderSnapshot : décrit la scène par des identifiants stables (wallId -> materialId, furnitureId -> assetId), jamais un objet Three.js", () => {
  let edits = createSceneEdits();
  edits = { ...edits, wallMaterials: { "wall-1": "paint-sage-green" }, environmentId: "env-day-natural", lightingId: "light-day" };
  const snapshot = buildRenderSnapshot({ projectId: "project-1", plan: PLAN, edits, furniture: [PLACEMENT], framing: FRAMING, activeLevelId: null, defaultFov: 45 });
  assert.equal(snapshot.projectId, "project-1");
  assert.deepEqual(snapshot.visibleWalls, ["wall-1"]);
  assert.deepEqual(snapshot.materials, { "wall-1": "paint-sage-green" });
  assert.deepEqual(snapshot.furnitureAssets, [{ entityId: "furniture-1", assetId: "asset-sofa-placeholder" }]);
  assert.equal(snapshot.environment?.id, "env-day-natural");
  assert.equal(snapshot.lighting?.id, "light-day");
  assert.ok(Number.isFinite(snapshot.camera.position.x));
});

test("buildRenderSnapshot : sans ambiance choisie, environment/lighting sont null (rendu par défaut) ; la caméra reste toujours renseignée", () => {
  const snapshot = buildRenderSnapshot({ projectId: "project-1", plan: PLAN, edits: createSceneEdits(), furniture: [], framing: FRAMING, activeLevelId: null, defaultFov: 45 });
  assert.equal(snapshot.environment, null);
  assert.equal(snapshot.lighting, null);
  assert.deepEqual(snapshot.camera.target, FRAMING.target);
});

test("buildRenderSnapshot : décrit aussi les matériaux de sol et la variante effective d'un meuble (Phase 4 — Asset & Material Foundation)", () => {
  let edits = createSceneEdits();
  edits = { ...edits, roomMaterials: { "room-1": "paint-warm-white" }, furnitureVariants: { "furniture-1": "velours-ocre" } };
  const snapshot = buildRenderSnapshot({ projectId: "project-1", plan: PLAN, edits, furniture: [PLACEMENT], framing: FRAMING, activeLevelId: null, defaultFov: 45 });
  assert.deepEqual(snapshot.roomMaterials, { "room-1": "paint-warm-white" });
  assert.deepEqual(snapshot.furnitureAssets, [{ entityId: "furniture-1", assetId: "asset-sofa-placeholder", variantId: "velours-ocre" }]);
});

test("buildRenderSnapshot : sans override de variante, retombe sur la variante d'origine du placement, jamais une chaîne vide", () => {
  const withVariant = { ...PLACEMENT, variant: "lin-naturel" };
  const snapshot = buildRenderSnapshot({ projectId: "project-1", plan: PLAN, edits: createSceneEdits(), furniture: [withVariant], framing: FRAMING, activeLevelId: null, defaultFov: 45 });
  assert.deepEqual(snapshot.furnitureAssets, [{ entityId: "furniture-1", assetId: "asset-sofa-placeholder", variantId: "lin-naturel" }]);
  const withoutVariant = buildRenderSnapshot({ projectId: "project-1", plan: PLAN, edits: createSceneEdits(), furniture: [PLACEMENT], framing: FRAMING, activeLevelId: null, defaultFov: 45 });
  assert.deepEqual(withoutVariant.furnitureAssets, [{ entityId: "furniture-1", assetId: "asset-sofa-placeholder" }]);
});

test("buildRenderSnapshot : les meubles supprimés n'apparaissent pas dans furnitureAssets, les meubles ajoutés si", () => {
  let edits = createSceneEdits();
  edits = { ...edits, deletedFurniture: ["furniture-1"], addedFurniture: [{ ...PLACEMENT, entityId: "furniture-2" }] };
  const snapshot = buildRenderSnapshot({ projectId: "project-1", plan: PLAN, edits, furniture: [PLACEMENT], framing: FRAMING, activeLevelId: null, defaultFov: 45 });
  assert.deepEqual(snapshot.furnitureAssets.map((item) => item.entityId), ["furniture-2"]);
});

test("buildRenderSnapshot : sans plan sans mur (framing null), la caméra retombe sur une vue nulle sûre, jamais une exception", () => {
  const emptyPlan: ProjectPlan = { ...PLAN, walls: [] };
  const snapshot = buildRenderSnapshot({ projectId: "project-1", plan: emptyPlan, edits: createSceneEdits(), furniture: [], framing: null, activeLevelId: null, defaultFov: 45 });
  assert.deepEqual(snapshot.visibleWalls, []);
  assert.ok(Number.isFinite(snapshot.camera.fov));
});

// Aucun THREE.* dans les données/logiques persistées : les nouveaux modules (camera-catalog.ts,
// environment-catalog.ts, lighting-catalog.ts, ambiance-presets.ts, render-snapshot.ts) vivent tous
// dans src/lib/3d/, déjà couvert intégralement par le test "la couche pure src/lib/3d n'importe
// jamais three" de plan-analysis.test.ts — inutile de dupliquer ce contrôle ici.

// --- ProjectPlan jamais muté ---

test("ambiance-set, camera-select et camera-save ne modifient jamais les objets source (Wall)", () => {
  const wallSnapshot = structuredClone(WALL);
  let history = createEditHistory();
  const ctx = context();
  history = commitSceneEdit(history, { kind: "ambiance-set", environmentId: "env-sunset", lightingId: "light-warm-sunset" }, ctx).history;
  history = commitSceneEdit(history, { kind: "camera-select", presetId: "wide" }, ctx).history;
  history = commitSceneEdit(history, { kind: "camera-save", preset: samplePreset() }, ctx).history;
  assert.equal(hasSceneEdits(history.present), true);
  assert.deepEqual(WALL, wallSnapshot);
});
