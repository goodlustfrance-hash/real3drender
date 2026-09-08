import test from "node:test";
import assert from "node:assert/strict";
import type { Level, Opening, ProjectPlan, Wall } from "../src/types/index.ts";
import type { SceneEditContext, SceneEdits } from "../src/lib/3d/types.ts";
import { applySceneEditOperation, createSceneEdits, isSceneEdits } from "../src/lib/3d/scene-edits.ts";
import { duplicateLevelPayload, nextLevelTemplate, resolveLevels } from "../src/lib/3d/levels.ts";
import { EDITS_DOCUMENT_VERSION, createEditsDocument, loadEditsDocument, serializeEditsDocument } from "../src/lib/3d/edit-persistence.ts";
import { buildRenderSnapshot } from "../src/lib/3d/render-snapshot.ts";

const level = (id: string, index: number, elevationZ: number): Level => ({ id, name: index === 0 ? "Rez-de-chaussée" : `Étage ${index}`, index, elevationZ, height: 2.7, heightStatus: "known", unit: "m" });
const wall = (id: string, levelId: string): Wall => ({ id, levelId, start: { x: 0, y: 0 }, end: { x: 6, y: 0 }, thickness: 0.2, height: 2.6, baseElevationZ: 0, thicknessStatus: "known", heightStatus: "known" } as Wall);
const opening = (id: string, hostWallId: string, levelId: string): Opening => ({ id, type: "window", hostWallId, levelId, position: { x: 3, y: 0 }, positionOnWall: 0.5, width: 1.2, height: 1.1, elevationZ: 0.9, positionStatus: "known" } as Opening);

const LEVELS = [level("level-0", 0, 0), level("level-1", 1, 2.95)];
const WALLS = [wall("wall-0", "level-0"), wall("wall-1", "level-1")];
const OPENINGS = [opening("win-0", "wall-0", "level-0")];

function context(edits: SceneEdits): SceneEditContext {
  const levels = resolveLevels(LEVELS, edits);
  return { placements: [], levelIds: levels.map((item) => item.id), levels, catalog: [], walls: [...WALLS, ...edits.addedWalls], openings: [...OPENINGS, ...edits.addedOpenings], rooms: [], unit: "m" };
}

function apply(edits: SceneEdits, operations: Parameters<typeof applySceneEditOperation>[1][]): SceneEdits {
  let current = edits;
  for (const operation of operations) {
    const result = applySceneEditOperation(current, operation, context(current));
    assert.equal(result.ok, true, result.ok ? "" : result.reason);
    if (result.ok) current = result.edits;
  }
  return current;
}

test("ajouter un étage l'empile au-dessus du dernier niveau, sans toucher au plan", () => {
  const base = createSceneEdits();
  const template = nextLevelTemplate(resolveLevels(LEVELS, base), "floor", "level-2");
  assert.equal(template.elevationZ, 2.95 + 2.7 + 0.25);
  assert.equal(template.name, "Étage 2");
  const edits = apply(base, [{ kind: "level-add", level: template }]);
  const levels = resolveLevels(LEVELS, edits);
  assert.deepEqual(levels.map((item) => item.id), ["level-0", "level-1", "level-2"]);
  assert.equal(LEVELS.length, 2, "le ProjectPlan importé n'est jamais réécrit");
});

test("renommer, changer la hauteur et l'élévation d'un niveau existant", () => {
  const edits = apply(createSceneEdits(), [{ kind: "level-update", levelId: "level-1", patch: { name: "  Étage parents  ", height: 3.1, elevationZ: 3.4 } }]);
  const first = resolveLevels(LEVELS, edits).find((item) => item.id === "level-1");
  assert.equal(first?.name, "Étage parents");
  assert.equal(first?.height, 3.1);
  assert.equal(first?.elevationZ, 3.4);
});

