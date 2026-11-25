import assert from "node:assert/strict";
import test from "node:test";
import { createVideoGenerationHandler, createVideoListHandler, createVideoJobListHandler, V1_ALLOWED_MODES, V1_ALLOWED_DURATIONS, VIDEO_GENERATION_LIMIT } from "../src/lib/video/video-handler.ts";
import { createRateLimiter } from "../src/lib/ai-guard/rate-limiter.ts";
import { AuthError, EmailNotVerifiedError } from "../src/lib/auth/errors.ts";
import type { AuthenticatedUser } from "../src/lib/auth/users.ts";
import type { VideoGenerationProvider, VideoGenerationResult } from "../src/lib/video/types.ts";
import type { PhotoRedesignProposal } from "../src/lib/projects/project-types.ts";
import type { VideoMetadata, VideoSaveParams } from "../src/lib/video/video-store.ts";
import type { VideoJob, VideoJobCreateParams, VideoJobPatch } from "../src/lib/video/video-job-store.ts";

const USER: AuthenticatedUser = { userId: "user-1", email: "user@example.com" };
const authenticated = async () => USER;
const unauthenticated = async () => { throw new AuthError(); };
const unverified = async () => { throw new EmailNotVerifiedError(); };
const NOOP_LOG = () => {};
const alwaysAllowQuota = async () => ({ allowed: true, used: 1, limit: 999, remaining: 998, period: "2026-01" });
const zeroStorage = async () => 0;

const ORIGINAL_PHOTO = "data:image/jpeg;base64,/9j/aaaa-photo-originale-secrete";
const VERSION_1: PhotoRedesignProposal = { id: "v1", prompt: "salon contemporain", image: "data:image/png;base64,version-1-secrete", createdAt: new Date().toISOString() };
const VERSION_PRODUIT: PhotoRedesignProposal = { id: "v2", prompt: "canapé beige", image: "data:image/png;base64,version-produit-secrete", createdAt: new Date().toISOString(), product: { brandId: "ikea", sku: "SKU-123" } };

function fakeProjects(behavior: "owned-photo" | "owned-plan" | "not-found" = "owned-photo") {
  const projectSnapshot = { sourceType: behavior === "owned-photo" ? "photo" : "plan-analysis", photo: ORIGINAL_PHOTO, photoProposals: [VERSION_1, VERSION_PRODUIT] };
  const getForUserCalls: Array<{ id: string; userId: string }> = [];
  return {
    getForUserCalls,
    projectSnapshot,
    async getForUser(id: string, userId: string) {
      getForUserCalls.push({ id, userId });
      if (behavior === "not-found" || userId !== "user-1") return null;
      return projectSnapshot;
    },
  };
}

function fakeRenders(behavior: "owned" | "not-found" = "owned") {
  const getCalls: Array<{ userId: string; projectId: string; renderId: string }> = [];
  return {
    getCalls,
    async get(params: { userId: string; projectId: string; renderId: string }) {
      getCalls.push(params);
      if (behavior === "not-found" || params.userId !== "user-1") return null;
      return { metadata: { review:{status:"accepted" as const,decidedAt:new Date().toISOString(),reason:"Fixture explicitement vérifiée"}, id: params.renderId, projectId: params.projectId, userId: params.userId, createdAt: new Date().toISOString(), quality: "preview" as const, mimeType: "image/png" }, image: "data:image/png;base64,rendu-secret" };
    },
  };
}

function fakeVideos() {
  const saveCalls: VideoSaveParams[] = [];
  const store = new Map<string, VideoMetadata[]>();
  return {
    saveCalls,
    async save(params: VideoSaveParams) {
      saveCalls.push(params);
      const metadata = { id: `video-${saveCalls.length}`, projectId: params.projectId, userId: params.userId, createdAt: new Date().toISOString(), source: params.source, mode: params.mode, style: params.style, duration: params.duration, format: params.format, prompt: params.prompt, mimeType: "video/mp4", ...(params.providerName ? { providerName: params.providerName } : {}), ...(params.model ? { model: params.model } : {}), ...(params.costUsd !== undefined ? { costUsd: params.costUsd } : {}), ...(params.product ? { product: params.product } : {}) } as unknown as VideoMetadata;
      const key = `${params.userId}:${params.projectId}`;
      store.set(key, [...(store.get(key) ?? []), metadata]);
      return metadata;
    },
    async list(params: { userId: string; projectId: string }) {
      return store.get(`${params.userId}:${params.projectId}`) ?? [];
    },
  };
}

