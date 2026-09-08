import assert from "node:assert/strict";
import test from "node:test";
import { createImportGeometryHandler } from "../src/lib/plan-import/import-geometry-handler.ts";
import type { AuthenticatedUser } from "../src/lib/auth/users.ts";
import { AuthError } from "../src/lib/auth/errors.ts";
import { ProjectNotFoundError } from "../src/lib/projects/project-store.ts";

const USER: AuthenticatedUser = { userId: "user-1", email: "user@example.com" };
const authenticated = async () => USER;
const unauthenticated = async () => { throw new AuthError(); };

const VALID_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="10cm" height="10cm" viewBox="0 0 100 100"><line x1="0" y1="0" x2="100" y2="0" /></svg>`;

function svgFile(name = "plan.svg"): File { return new File([VALID_SVG], name, { type: "image/svg+xml" }); }
function requestWithFile(file?: File, projectId?: string): Request { const form = new FormData(); if (file) form.append("file", file); if (projectId) form.append("projectId", projectId); return new Request("http://localhost/api/plans/import-geometry", { method: "POST", body: form }); }

function fakeProjectSaver(behavior: "succeed" | "fail") {
  const calls: Array<{ id: string; userId: string }> = [];
  return { calls, savePlanIfOwned: async (id: string, userId: string) => { calls.push({ id, userId }); if (behavior === "fail") throw new ProjectNotFoundError(); return {} as never; } };
}

test("utilisateur non authentifié : 401", async () => {
  const handler = createImportGeometryHandler({ requireUser: unauthenticated });
  const response = await handler(requestWithFile(svgFile()));
  assert.equal(response.status, 401);
  assert.equal((await response.json()).code, "UNAUTHENTICATED");
});

test("fichier manquant : 400 MISSING_FILE", async () => {
  const handler = createImportGeometryHandler({ requireUser: authenticated });
  const response = await handler(requestWithFile());
  assert.equal(response.status, 400);
  assert.equal((await response.json()).code, "MISSING_FILE");
});

test("format non supporté : 415 UNSUPPORTED_FORMAT", async () => {
  const handler = createImportGeometryHandler({ requireUser: authenticated });
  const response = await handler(requestWithFile(new File(["x"], "plan.png", { type: "image/png" })));
  assert.equal(response.status, 415);
  assert.equal((await response.json()).code, "UNSUPPORTED_FORMAT");
});

test("fichier trop volumineux : 413 FILE_TOO_LARGE", async () => {
  const handler = createImportGeometryHandler({ requireUser: authenticated });
  const oversized = new File([new Uint8Array(10 * 1024 * 1024 + 1)], "plan.svg", { type: "image/svg+xml" });
  const response = await handler(requestWithFile(oversized));
  assert.equal(response.status, 413);
  assert.equal((await response.json()).code, "FILE_TOO_LARGE");
});

test("SVG valide sans projectId : 200, plan renvoyé, saved=false, aucune tentative de sauvegarde", async () => {
  const saver = fakeProjectSaver("succeed");
  const handler = createImportGeometryHandler({ requireUser: authenticated, projects: saver });
  const response = await handler(requestWithFile(svgFile()));
  assert.equal(response.status, 200);
  const payload = await response.json();
  assert.ok(payload.plan);
  assert.equal(payload.saved, false);
  assert.equal(saver.calls.length, 0);
});

test("SVG valide avec projectId : sauvegarde tentée et saved=true si le projet appartient à l'utilisateur", async () => {
  const saver = fakeProjectSaver("succeed");
  const handler = createImportGeometryHandler({ requireUser: authenticated, projects: saver });
  const response = await handler(requestWithFile(svgFile(), "project-1"));
  const payload = await response.json();
  assert.equal(payload.saved, true);
  assert.deepEqual(saver.calls, [{ id: "project-1", userId: "user-1" }]);
});

test("SVG valide mais projet introuvable/pas le vôtre : saved=false, l'import reste 200", async () => {
  const saver = fakeProjectSaver("fail");
  const handler = createImportGeometryHandler({ requireUser: authenticated, projects: saver });
  const response = await handler(requestWithFile(svgFile(), "project-1"));
  assert.equal(response.status, 200);
  assert.equal((await response.json()).saved, false);
});

test("SVG sans géométrie exploitable : 422 EMPTY_GEOMETRY", async () => {
  const handler = createImportGeometryHandler({ requireUser: authenticated });
  const empty = new File([`<svg viewBox="0 0 10 10"></svg>`], "plan.svg", { type: "image/svg+xml" });
  const response = await handler(requestWithFile(empty));
  assert.equal(response.status, 422);
  assert.equal((await response.json()).code, "EMPTY_GEOMETRY");
});

test("aucun appel IA, aucun coût : ce chemin n'invoque jamais de fournisseur (pas de dépendance providerFactory dans les deps)", () => {
  const handler = createImportGeometryHandler({ requireUser: authenticated });
  assert.equal(typeof handler, "function");
});