test("une hauteur hors bornes est refusée, jamais corrigée en silence", () => {
  const result = applySceneEditOperation(createSceneEdits(), { kind: "level-update", levelId: "level-0", patch: { height: 0.4 } }, context(createSceneEdits()));
  assert.equal(result.ok, false);
});

test("masquer un niveau le retire du RenderSnapshot même en vue « tous niveaux »", () => {
  const edits = apply(createSceneEdits(), [{ kind: "level-update", levelId: "level-1", patch: { hidden: true } }]);
  const plan = { schemaVersion: "1.0", unit: "m", levels: LEVELS, walls: WALLS, rooms: [], doors: [], windows: [], openings: OPENINGS, stairs: [], confidence: 1 } as unknown as ProjectPlan;
  const snapshot = buildRenderSnapshot({ projectId: "p", plan, edits, furniture: [], framing: null, activeLevelId: null, defaultFov: 45 });
  assert.deepEqual(snapshot.visibleWalls, ["wall-0"]);
  assert.deepEqual(snapshot.levels.map((item) => item.id), ["level-0"]);
});

test("dupliquer un étage recopie ses murs et ses ouvertures avec de nouveaux identifiants", () => {
  const base = createSceneEdits();
  const levels = resolveLevels(LEVELS, base);
  let counter = 0;
  const payload = duplicateLevelPayload(levels[0], levels, WALLS, OPENINGS, (prefix) => `${prefix}-copy-${counter++}`);
  assert.equal(payload.walls.length, 1);
  assert.equal(payload.openings.length, 1);
  assert.equal(payload.openings[0].hostWallId, payload.walls[0].id);
  assert.notEqual(payload.walls[0].id, "wall-0");
  // L'élévation d'un étage est portée par SON NIVEAU, pas répétée sur ses murs : un mur dupliqué
  // garde donc son élévation relative. La décaler la comptait deux fois et envoyait l'étage — puis
  // la toiture qui s'y appuie — au double de son altitude réelle (bug observé en navigateur).
  assert.equal(payload.walls[0].baseElevationZ, 0);
  assert.equal(payload.level.elevationZ, 2.95 + 2.7 + 0.25);
  const edits = apply(base, [{ kind: "level-duplicate", sourceLevelId: "level-0", level: payload.level, walls: payload.walls, openings: payload.openings }]);
  assert.equal(edits.addedWalls.length, 1);
  assert.equal(edits.addedOpenings.length, 1);
  assert.equal(resolveLevels(LEVELS, edits).length, 3);
});

test("supprimer un niveau retire ses murs ajoutés et son toit, mais jamais le dernier niveau", () => {
  const withRoof = apply(createSceneEdits(), [
    { kind: "level-add", level: nextLevelTemplate(resolveLevels(LEVELS, createSceneEdits()), "floor", "level-2") },
    { kind: "wall-add", wall: { ...wall("wall-2", "level-2"), start: { x: 0, y: 2 }, end: { x: 6, y: 2 } } },
    { kind: "roof-set", roof: { kind: "flat", levelId: "level-2", footprint: { minX: 0, minY: 0, maxX: 6, maxY: 4 }, baseElevationZ: 8.5, ridgeHeight: 0, ridgeAxis: "x", overhang: 0.4, thickness: 0.2, materialId: null } },
  ]);
  assert.equal(withRoof.addedWalls.length, 1);
  const after = apply(withRoof, [{ kind: "level-delete", levelId: "level-2" }]);
  assert.equal(after.addedWalls.length, 0);
  assert.equal(after.roof, null);
  assert.deepEqual(resolveLevels(LEVELS, after).map((item) => item.id), ["level-0", "level-1"]);

  const single = applySceneEditOperation(after, { kind: "level-delete", levelId: "level-0" }, context(after));
  assert.equal(single.ok, true, "supprimer un niveau sur deux reste possible");
  const emptied = single.ok ? single.edits : after;
  const last = applySceneEditOperation(emptied, { kind: "level-delete", levelId: "level-1" }, context(emptied));
  assert.equal(last.ok, false, "le dernier niveau ne peut pas être supprimé");
});