// fakeJobs : capture create()/update() sans jamais exécuter de vrai traitement — ce fichier teste
// UNIQUEMENT le routage HTTP (auth/validation/quota/résolution de source/création de job), jamais
// le comportement du provider (voir video-job-processor.test.ts pour ça).
function fakeJobs() {
  const createCalls: VideoJobCreateParams[] = [];
  const jobs = new Map<string, VideoJob>();
  return {
    createCalls,
    jobs,
    async create(params: VideoJobCreateParams) {
      createCalls.push(params);
      const job: VideoJob = { id: `job-${createCalls.length}`, projectId: params.projectId, userId: params.userId, status: "queued", createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), mode: params.mode, style: params.style, duration: params.duration, format: params.format, source: params.source, ...(params.requestId ? { requestId: params.requestId } : {}) };
      jobs.set(job.id, job);
      return job;
    },
    async findByRequestId(params: { userId: string; projectId: string; requestId: string }) {
      return [...jobs.values()].find((job) => job.userId === params.userId && job.projectId === params.projectId && job.requestId === params.requestId) ?? null;
    },
    async update(key: { userId: string; projectId: string; jobId: string }, patch: VideoJobPatch) {
      const current = jobs.get(key.jobId);
      if (!current) return null;
      const next = { ...current, ...patch, updatedAt: new Date().toISOString() };
      jobs.set(key.jobId, next);
      return next;
    },
    async get(key: { userId: string; projectId: string; jobId: string }) { return jobs.get(key.jobId) ?? null; },
    async list(params: { userId: string; projectId: string }) { return [...jobs.values()].filter((job) => job.userId === params.userId && job.projectId === params.projectId); },
    async sweepStuck() { return []; },
  };
}

// processJob factice : capture l'appel (job/input) SANS exécuter de vrai traitement asynchrone —
// permet de vérifier que le handler HTTP confie bien le bon input résolu au processeur, sans jamais
// dépendre d'un timing réel.
function fakeProcessJob() {
  const calls: Array<{ job: { id: string; userId: string; projectId: string }; input: unknown }> = [];
  return { calls, fn: async (job: { id: string; userId: string; projectId: string }, input: unknown) => { calls.push({ job, input }); } };
}

function providerReturning(result: VideoGenerationResult): () => VideoGenerationProvider { return () => ({ providerName: "openrouter", model: "test-model", async generate() { return result; } }); }

function request(id: string, body: unknown): Request { return new Request(`http://localhost/api/projects/${id}/videos`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }); }
function context(id: string) { return { params: Promise.resolve({ id }) }; }
const alwaysAllow = () => createRateLimiter().rateLimit;

const BODY_PRODUIT_MODE = { source: { kind: "photo", versionId: null }, mode: "produit", style: "cinematique", duration: 5, format: "16:9", prompt: "" };

function baseDeps(overrides: Partial<Parameters<typeof createVideoGenerationHandler>[0]> = {}) {
  const processJob = fakeProcessJob();
  return { requireUser: authenticated, rateLimit: alwaysAllow(), consumeQuota: alwaysAllowQuota, getStorageBytes: zeroStorage, providerFactory: providerReturning({ video: "x" }), log: NOOP_LOG, projects: fakeProjects(), renders: fakeRenders(), videos: fakeVideos(), jobs: fakeJobs(), processJob: processJob.fn, ...overrides };
}

// --- validation de la requête (V1_ALLOWED_MODES/V1_ALLOWED_DURATIONS) -------------------------------

test("V1_ALLOWED_MODES/V1_ALLOWED_DURATIONS reflètent la parcours produit, avant/après et visite ; durées historiques sans catalogue", () => {
  assert.deepEqual([...V1_ALLOWED_MODES].sort(), ["avant-apres", "produit", "visite"]);
  assert.deepEqual([...V1_ALLOWED_DURATIONS].sort((a, b) => a - b), [5, 10]);
});

