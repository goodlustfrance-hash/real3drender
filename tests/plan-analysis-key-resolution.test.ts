import assert from "node:assert/strict";
import test from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import type { ProjectDocument } from "../src/lib/projects/project-document.ts";

// RÉSOLUTION DE LA CONFIGURATION « plan-analysis » POUR UN UTILISATEUR (ticket « LE JOB DE
// RECONSTRUCTION NE VOIT PAS LA CLÉ IA DU COMPTE »). Aucun appel réseau : fetch est simulé, les clés
// sont factices, la configuration vit dans un fichier temporaire propre à ce test.
const dir = mkdtempSync(join(tmpdir(), "plan-analysis-keys-"));
process.env.PROVIDER_CONFIG_PATH = join(dir, "provider-config.json");
process.env.AUTH_SESSION_SECRET = "test-only-secret-for-provider-config-encryption-0123456789";
process.env.PLAN_ANALYSIS_PROVIDER = "openrouter";
delete process.env.OPENROUTER_API_KEY;
delete process.env.OPENAI_API_KEY;

const store = await import("../src/lib/ai-guard/provider-config-store.ts");
const { resolvePlanAnalysis, describePlanAnalysisKeySource, getPlanAnalysisProvider } = await import("../src/lib/plan-analysis-provider.ts");
const { PlanAnalysisError, PlanAnalysisService } = await import("../src/lib/plan-analysis-service.ts");
const { createRebuildProjectHandler } = await import("../src/lib/projects/project-rebuild-handler.ts");
const { createRebuildJobStartHandler } = await import("../src/lib/projects/rebuild-job-handler.ts");
const { createFileJobStore } = await import("../src/lib/jobs/job-store.ts");
const { createRebuildPreflightHandler } = await import("../src/lib/projects/rebuild-preflight-handler.ts");

const PERSONAL_KEY = "sk-or-personal-key-of-owner-FAKE";
const OTHER_PERSONAL_KEY = "sk-or-personal-key-of-someone-else-FAKE";
const PLATFORM_KEY = "sk-or-platform-key-FAKE";
const IMAGE_ONLY_KEY = "sk-or-image-render-only-FAKE";

test.after(() => rmSync(dir, { recursive: true, force: true }));

test("clé personnelle plan-analysis → fournisseur résolu avec la clé du compte", () => {
  store.setPersonalProviderConfig("owner", "plan-analysis", "openrouter", PERSONAL_KEY);
  const resolution = resolvePlanAnalysis("owner");
  assert.equal(resolution.configured?.provider, "openrouter");
  assert.equal(resolution.keySource, "personal");
  assert.equal(resolution.apiKey, PERSONAL_KEY);
  assert.deepEqual(describePlanAnalysisKeySource("owner"), { capability: "plan-analysis", provider: "openrouter", keySource: "personal" });
});

test("sans clé personnelle, la clé plateforme est utilisée ; sans aucune, PROVIDER_NOT_CONFIGURED", async () => {
  assert.equal(resolvePlanAnalysis("nobody").keySource, "none");
  assert.equal(getPlanAnalysisProvider("nobody"), null);
  const error = await new PlanAnalysisService().analyze({ file: new File([new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 0])], "plan.png", { type: "image/png" }), userId: "nobody" }).then(() => null, (caught: unknown) => caught);
  assert.ok(error instanceof PlanAnalysisError);
  assert.equal(error.code, "PROVIDER_NOT_CONFIGURED");

  store.setPlatformProviderConfig("plan-analysis", "openrouter", PLATFORM_KEY, "admin");
  try {
    const resolution = resolvePlanAnalysis("nobody");
    assert.equal(resolution.keySource, "platform");
    assert.equal(resolution.apiKey, PLATFORM_KEY);
    assert.equal(resolvePlanAnalysis("owner").keySource, "personal", "la clé personnelle reste prioritaire");
  } finally {
    store.clearPlatformProviderConfig("plan-analysis", "admin");
  }
});

test("une clé personnelle d'une AUTRE capacité n'est jamais utilisée pour l'analyse de plan", () => {
  store.setPersonalProviderConfig("renderer", "image-render", "openrouter", IMAGE_ONLY_KEY);
  const resolution = resolvePlanAnalysis("renderer");
  assert.equal(resolution.keySource, "none");
  assert.equal(resolution.apiKey, null);
  assert.equal(getPlanAnalysisProvider("renderer"), null);
});

