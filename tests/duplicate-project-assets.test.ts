import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createFileProjectStore } from "../src/lib/projects/project-store.ts";
import { createLocalMediaStorage } from "../src/lib/media/media-storage.ts";
import { createProjectDocumentFileStore } from "../src/lib/projects/project-document-store.ts";
import { createProjectAssetDuplicator } from "../src/lib/projects/duplicate-project-assets.ts";
import { createDuplicateProjectHandler } from "../src/lib/projects/project-mutations-handler.ts";
import { createSceneEdits } from "../src/lib/3d/scene-edits.ts";

async function setup(t: { after: (fn: () => Promise<void>) => void }) {
  const root = await mkdtemp(join(tmpdir(), "project-copy-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const media = createLocalMediaStorage({ root: join(root, "media") });
  const docs = createProjectDocumentFileStore(join(root, "docs"));
  const store = createFileProjectStore(join(root, "projects"), createProjectAssetDuplicator(media, docs));
  const project = await store.create({ userId: "owner", name: "Maison", sourceType: "plan-analysis" });
  const file = "12345678-1234-1234-1234-123456789012.jpg";
  const edits = createSceneEdits();
  edits.tour = [{ id: "point", name: "Jardin", levelId: "level-0", position: { x: 1, z: 2 }, eyeHeight: 1.6, yaw: 0, pitch: 0, order: 0, panoramaUrl: `/api/projects/${project.id}/panoramas/${file}` }];
  await store.saveEditsIfOwned(project.id, "owner", edits);
  await media.put(`owner/${project.id}/panoramas/${file}`, { bytes: Buffer.from("real saved image bytes"), mimeType: "image/jpeg" });
  return { store, media, docs, project, file };
}

test("a copied panorama survives original deletion; ownership and saved edits are retained", async t => {
  const { store, media, project, file } = await setup(t);
  const original = await store.getForUser(project.id, "owner");
  await assert.rejects(store.duplicateIfOwned(project.id, "stranger"));
  const copy = await store.duplicateIfOwned(project.id, "owner");
  assert.equal(copy.edits!.edits.tour[0].panoramaUrl, `/api/projects/${copy.id}/panoramas/${file}`);
  assert.deepEqual(await store.getForUser(project.id, "owner"), original);
  await store.deleteIfOwned(project.id, "owner");
  await media.delete(`owner/${project.id}/panoramas/${file}`);
  assert.equal((await media.read(`owner/${copy.id}/panoramas/${file}`))?.bytes.toString(), "real saved image bytes");
  assert.deepEqual(await store.getForUser(copy.id, "owner"), copy);
  assert.equal(await store.getForUser(copy.id, "stranger"), null);
});

test("missing source aborts duplication with an explicit server error and no half-created project", async t => {
  const { store, media, project, file } = await setup(t);
  await media.delete(`owner/${project.id}/panoramas/${file}`);
  const route = createDuplicateProjectHandler({ requireUser: async () => ({ userId: "owner", email: "local@example.test" }), store });
  const response = await route(new Request("http://localhost", { method: "POST" }), { params: Promise.resolve({ id: project.id }) });
  assert.equal(response.status, 500);
  assert.match((await response.json()).error, /panoramas/);
  assert.equal((await store.list("owner")).length, 1);
});

test("document views share copied source bytes and failure cleans previously copied panoramas", async t => {
  const { store, media, docs, project, file } = await setup(t);
  const document = { id: "view-1", sourceDocumentId: "source", projectId: project.id, filename: "plan.pdf", mimeType: "application/pdf", byteSize: 3, type: "floor_plan" as const, level: 0, confirmedByUser: true, confidence: 1, source: "user" as const, order: 0, analysisStatus: "analyzed" as const, createdAt: project.createdAt };
  await store.saveDocumentsIfOwned(project.id, "owner", [document, { ...document, id: "view-2", order: 1 }]);
  await docs.put({ userId: "owner", projectId: project.id, documentId: "source", bytes: Buffer.from("PDF") });
  const copy = await store.duplicateIfOwned(project.id, "owner");
  assert.ok(copy.documents.every(d => d.projectId === copy.id));
  await docs.removeProject({ userId: "owner", projectId: project.id });
  assert.equal((await docs.get({ userId: "owner", projectId: copy.id, documentId: "source" }))?.toString(), "PDF");
  const original = (await store.getForUser(project.id, "owner"))!;
  const destination = { ...structuredClone(original), id: "failed-copy" };
  await assert.rejects(createProjectAssetDuplicator(media, docs)(original, destination), /DOCUMENT_SOURCE_MISSING/);
  assert.equal(await media.read(`owner/failed-copy/panoramas/${file}`), null);
  assert.equal((await store.list("owner")).length, 2);
});