test("mode non proposé ('materiau', 'publicite') : 400 VIDEO_INVALID_INPUT, aucun job créé", async () => {
  for (const mode of ["materiau", "publicite"]) {
    const jobs = fakeJobs();
    const handler = createVideoGenerationHandler(baseDeps({ jobs }));
    const response = await handler(request("project-1", { ...BODY_PRODUIT_MODE, mode }), context("project-1"));
    assert.equal(response.status, 400, `mode ${mode} devrait être refusé`);
    assert.equal((await response.json()).code, "VIDEO_INVALID_INPUT");
    assert.equal(jobs.createCalls.length, 0);
  }
});

test("durée hors V1 (15s) : 400 VIDEO_INVALID_INPUT", async () => {
  const handler = createVideoGenerationHandler(baseDeps());
  const response = await handler(request("project-1", { ...BODY_PRODUIT_MODE, duration: 15 }), context("project-1"));
  assert.equal(response.status, 400);
  assert.equal((await response.json()).code, "VIDEO_INVALID_INPUT");
});

test("corps de requête absent/invalide : 400 VIDEO_INVALID_INPUT plutôt qu'une exception", async () => {
  const handler = createVideoGenerationHandler(baseDeps());
  const response = await handler(new Request("http://localhost/api/projects/project-1/videos", { method: "POST", body: "{ pas du json" }), context("project-1"));
  assert.equal(response.status, 400);
});

// --- authentification -------------------------------------------------------------------------------

test("utilisateur non authentifié : 401, aucun projet, rendu, job ni fournisseur sollicité", async () => {
  const projects = fakeProjects();
  const renders = fakeRenders();
  const jobs = fakeJobs();
  const handler = createVideoGenerationHandler(baseDeps({ requireUser: unauthenticated, projects, renders, jobs }));
  const response = await handler(request("project-1", BODY_PRODUIT_MODE), context("project-1"));
  assert.equal(response.status, 401);
  assert.equal(projects.getForUserCalls.length, 0);
  assert.equal(renders.getCalls.length, 0);
  assert.equal(jobs.createCalls.length, 0);
});

test("utilisateur authentifié mais email non vérifié : 403 EMAIL_NOT_VERIFIED, aucun job créé", async () => {
  const jobs = fakeJobs();
  const handler = createVideoGenerationHandler(baseDeps({ requireUser: unverified, jobs }));
  const response = await handler(request("project-1", BODY_PRODUIT_MODE), context("project-1"));
  assert.equal(response.status, 403);
  assert.equal((await response.json()).code, "EMAIL_NOT_VERIFIED");
  assert.equal(jobs.createCalls.length, 0);
});

// --- réponse asynchrone (202 + job) -----------------------------------------------------------------

test("requête valide : 202 immédiat avec un job 'queued', jamais le corps vidéo directement", async () => {
  const jobs = fakeJobs();
  const processJob = fakeProcessJob();
  const handler = createVideoGenerationHandler(baseDeps({ jobs, processJob: processJob.fn }));
  const response = await handler(request("project-1", { ...BODY_PRODUIT_MODE, source: { kind: "photo", versionId: null } }), context("project-1"));
  assert.equal(response.status, 202);
  const payload = await response.json() as { job: { id: string; status: string } };
  assert.equal(payload.job.status, "queued");
  assert.equal("video" in payload, false);
  assert.equal(jobs.createCalls.length, 1);
  assert.equal(processJob.calls.length, 1);
  assert.equal(processJob.calls[0].job.id, payload.job.id);
});

test("le job créé porte la source RÉSOLUE (photo versionId null -> photo originale du projet)", async () => {
  const jobs = fakeJobs();
  const handler = createVideoGenerationHandler(baseDeps({ jobs }));
  await handler(request("project-1", { ...BODY_PRODUIT_MODE, source: { kind: "photo", versionId: null } }), context("project-1"));
  assert.deepEqual(jobs.createCalls[0].source, { kind: "photo", projectId: "project-1", versionId: null });
});

test("le processeur reçoit bien l'image de référence RÉSOLUE et le produit associé (source 'Produit')", async () => {
  const processJob = fakeProcessJob();
  const handler = createVideoGenerationHandler(baseDeps({ processJob: processJob.fn }));
  await handler(request("project-1", { ...BODY_PRODUIT_MODE, source: { kind: "photo", versionId: "v2" } }), context("project-1"));
  const input = processJob.calls[0].input as { referenceImage: string; product?: unknown };
  assert.equal(input.referenceImage, VERSION_PRODUIT.image);
  assert.deepEqual(input.product, { brandId: "ikea", sku: "SKU-123" });
});

