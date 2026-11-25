import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { renderStore, createFileRenderStore } from '../src/lib/render/render-store.ts';
import { listUserRenders } from '../src/lib/workspace/recent-media.ts';
import { createRenderFileHandler } from '../src/lib/render/render-handler.ts';
import { usableFaithfulRender } from '../src/lib/render/render-review.ts';
import type { ProjectSummary } from '../src/lib/projects/project-types.ts';

test('la galerie sert et télécharge les illustrations sans les valider ni modifier leur état', async () => {
 const dir = await mkdtemp(join(tmpdir(), 'r3d-gallery-access-'));
 const store = createFileRenderStore(dir), originalList = renderStore.list;
 const user = { userId: 'test-user', email: 'test@example.invalid' };
 const context = { userId: user.userId, projectId: 'test-project' };
 const image = 'data:image/png;base64,aW1hZ2U=';
 try {
  const pending = await store.save({ ...context, quality: 'high', image });
  const rejected = await store.save({ ...context, quality: 'high', image, architectureValidation: { mode: 'enforced', potentialVerdict: 'REJECTED', calibrated: false, status: 'measured', archiveErrors: [] } });
  renderStore.list = input => store.list(input);
  const projects = [{ id: context.projectId, name: 'Projet de test' }] as ProjectSummary[];
  const gallery = await listUserRenders(user.userId, projects);
  assert.equal(gallery.length, 2);
  const file = createRenderFileHandler({ requireUser: async () => user, renders: store });
  for (const item of gallery) {
   const params = { params: Promise.resolve({ id: item.projectId, renderId: item.id }) };
   assert.equal(item.unverified, true);
   const view = await file(new Request(`http://localhost${item.url}`), params);
   assert.equal(view.status, 200);
   assert.equal(view.headers.get('content-type'), 'image/png');
   const download = await file(new Request(`http://localhost${item.downloadUrl}`), params);
   assert.equal(download.status, 200);
   assert.match(download.headers.get('content-disposition')!, /illustration-non-validee-real3drender/);
   assert.equal(download.headers.get('x-render-validation'), 'unverified');
   assert.equal(Buffer.from(await download.arrayBuffer()).toString(), 'image');
  }
  for (const saved of [pending, rejected]) {
   const after = (await store.get({ ...context, renderId: saved.id }))!.metadata;
   assert.deepEqual(after.review, saved.review);
   assert.equal(usableFaithfulRender(after), false);
  }
 } finally { renderStore.list = originalList; await rm(dir, { recursive: true, force: true }); }
});
