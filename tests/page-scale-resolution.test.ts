import assert from "node:assert/strict";
import test from "node:test";
import { createUpdateDocumentsHandler } from "../src/lib/projects/project-document-handler.ts";
import { unresolvedScaleFindings } from "../src/lib/projects/plan-plausibility.ts";
import { MAX_SCALE_DENOMINATOR } from "../src/lib/plan-import/pdf-vector-walls.ts";
import type { ProjectDocument } from "../src/lib/projects/project-document.ts";
import type { SavedProject } from "../src/lib/projects/project-store.ts";
import type { AuthenticatedUser } from "../src/lib/auth/users.ts";

// L'ÉCHELLE D'UNE PLANCHE QUE SA PROPRE SURFACE DÉMENT.
//
// Un tirage réduit garde le cartouche de son original. Le contrôle de surface PROUVE alors que
// l'échelle annoncée est impossible — un plancher de 376 m² ne tient pas dans une planche qui n'en
// ferait que 312 — sans pouvoir donner la vraie : aucune mesure ne la déduira d'une inégalité.
// Mesuré sur un dossier réel, lire ce bâtiment au cartouche le rend 2,4 fois trop petit, ses murs
// de 29 cm tombent à 12 cm et passent pour de la menuiserie : la lecture rend UNE pièce de 4,5 m².
//
// Le produit relevait déjà la contradiction et disait « indiquez l'échelle réelle ». Il ne donnait
// nulle part où l'écrire. Ce que ces tests fixent : le constat porte de quoi agir, la décision
// s'enregistre sur le document, elle est bornée par ce que la planche a prouvé, et la
// reconstruction la reprend à la place du cartouche.

const USER: AuthenticatedUser = { userId: "u1", email: "u@example.com" };
const document = (over: Partial<ProjectDocument> = {}): ProjectDocument => ({
  id: "doc-1", projectId: "p1", filename: "plan.pdf", mimeType: "application/pdf", byteSize: 10,
  type: "floor_plan", level: 0, confirmedByUser: false, confidence: 0.5, source: "ai", order: 0,
  analysisStatus: "pending", createdAt: "2026-01-01T00:00:00.000Z", ...over,
});
const project = (documents: ProjectDocument[]): SavedProject => ({
  id: "p1", userId: "u1", name: "Villa", sourceType: "plan-analysis",
  createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z",
  plan: null, edits: null, photo: null, photoProposals: [], documents, architecture: null,
});
function handler(documents: ProjectDocument[]) {
  const saved: ProjectDocument[][] = [];
  const patch = createUpdateDocumentsHandler({
    requireUser: async () => USER,
    getProject: async () => project(documents),
    saveDocuments: async (_id, _userId, next) => { saved.push(next); return { documents: next } as never; },
  });
  return { patch, saved };
}
const request = (body: unknown) => new Request("http://localhost/api/projects/p1/documents", {
  method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
});
const context = { params: Promise.resolve({ id: "p1" }) };

const scaleElement = (metadata: Record<string, string | number>) => [{
  id: "e1", type: "other" as const, name: "Échelle à confirmer", position: { x: 0, y: 0 },
  confidence: 1, metadata: { status: "requires_user_resolution", kind: "page-scale", ...metadata },
}];

test("le constat d'échelle porte de quoi agir : le document, la page et le minimum prouvé", () => {
  const [finding] = unresolvedScaleFindings(scaleElement({
    documentId: "doc-1", page: 2, statedDenominator: 50, minimumDenominator: 55,
    printedSurfaceM2: 376, sheetSurfaceM2: 311.9,
  }));
  assert.equal(finding.code, "PAGE_SCALE_UNCONFIRMED");
  assert.deepEqual(finding.resolution, { kind: "page-scale", documentId: "doc-1", page: 2, statedDenominator: 50, minimumDenominator: 55 });
});

test("sans document rattaché, le constat reste un constat : aucune action qui ne mènerait nulle part", () => {
  const [finding] = unresolvedScaleFindings(scaleElement({
    page: 2, statedDenominator: 50, minimumDenominator: 55, printedSurfaceM2: 376, sheetSurfaceM2: 311.9,
  }));
  assert.equal(finding.code, "PAGE_SCALE_UNCONFIRMED");
  assert.equal(finding.resolution, undefined);
});

test("l'échelle tranchée par l'utilisateur est enregistrée sur la planche", async () => {
  const { patch, saved } = handler([document()]);
  const response = await patch(request({ documents: [{ id: "doc-1", scaleDenominator: 119 }] }), context);
  assert.equal(response.status, 200);
  assert.equal(saved[0][0].scaleDenominator, 119);
  assert.equal(saved[0][0].confirmedByUser, true, "c'est une décision humaine, pas une devinette");
});

test("une échelle hors de ce qu'un plan d'architecture peut être n'est pas enregistrée", async () => {
  for (const value of [1, MAX_SCALE_DENOMINATOR + 1, "cent", Number.NaN]) {
    const { patch, saved } = handler([document()]);
    await patch(request({ documents: [{ id: "doc-1", scaleDenominator: value }] }), context);
    assert.equal(saved[0][0].scaleDenominator, undefined, `refusé : ${String(value)}`);
  }
});

test("null retire l'échelle et rend la main au cartouche", async () => {
  const { patch, saved } = handler([document({ scaleDenominator: 119 })]);
  await patch(request({ documents: [{ id: "doc-1", scaleDenominator: null }] }), context);
  assert.equal(saved[0][0].scaleDenominator, undefined);
});

test("la reconstruction lit la planche à l'échelle décidée, pas à celle du cartouche", async () => {
  const { createRebuildProjectHandler } = await import("../src/lib/projects/project-rebuild-handler.ts");
  const seen: Array<number | undefined> = [];
  const documents = [document({ confirmedByUser: true, viewId: "p2", scaleDenominator: 119, pageType: "plan_architectural" })];
  const rebuild = createRebuildProjectHandler({
    requireUser: async () => USER,
    getProject: async () => project(documents),
    getFile: async () => Buffer.from([1, 2, 3]),
    analyze: async () => { throw new Error("aucune analyse payante attendue"); },
    readPdfVector: async (input) => { seen.push(input.scaleDenominator); throw new Error("lecture interrompue : seule l'échelle transmise est testée"); },
    savePlan: async () => undefined,
    saveDocuments: async () => undefined,
  });
  await rebuild(new Request("http://localhost/"), context, { allowAi: false });
  assert.deepEqual(seen, [119], "l'échelle du document est transmise telle quelle à la lecture");
});

test("l'échelle survit à l'aller-retour d'enregistrement du projet", async () => {
  const { mkdtemp } = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const directory = await mkdtemp(join(tmpdir(), "r3d-scale-"));
  process.env.PROJECTS_DIR = directory;
  const { createFileProjectStore } = await import("../src/lib/projects/project-store.ts");
  const store = createFileProjectStore(directory);
  const created = await store.create({ userId: "u1", name: "Villa", sourceType: "plan-analysis" });
  await store.saveDocumentsIfOwned(created.id, "u1", [document({ projectId: created.id, scaleDenominator: 119 })]);
  const reloaded = await store.getForUser(created.id, "u1");
  assert.equal(reloaded?.documents[0].scaleDenominator, 119,
    "une décision d'utilisateur enregistrée puis relue en silence serait pire que pas de décision du tout");
});
