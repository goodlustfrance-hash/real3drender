import test from "node:test";
import assert from "node:assert/strict";
import { moveWallTo, rotateWallTo, resizeWallSegment, snapWallPoint, wallCenter, wallOverlaps } from "../src/lib/3d/wall-placement.ts";
import { ScenePointerGesture } from "../src/lib/3d/pointer-gesture.ts";
import { applyWallEdits, createSceneEdits } from "../src/lib/3d/scene-edits.ts";
import { createEditHistory, commitSceneEdit, undo, redo } from "../src/lib/3d/edit-history.ts";
import { createEditsDocument, serializeEditsDocument, restoreSceneEdits } from "../src/lib/3d/edit-persistence.ts";
import { demoProjectPlan } from "../src/lib/3d/fixture.ts";
import { effectivePlan } from "../src/lib/3d/effective-plan.ts";
import { buildSceneModel } from "../src/lib/3d/scene-model.ts";
import { segmentWallWithOpenings } from "../src/lib/3d/geometry.ts";
import type { Wall, Opening } from "../src/types/index.ts";
import type { SceneEditContext } from "../src/lib/3d/types.ts";

const segment = { start: { x: 1, y: 2 }, end: { x: 5, y: 2 } };
test("wall dimensions can change from start or center without changing the axis", () => {
  const resized = resizeWallSegment(segment, 6);
  assert.deepEqual(resized, { start: { x: 1, y: 2 }, end: { x: 7, y: 2 } });
  assert.deepEqual(wallCenter(resizeWallSegment(segment, 6, true)), wallCenter(segment));
});
test("orbit, pan, pinch and canceled touches never place a wall", () => {
  const tool = new ScenePointerGesture(), p = { pointerId: 1, clientX: 10, clientY: 10, button: 0 };
  tool.down(p); tool.move({ ...p, clientX: 50 }); tool.move(p);
  assert.equal(tool.up(p), false, "a drag returning to its start is still a drag");
  tool.down(p); tool.down({ ...p, pointerId: 2 });
  assert.equal(tool.up({ ...p, pointerId: 2 }), false); assert.equal(tool.up(p), false);
  tool.down({ ...p, button: 2 }); assert.equal(tool.up(p), false);
  tool.down(p); tool.cancel(1); assert.equal(tool.up(p), false);
  tool.down(p); assert.equal(tool.up(p), true, "single tap still places");
});
test("repositioning and rotation retain length, midpoint and source geometry", () => {
  assert.deepEqual(moveWallTo(segment, { x: 10, y: -2 }), { start: { x: 8, y: -2 }, end: { x: 12, y: -2 } });
  const rotated = rotateWallTo(segment, 90);
  assert.deepEqual(wallCenter(rotated), wallCenter(segment));
  assert.equal(Math.hypot(rotated.end.x - rotated.start.x, rotated.end.y - rotated.start.y), 4);
  assert.equal(segment.end.x, 5);
});

test("joining endpoints, T junctions and 1 cm grid works in m, cm and mm", () => {
  for (const [unit, factor] of [["m", 1], ["cm", 100], ["mm", 1000]] as const) {
    const walls = [{ start: { x: 0, y: 0 }, end: { x: 4 * factor, y: 0 } }];
    assert.deepEqual(snapWallPoint({ x: 4.08 * factor, y: .02 * factor }, walls, unit), { point: { x: 4 * factor, y: 0 }, joined: true });
    assert.deepEqual(snapWallPoint({ x: 2 * factor, y: .1 * factor }, walls, unit), { point: { x: 2 * factor, y: 0 }, joined: true });
    const grid = snapWallPoint({ x: 5.123 * factor, y: 3.456 * factor }, walls, unit);
    assert.ok(Math.abs(grid.point.x - 5.12 * factor) < 1e-8);
    assert.ok(Math.abs(grid.point.y - 3.46 * factor) < 1e-8);
    assert.equal(grid.joined, false);
  }
});

test("near-orthogonal drawing aligns to start without blocking diagonal walls", () => {
  assert.equal(snapWallPoint({ x: 1.05, y: 5 }, [], "m", segment.start).point.x, 1);
  assert.deepEqual(snapWallPoint({ x: 4, y: 5 }, [], "m", segment.start).point, { x: 4, y: 5 });
});

