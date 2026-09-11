import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import { createLocalMediaStorage } from "../src/lib/media/media-storage.ts";
import { createTourPanoramaHandlers } from "../src/lib/3d/tour-panorama-handler.ts";
import { createFileRenderStore } from "../src/lib/render/render-store.ts";
import { AuthError } from "../src/lib/auth/errors.ts";

const context = { params: Promise.resolve({ id: "project" }) };
test("panorama storage validates 2:1, isolates ownership, round-trips pixels, and follows project deletion", async () => {
  const dir = await mkdtemp(join(tmpdir(), "tour-panorama-"));
  try {
    const storage = createLocalMediaStorage({ root: dir });
    const api = createTourPanoramaHandlers({ storage, requireUser: async () => ({ userId: "owner", email: "test@example.invalid" }), projects: { getForUser: async (id, user) => id === "project" && user === "owner" ? {} : null } });
    const bytes = await sharp({ create: { width: 1024, height: 512, channels: 3, background: "#487399" } }).jpeg().toBuffer();
    const request = (image: string) => new Request("http://local/panoramas", { method: "POST", body: JSON.stringify({ image }) });
    const response = await api.POST(request(`data:image/jpeg;base64,${bytes.toString("base64")}`), context);
    assert.equal(response.status, 201);
    const body = await response.json(); assert.equal(body.width, 1024); assert.equal(body.height, 512);
    const file = body.panoramaUrl.split("/").at(-1);
    const fileContext = { params: Promise.resolve({ id: "project", file }) };
    const reloaded = await api.GET(new Request("http://local"), fileContext);
    assert.deepEqual(Buffer.from(await reloaded.arrayBuffer()), bytes);
    const stranger = createTourPanoramaHandlers({ storage, requireUser: async () => ({ userId: "other", email: "other@example.invalid" }), projects: { getForUser: async () => null } });
    assert.equal((await stranger.GET(new Request("http://local"), fileContext)).status, 404);
    assert.equal((await stranger.POST(request(`data:image/jpeg;base64,${bytes.toString("base64")}`), context)).status, 404);
    const square = await sharp(bytes).resize(1024, 1024).jpeg().toBuffer();
    assert.equal((await api.POST(request(`data:image/jpeg;base64,${square.toString("base64")}`), context)).status, 400);
    assert.equal((await api.POST(request("data:image/jpeg;base64,YmFk"), context)).status, 400);
    assert.equal((await api.GET(new Request("http://local"), { params: Promise.resolve({ id: "project", file: "../anything.jpg" }) })).status, 404);
    const renders = createFileRenderStore(dir);
    assert.deepEqual(await renders.list({ userId: "owner", projectId: "project" }), []);
    await renders.deleteForProject({ userId: "owner", projectId: "project" });
    assert.equal((await api.GET(new Request("http://local"), fileContext)).status, 404);
  } finally { await rm(dir, { recursive: true, force: true }); }
});
test("panoramas require authentication", async () => {
  const api = createTourPanoramaHandlers({ storage: {} as never, projects: {} as never, requireUser: async () => { throw new AuthError(); } });
  assert.equal((await api.POST(new Request("http://local"), context)).status, 401);
});

test("a failed GPU capture restores the scene and renderer without hiding architectural linework", async () => {
  const { Scene, LineSegments, BufferGeometry, LineBasicMaterial, GridHelper, WebGLCoordinateSystem } = await import("three");
  const { capturePanorama } = await import("../src/lib/3d/capture-panorama.ts");
  const scene = new Scene(), edges = new LineSegments(new BufferGeometry(), new LineBasicMaterial()), grid = new GridHelper();
  scene.add(edges, grid);
  const renderer = {
    xr: { enabled: true }, toneMappingExposure: 1, coordinateSystem: WebGLCoordinateSystem,
    getRenderTarget: () => null, getActiveCubeFace: () => 0, getActiveMipmapLevel: () => 0,
    setRenderTarget: () => {},
    render: () => { assert.equal(edges.visible, true); assert.equal(grid.visible, false); throw new Error("GPU failure"); },
  };
  assert.throws(() => capturePanorama(renderer as never, scene, { x: 1, y: 2, z: 3 }, new AbortController().signal), /GPU failure/);
  assert.equal(grid.visible, true); assert.equal(edges.visible, true); assert.equal(renderer.xr.enabled, true);
});
