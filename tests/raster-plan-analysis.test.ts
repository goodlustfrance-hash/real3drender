import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import { RASTER_ANALYSIS_MAX_EDGE, normalizeRasterForAnalysis } from "../src/lib/plan-import/raster-normalization.ts";
import { OpenRouterPlanAnalysisProvider } from "../src/lib/plan-analysis-provider.ts";
import { PlanAnalysisError, PlanAnalysisService } from "../src/lib/plan-analysis-service.ts";
import { setPlanAnalysisCallSink, type PlanAnalysisCallRecord } from "../src/lib/plan-analysis-call.ts";
import { createRebuildProjectHandler } from "../src/lib/projects/project-rebuild-handler.ts";
import { startRebuildJob } from "../src/lib/projects/rebuild-job.ts";
import { createFileJobStore } from "../src/lib/jobs/job-store.ts";
import { reconstructBuilding } from "../src/lib/building/reconstruct.ts";
import type { ProjectPlan } from "../src/types/index.ts";
import type { ProjectDocument } from "../src/lib/projects/project-document.ts";
import { withEnv, withMockedFetch, jsonResponse } from "./helpers/fetch-mock.ts";

// IMPORT D'UN PLAN RASTER (ticket « IMPORT IMAGE RASTER FIABLE »). Aucun appel réseau réel : fetch
// est remplacé, la clé est factice, et les réponses du fournisseur sont simulées.
const FAKE_API_KEY = "sk-or-test-raster-fake-key-never-sent";

/** Un plan dessiné (traits noirs sur blanc) de la taille de la capture réelle : 3000×2121. */
async function drawnPlan(width = 3000, height = 2121, format: "png" | "jpeg" = "png"): Promise<Buffer> {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect x="${width * 0.1}" y="${height * 0.1}" width="${width * 0.8}" height="${height * 0.8}" fill="none" stroke="#000" stroke-width="12"/><line x1="${width / 2}" y1="${height * 0.1}" x2="${width / 2}" y2="${height * 0.9}" stroke="#000" stroke-width="8"/></svg>`;
  const image = sharp({ create: { width, height, channels: 3, background: "#ffffff" } }).composite([{ input: Buffer.from(svg) }]);
  return format === "png" ? image.png().toBuffer() : image.jpeg().toBuffer();
}

/** Un PDF d'une page portant le même dessin (rectangle et refend), écrit à la main. */
function drawnPdf(): ArrayBuffer {
  const content = "8 w 84 60 674 475 re S 421 60 m 421 535 l S";
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 842 595] /Contents 4 0 R >>",
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
  ];
  let body = "%PDF-1.4\n";
  const offsets: number[] = [];
  objects.forEach((object, index) => { offsets.push(body.length); body += `${index + 1} 0 obj\n${object}\nendobj\n`; });
  const xref = body.length;
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((offset) => `${String(offset).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  const bytes = new TextEncoder().encode(body);
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}

const toArrayBuffer = (buffer: Buffer) => buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength) as ArrayBuffer;

