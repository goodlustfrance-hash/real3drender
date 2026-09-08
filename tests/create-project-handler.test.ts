import assert from "node:assert/strict";
import test from "node:test";
import { createCreateProjectHandler } from "../src/lib/projects/create-project-handler.ts";
import type { AuthenticatedUser } from "../src/lib/auth/users.ts";
import { AuthError } from "../src/lib/auth/errors.ts";
import type { SavedProject, ProjectSourceType } from "../src/lib/projects/project-store.ts";

const USER: AuthenticatedUser = { userId: "user-1", email: "user@example.com" };
const authenticated = async () => USER;
const unauthenticated = async () => { throw new AuthError(); };

function fakeStore() {
  const created: Array<{ userId: string; name: string; sourceType: ProjectSourceType }> = [];
  return {
    created,
    create: async (params: { userId: string; name: string; sourceType: ProjectSourceType }): Promise<SavedProject> => {
      created.push(params);
      const now = new Date().toISOString();
      return { id: "generated-id", userId: params.userId, name: params.name, sourceType: params.sourceType, createdAt: now, updatedAt: now, plan: null, edits: null, photo: null, photoProposals: [], documents: [], architecture: null };
    },
  };
}

function request(body: unknown): Request { return new Request("http://localhost/api/projects", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }); }

test("utilisateur non authentifié : 401, le store n'est jamais sollicité", async () => {
  const store = fakeStore();
  const handler = createCreateProjectHandler({ requireUser: unauthenticated, store });
  const response = await handler(request({ name: "Résidence Horizon" }));
  assert.equal(response.status, 401);
  assert.equal((await response.json()).code, "UNAUTHENTICATED");
  assert.equal(store.created.length, 0);
});

test("nom valide : 201, le projet créé porte l'id/nom/sourceType/dates attendus, sans jamais exposer userId", async () => {
  const store = fakeStore();
  const handler = createCreateProjectHandler({ requireUser: authenticated, store });
  const response = await handler(request({ name: "Résidence Horizon", sourceType: "plan-analysis" }));
  assert.equal(response.status, 201);
  const body = await response.json();
  assert.equal(body.project.id, "generated-id");
  assert.equal(body.project.name, "Résidence Horizon");
  assert.equal(body.project.sourceType, "plan-analysis");
  assert.equal(body.project.plan, null);
  assert.equal(body.project.createdAt, body.project.updatedAt);
  assert.equal("userId" in body.project, false);
  assert.equal(store.created.length, 1);
  assert.equal(store.created[0].userId, "user-1");
});

test("nom manquant ou vide : 400 MISSING_NAME, le store n'est jamais sollicité", async () => {
  const store = fakeStore();
  const handler = createCreateProjectHandler({ requireUser: authenticated, store });
  const empty = await handler(request({ name: "   " }));
  assert.equal(empty.status, 400);
  assert.equal((await empty.json()).code, "MISSING_NAME");
  const missing = await handler(request({}));
  assert.equal(missing.status, 400);
  assert.equal(store.created.length, 0);
});

test("nom trop long : 400 NAME_TOO_LONG", async () => {
  const store = fakeStore();
  const handler = createCreateProjectHandler({ requireUser: authenticated, store });
  const response = await handler(request({ name: "x".repeat(121) }));
  assert.equal(response.status, 400);
  assert.equal((await response.json()).code, "NAME_TOO_LONG");
});

test("sourceType absent : retombe sur plan-analysis (seul import réellement implémenté aujourd'hui)", async () => {
  const store = fakeStore();
  const handler = createCreateProjectHandler({ requireUser: authenticated, store });
  await handler(request({ name: "Villa Azur" }));
  assert.equal(store.created[0].sourceType, "plan-analysis");
});

test("sourceType inconnu/forgé : retombe silencieusement sur plan-analysis, jamais une valeur arbitraire", async () => {
  const store = fakeStore();
  const handler = createCreateProjectHandler({ requireUser: authenticated, store });
  await handler(request({ name: "Villa Azur", sourceType: "not-a-real-source-type" }));
  assert.equal(store.created[0].sourceType, "plan-analysis");
});

test("les sourceType extensibles prévus pour de futurs imports (gltf, ifc, sketchup, revit, 3ds-max) sont acceptés tels quels, sans implémenter l'import lui-même", async () => {
  const store = fakeStore();
  const handler = createCreateProjectHandler({ requireUser: authenticated, store });
  for (const sourceType of ["gltf", "ifc", "sketchup", "revit", "3ds-max"]) {
    await handler(request({ name: "Projet futur", sourceType }));
  }
  assert.deepEqual(store.created.map((entry) => entry.sourceType), ["gltf", "ifc", "sketchup", "revit", "3ds-max"]);
});

test("sourceType 'photo' (étape Photo → Imagine ✨) est accepté tel quel, comme un parcours distinct de plan-analysis", async () => {
  const store = fakeStore();
  const handler = createCreateProjectHandler({ requireUser: authenticated, store });
  const response = await handler(request({ name: "Salon lumineux", sourceType: "photo" }));
  assert.equal(response.status, 201);
  const body = await response.json();
  assert.equal(body.project.sourceType, "photo");
  assert.equal(body.project.plan, null);
  assert.equal(store.created[0].sourceType, "photo");
});

test("corps de requête invalide (JSON malformé) : 400 MISSING_NAME plutôt qu'une exception", async () => {
  const store = fakeStore();
  const handler = createCreateProjectHandler({ requireUser: authenticated, store });
  const response = await handler(new Request("http://localhost/api/projects", { method: "POST", body: "{ pas du json" }));
  assert.equal(response.status, 400);
});