test("source photo, versionId inconnu : 404 VIDEO_SOURCE_NOT_FOUND, aucun job créé", async () => {
  const jobs = fakeJobs();
  const handler = createVideoGenerationHandler(baseDeps({ jobs }));
  const response = await handler(request("project-1", { ...BODY_PRODUIT_MODE, source: { kind: "photo", versionId: "id-inconnu" } }), context("project-1"));
  assert.equal(response.status, 404);
  assert.equal((await response.json()).code, "VIDEO_SOURCE_NOT_FOUND");
  assert.equal(jobs.createCalls.length, 0);
});

test("source photo sur un projet 'plan-analysis' (pas un projet photo) : 404 VIDEO_SOURCE_NOT_FOUND", async () => {
  const handler = createVideoGenerationHandler(baseDeps({ projects: fakeProjects("owned-plan") }));
  const response = await handler(request("project-1", BODY_PRODUIT_MODE), context("project-1"));
  assert.equal(response.status, 404);
});

test("source render : le job porte l'identifiant du rendu, le processeur reçoit l'image résolue", async () => {
  const jobs = fakeJobs();
  const renders = fakeRenders();
  const processJob = fakeProcessJob();
  const handler = createVideoGenerationHandler(baseDeps({ jobs, renders, processJob: processJob.fn }));
  const response = await handler(request("project-1", { ...BODY_PRODUIT_MODE, source: { kind: "render", renderId: "render-1" } }), context("project-1"));
  assert.equal(response.status, 202);
  assert.deepEqual(renders.getCalls[0], { userId: "user-1", projectId: "project-1", renderId: "render-1" });
  assert.deepEqual(jobs.createCalls[0].source, { kind: "render", projectId: "project-1", renderId: "render-1" });
  assert.equal((processJob.calls[0].input as { referenceImage: string }).referenceImage, "data:image/png;base64,rendu-secret");
});

test("source render inexistante : 404 VIDEO_SOURCE_NOT_FOUND", async () => {
  const handler = createVideoGenerationHandler(baseDeps({ renders: fakeRenders("not-found") }));
  const response = await handler(request("project-1", { ...BODY_PRODUIT_MODE, source: { kind: "render", renderId: "id-inconnu" } }), context("project-1"));
  assert.equal(response.status, 404);
});

test("source de type 'scene' (visite libre) : 404 VIDEO_SOURCE_NOT_FOUND, jamais simulée en V1", async () => {
  const handler = createVideoGenerationHandler(baseDeps());
  const response = await handler(request("project-1", { ...BODY_PRODUIT_MODE, source: { kind: "scene", snapshot: {} } }), context("project-1"));
  assert.equal(response.status, 404);
});

// --- provider absent : échec immédiat, jamais un job créé pour échouer aussitôt --------------------

test("provider non configuré : 503 VIDEO_PROVIDER_NOT_CONFIGURED immédiat, aucun job créé", async () => {
  const jobs = fakeJobs();
  const handler = createVideoGenerationHandler(baseDeps({ providerFactory: () => null, jobs }));
  const response = await handler(request("project-1", BODY_PRODUIT_MODE), context("project-1"));
  assert.equal(response.status, 503);
  assert.equal((await response.json()).code, "VIDEO_PROVIDER_NOT_CONFIGURED");
  assert.equal(jobs.createCalls.length, 0);
});

test("quota dépassé : 429, jamais de job créé", async () => {
  const limiter = createRateLimiter();
  const params = { userId: "user-1", key: "video-generation", limit: VIDEO_GENERATION_LIMIT, window: 1000, maxConcurrent: 1 };
  const jobs = fakeJobs();
  const rateLimitFn = () => limiter.rateLimit(params);
  const handler = createVideoGenerationHandler(baseDeps({ rateLimit: rateLimitFn, jobs }));
  for (let i = 0; i < VIDEO_GENERATION_LIMIT; i += 1) { const decision = limiter.rateLimit(params); if (decision.allowed) decision.release(); }
  const response = await handler(request("project-1", BODY_PRODUIT_MODE), context("project-1"));
  assert.equal(response.status, 429);
  assert.equal(jobs.createCalls.length, 0);
});

// --- isolation utilisateur -----------------------------------------------------------------------