// Maison de 10 × 8 m, un refend, une porte, une fenêtre : la même réponse sert au PDF et au PNG.
const GEOMETRY = {
  unit: "m",
  levels: [{ id: "level-0", name: "RDC", index: 0, elevationZ: 0, height: 2.7, unit: "m" }],
  rooms: [
    { id: "room-1", position: { x: 2.5, y: 4 }, polygon: [{ x: 0, y: 0 }, { x: 5, y: 0 }, { x: 5, y: 8 }, { x: 0, y: 8 }], confidence: 0.9 },
    { id: "room-2", position: { x: 7.5, y: 4 }, polygon: [{ x: 5, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 8 }, { x: 5, y: 8 }], confidence: 0.9 },
  ],
  walls: [
    { id: "wall-1", start: { x: 0, y: 0 }, end: { x: 10, y: 0 }, height: 2.7, baseElevationZ: 0, confidence: 0.9 },
    { id: "wall-2", start: { x: 10, y: 0 }, end: { x: 10, y: 8 }, height: 2.7, baseElevationZ: 0, confidence: 0.9 },
    { id: "wall-3", start: { x: 10, y: 8 }, end: { x: 0, y: 8 }, height: 2.7, baseElevationZ: 0, confidence: 0.9 },
    { id: "wall-4", start: { x: 0, y: 8 }, end: { x: 0, y: 0 }, height: 2.7, baseElevationZ: 0, confidence: 0.9 },
    { id: "wall-5", start: { x: 5, y: 0 }, end: { x: 5, y: 8 }, height: 2.7, baseElevationZ: 0, confidence: 0.9 },
  ],
  openings: [
    { id: "opening-1", hostWallId: "wall-1", positionOnWall: 0.25, width: 0.9, height: 2.1, elevationZ: 0, levelId: "level-0", confidence: 0.9 },
    { id: "opening-2", hostWallId: "wall-3", positionOnWall: 0.5, width: 1.2, height: 1.2, elevationZ: 0.9, levelId: "level-0", confidence: 0.9 },
  ],
};
const SEMANTIC = {
  rooms: [{ id: "room-1", name: "Séjour", type: "living", confidence: 0.85 }, { id: "room-2", name: "Chambre", type: "bedroom", confidence: 0.85 }],
  openings: [{ id: "opening-1", semanticType: "door" }, { id: "opening-2", semanticType: "window" }],
  detectedElements: [],
  confidence: 0.85,
};

/** Fournisseur simulé : répond selon la PHASE demandée (nom du schéma), jamais selon l'ordre. */
function providerMock(options: { geometry?: unknown; semantic?: unknown; fail?: () => never | Response } = {}) {
  const bodies: Array<Record<string, unknown>> = [];
  const impl = (async (_url: string | URL, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
    bodies.push(body);
    if (options.fail) return options.fail();
    const schema = (body.response_format as { json_schema?: { name?: string } } | undefined)?.json_schema?.name;
    const content = schema === "project_plan_semantic_enrichment" ? (options.semantic ?? SEMANTIC) : (options.geometry ?? GEOMETRY);
    return jsonResponse(200, { choices: [{ message: { content: JSON.stringify(content) }, finish_reason: "stop" }], usage: { prompt_tokens: 1800, completion_tokens: 900, cost: 0.0042 } });
  }) as typeof fetch;
  return { impl, bodies };
}

async function withRecords<T>(run: (records: PlanAnalysisCallRecord[]) => Promise<T>): Promise<T> {
  const records: PlanAnalysisCallRecord[] = [];
  const previous = setPlanAnalysisCallSink((record) => records.push(record));
  try { return await run(records); } finally { setPlanAnalysisCallSink(previous); }
}

const textOf = (body: Record<string, unknown>) => ((body.messages as Array<{ content: Array<{ type: string; text?: string }> }>)[0].content.find((part) => part.type === "text")?.text ?? "");
const imageOf = (body: Record<string, unknown>) => (body.messages as Array<{ content: Array<{ type: string; image_url?: { url: string } }> }>)[0].content.find((part) => part.type === "image_url")!.image_url!.url;

test("une capture 3000×2121 est ramenée à la résolution d'analyse, ratio conservé, sans alpha et de façon déterministe", async () => {
  const original = await drawnPlan();
  const first = await normalizeRasterForAnalysis(new Uint8Array(original));
  const second = await normalizeRasterForAnalysis(new Uint8Array(original));
  assert.equal(first.width, RASTER_ANALYSIS_MAX_EDGE);
  assert.equal(first.height, 1448);
  assert.ok(Math.abs(first.width / first.height - 3000 / 2121) < 0.002, "le ratio est conservé");
  assert.equal(first.originalWidth, 3000);
  assert.equal(first.originalHeight, 2121);
  assert.equal(first.resized, true);
  assert.equal(first.mimeType, "image/png");
  assert.equal(Buffer.compare(Buffer.from(first.bytes), Buffer.from(second.bytes)), 0, "mêmes octets en entrée, mêmes octets en sortie");
  const metadata = await sharp(first.bytes).metadata();
  assert.equal(metadata.width, 2048);
  assert.equal(metadata.hasAlpha, false);
});