test("duplicate/overlapping walls are rejected; perpendicular joins and extensions remain possible", () => {
  assert.equal(wallOverlaps(segment, [segment], "m"), true);
  assert.equal(wallOverlaps({ start: segment.end, end: segment.start }, [segment], "m"), true);
  assert.equal(wallOverlaps({ start: { x: 4, y: 2 }, end: { x: 8, y: 2 } }, [segment], "m"), true);
  assert.equal(wallOverlaps({ start: segment.end, end: { x: 8, y: 2 } }, [segment], "m"), false);
  assert.equal(wallOverlaps({ start: { x: 3, y: 2 }, end: { x: 3, y: 6 } }, [segment], "m"), false);
});

test("moving a wall preserves its hosted door, and an impossible shortening is refused atomically", () => {
  const wall: Wall = { id: "host", ...segment, height: 2.8, thickness: .2, thicknessStatus: "known", baseElevationZ: 0, confidence: 1, levelId: "upstairs" };
  const door: Opening = { id: "door", type: "door", hostWallId: wall.id, position: { x: 3, y: 2 }, positionOnWall: .5, width: .9, height: 2.1, elevationZ: 0, confidence: 1, levelId: "upstairs" };
  const context: SceneEditContext = { walls: [wall], openings: [door], rooms: [], unit: "m", levelIds: ["upstairs"], placements: [], catalog: [] };
  const moved = commitSceneEdit(createEditHistory(), { kind: "wall-transform", entityId: wall.id, patch: moveWallTo(wall, { x: 7, y: 6 }) }, context);
  assert.equal(moved.rejected, null);
  const changed = applyWallEdits([wall], moved.history.present)[0];
  const geometry = segmentWallWithOpenings(changed, [door], "m");
  assert.equal(changed.levelId, "upstairs");
  assert.equal(geometry.rejectedOpenings.length, 0);
  assert.equal(geometry.validOpenings[0].position.x, 7);
  assert.equal(geometry.validOpenings[0].position.y, 6);
  const refused = commitSceneEdit(moved.history, { kind: "wall-transform", entityId: wall.id, patch: { end: { x: changed.start.x + .3, y: changed.start.y } } }, { ...context, walls: [changed] });
  assert.ok(refused.rejected);
  assert.deepEqual(refused.history.present, moved.history.present);
});

test("a drawn wall joins project geometry, reconstructs rooms, survives reload and supports undo/redo", () => {
  const source = structuredClone(demoProjectPlan), before = JSON.stringify(source);
  const context: SceneEditContext = { walls: source.walls, openings: [...source.doors, ...source.windows], rooms: source.rooms, levels: source.levels, levelIds: source.levels.map(l => l.id), placements: [], catalog: [], unit: source.unit };
  const initial = createEditHistory(createSceneEdits());
  const wall = { id: "drawn-partition", start: { x: 5, y: 0 }, end: { x: 5, y: 4 }, height: 2.8, thickness: .2, thicknessStatus: "known" as const, baseElevationZ: 0, levelId: "level-0", confidence: 1, provenance: { source: "user" as const } };
  const added = commitSceneEdit(initial, { kind: "wall-add", wall }, context);
  assert.equal(added.rejected, null);
  assert.equal(undo(added.history).present.addedWalls.length, 0);
  const restored = restoreSceneEdits(serializeEditsDocument(createEditsDocument(redo(undo(added.history)).present)));
  assert.equal(restored.addedWalls.length, 1);
  const plan = effectivePlan(source, restored);
  assert.ok(plan.walls.some(w => w.id === wall.id));
  const model = buildSceneModel(plan);
  assert.ok(model.some(level => level.walls.some(w => w.wall.id === wall.id)));
  assert.ok(plan.rooms.filter(r => r.levelId === "level-0").length >= 2);
  assert.equal(JSON.stringify(source), before, "source remains immutable");
  const moved = commitSceneEdit(added.history, { kind: "wall-transform", entityId: wall.id, patch: { ...moveWallTo(wall, { x: 6, y: 2 }), height: 2.9, thickness: .15 } }, { ...context, walls: applyWallEdits(source.walls, restored) });
  assert.equal(moved.rejected, null);
  const after = applyWallEdits(source.walls, moved.history.present).find(w => w.id === wall.id)!;
  assert.equal(after.start.x, 6); assert.equal(after.height, 2.9); assert.equal(after.thickness, .15);
  assert.equal(JSON.stringify(source), before);
});