test("isolation utilisateur : un attaquant authentifié ne peut résoudre ni la source photo ni la source render d'un autre utilisateur (404 identique)", async () => {
  const attacker: AuthenticatedUser = { userId: "attacker", email: "attacker@example.com" };
  const handler = createVideoGenerationHandler(baseDeps({ requireUser: async () => attacker }));
  const photoResponse = await handler(request("project-1", { ...BODY_PRODUIT_MODE, source: { kind: "photo", versionId: null } }), context("project-1"));
  assert.equal(photoResponse.status, 404);
  const renderResponse = await handler(request("project-1", { ...BODY_PRODUIT_MODE, source: { kind: "render", renderId: "render-1" } }), context("project-1"));
  assert.equal(renderResponse.status, 404);
});

test("isolation utilisateur : GET /videos ne renvoie jamais les vidéos d'un autre utilisateur, même pour le même projectId", async () => {
  const videos = fakeVideos();
  await videos.save({ userId: "user-1", projectId: "project-1", video: "data:video/mp4;base64,x", source: { kind: "photo", projectId: "project-1", versionId: null }, mode: "produit", style: "cinematique", duration: 5, format: "16:9", prompt: "" });
  await videos.save({ userId: "attacker", projectId: "project-1", video: "data:video/mp4;base64,y", source: { kind: "photo", projectId: "project-1", versionId: null }, mode: "produit", style: "cinematique", duration: 5, format: "16:9", prompt: "" });
  const handler = createVideoListHandler({ requireUser: authenticated, videos });
  const response = await handler(new Request("http://localhost"), context("project-1"));
  const payload = await response.json() as { videos: VideoMetadata[] };
  assert.equal(payload.videos.length, 1);
  assert.equal(payload.videos[0].userId, "user-1");
});

test("GET /videos : 401 sans authentification", async () => {
  const handler = createVideoListHandler({ requireUser: unauthenticated, videos: fakeVideos() });
  const response = await handler(new Request("http://localhost"), context("project-1"));
  assert.equal(response.status, 401);
});

// --- GET /videos/jobs (suivi asynchrone) ------------------------------------------------------------

test("GET /videos/jobs : isolation utilisateur, un job d'un autre utilisateur n'apparaît jamais", async () => {
  const jobs = fakeJobs();
  await jobs.create({ userId: "user-1", projectId: "project-1", mode: "produit", style: "cinematique", duration: 5, format: "16:9", source: { kind: "photo", projectId: "project-1", versionId: null } });
  await jobs.create({ userId: "attacker", projectId: "project-1", mode: "produit", style: "cinematique", duration: 5, format: "16:9", source: { kind: "photo", projectId: "project-1", versionId: null } });
  const handler = createVideoJobListHandler({ requireUser: authenticated, jobs });
  const response = await handler(new Request("http://localhost"), context("project-1"));
  const payload = await response.json() as { jobs: VideoJob[] };
  assert.equal(payload.jobs.length, 1);
  assert.equal(payload.jobs[0].userId, "user-1");
});

test("GET /videos/jobs : 401 sans authentification", async () => {
  const handler = createVideoJobListHandler({ requireUser: unauthenticated, jobs: fakeJobs() });
  const response = await handler(new Request("http://localhost"), context("project-1"));
  assert.equal(response.status, 401);
});

// --- aucune mutation Plan/Photo/SceneEdits ---------------------------------------------------------

test("aucune mutation Plan/Photo/SceneEdits : `projects` ne fournit QUE getForUser (aucun setter accessible), le contenu lu reste strictement inchangé après une génération", async () => {
  const projects = fakeProjects();
  const before = JSON.parse(JSON.stringify(projects.projectSnapshot));
  assert.deepEqual(Object.keys(projects).sort(), ["getForUser", "getForUserCalls", "projectSnapshot"].sort());
  const handler = createVideoGenerationHandler(baseDeps({ projects }));
  await handler(request("project-1", { ...BODY_PRODUIT_MODE, source: { kind: "photo", versionId: "v1" }, mode: "avant-apres" }), context("project-1"));
  assert.deepEqual(projects.projectSnapshot, before);
});

test("une exception non catégorisée renvoie 500 générique, jamais de détail interne", async () => {
  const projects = { async getForUser() { throw new Error("panne disque inattendue avec des détails internes"); } };
  const handler = createVideoGenerationHandler(baseDeps({ projects }));
  const response = await handler(request("project-1", BODY_PRODUIT_MODE), context("project-1"));
  assert.equal(response.status, 500);
  const payload = await response.json();
  assert.equal(payload.error.includes("panne disque"), false);
});