test("une petite image n'est jamais agrandie, une transparence est aplatie, une orientation EXIF est appliquée", async () => {
  const small = await normalizeRasterForAnalysis(new Uint8Array(await drawnPlan(800, 600)));
  assert.deepEqual([small.width, small.height, small.resized], [800, 600, false]);

  const transparent = await sharp({ create: { width: 400, height: 300, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } }).png().toBuffer();
  const flattened = await normalizeRasterForAnalysis(new Uint8Array(transparent));
  const pixel = await sharp(flattened.bytes).raw().toBuffer();
  assert.equal((await sharp(flattened.bytes).metadata()).hasAlpha, false);
  assert.deepEqual([...pixel.subarray(0, 3)], [255, 255, 255], "le fond transparent devient blanc, pas noir");

  const portrait = await sharp(await drawnPlan(300, 200, "jpeg")).withMetadata({ orientation: 6 }).jpeg().toBuffer();
  const oriented = await normalizeRasterForAnalysis(new Uint8Array(portrait));
  assert.deepEqual([oriented.width, oriented.height, oriented.originalWidth, oriented.originalHeight], [200, 300, 200, 300]);
});

test("l'analyse reçoit la copie normalisée ; chaque requête est journalisée sans clé, image ni contenu", async () => {
  const png = await drawnPlan();
  const { impl, bodies } = providerMock();
  const printed: string[] = [];
  const originalLog = console.log;
  await withRecords(async (records) => {
    console.log = (...args: unknown[]) => { printed.push(args.map(String).join(" ")); };
    try {
      await withEnv({ OPENROUTER_API_KEY: FAKE_API_KEY }, () => withMockedFetch(impl, () => new OpenRouterPlanAnalysisProvider().analyze({ bytes: toArrayBuffer(png), mimeType: "image/png", filename: "nighty-rdc.png" })));
    } finally { console.log = originalLog; }
    assert.equal(bodies.length, 2, "une géométrie, une sémantique");
    const sent = await sharp(Buffer.from(imageOf(bodies[0]).split(",")[1], "base64")).metadata();
    assert.deepEqual([sent.width, sent.height], [2048, 1448]);
    assert.deepEqual(records.map((record) => [record.phase, record.attempt ?? null, record.strategy, record.outcome]), [["geometry", 1, "initial", "ok"], ["semantic", null, "initial", "ok"]]);
    for (const record of records) {
      assert.equal(record.provider, "openrouter");
      assert.equal(typeof record.model, "string");
      assert.equal(typeof record.durationMs, "number");
      assert.deepEqual([record.image.width, record.image.height, record.image.originalWidth, record.image.originalHeight, record.image.normalized], [2048, 1448, 3000, 2121, true]);
      assert.ok(record.image.bytes > 0);
      assert.equal(record.costUsd, 0.0042);
      assert.equal(record.promptTokens, 1800);
    }
    const everything = JSON.stringify(records) + printed.join("\n");
    assert.equal(everything.includes(FAKE_API_KEY), false, "aucune clé dans les journaux");
    assert.equal(everything.includes("base64"), false, "aucune image dans les journaux");
    assert.equal(everything.includes("Séjour"), false, "aucun contenu de réponse dans les journaux");
  });
});