test("surélever un niveau surélève d'autant la toiture qui s'y appuie", () => {
  const withRoof = apply(createSceneEdits(), [{ kind: "roof-set", roof: { kind: "gable", levelId: "level-1", footprint: { minX: 0, minY: 0, maxX: 6, maxY: 4 }, baseElevationZ: 5.55, ridgeHeight: 1.6, ridgeAxis: "x", overhang: 0.4, thickness: 0.2, materialId: null } }]);
  const raised = apply(withRoof, [{ kind: "level-update", levelId: "level-1", patch: { elevationZ: 3.45 } }]);
  assert.equal(raised.roof?.baseElevationZ, 6.05);
});

test("« Terrasse sur toit » pose la toiture plate ET le niveau en une seule opération annulable", () => {
  const edits = apply(createSceneEdits(), [{
    kind: "roof-terrace-create",
    roof: { kind: "flat", levelId: "level-1", footprint: { minX: 0, minY: 0, maxX: 6, maxY: 4 }, baseElevationZ: 5.55, ridgeHeight: 0, ridgeAxis: "x", overhang: 0.4, thickness: 0.2, materialId: null },
    level: { id: "level-roof", name: "Terrasse toiture", index: 2, elevationZ: 5.75, height: 1.1, heightStatus: "known", unit: "m" },
  }]);
  assert.equal(edits.roof?.kind, "flat");
  const terrace = resolveLevels(LEVELS, edits).find((item) => item.id === "level-roof");
  assert.equal(terrace?.kind, "roof-terrace");
  assert.equal(terrace?.elevationZ, 5.75);
});

test("une terrasse de toit exige une toiture PLATE, jamais deux pans", () => {
  const result = applySceneEditOperation(createSceneEdits(), {
    kind: "roof-terrace-create",
    roof: { kind: "gable", levelId: "level-1", footprint: { minX: 0, minY: 0, maxX: 6, maxY: 4 }, baseElevationZ: 5.55, ridgeHeight: 1.6, ridgeAxis: "x", overhang: 0.4, thickness: 0.2, materialId: null },
    level: { id: "level-roof", name: "Terrasse toiture", index: 2, elevationZ: 5.75, height: 1.1, heightStatus: "known", unit: "m" },
  }, context(createSceneEdits()));
  assert.equal(result.ok, false);
});

test("les niveaux survivent à l'enregistrement/rechargement, et un document v7 se migre sans niveaux", () => {
  const edits = apply(createSceneEdits(), [
    { kind: "level-add", level: nextLevelTemplate(resolveLevels(LEVELS, createSceneEdits()), "roof-terrace", "level-roof") },
    { kind: "level-update", levelId: "level-0", patch: { name: "RDC", hidden: true } },
  ]);
  const reloaded = loadEditsDocument(serializeEditsDocument(createEditsDocument(edits)));
  assert.equal(reloaded.ok, true);
  if (!reloaded.ok) return;
  assert.equal(reloaded.document.edits.addedLevels.length, 1);
  assert.equal(reloaded.document.edits.levels["level-0"].name, "RDC");
  assert.equal(reloaded.document.edits.levels["level-0"].hidden, true);
  assert.equal(isSceneEdits(reloaded.document.edits), true);

  const legacy = JSON.stringify({ format: "real3drender.scene-edits", version: 7, planSchemaVersion: "1.0", edits: { ...createSceneEdits(), version: "7", levels: undefined, addedLevels: undefined, deletedLevels: undefined } });
  const migrated = loadEditsDocument(legacy);
  assert.equal(migrated.ok, true, migrated.ok ? "" : migrated.reason);
  if (!migrated.ok) return;
  assert.equal(migrated.migratedFrom, 7);
  assert.equal(EDITS_DOCUMENT_VERSION, 9);
  assert.deepEqual(migrated.document.edits.addedLevels, []);
});
