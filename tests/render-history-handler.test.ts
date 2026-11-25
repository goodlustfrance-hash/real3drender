import assert from "node:assert/strict";
import test from "node:test";
import { createRenderListHandler, createRenderFileHandler, createRenderDeleteHandler } from "../src/lib/render/render-handler.ts";
import { createFileRenderStore } from "../src/lib/render/render-store.ts";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { AuthError } from "../src/lib/auth/errors.ts";
import type { AuthenticatedUser } from "../src/lib/auth/users.ts";

const USER: AuthenticatedUser = { userId: "user-1", email: "user@example.com" };
const authenticated = async () => USER;
const unauthenticated = async () => { throw new AuthError(); };
const PNG_DATA_URL = "data:image/png;base64,iVBORtest==";

async function freshStore() {
  const dir = await mkdtemp(join(tmpdir(), "r3d-render-history-"));
  return createFileRenderStore(dir);
}

function context(id: string, renderId?: string) { return { params: Promise.resolve(renderId ? { id, renderId } : { id }) } as { params: Promise<{ id: string; renderId: string }> }; }

test("GET liste : renvoie les métadonnées de tous les rendus du projet, jamais l'image encodée", async () => {
  const renders = await freshStore();
  await renders.save({ userId: "user-1", projectId: "project-1", image: PNG_DATA_URL, quality: "preview" });
  const handler = createRenderListHandler({ requireUser: authenticated, renders });
  const response = await handler(new Request("http://localhost"), context("project-1"));
  const payload = await response.json() as { renders: Array<Record<string, unknown>> };
  assert.equal(payload.renders.length, 1);
  assert.equal("image" in payload.renders[0], false);
});

test("GET liste : 401 sans authentification", async () => {
  const handler = createRenderListHandler({ requireUser: unauthenticated, renders: await freshStore() });
  const response = await handler(new Request("http://localhost"), context("project-1"));
  assert.equal(response.status, 401);
});

test("la galerie de comparaison retrouve une image rejetée sans la proposer comme rendu validé", async () => {
  const renders = await freshStore();
  const saved = await renders.save({ userId: "user-1", projectId: "project-1", image: PNG_DATA_URL, quality: "high", architectureValidation: { mode: "enforced", potentialVerdict: "REJECTED", calibrated: false, status: "measured", archiveErrors: [] } });
  const list = createRenderListHandler({ requireUser: authenticated, renders });
  assert.equal((await (await list(new Request("http://localhost"), context("project-1"))).json()).renders.length, 0);
  const gallery = await (await list(new Request("http://localhost?review=1"), context("project-1"))).json();
  assert.equal(gallery.renders[0].id, saved.id);
  assert.equal(gallery.renders[0].review.status, "rejected");
  const file = createRenderFileHandler({ requireUser: authenticated, renders });
  assert.equal((await file(new Request("http://localhost"), context("project-1", saved.id))).status, 409);
  const download = await file(new Request("http://localhost?review=1&download=illustration"), context("project-1", saved.id));
  assert.equal(download.status, 200);
  assert.equal(download.headers.get("X-Render-Validation"), "unverified");
  assert.equal(download.headers.get("Content-Disposition"), `attachment; filename="illustration-non-validee-real3drender-${saved.id}.png"`);
  assert.deepEqual(Buffer.from(await download.arrayBuffer()), Buffer.from(PNG_DATA_URL.split(",")[1], "base64"));
  assert.equal((await renders.get({ userId: "user-1", projectId: "project-1", renderId: saved.id }))?.metadata.review?.status, "rejected");
  const foreignList = createRenderListHandler({ requireUser: async () => ({ userId: "other", email: "other@example.invalid" }), renders });
  assert.equal((await (await foreignList(new Request("http://localhost?review=1"), context("project-1"))).json()).renders.length, 0);
  const foreignFile = createRenderFileHandler({ requireUser: async () => ({ userId: "other", email: "other@example.invalid" }), renders });
  assert.equal((await foreignFile(new Request("http://localhost?review=1&download=illustration"), context("project-1", saved.id))).status, 404);
  const anonymousFile = createRenderFileHandler({ requireUser: unauthenticated, renders });
  assert.equal((await anonymousFile(new Request("http://localhost?review=1&download=illustration"), context("project-1", saved.id))).status, 401);
});

test("GET comparaison : sert les octets bruts en attente avec le bon Content-Type, jamais un JSON", async () => {
  const renders = await freshStore();
  const saved = await renders.save({ userId: "user-1", projectId: "project-1", image: PNG_DATA_URL, quality: "preview" });
  const handler = createRenderFileHandler({ requireUser: authenticated, renders });
  const response = await handler(new Request("http://localhost?review=1"), context("project-1", saved.id));
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("Content-Type"), "image/png");
  const bytes = Buffer.from(await response.arrayBuffer());
  assert.deepEqual(bytes, Buffer.from(PNG_DATA_URL.split(",")[1], "base64"));
});

test("GET fichier : 404 pour un rendu inexistant ou d'un autre utilisateur", async () => {
  const renders = await freshStore();
  const saved = await renders.save({ userId: "user-1", projectId: "project-1", image: PNG_DATA_URL, quality: "preview" });
  const handler = createRenderFileHandler({ requireUser: async () => ({ userId: "attacker", email: "a@example.com" }), renders });
  const response = await handler(new Request("http://localhost"), context("project-1", saved.id));
  assert.equal(response.status, 404);
});

test("DELETE : supprime le rendu ciblé et renvoie ok, puis 404 si on le relit", async () => {
  const renders = await freshStore();
  const saved = await renders.save({ userId: "user-1", projectId: "project-1", image: PNG_DATA_URL, quality: "preview" });
  const deleteHandler = createRenderDeleteHandler({ requireUser: authenticated, renders });
  const response = await deleteHandler(new Request("http://localhost", { method: "DELETE" }), context("project-1", saved.id));
  assert.equal(response.status, 200);
  const fileHandler = createRenderFileHandler({ requireUser: authenticated, renders });
  const after = await fileHandler(new Request("http://localhost"), context("project-1", saved.id));
  assert.equal(after.status, 404);
});

test("DELETE : 404 pour un rendu d'un autre utilisateur, jamais supprimé", async () => {
  const renders = await freshStore();
  const saved = await renders.save({ userId: "user-1", projectId: "project-1", image: PNG_DATA_URL, quality: "preview" });
  const deleteHandler = createRenderDeleteHandler({ requireUser: async () => ({ userId: "attacker", email: "a@example.com" }), renders });
  const response = await deleteHandler(new Request("http://localhost", { method: "DELETE" }), context("project-1", saved.id));
  assert.equal(response.status, 404);
  assert.notEqual(await renders.get({ userId: "user-1", projectId: "project-1", renderId: saved.id }), null);
});