// --- Quota mensuel persistant (étape "FINAL LAUNCH BLOCKERS") : distinct du rate-limiter horaire ---

test("quota mensuel atteint : 429 QUOTA_EXCEEDED, jamais de job créé", async () => {
  const jobs = fakeJobs();
  const exhaustedQuota = async () => ({ allowed: false, used: 15, limit: 15, remaining: 0, period: "2026-01" });
  const handler = createVideoGenerationHandler(baseDeps({ consumeQuota: exhaustedQuota, jobs }));
  const response = await handler(request("project-1", BODY_PRODUIT_MODE), context("project-1"));
  assert.equal(response.status, 429);
  assert.equal((await response.json()).code, "QUOTA_EXCEEDED");
  assert.equal(jobs.createCalls.length, 0);
});

test("quota de stockage atteint : 429 STORAGE_QUOTA_EXCEEDED, ni quota d'appel ni job ne sont créés", async () => {
  let quotaCalled = false;
  const jobs = fakeJobs();
  const STORAGE_QUOTA_BYTES = 2 * 1024 * 1024 * 1024;
  const handler = createVideoGenerationHandler(baseDeps({ consumeQuota: async () => { quotaCalled = true; return alwaysAllowQuota(); }, getStorageBytes: async () => STORAGE_QUOTA_BYTES, jobs }));
  const response = await handler(request("project-1", BODY_PRODUIT_MODE), context("project-1"));
  assert.equal(response.status, 429);
  assert.equal((await response.json()).code, "STORAGE_QUOTA_EXCEEDED");
  assert.equal(jobs.createCalls.length, 0);
  assert.equal(quotaCalled, false);
});

test("quota consommé une seule fois, seulement quand un job est réellement créé (jamais pour une source introuvable)", async () => {
  let quotaCalls = 0;
  const countingQuota = async (...args: Parameters<typeof alwaysAllowQuota>) => { quotaCalls += 1; return alwaysAllowQuota(...args); };
  const notFoundHandler = createVideoGenerationHandler(baseDeps({ consumeQuota: countingQuota, projects: fakeProjects("not-found") }));
  await notFoundHandler(request("project-1", BODY_PRODUIT_MODE), context("project-1"));
  assert.equal(quotaCalls, 0);

  const realHandler = createVideoGenerationHandler(baseDeps({ consumeQuota: countingQuota }));
  const response = await realHandler(request("project-1", BODY_PRODUIT_MODE), context("project-1"));
  assert.equal(response.status, 202);
  assert.equal(quotaCalls, 1);
});

// --- 1 clic -> 1 job -> 1 vidéo (ticket « FINITION PRODUIT — BUG VIDÉO EN DOUBLE ») ---------------

test("même clé d'idempotence rejouée : le MÊME job est renvoyé — aucun second job, aucun second appel fournisseur, aucun second débit", async () => {
  const jobs = fakeJobs();
  const processJob = fakeProcessJob();
  let quotaCalls = 0;
  const deps = baseDeps({ jobs, processJob: processJob.fn, consumeQuota: async () => { quotaCalls += 1; return { allowed: true, used: 1, limit: 999, remaining: 998, period: "2026-01" }; } });
  const handler = createVideoGenerationHandler(deps);
  const body = { ...BODY_PRODUIT_MODE, requestId: "clic-abc" };

  const first = await handler(request("project-1", body), context("project-1"));
  const second = await handler(request("project-1", body), context("project-1"));

  assert.equal(first.status, 202);
  assert.equal(second.status, 202);
  const firstJob = (await first.json()).job;
  const secondPayload = await second.json();
  assert.equal(secondPayload.job.id, firstJob.id, "la requête rejouée doit désigner le job déjà créé");
  assert.equal(secondPayload.deduplicated, true);
  assert.equal(jobs.createCalls.length, 1, "un seul VideoJob pour un seul clic");
  assert.equal(processJob.calls.length, 1, "une seule génération réellement déclenchée");
  assert.equal(quotaCalls, 1, "jamais deux débits pour le même clic");
});

