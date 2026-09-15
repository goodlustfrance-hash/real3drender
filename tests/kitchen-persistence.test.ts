import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { kitchenComposition, moveFurnitureGroup } from '../src/lib/3d/kitchen-composition.ts';
import { kitchenCatalog } from '../src/lib/3d/kitchen-catalog.ts';
import { applySceneEditOperation, applyFurnitureEdits, createSceneEdits } from '../src/lib/3d/scene-edits.ts';
import { createFileProjectStore } from '../src/lib/projects/project-store.ts';
import { roomFromDimensions } from '../src/lib/projects/room-from-dimensions.ts';
import { createSaveEditsHandler } from '../src/lib/projects/save-edits-handler.ts';

for (const shape of ['straight', 'l'] as const) {
  test(`cuisine ${shape} : sauvegarde HTTP et réouverture disque après déplacement groupé`, async () => {
    const dir = await mkdtemp(join(tmpdir(), 'r3d-kitchen-persistence-'));
    try {
      const store = createFileProjectStore(dir);
      const user = { userId: 'kitchen-test', email: 'kitchen@example.com' };
      const project = await store.create({ userId: user.userId, name: 'Cuisine', sourceType: 'room', plan: roomFromDimensions({ width: 4, length: 5, height: 2.7, thickness: 0.2 }) });
      const context = { rooms: project.plan!.rooms, walls: project.plan!.walls, openings: [], placements: [], catalog: kitchenCatalog, unit: 'm' as const, levelIds: ['room-level'] };
      const added = applySceneEditOperation(createSceneEdits(), kitchenComposition({ shape, origin: { x: 1, y: 1 }, levelId: 'room-level', roomId: 'room-1', unit: 'm', id: 'group-kitchen' }), context);
      assert.ok(added.ok);
      const moved = applySceneEditOperation(added.edits, moveFurnitureGroup(added.edits.addedFurniture, added.edits.furnitureGroups![0], 1, 2, 90), { ...context, placements: added.edits.addedFurniture });
      assert.ok(moved.ok);
      const handler = createSaveEditsHandler({ requireUser: async () => user, store });
      const response = await handler(new Request(`http://localhost/api/projects/${project.id}/edits`, {
        method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ edits: moved.edits }),
      }), { params: Promise.resolve({ id: project.id }) });
      assert.equal(response.status, 200);
      assert.deepEqual(await response.json(), { saved: true });

      // A fresh store must recover the persisted document, including group membership and elevation.
      const reopened = await createFileProjectStore(dir).getForUser(project.id, user.userId);
      assert.ok(reopened?.edits);
      assert.deepEqual(reopened.edits.edits, moved.edits);
      const placements = applyFurnitureEdits([], reopened.edits.edits);
      assert.deepEqual(placements, applyFurnitureEdits([], moved.edits));
      assert.equal(placements.length, shape === 'straight' ? 5 : 6);
      assert.equal(placements.find(p => p.assetId === 'asset-kitchen-upper-60')?.transform.elevationZ, 1.45);
      assert.ok(placements.every(p => p.roomId === 'room-1' && p.levelId === 'room-level'));
      assert.deepEqual(reopened.plan, project.plan);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
}