test("un délai dépassé remonte en PROVIDER_TIMEOUT avec sa phase et sa tentative, sans nouvel essai", async () => {
  const png = await drawnPlan(1200, 900);
  const { impl, bodies } = providerMock({ fail: () => { throw new DOMException("The operation was aborted due to timeout", "TimeoutError"); } });
  await withRecords(async (records) => {
    const error = await withEnv({ OPENROUTER_API_KEY: FAKE_API_KEY, PLAN_ANALYSIS_TIMEOUT_MS: "120000" }, () => withMockedFetch(impl, () =>
      new PlanAnalysisService(() => new OpenRouterPlanAnalysisProvider()).analyze({ file: new File([new Uint8Array(png)], "plan.png", { type: "image/png" }) }).then(() => null, (caught: unknown) => caught)));
    assert.ok(error instanceof PlanAnalysisError);
    assert.equal(error.code, "PROVIDER_TIMEOUT");
    assert.equal(error.details?.phase, "geometry");
    assert.equal(error.details?.attempt, 1);
    assert.equal(error.details?.timeoutMs, 120000);
    assert.deepEqual([error.details?.imageWidth, error.details?.imageHeight], [1200, 900]);
    assert.equal(bodies.length, 1, "un timeout n'est jamais retenté");
    assert.equal(records[0].outcome, "timeout");
  });
});

test("un refus HTTP remonte en PROVIDER_FAILED avec le statut et le code du fournisseur, jamais son message", async () => {
  const png = await drawnPlan(1200, 900);
  const { impl, bodies } = providerMock({ fail: () => jsonResponse(429, { error: { code: 429, message: "Rate limit exceeded for key sk-or-leaked" } }) });
  await withRecords(async (records) => {
    const error = await withEnv({ OPENROUTER_API_KEY: FAKE_API_KEY }, () => withMockedFetch(impl, () =>
      new PlanAnalysisService(() => new OpenRouterPlanAnalysisProvider()).analyze({ file: new File([new Uint8Array(png)], "plan.png", { type: "image/png" }) }).then(() => null, (caught: unknown) => caught)));
    assert.ok(error instanceof PlanAnalysisError);
    assert.equal(error.code, "PROVIDER_FAILED");
    assert.equal(error.details?.httpStatus, 429);
    assert.equal(error.details?.providerCode, "429");
    assert.equal(bodies.length, 1);
    assert.equal(JSON.stringify(records).includes("Rate limit"), false);
    assert.equal(JSON.stringify(error.details).includes("sk-or-leaked"), false);
  });
});

test("une géométrie invalide : une seule reprise, avec une instruction de réparation, puis INVALID_RESULT", async () => {
  const png = await drawnPlan(1200, 900);
  const { impl, bodies } = providerMock({ geometry: { unit: "m", rooms: [], walls: [], openings: [] } });
  await withRecords(async (records) => {
    const error = await withEnv({ OPENROUTER_API_KEY: FAKE_API_KEY }, () => withMockedFetch(impl, () =>
      new PlanAnalysisService(() => new OpenRouterPlanAnalysisProvider()).analyze({ file: new File([new Uint8Array(png)], "plan.png", { type: "image/png" }) }).then(() => null, (caught: unknown) => caught)));
    assert.ok(error instanceof PlanAnalysisError);
    assert.equal(error.code, "INVALID_RESULT");
    assert.equal(bodies.length, 2, "une lecture, une seule reprise, aucune phase sémantique");
    assert.deepEqual(records.map((record) => [record.phase, record.attempt, record.strategy]), [["geometry", 1, "initial"], ["geometry", 2, "repair"]]);
    assert.equal(textOf(bodies[0]).includes("REPRISE CONTRÔLÉE"), false);
    assert.equal(textOf(bodies[1]).includes("REPRISE CONTRÔLÉE"), true, "la reprise n'est pas la même demande répétée");
  });
});

