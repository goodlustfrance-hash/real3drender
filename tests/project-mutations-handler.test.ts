import assert from "node:assert/strict";
import test from "node:test";
import { createRenameProjectHandler, createDuplicateProjectHandler, createDeleteProjectHandler } from "../src/lib/projects/project-mutations-handler.ts";
import { AuthError, EmailNotVerifiedError } from "../src/lib/auth/errors.ts";
import type { AuthenticatedUser } from "../src/lib/auth/users.ts";
import { ProjectNotFoundError } from "../src/lib/projects/project-store.ts";
import type { SavedProject } from "../src/lib/projects/project-store.ts";

const USER: AuthenticatedUser = { userId: "user-1", email: "user@example.com" };
const authenticated = async () => USER;
const unauthenticated = async () => { throw new AuthError(); };

const PROJECT: SavedProject = { id: "project-1", userId: "user-1", name: "Villa Azur", sourceType: "plan-analysis", createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z", plan: null, edits: null, photo: null, photoProposals: [], documents: [], architecture: null };

function context(id: string) { return { params: Promise.resolve({ id }) }; }
function patchRequest(id: string, body: unknown): Request { return new Request(`http://localhost/api/projects/${id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }); }
function deleteRequest(id: string): Request { return new Request(`http://localhost/api/projects/${id}`, { method: "DELETE" }); }
function duplicateRequest(id: string): Request { return new Request(`http://localhost/api/projects/${id}/duplicate`, { method: "POST" }); }

function fakeRenameStore(behavior: "ok" | "not-found") {
  const calls: Array<{ id: string; userId: string; name: string }> = [];
  return {
    calls,
    async renameIfOwned(id: string, userId: string, name: string) {
      calls.push({ id, userId, name });
      if (behavior === "not-found") throw new ProjectNotFoundError();
      return { ...PROJECT, name, updatedAt: "2026-01-02T00:00:00.000Z" };
    },
  };
}

function fakeDuplicateStore(behavior: "ok" | "not-found") {
  const calls: Array<{ id: string; userId: string }> = [];
  return {
    calls,
    async duplicateIfOwned(id: string, userId: string) {
      calls.push({ id, userId });
      if (behavior === "not-found") throw new ProjectNotFoundError();
      return { ...PROJECT, id: "project-1-copy", name: `${PROJECT.name} (copie)` };
    },
  };
}

function fakeDeleteStore(behavior: "ok" | "not-found") {
  const calls: Array<{ id: string; userId: string }> = [];
  return {
    calls,
    async deleteIfOwned(id: string, userId: string) {
      calls.push({ id, userId });
      if (behavior === "not-found") throw new ProjectNotFoundError();
    },
  };
}

function fakeAssetDeleter() {
  const calls: Array<{ userId: string; projectId: string }> = [];
  return { calls, async deleteForProject(params: { userId: string; projectId: string }) { calls.push(params); } };
}

// --- Renommer -------------------------------------------------------------------------------

test("renommer : utilisateur non authentifié -> 401, aucun store sollicité", async () => {
  const store = fakeRenameStore("ok");
  const handler = createRenameProjectHandler({ requireUser: unauthenticated, store });
  const response = await handler(patchRequest("project-1", { name: "Nouveau nom" }), context("project-1"));
  assert.equal(response.status, 401);
  assert.equal(store.calls.length, 0);
});

// Renommer/dupliquer/supprimer un projet ne sont PAS des capacités IA à coût réel : contrairement
// aux 5 routes IA (voir plan-analyze-handler.ts et consorts), route.ts injecte ici `requireUser`
// (jamais `requireVerifiedUser`) — un compte authentifié mais non vérifié reste libre de gérer ses
// propres projets. EmailNotVerifiedError reste NÉANMOINS une sous-classe d'AuthError (voir
// errors.ts) : si jamais elle survenait ici, elle resterait donc traitée comme un 401 générique,
// jamais un succès implicite.
test("renommer : une EmailNotVerifiedError (sous-classe d'AuthError) reste traitée comme un 401 générique, jamais un succès", async () => {
  const store = fakeRenameStore("ok");
  const handler = createRenameProjectHandler({ requireUser: async () => { throw new EmailNotVerifiedError(); }, store });
  const response = await handler(patchRequest("project-1", { name: "Nouveau nom" }), context("project-1"));
  assert.equal(response.status, 401);
});

test("renommer : nom valide -> 200, le projet renvoyé porte le nouveau nom, jamais userId exposé", async () => {
  const store = fakeRenameStore("ok");
  const handler = createRenameProjectHandler({ requireUser: authenticated, store });
  const response = await handler(patchRequest("project-1", { name: "Nouveau nom" }), context("project-1"));
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.project.name, "Nouveau nom");
  assert.equal(body.project.userId, undefined);
  assert.deepEqual(store.calls, [{ id: "project-1", userId: "user-1", name: "Nouveau nom" }]);
});

test("renommer : nom vide/manquant -> 400 MISSING_NAME, aucun store sollicité", async () => {
  const store = fakeRenameStore("ok");
  const handler = createRenameProjectHandler({ requireUser: authenticated, store });
  const response = await handler(patchRequest("project-1", { name: "   " }), context("project-1"));
  assert.equal(response.status, 400);
  assert.equal((await response.json()).code, "MISSING_NAME");
  assert.equal(store.calls.length, 0);
});

test("renommer : nom trop long -> 400 NAME_TOO_LONG", async () => {
  const store = fakeRenameStore("ok");
  const handler = createRenameProjectHandler({ requireUser: authenticated, store });
  const response = await handler(patchRequest("project-1", { name: "x".repeat(200) }), context("project-1"));
  assert.equal(response.status, 400);
  assert.equal((await response.json()).code, "NAME_TOO_LONG");
});

test("renommer : projet inexistant OU d'un autre utilisateur -> 404 identique dans les deux cas", async () => {
  const store = fakeRenameStore("not-found");
  const handler = createRenameProjectHandler({ requireUser: authenticated, store });
  const response = await handler(patchRequest("project-x", { name: "x" }), context("project-x"));
  assert.equal(response.status, 404);
  assert.equal((await response.json()).code, "PROJECT_NOT_FOUND");
});

// --- Dupliquer ------------------------------------------------------------------------------

test("dupliquer : utilisateur non authentifié -> 401, aucun store sollicité", async () => {
  const store = fakeDuplicateStore("ok");
  const handler = createDuplicateProjectHandler({ requireUser: unauthenticated, store });
  const response = await handler(duplicateRequest("project-1"), context("project-1"));
  assert.equal(response.status, 401);
  assert.equal(store.calls.length, 0);
});

test("dupliquer : succès -> 201, un id DIFFÉRENT du projet d'origine", async () => {
  const store = fakeDuplicateStore("ok");
  const handler = createDuplicateProjectHandler({ requireUser: authenticated, store });
  const response = await handler(duplicateRequest("project-1"), context("project-1"));
  assert.equal(response.status, 201);
  const body = await response.json();
  assert.notEqual(body.project.id, "project-1");
});

test("dupliquer : projet inexistant OU d'un autre utilisateur -> 404 identique dans les deux cas", async () => {
  const store = fakeDuplicateStore("not-found");
  const handler = createDuplicateProjectHandler({ requireUser: authenticated, store });
  const response = await handler(duplicateRequest("project-x"), context("project-x"));
  assert.equal(response.status, 404);
  assert.equal((await response.json()).code, "PROJECT_NOT_FOUND");
});

// --- Supprimer ------------------------------------------------------------------------------

test("supprimer : utilisateur non authentifié -> 401, aucun store ni nettoyage sollicité", async () => {
  const store = fakeDeleteStore("ok");
  const renders = fakeAssetDeleter();
  const videos = fakeAssetDeleter();
  const handler = createDeleteProjectHandler({ requireUser: unauthenticated, store, renders, videos });
  const response = await handler(deleteRequest("project-1"), context("project-1"));
  assert.equal(response.status, 401);
  assert.equal(store.calls.length, 0);
  assert.equal(renders.calls.length, 0);
  assert.equal(videos.calls.length, 0);
});

test("supprimer : succès -> 200 deleted:true, ET nettoie les rendus/vidéos associés du MÊME projet/utilisateur", async () => {
  const store = fakeDeleteStore("ok");
  const renders = fakeAssetDeleter();
  const videos = fakeAssetDeleter();
  const handler = createDeleteProjectHandler({ requireUser: authenticated, store, renders, videos });
  const response = await handler(deleteRequest("project-1"), context("project-1"));
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { deleted: true });
  assert.deepEqual(renders.calls, [{ userId: "user-1", projectId: "project-1" }]);
  assert.deepEqual(videos.calls, [{ userId: "user-1", projectId: "project-1" }]);
});

test("supprimer : projet inexistant OU d'un autre utilisateur -> 404 identique dans les deux cas, AUCUN nettoyage de rendus/vidéos déclenché", async () => {
  const store = fakeDeleteStore("not-found");
  const renders = fakeAssetDeleter();
  const videos = fakeAssetDeleter();
  const handler = createDeleteProjectHandler({ requireUser: authenticated, store, renders, videos });
  const response = await handler(deleteRequest("project-x"), context("project-x"));
  assert.equal(response.status, 404);
  assert.equal((await response.json()).code, "PROJECT_NOT_FOUND");
  assert.equal(renders.calls.length, 0);
  assert.equal(videos.calls.length, 0);
});

test("supprimer : un échec de nettoyage des rendus/vidéos ne fait jamais échouer la réponse (le projet est déjà supprimé)", async () => {
  const store = fakeDeleteStore("ok");
  const renders = { async deleteForProject() { throw new Error("disk error"); } };
  const videos = fakeAssetDeleter();
  const handler = createDeleteProjectHandler({ requireUser: authenticated, store, renders, videos });
  const response = await handler(deleteRequest("project-1"), context("project-1"));
  assert.equal(response.status, 200);
});