test("le job de reconstruction analyse avec la clé du PROPRIÉTAIRE du projet, sans contexte implicite, et ne la journalise jamais", async () => {
  store.setPersonalProviderConfig("intruder", "plan-analysis", "openrouter", OTHER_PERSONAL_KEY);
  const png = await sharp({ create: { width: 80, height: 60, channels: 3, background: "#ffffff" } }).png().toBuffer();
  const document: ProjectDocument = { id: "rdc", projectId: "p", filename: "nighty-rdc.png", mimeType: "image/png", byteSize: png.length, type: "floor_plan", level: 0, order: 0, confirmedByUser: true, confidence: 1, source: "user", analysisStatus: "pending", createdAt: "2026-09-13T00:00:00.000Z" };
  // requireUser NE pose PAS de contexte implicite : c'est la situation mesurée dans le job Next.
  const requireUser = async () => ({ userId: "owner", email: "owner@local" });
  const projectOwners: string[] = [];
  const rebuild = createRebuildProjectHandler({
    requireUser: requireUser as never,
    getProject: async (_id: string, userId: string) => { projectOwners.push(userId); return { id: "p", documents: [document] } as never; },
    getFile: async () => png,
    analyze: (file: File, page?: number, userId?: string) => new PlanAnalysisService().analyze({ file, ...(page ? { page } : {}), ...(userId ? { userId } : {}) }),
    savePlan: async () => undefined,
    saveDocuments: async () => undefined,
  } as never);
  const jobs = createFileJobStore(join(dir, "jobs"));
  const POST = createRebuildJobStartHandler({
    requireUser: requireUser as never, jobs: jobs as never, projectExists: async () => true,
    runner: { run: ({ projectId, onProgress, allowAi }) => rebuild(new Request("http://rebuild.local", { method: "POST" }), { params: Promise.resolve({ id: projectId }) }, { onProgress, allowAi }) },
  });

  const authorizations: string[] = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (_url: string | URL, init?: RequestInit) => {
    authorizations.push(String((init?.headers as Record<string, string>).Authorization));
    return new Response(JSON.stringify({ error: { code: 503 } }), { status: 503 });
  }) as typeof fetch;
  const printed: string[] = [];
  const originalLog = console.log;
  console.log = (...args: unknown[]) => { printed.push(args.map(String).join(" ")); };
  let job: Awaited<ReturnType<typeof jobs.get>> = null;
  try {
    const started = await (await POST(new Request("http://x", { method: "POST", body: JSON.stringify({ allowAi: true }) }), { params: Promise.resolve({ id: "p" }) })).json();
    for (let i = 0; i < 100; i++) {
      await new Promise((resolve) => setTimeout(resolve, 20));
      job = await jobs.get({ userId: "owner", projectId: "p", jobId: started.job.id });
      if (job?.status === "failed" || job?.status === "completed") break;
    }
  } finally {
    globalThis.fetch = originalFetch;
    console.log = originalLog;
  }
  assert.deepEqual([...new Set(projectOwners)], ["owner"], "le projet est lu pour son propriétaire");
  assert.ok(authorizations.length >= 1, "le fournisseur est réellement appelé : la clé a été trouvée");
  assert.ok(authorizations.every((header) => header === `Bearer ${PERSONAL_KEY}`), "c'est la clé du propriétaire, jamais celle d'un autre compte");
  assert.equal((job?.payload as { cause?: { code: string } }).cause?.code, "PROVIDER_FAILED", "l'échec simulé (503) vient du fournisseur, pas d'une clé introuvable");
  const resolutionLine = printed.find((line) => line.includes("\"plan_analysis_key_resolution\""));
  assert.ok(resolutionLine, "la résolution est journalisée");
  const resolution = JSON.parse(resolutionLine!);
  assert.deepEqual([resolution.userId, resolution.capability, resolution.provider, resolution.keySource], ["owner", "plan-analysis", "openrouter", "personal"]);
  const everything = printed.join("\n");
  for (const secret of [PERSONAL_KEY, OTHER_PERSONAL_KEY, PLATFORM_KEY, IMAGE_ONLY_KEY, "Bearer", "Authorization"]) {
    assert.equal(everything.includes(secret), false, `aucun « ${secret} » dans les journaux`);
  }
});

test("le préflight expose la même provenance de clé pour le propriétaire, sans jamais la clé", async () => {
  const preflight = createRebuildPreflightHandler({
    requireUser: async () => ({ userId: "owner", email: "owner@local" }) as never,
    getProject: async () => ({ id: "p", documents: [] }),
    getFile: async () => null,
    documentReadingConfigured: () => false,
    analysisProvider: (userId: string) => describePlanAnalysisKeySource(userId),
  });
  const body = await (await preflight(new Request("http://local"), { params: Promise.resolve({ id: "p" }) })).json();
  assert.deepEqual(body.analysisProvider, { capability: "plan-analysis", provider: "openrouter", keySource: "personal" });
  assert.equal(JSON.stringify(body).includes(PERSONAL_KEY), false);
});