test("deux clics DIFFÉRENTS restent deux vidéos : la déduplication se fait par identifiant, jamais par comparaison de paramètres", async () => {
  const jobs = fakeJobs();
  // Jeton de concurrence toujours libre : ce test porte sur la déduplication, pas sur
  // VIDEO_GENERATION_MAX_CONCURRENT (dont le jeton n'est relâché que par le vrai processeur).
  const neverLimited = () => ({ allowed: true as const, limit: VIDEO_GENERATION_LIMIT, remaining: 4, resetAt: Date.now() + 60_000, release: () => {} });
  const handler = createVideoGenerationHandler(baseDeps({ jobs, rateLimit: neverLimited }));
  await handler(request("project-1", { ...BODY_PRODUIT_MODE, requestId: "clic-1" }), context("project-1"));
  await handler(request("project-1", { ...BODY_PRODUIT_MODE, requestId: "clic-2" }), context("project-1"));
  assert.equal(jobs.createCalls.length, 2);
  // Sans clé fournie (client ancien), le comportement reste exactement celui d'avant.
  await handler(request("project-1", BODY_PRODUIT_MODE), context("project-1"));
  assert.equal(jobs.createCalls.length, 3);
  assert.equal(jobs.createCalls[2].requestId, undefined);
});

test("la clé d'idempotence est bornée et isolée par utilisateur : jamais la vidéo d'un autre compte renvoyée", async () => {
  const jobs = fakeJobs();
  const handler = createVideoGenerationHandler(baseDeps({ jobs }));
  await handler(request("project-1", { ...BODY_PRODUIT_MODE, requestId: "clic-partage" }), context("project-1"));
  // Un autre utilisateur qui rejouerait la même clé ne doit RIEN retrouver (ici : sa source est
  // introuvable, donc 404 — jamais 202 avec le job de quelqu'un d'autre).
  const attacker = createVideoGenerationHandler(baseDeps({ jobs, requireUser: async () => ({ userId: "attacker", email: "a@b.fr" }) }));
  const response = await attacker(request("project-1", { ...BODY_PRODUIT_MODE, requestId: "clic-partage" }), context("project-1"));
  assert.equal(response.status, 404);
  assert.equal(jobs.createCalls.length, 1);
  // Une clé démesurée est ignorée (jamais écrite telle quelle dans le job persisté).
  const jobs2 = fakeJobs();
  const handler2 = createVideoGenerationHandler(baseDeps({ jobs: jobs2 }));
  await handler2(request("project-1", { ...BODY_PRODUIT_MODE, requestId: "x".repeat(300) }), context("project-1"));
  assert.equal(jobs2.createCalls[0].requestId, undefined);
});

test('an old rejected architectural render cannot become a video source',async()=>{
 const normal=fakeRenders();
 const handler=createVideoGenerationHandler(baseDeps({renders:{get:async(params)=>{const r=await normal.get(params);return r?{...r,metadata:{...r.metadata,architectureValidation:{mode:'shadow',calibrated:false,status:'measured',potentialVerdict:'REJECTED',archiveErrors:[]}}}:null;}}}));
 const response=await handler(request('project-1',{...BODY_PRODUIT_MODE,source:{kind:'render',renderId:'render-1'}}),context('project-1'));
 assert.equal(response.status,404);
});

 test('sortie en attente ou rejetée : aucune vidéo, aucun quota et aucun fournisseur',async()=>{
 for(const status of ['pending','rejected'] as const){let quotas=0,calls=0;const normal=fakeRenders(),jobs=fakeJobs();
 const renders={get:async(params:Parameters<typeof normal.get>[0])=>{const r=await normal.get(params);return r?{...r,metadata:{...r.metadata,review:{status}}}:null;}};
 const handler=createVideoGenerationHandler(baseDeps({renders,jobs,consumeQuota:async()=>{quotas++;return alwaysAllowQuota();},providerFactory:()=>{calls++;throw Error('forbidden');}}));
 const response=await handler(request('project-1',{...BODY_PRODUIT_MODE,source:{kind:'render',renderId:'pending'}}),context('project-1'));
 assert.equal(response.status,404);assert.equal(jobs.createCalls.length,0);assert.equal(quotas,0);assert.equal(calls,0);
 }
});

