import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import { createFileProjectStore } from "../src/lib/projects/project-store.ts";
import { createPhotoSourceHandler } from "../src/lib/photo-redesign/photo-source-handler.ts";
import { AuthError } from "../src/lib/auth/errors.ts";
const uri = (b: Buffer) => `data:image/png;base64,${b.toString("base64")}`;
const context = (id: string) => ({ params: Promise.resolve({ id }) });
const request = (photo: string) => new Request("http://local/photo", { method: "PUT", body: JSON.stringify({ photo }) });

test("a photo is saved before any generation, reloads independently and cannot replace another source", async t => {
  const root = await mkdtemp(join(tmpdir(), "r3d-photo-source-")); t.after(() => rm(root, { recursive: true, force: true }));
  const projects = createFileProjectStore(root), p = await projects.create({ userId: "owner", name: "Photo", sourceType: "photo" });
  const handler = createPhotoSourceHandler({ projects, requireUser: async () => ({ userId: "owner", email: "o@example.com" }), getStorageBytes: async () => 0 });
  const photo = uri(await sharp({ create: { width: 3000, height: 4000, channels: 3, background: "#bbccdd" } }).png().toBuffer());
  const response = await handler(request(photo), context(p.id)); assert.equal(response.status, 200);
  const saved = await response.json(), reloaded = await createFileProjectStore(root).getForUser(p.id, "owner");
  assert.equal(reloaded!.photo, saved.photo); assert.equal(reloaded!.photoProposals.length, 0);
  assert.equal(reloaded!.plan, null); assert.equal(reloaded!.name, "Photo");
  const meta = await sharp(Buffer.from(saved.photo.split(",")[1], "base64")).metadata();
  assert.equal(meta.width, 1536); assert.equal(meta.height, 2048);
  assert.equal((await handler(request(photo), context(p.id))).status, 200, "the same upload can be retried safely");
  const another = uri(await sharp({ create: { width: 60, height: 40, channels: 3, background: "red" } }).png().toBuffer());
  assert.equal((await handler(request(another), context(p.id))).status, 409);
  assert.equal((await projects.getForUser(p.id, "owner"))!.photo, saved.photo);
  const stranger = createPhotoSourceHandler({ projects, requireUser: async () => ({ userId: "stranger", email: "s@example.com" }), getStorageBytes: async () => 0 });
  assert.equal((await stranger(request(photo), context(p.id))).status, 404);
});
test("invalid image and authentication failure are explicit and never save a source", async () => {
  let writes = 0;
  const deps = { projects: { getForUser: async () => ({ sourceType: "photo" }) as never, savePhotoSourceIfOwned: async () => { writes++; return {} as never; } }, requireUser: async () => ({ userId: "u", email: "u@example.com" }), getStorageBytes: async () => 0 };
  const handler = createPhotoSourceHandler(deps);
  assert.equal((await handler(request("data:image/png;base64,bm90LWFuLWltYWdl"), context("p"))).status, 400);
  assert.equal((await createPhotoSourceHandler({ ...deps, requireUser: async () => { throw new AuthError(); } })(request("x"), context("p"))).status, 401);
  assert.equal(writes, 0);
});
