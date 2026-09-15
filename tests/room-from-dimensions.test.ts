import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { roomFromDimensions } from "../src/lib/projects/room-from-dimensions.ts";
import { createCreateProjectHandler } from "../src/lib/projects/create-project-handler.ts";
import { createFileProjectStore } from "../src/lib/projects/project-store.ts";
import { createSceneEdits } from "../src/lib/3d/scene-edits.ts";

const dimensions = { width: 4, length: 5, height: 2.7, thickness: 0.2 };
test("les cotes sont intérieures, les murs les entourent sans ajouter d'ouverture", () => {
  const p = roomFromDimensions(dimensions);
  assert.equal(p.rooms[0].estimatedArea, 20);
  assert.ok(Math.abs(p.walls[1].start.x - p.walls[3].start.x - dimensions.thickness - 4) < 1e-10);
  assert.ok(Math.abs(p.walls[2].start.y - p.walls[0].start.y - dimensions.thickness - 5) < 1e-10);
  assert.ok(p.walls.every(w => w.height === 2.7 && w.provenance?.source === "user"));
  assert.deepEqual([p.doors.length, p.windows.length, p.openings.length], [0, 0, 0]);
});
test("dimensions invalides refusées avant toute création", async () => {
  let writes = 0;
  const handler = createCreateProjectHandler({ requireUser: async () => ({ userId: "room-test", email: "test@example.invalid" }), store: { create: async () => { writes++; throw Error(); } } });
  for (const roomDimensions of [null, {}, { ...dimensions, width: 0 }, { ...dimensions, length: "5" }, { ...dimensions, thickness: 2 }, { ...dimensions, height: 99 }]) {
    const response = await handler(new Request("http://localhost/api/projects", { method: "POST", body: JSON.stringify({ name: "Pièce", sourceType: "room", roomDimensions }) }));
    assert.equal(response.status, 400);
  }
  assert.equal(writes, 0);
});
test("création atomique puis réouverture et sauvegarde des éditions, appartenance préservée", async () => {
  const dir = await mkdtemp(join(tmpdir(), "r3d-room-test-"));
  try {
    const store = createFileProjectStore(dir);
    const handler = createCreateProjectHandler({ requireUser: async () => ({ userId: "room-test", email: "test@example.invalid" }), store });
    const response = await handler(new Request("http://localhost/api/projects", { method: "POST", body: JSON.stringify({ name: "Pièce 4 × 5", sourceType: "room", roomDimensions: dimensions, userId: "forged" }) }));
    assert.equal(response.status, 201);
    const { project } = await response.json();
    assert.equal("userId" in project, false);
    assert.equal(project.plan.walls.length, 4);
    assert.equal(project.plan.rooms.length, 1);
    const reopenedStore = createFileProjectStore(dir);
    assert.equal(await reopenedStore.getForUser(project.id, "forged"), null);
    assert.deepEqual((await reopenedStore.getForUser(project.id, "room-test"))?.plan, project.plan);
    const edits = createSceneEdits();
    edits.walls["room-wall-1"] = { height: 2.8 };
    await reopenedStore.saveEditsIfOwned(project.id, "room-test", edits);
    const reopened = await createFileProjectStore(dir).getForUser(project.id, "room-test");
    assert.equal(reopened?.edits?.edits.walls["room-wall-1"].height, 2.8);
    assert.deepEqual(reopened?.plan, project.plan);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test("pièce en L : surface nette, contour concave fermé et axes respectant les six cotes intérieures", () => {
  const p = roomFromDimensions({ ...dimensions, shape: "l", notchWidth: 2, notchDepth: 2 });
  assert.equal(p.rooms[0].estimatedArea, 16);
  assert.equal(p.walls.length, 6);
  assert.deepEqual(p.rooms[0].polygon, [{x:0,y:0},{x:4,y:0},{x:4,y:3},{x:2,y:3},{x:2,y:5},{x:0,y:5}]);
  assert.deepEqual(p.walls.map(w => w.start), [{x:-.1,y:-.1},{x:4.1,y:-.1},{x:4.1,y:3.1},{x:2.1,y:3.1},{x:2.1,y:5.1},{x:-.1,y:5.1}]);
  p.walls.forEach((wall, i) => assert.deepEqual(wall.end, p.walls[(i+1)%6].start));
  assert.equal(p.rooms[0].position.x, 1);
});
test("unités cohérentes et retraits invalides refusés", () => {
  assert.deepEqual(roomFromDimensions({width:400,length:500,height:270,thickness:20,unit:"cm"}), roomFromDimensions(dimensions));
  assert.deepEqual(roomFromDimensions({width:4000,length:5000,height:2700,thickness:200,unit:"mm"}), roomFromDimensions(dimensions));
  for (const patch of [{unit:"ft"}, {shape:"triangle"}, {shape:"l"}, {shape:"l",notchWidth:4,notchDepth:2}, {shape:"l",notchWidth:-1,notchDepth:2}]) assert.throws(() => roomFromDimensions({...dimensions,...patch}), /INVALID_ROOM_DIMENSIONS/);
});
