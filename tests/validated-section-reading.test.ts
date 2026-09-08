import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { validatedSectionReading } from "../src/lib/architecture/validated-section-reading.ts";
import { crossCheckVerticalConstraints, EMPTY_CONSTRAINTS } from "../src/lib/architecture/vertical-constraints.ts";
import { inspectRebuildAiUsage } from "../src/lib/projects/rebuild-preflight.ts";
import { createRebuildPreflightHandler } from "../src/lib/projects/rebuild-preflight-handler.ts";
import { readPageEnrichment } from "../src/lib/architecture/dossier-marks-reader.ts";
import { readVectorPlanPage } from "../src/lib/plan-import/pdf-vector-plan.ts";
import { associateAltitudes, elevationLevelsOf } from "../src/lib/architecture/document-marks.ts";
import type { ArchitectureAnalysis } from "../src/lib/architecture/architecture-analysis.ts";
import type { ProjectDocument } from "../src/lib/projects/project-document.ts";

const document = { id: "section", filename: "Coupe.pdf", type: "section", createdAt: "2026-01-01" } as ProjectDocument;
const measure = { value: 3, origin: "section" as const, confidence: 0.92, documentId: document.id, documentName: document.filename };
const architecture: ArchitectureAnalysis = { generatedAt: "2026-01-02", sections: [{ documentId: document.id, documentName: document.filename, confidence: 0.9, levels: [{ level: "0", floorElevation: 0, ceilingHeight: 3 }], openings: [] }], elevations: [], contributions: [], constraints: { ...EMPTY_CONSTRAINTS, levelHeights: { "0": measure }, floorElevations: { "0": { ...measure, value: 0 } } } };

test("reuse requires a current documentary source and resolved reliable data; missing new levels retain fallback", () => {
  const before = structuredClone(architecture);
  assert.deepEqual(validatedSectionReading(architecture, [document], document, ["0"]), architecture.sections[0]);
  assert.equal(validatedSectionReading(architecture, [document], document, ["0", "1"]), null);
  assert.equal(validatedSectionReading(architecture, [document], document, ["0", "roof_terrace"]), null);
  assert.equal(validatedSectionReading(architecture, [], document, ["0"]), null);
  for (const change of [
    (a: ArchitectureAnalysis) => { a.sections[0].confidence = 0.2; },
    (a: ArchitectureAnalysis) => { a.constraints.levelHeights["0"].confidence = 0.2; },
    (a: ArchitectureAnalysis) => { a.constraints.levelHeights["0"].origin = "default"; },
    (a: ArchitectureAnalysis) => { a.constraints.floorElevations = {}; },
    (a: ArchitectureAnalysis) => { a.generatedAt = "2025-01-01"; },
    (a: ArchitectureAnalysis) => { a.constraints.inconsistencies = [{ id: "x", label: "x", planValue: 3, documentValue: 4, unit: "m", documentId: "section", documentName: "Coupe.pdf", resolution: "confirm", detail: "Unresolved" }]; },
  ]) {
    const a = structuredClone(architecture); change(a);
    assert.equal(validatedSectionReading(a, [document], document, ["0"]), null);
  }
  assert.deepEqual(architecture, before);
});

const projectPath = process.env.R3D_SECTION_PROJECT;
const project = projectPath ? JSON.parse(readFileSync(projectPath, "utf8")) : null;
const real = { skip: !projectPath };
const getFile = async (id: string) => new Uint8Array(readFileSync(join(process.cwd(), "data/project-documents", project.userId, project.id, id))).buffer;
const deps = () => ({ documents: project.documents, getFile, readPdfVector: readVectorPlanPage, readPageMarks: readPageEnrichment, documentReadingConfigured: true });
const bb = () => project.documents.find((d: ProjectDocument) => d.type === "section" && d.viewId === "p7");
let after: Awaited<ReturnType<typeof inspectRebuildAiUsage>>;

test("real PDFs: B-B has no slab altitude; reuse removes only B-B from preflight, never terrace p.5", real, async () => {
  const before = structuredClone(project);
  const d = bb();
  const read = await readPageEnrichment({ bytes: await getFile(d.sourceDocumentId), pageNumber: 7, documentId: d.id, documentName: d.filename, pageType: d.pageType });
  assert.deepEqual([...new Set(read.altitudes.map(m => m.altitude))].sort((a,b)=>a-b), [0, 0.2, 5.65, 6.85, 8.5]);
  const knownSlabs = project.architecture.enrichment.altitudes.filter((m: { element: string }) => m.element === "slab").map((m: { altitude: number }) => m.altitude);
  assert.deepEqual(elevationLevelsOf(associateAltitudes(read.altitudes, ["0", "1"], { knownSlabs }), 0.25), []);
  const prior = await inspectRebuildAiUsage(deps());
  assert.equal(prior.needsAi.length, 2);
  assert.ok(prior.needsAi.some(n => n.documentId === d.id));
  after = await inspectRebuildAiUsage({ ...deps(), architecture: project.architecture });
  assert.deepEqual(after.needsAi, prior.needsAi.filter(n => n.documentId !== d.id));
  assert.equal(after.needsAi.length, 1);
  assert.match(after.needsAi[0].label, /p\.5.*terrasse/i);
  assert.equal(after.local, prior.local + 1);
  assert.deepEqual(project, before);
});

test("real saved cross-check: reuse preserves A-A priority, B-B discrepancies and every existing constraint", real, () => {
  const before = structuredClone(project);
  const reused = validatedSectionReading(project.architecture, project.documents, bb(), ["0", "1", "roof_terrace"]);
  assert.ok(reused);
  const a = project.architecture;
  const levels = ["0", "1"].map(level => ({ level, name: level === "0" ? "RDC" : "Étage 1", height: 2.5, heightKnown: false, habitable: true }));
  const original = crossCheckVerticalConstraints({ levels, sections: a.sections, elevations: a.elevations });
  const result = crossCheckVerticalConstraints({ levels, sections: a.sections.map((s: { documentId: string }) => s.documentId === reused.documentId ? reused : s), elevations: a.elevations });
  assert.deepEqual(result, original);
  assert.equal(result.levelHeights["0"].value, 4.2);
  assert.equal(result.levelHeights["1"].value, 3.2);
  assert.equal(result.floorElevations["1"].value, 4.65);
  assert.equal(result.totalHeight!.value, 8.5);
  assert.equal(result.inconsistencies.length, 2);
  assert.deepEqual(project, before);
});

test("preflight HTTP handler passes saved provenance to the shared decision", real, async () => {
  const handler = createRebuildPreflightHandler({ ...deps(), requireUser: async () => ({ userId: project.userId }) as never, getProject: async () => project, getFile: async ({ documentId }) => Buffer.from(await getFile(documentId)), documentReadingConfigured: () => true });
  const response = await handler(new Request("http://localhost/preflight"), { params: Promise.resolve({ id: project.id }) });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), after);
});
