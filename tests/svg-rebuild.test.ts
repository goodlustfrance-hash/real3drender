import assert from "node:assert/strict";
import test from "node:test";
import { inspectRebuildAiUsage } from "../src/lib/projects/rebuild-preflight.ts";
import { createRebuildProjectHandler } from "../src/lib/projects/project-rebuild-handler.ts";
import { buildSceneModel } from "../src/lib/3d/scene-model.ts";
import type { ProjectDocument } from "../src/lib/projects/project-document.ts";
import type { ProjectPlan } from "../src/types/index.ts";

const drawing = '<svg xmlns="http://www.w3.org/2000/svg" width="8000mm" height="6000mm" viewBox="0 0 8000 6000"><rect x="0" y="0" width="8000" height="6000" fill="none" stroke="black"/><line x1="4000" y1="0" x2="4000" y2="6000" stroke="black"/></svg>';
const document: ProjectDocument = {
  id: "rdc", projectId: "svg-project", filename: "PLAN_RDC.svg", mimeType: "image/svg+xml",
  byteSize: drawing.length, type: "floor_plan", level: 0, confidence: 1,
  confirmedByUser: true, source: "filename", order: 0, analysisStatus: "pending", createdAt: "",
};

test("un SVG annoncé comme gratuit devient une scène 3D à l'échelle sans fournisseur IA", async () => {
  const preflight = await inspectRebuildAiUsage({
    documents: [document], getFile: async () => new TextEncoder().encode(drawing).buffer,
    isCad: () => false, documentReadingConfigured: false,
  });
  assert.equal(preflight.ready, true);
  assert.equal(preflight.local, 1);
  assert.deepEqual(preflight.needsAi, []);

  const saved: ProjectPlan[] = [];
  let aiCalls = 0;
  const response = await createRebuildProjectHandler({
    requireUser: async () => ({ userId: "local-user", email: "local@example.test" }),
    getProject: async () => ({ id: document.projectId, documents: [document] }),
    getFile: async () => Buffer.from(drawing), isCad: () => false,
    analyze: async () => { aiCalls++; throw new Error("Aucun appel IA attendu"); },
    savePlan: async (_id, _user, plan) => { saved.push(plan); }, saveDocuments: async () => {},
  })(new Request("http://localhost", { method: "POST" }), { params: Promise.resolve({ id: document.projectId }) }, { allowAi: false });
  assert.equal(response.status, 201);
  assert.equal(aiCalls, 0);
  assert.equal(saved.length, 1);
  const model = buildSceneModel(saved[0]);
  const walls = model.flatMap(level => level.walls.map(entry => entry.wall));
  assert.ok(walls.length >= 5);
  const xs = walls.flatMap(wall => [wall.start.x, wall.end.x]);
  const ys = walls.flatMap(wall => [wall.start.y, wall.end.y]);
  assert.equal(Math.max(...xs) - Math.min(...xs), 8);
  assert.equal(Math.max(...ys) - Math.min(...ys), 6);
});

test("un SVG illisible conserve le bâtiment existant et ne déclenche aucun repli payant", async () => {
  let aiCalls = 0, saves = 0;
  const response = await createRebuildProjectHandler({
    requireUser: async () => ({ userId: "local-user", email: "local@example.test" }),
    getProject: async () => ({ id: document.projectId, documents: [document] }),
    getFile: async () => Buffer.from("fichier corrompu"), isCad: () => false,
    analyze: async () => { aiCalls++; throw new Error("Aucun repli IA attendu"); },
    savePlan: async () => { saves++; }, saveDocuments: async () => {},
  })(new Request("http://localhost", { method: "POST" }), { params: Promise.resolve({ id: document.projectId }) }, { allowAi: true });
  assert.notEqual(response.status, 201);
  assert.equal(aiCalls, 0);
  assert.equal(saves, 0);
});