test('video choice is validated before quota and credit reservation, including end frame',async()=>{
  let quota=0,holds=0;const deps=baseDeps({consumeQuota:async()=>{quota++;return alwaysAllowQuota();},credits:{reserve:async()=>{holds++;return {status:'skipped',reason:'no-price',credits:0};},commit:async()=>{},release:async()=>{}},prepare:async(_choice,input)=>{assert.equal(input.endImage,VERSION_1.image);return {error:'Image de fin non prise en charge.',code:'VIDEO_MODEL_INCOMPATIBLE'};}});
  const response=await createVideoGenerationHandler(deps)(request('project-1',{...BODY_PRODUIT_MODE,confirmed:true,ai:{source:'credits',provider:'openrouter',model:'test/model'},endSource:{kind:'photo',versionId:'v1'}}),context('project-1'));
  assert.equal(response.status,409);assert.equal(quota,0);assert.equal(holds,0);assert.equal((deps.jobs as ReturnType<typeof fakeJobs>).createCalls.length,0);
});
test('chosen personal provider is frozen for the worker, uses the account quota without platform credits and receives two images',async()=>{
  let quota=0,hold:Record<string,unknown>={};const chosen={providerName:'fal',model:'fal-ai/kling-video/v3/pro/image-to-video',generate:async()=>({video:'unused'})};let factory:unknown;
  const deps=baseDeps({consumeQuota:async()=>{quota++;return alwaysAllowQuota();},prepare:async(selection,input)=>{assert.equal((selection as {provider:string}).provider,'fal');assert.equal(input.duration,8);return {provider:chosen,keySource:'personal'};},credits:{reserve:async params=>{hold=params;return {status:'skipped',reason:'personal-key',credits:0};},commit:async()=>{},release:async()=>{}},processJob:async(_job,input,worker)=>{factory=worker.providerFactory();assert.equal(input.endImage,VERSION_1.image);}});
  const response=await createVideoGenerationHandler(deps)(request('project-1',{...BODY_PRODUIT_MODE,duration:8,confirmed:true,ai:{source:'personal',provider:'fal',model:chosen.model},endSource:{kind:'photo',versionId:'v1'}}),context('project-1'));
  assert.equal(response.status,202);assert.equal(quota,1);assert.equal(hold.personalKey,true);assert.equal(hold.model,chosen.model);assert.equal(factory,chosen);
  assert.equal((deps.jobs as ReturnType<typeof fakeJobs>).createCalls[0].model,chosen.model);assert.equal((deps.jobs as ReturnType<typeof fakeJobs>).createCalls[0].keySource,'personal');
});
test('upload checks project ownership; no remote URL input; confirmation required',async()=>{
  let preflight=0;const prep=async()=>{preflight++;return {provider:providerReturning({video:'x'})(),keySource:'platform' as const};};
  let deps=baseDeps({projects:fakeProjects('not-found'),prepare:prep});
  let response=await createVideoGenerationHandler(deps)(request('project-1',{...BODY_PRODUIT_MODE,startImage:ORIGINAL_PHOTO,confirmed:true}),context('project-1'));
  assert.equal(response.status,404);assert.equal(preflight,0);
  deps=baseDeps({prepare:prep});
  response=await createVideoGenerationHandler(deps)(request('project-1',{...BODY_PRODUIT_MODE,startImage:'https://example.com/private.png',confirmed:true}),context('project-1'));
  assert.equal(response.status,400);assert.equal(preflight,0);
  response=await createVideoGenerationHandler(deps)(request('project-1',{...BODY_PRODUIT_MODE,startImage:ORIGINAL_PHOTO}),context('project-1'));
  assert.equal(response.status,400);assert.equal((await response.json()).code,'VIDEO_CONFIRMATION_REQUIRED');assert.equal(preflight,0);
});

test('simultaneous retries wait for the same preflight and create one job only',async()=>{
  let checks=0;let proceed!:()=>void;const gate=new Promise<void>(resolve=>{proceed=resolve;});
  const deps=baseDeps({prepare:async()=>{checks++;await gate;return {provider:providerReturning({video:'x'})(),keySource:'platform'};}}),handler=createVideoGenerationHandler(deps);
  const body={...BODY_PRODUIT_MODE,confirmed:true,requestId:'same-click-123456789'};
  const first=handler(request('project-1',body),context('project-1'));const second=handler(request('project-1',body),context('project-1'));
  await new Promise(resolve=>setTimeout(resolve,10));proceed();const results=await Promise.all([first,second]);
  assert.equal(checks,1);assert.equal((deps.jobs as ReturnType<typeof fakeJobs>).createCalls.length,1);assert.equal((await results[1].json()).deduplicated,true);
});
