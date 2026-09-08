import assert from "node:assert/strict";
import test from "node:test";
import { createSaveEditsHandler } from "../src/lib/projects/save-edits-handler.ts";
import { ProjectNotFoundError } from "../src/lib/projects/project-store.ts";
import type { AuthenticatedUser } from "../src/lib/auth/users.ts";
import { AuthError } from "../src/lib/auth/errors.ts";
import { createSceneEdits } from "../src/lib/3d/scene-edits.ts";
import type { SceneEdits } from "../src/lib/3d/types.ts";

const USER: AuthenticatedUser = { userId: "user-1", email: "user@example.com" };
const authenticated = async () => USER;
const unauthenticated = async () => { throw new AuthError(); };

const VALID_EDITS: SceneEdits = { ...createSceneEdits(), walls: { "wall-1": { height: 2.6 } } };

function fakeEditsStore(behavior: "succeed" | "not-found") {
  const calls: Array<{ id: string; userId: string; edits: SceneEdits }> = [];
  return {
    calls,
    saveEditsIfOwned: async (id: string, userId: string, edits: SceneEdits) => {
      calls.push({ id, userId, edits });
      if (behavior === "not-found") throw new ProjectNotFoundError();
      return {} as never;
    },
  };
}

function request(id: string, body: unknown): Request { return new Request(`http://localhost/api/projects/${id}/edits`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }); }
function context(id: string) { return { params: Promise.resolve({ id }) }; }

test("utilisateur non authentifié : 401, le store n'est jamais sollicité", async () => {
  const store = fakeEditsStore("succeed");
  const handler = createSaveEditsHandler({ requireUser: unauthenticated, store });
  const response = await handler(request("project-1", { edits: VALID_EDITS }), context("project-1"));
  assert.equal(response.status, 401);
  assert.equal((await response.json()).code, "UNAUTHENTICATED");
  assert.equal(store.calls.length, 0);
});

test("modifications valides + projet possédé : 200 saved=true, transmises telles quelles au store avec le bon userId", async () => {
  const store = fakeEditsStore("succeed");
  const handler = createSaveEditsHandler({ requireUser: authenticated, store });
  const response = await handler(request("project-1", { edits: VALID_EDITS }), context("project-1"));
  assert.equal(response.status, 200);
  assert.equal((await response.json()).saved, true);
  assert.equal(store.calls.length, 1);
  assert.equal(store.calls[0].id, "project-1");
  assert.equal(store.calls[0].userId, USER.userId);
  assert.deepEqual(store.calls[0].edits, VALID_EDITS);
});

test("projet inexistant ou appartenant à un autre utilisateur : 404 PROJECT_NOT_FOUND, même réponse dans les deux cas", async () => {
  const store = fakeEditsStore("not-found");
  const handler = createSaveEditsHandler({ requireUser: authenticated, store });
  const response = await handler(request("not-mine", { edits: VALID_EDITS }), context("not-mine"));
  assert.equal(response.status, 404);
  assert.equal((await response.json()).code, "PROJECT_NOT_FOUND");
});

test("corps sans champ edits : 400 INVALID_EDITS, le store n'est jamais sollicité", async () => {
  const store = fakeEditsStore("succeed");
  const handler = createSaveEditsHandler({ requireUser: authenticated, store });
  const response = await handler(request("project-1", {}), context("project-1"));
  assert.equal(response.status, 400);
  assert.equal((await response.json()).code, "INVALID_EDITS");
  assert.equal(store.calls.length, 0);
});

test("document SceneEdits structurellement invalide (mauvaise version, override malformé) : 400 INVALID_EDITS", async () => {
  const store = fakeEditsStore("succeed");
  const handler = createSaveEditsHandler({ requireUser: authenticated, store });
  const badVersion = await handler(request("project-1", { edits: { version: "999", furniture: {}, walls: {}, openings: {} } }), context("project-1"));
  assert.equal(badVersion.status, 400);
  const badOverride = await handler(request("project-1", { edits: { ...createSceneEdits(), walls: { "wall-1": { height: -5 } } } }), context("project-1"));
  assert.equal(badOverride.status, 400);
  assert.equal(store.calls.length, 0);
});

test("JSON de requête malformé : 400 INVALID_EDITS plutôt qu'une exception", async () => {
  const store = fakeEditsStore("succeed");
  const handler = createSaveEditsHandler({ requireUser: authenticated, store });
  const response = await handler(new Request("http://localhost/api/projects/project-1/edits", { method: "PUT", body: "{ pas du json" }), context("project-1"));
  assert.equal(response.status, 400);
});