test("la reconstruction garde la cause exacte d'un plan illisible, jusque dans le job", async () => {
  const document: ProjectDocument = { id: "rdc", projectId: "projet", filename: "nighty-rdc.png", mimeType: "image/png", byteSize: 10, type: "floor_plan", level: 0, order: 0, confirmedByUser: true, confidence: 1, source: "user", analysisStatus: "pending", createdAt: "2026-09-13T00:00:00.000Z" };
  const handler = createRebuildProjectHandler({
    requireUser: async () => ({ userId: "u1" }) as never,
    getProject: async () => ({ id: "projet", documents: [document] }),
    getFile: async () => Buffer.from([137, 80, 78, 71]),
    analyze: async () => { throw new PlanAnalysisError("PROVIDER_TIMEOUT", "Le fournisseur a dépassé le délai autorisé.", { phase: "geometry", attempt: 1, durationMs: 120004, timeoutMs: 120000, imageWidth: 2048, imageHeight: 1448 }); },
    savePlan: async () => undefined,
    saveDocuments: async () => undefined,
  });
  const originalLog = console.log;
  console.log = () => {};
  let response: Response;
  try { response = await handler(new Request("http://local", { method: "POST" }), { params: Promise.resolve({ id: "projet" }) }); }
  finally { console.log = originalLog; }
  const body = await response.json();
  assert.equal(response.status, 502);
  assert.equal(body.code, "REBUILD_LEVELS_UNREADABLE");
  assert.deepEqual(body.causes, [{ documentId: "rdc", filename: "nighty-rdc.png", code: "PROVIDER_TIMEOUT", phase: "geometry", attempt: 1, durationMs: 120004, timeoutMs: 120000, imageWidth: 2048, imageHeight: 1448 }]);

  const dir = await mkdtemp(join(tmpdir(), "rebuild-cause-"));
  try {
    const store = createFileJobStore<Parameters<typeof startRebuildJob>[0]["store"] extends { create: (p: { payload: infer P }) => unknown } ? P : never>(dir);
    const { job } = await startRebuildJob({ store: store as never, user: { userId: "u1" } as never, projectId: "projet", runner: { run: async () => Response.json(body, { status: 502 }) } });
    let stored = await store.get({ userId: "u1", projectId: "projet", jobId: job.id });
    for (let i = 0; i < 50 && stored?.status !== "failed"; i++) { await new Promise((resolve) => setTimeout(resolve, 20)); stored = await store.get({ userId: "u1", projectId: "projet", jobId: job.id }); }
    assert.equal(stored?.status, "failed");
    assert.equal(stored?.errorCode, "REBUILD_LEVELS_UNREADABLE", "le code fonctionnel est conservé");
    assert.equal((stored?.payload as { cause?: { code: string } }).cause?.code, "PROVIDER_TIMEOUT", "la cause interne est inspectable");
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test("le même plan fourni en PDF et en PNG aboutit au même modèle architectural intermédiaire", async () => {
  const strip = (plan: ProjectPlan) => ({ walls: plan.walls, doors: plan.doors, windows: plan.windows, openings: plan.openings, rooms: plan.rooms, levels: plan.levels, unit: plan.unit });
  const read = async (input: { bytes: ArrayBuffer; mimeType: string; filename: string; page?: number }) => {
    const { impl } = providerMock();
    return withRecords(async (records) => ({
      plan: await withEnv({ OPENROUTER_API_KEY: FAKE_API_KEY }, () => withMockedFetch(impl, () => new OpenRouterPlanAnalysisProvider().analyze(input))),
      records,
    }));
  };
  const fromPng = await read({ bytes: toArrayBuffer(await drawnPlan()), mimeType: "image/png", filename: "plan.png" });
  const fromPdf = await read({ bytes: drawnPdf(), mimeType: "application/pdf", filename: "plan.pdf", page: 1 });
  assert.equal(fromPng.records[0].image.normalized, true);
  assert.equal(fromPdf.records[0].image.normalized, false, "une page PDF part exactement comme avant");
  assert.deepEqual(strip(fromPng.plan), strip(fromPdf.plan));
  const pngBuilding = reconstructBuilding(fromPng.plan).building!;
  const pdfBuilding = reconstructBuilding(fromPdf.plan).building!;
  assert.deepEqual(pngBuilding.stages.map((stage) => stage.summary), pdfBuilding.stages.map((stage) => stage.summary));
  assert.equal(pngBuilding.validation.ok, pdfBuilding.validation.ok);
  assert.equal(pngBuilding.slabs.length, pdfBuilding.slabs.length);
});
