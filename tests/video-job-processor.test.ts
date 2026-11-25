import { readFileSync } from "node:fs";
const VALID_MP4 = "data:video/mp4;base64," + readFileSync(new URL("./fixtures/video/moving-panel-720p.mp4", import.meta.url)).toString("base64");
import assert from "node:assert/strict";
import test from "node:test";
import { processVideoJob, sweepStuckVideoJobsOnStartup, VIDEO_INTERRUPTED_CODE, VIDEO_INTERRUPTED_MESSAGE } from "../src/lib/video/video-job-processor.ts";
import type { VideoJobInput } from "../src/lib/video/video-job-processor.ts";
import type { VideoGenerationProvider, VideoGenerationResult } from "../src/lib/video/types.ts";
import type { VideoJob, VideoJobPatch } from "../src/lib/video/video-job-store.ts";
import type { VideoSaveParams } from "../src/lib/video/video-store.ts";
import type { CreditGate } from "../src/lib/credits/credit-gate.ts";

const JOB = { id: "job-1", userId: "user-1", projectId: "project-1" };
const BASE_INPUT: VideoJobInput = { source: { kind: "photo", projectId: "project-1", versionId: null }, referenceImage: "data:image/png;base64," + readFileSync(new URL("./fixtures/video/reference.png", import.meta.url)).toString("base64"), mode: "produit", style: "cinematique", duration: 5, format: "16:9", prompt: "instruction confidentielle du client" };

function fakeJobStore(initial: VideoJob) {
  const jobs = new Map<string, VideoJob>([[initial.id, initial]]);
  const updates: VideoJobPatch[] = [];
  return {
    jobs,
    updates,
    async update(_key: { userId: string; projectId: string; jobId: string }, patch: VideoJobPatch) {
      updates.push(patch);
      const current = jobs.get(initial.id)!;
      const next = { ...current, ...patch };
      jobs.set(initial.id, next);
      return next;
    },
  };
}

function fakeVideos() {
  const saveCalls: VideoSaveParams[] = [];
  return { saveCalls, async save(params: VideoSaveParams) { saveCalls.push(params); return { id: "video-1", projectId: params.projectId, userId: params.userId, createdAt: new Date().toISOString(), source: params.source, mode: params.mode, style: params.style, duration: params.duration, format: params.format, prompt: params.prompt, mimeType: "video/mp4" }; } };
}

function providerReturning(result: VideoGenerationResult): () => VideoGenerationProvider { return () => ({ providerName: "openrouter", model: "bytedance/seedance-1.5-pro", async generate() { return result; } }); }
function providerThrowing(error: Error): () => VideoGenerationProvider { return () => ({ async generate() { throw error; } }); }

function releaseTracker() { let count = 0; return { release: () => { count += 1; }, count: () => count }; }

const startingJob: VideoJob = { id: "job-1", projectId: "project-1", userId: "user-1", status: "queued", createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), mode: "produit", style: "cinematique", duration: 5, format: "16:9", source: BASE_INPUT.source };

test("a corrupt delivered MP4 is never saved or charged, and the reservation is released", async () => {
  const jobStore = fakeJobStore(startingJob), videos = fakeVideos();
  let released = 0, committed = 0;
  const gate = { async release() { released++; }, async commit() { committed++; } } as unknown as CreditGate;
  await processVideoJob(JOB, BASE_INPUT, { jobs:jobStore, videos, providerFactory:providerReturning({video:"data:video/mp4;base64,"+Buffer.from("not an mp4").toString("base64")}), log:()=>{}, release:()=>{}, credits:{gate,reservationId:"held-credit",userId:JOB.userId} });
  assert.equal(jobStore.jobs.get(JOB.id)?.errorCode,"VIDEO_INVALID_RESULT");
  assert.equal(videos.saveCalls.length,0); assert.equal(committed,0); assert.equal(released,1);
});

test("a playable delivery with a different duration is saved, measured and refunded without resubmitting", async () => {
  const jobStore = fakeJobStore(startingJob), videos = fakeVideos();
  let calls = 0, released = 0, committed = 0;
  const gate = { async release() { released++; }, async commit() { committed++; } } as unknown as CreditGate;
  const provider = { async generate() { calls++; return { video: VALID_MP4, providerJobId: "remote-video-1", costUsd: .15 }; } };
  await processVideoJob(JOB, { ...BASE_INPUT, duration: 8 }, { jobs: jobStore, videos, providerFactory: () => provider, log: () => {}, release: () => {}, credits: { gate, reservationId: "held", userId: JOB.userId } });
  assert.equal(calls, 1);
  assert.equal(videos.saveCalls.length, 1);
  assert.equal(videos.saveCalls[0].video, VALID_MP4);
  assert.equal(jobStore.jobs.get(JOB.id)?.status, "completed");
  assert.equal(jobStore.jobs.get(JOB.id)?.providerJobId, "remote-video-1");
  assert.equal(released, 1); assert.equal(committed, 0);
});

test("a corrupt delivery retains a safe provider receipt and does not hide provider charges", async () => {
  const jobStore = fakeJobStore(startingJob), videos = fakeVideos();
  const logs: Array<{ costUsd?: number }> = [];
  await processVideoJob(JOB, BASE_INPUT, { jobs: jobStore, videos, providerFactory: providerReturning({ video: "data:video/mp4;base64," + Buffer.from("broken mp4").toString("base64"), providerJobId: "remote-video-2", costUsd: .15 }), log: entry => logs.push(entry), release: () => {} });
  const job = jobStore.jobs.get(JOB.id)!;
  assert.equal(job.status, "failed"); assert.equal(job.providerJobId, "remote-video-2");
  assert.equal(job.validationReason, "container"); assert.equal(job.costUsd, .15);
  assert.equal(logs[0].costUsd, .15); assert.equal(videos.saveCalls.length, 0);
});

test("succès : le job passe par 'processing' puis 'completed' avec le videoId réel, la vidéo est sauvegardée", async () => {
  const jobStore = fakeJobStore(startingJob);
  const videos = fakeVideos();
  const tracker = releaseTracker();
  await processVideoJob(JOB, BASE_INPUT, { jobs: jobStore, videos, providerFactory: providerReturning({ video: VALID_MP4 }), log: () => {}, release: tracker.release });
  assert.deepEqual(jobStore.updates.map((u) => u.status), ["processing", "completed"]);
  const final = jobStore.jobs.get("job-1")!;
  assert.equal(final.status, "completed");
  assert.equal(final.videoId, "video-1");
  assert.equal(videos.saveCalls.length, 1);
  assert.equal(videos.saveCalls[0].source, BASE_INPUT.source);
  assert.equal(tracker.count(), 1);
});

test("provider non configuré (appelé directement, sans passer par le handler) : job en échec, VIDEO_PROVIDER_NOT_CONFIGURED", async () => {
  const jobStore = fakeJobStore(startingJob);
  const tracker = releaseTracker();
  await processVideoJob(JOB, BASE_INPUT, { jobs: jobStore, videos: fakeVideos(), providerFactory: () => null, log: () => {}, release: tracker.release });
  const final = jobStore.jobs.get("job-1")!;
  assert.equal(final.status, "failed");
  assert.equal(final.errorCode, "VIDEO_PROVIDER_NOT_CONFIGURED");
  assert.equal(tracker.count(), 1);
});

test("timeout provider : job en échec VIDEO_PROVIDER_TIMEOUT, aucune persistance vidéo", async () => {
  const timeoutError = new Error("timed out"); timeoutError.name = "TimeoutError";
  const jobStore = fakeJobStore(startingJob);
  const videos = fakeVideos();
  const tracker = releaseTracker();
  await processVideoJob(JOB, BASE_INPUT, { jobs: jobStore, videos, providerFactory: providerThrowing(timeoutError), log: () => {}, release: tracker.release });
  const final = jobStore.jobs.get("job-1")!;
  assert.equal(final.status, "failed");
  assert.equal(final.errorCode, "VIDEO_PROVIDER_TIMEOUT");
  assert.equal(videos.saveCalls.length, 0);
  assert.equal(tracker.count(), 1);
});

test("résultat invalide du provider : job en échec VIDEO_INVALID_RESULT", async () => {
  const jobStore = fakeJobStore(startingJob);
  const tracker = releaseTracker();
  await processVideoJob(JOB, BASE_INPUT, { jobs: jobStore, videos: fakeVideos(), providerFactory: providerThrowing(new Error("VIDEO_INVALID_RESULT")), log: () => {}, release: tracker.release });
  assert.equal(jobStore.jobs.get("job-1")!.errorCode, "VIDEO_INVALID_RESULT");
  assert.equal(tracker.count(), 1);
});

test("le fournisseur échoue : job en échec VIDEO_PROVIDER_FAILED, aucun détail interne exposé dans le message", async () => {
  const jobStore = fakeJobStore(startingJob);
  const tracker = releaseTracker();
  await processVideoJob(JOB, BASE_INPUT, { jobs: jobStore, videos: fakeVideos(), providerFactory: providerThrowing(new Error("upstream exploded with an internal host name")), log: () => {}, release: tracker.release });
  const final = jobStore.jobs.get("job-1")!;
  assert.equal(final.errorCode, "VIDEO_PROVIDER_FAILED");
  assert.equal(final.error?.includes("upstream exploded"), false);
  assert.equal(tracker.count(), 1);
});

test("persistance échouée après une génération réussie : job en échec explicite (VIDEO_SAVE_FAILED), jamais 'completed' sans videoId", async () => {
  const jobStore = fakeJobStore(startingJob);
  const videos = { async save() { throw new Error("disque indisponible"); } };
  const tracker = releaseTracker();
  await processVideoJob(JOB, BASE_INPUT, { jobs: jobStore, videos, providerFactory: providerReturning({ video: VALID_MP4 }), log: () => {}, release: tracker.release });
  const final = jobStore.jobs.get("job-1")!;
  assert.equal(final.status, "failed");
  assert.equal(final.errorCode, "VIDEO_SAVE_FAILED");
  assert.equal("videoId" in final, false);
  assert.equal(tracker.count(), 1);
});

test("release() est appelé exactement une fois, aussi bien en succès qu'en échec", async () => {
  const successTracker = releaseTracker();
  await processVideoJob(JOB, BASE_INPUT, { jobs: fakeJobStore(startingJob), videos: fakeVideos(), providerFactory: providerReturning({ video: VALID_MP4 }), log: () => {}, release: successTracker.release });
  assert.equal(successTracker.count(), 1);

  const failureTracker = releaseTracker();
  await processVideoJob(JOB, BASE_INPUT, { jobs: fakeJobStore(startingJob), videos: fakeVideos(), providerFactory: () => null, log: () => {}, release: failureTracker.release });
  assert.equal(failureTracker.count(), 1);
});

test("journalisation d'un succès : jamais l'image de référence, l'instruction ni la vidéo générée", async () => {
  const logCalls: Record<string, unknown>[] = [];
  const result: VideoGenerationResult = { video: VALID_MP4, providerName: "openrouter", model: "bytedance/seedance-1.5-pro", costUsd: 0.115 };
  await processVideoJob(JOB, BASE_INPUT, { jobs: fakeJobStore(startingJob), videos: fakeVideos(), providerFactory: providerReturning(result), log: (entry) => logCalls.push(entry as unknown as Record<string, unknown>), release: () => {} });
  assert.equal(logCalls.length, 1);
  const entry = logCalls[0];
  assert.equal(entry.capability, "video-generation");
  assert.equal(entry.success, true);
  assert.equal(entry.costUsd, 0.115);
  const serialized = JSON.stringify(entry);
  for (const forbidden of [BASE_INPUT.referenceImage, "instruction confidentielle", result.video, "base64"]) assert.equal(serialized.includes(forbidden), false, `le log contient une donnée interdite : ${forbidden}`);
});

test("journalisation d'un échec : jamais de coût inventé, jamais de détail interne, jamais l'image de référence ni l'instruction", async () => {
  const logCalls: Record<string, unknown>[] = [];
  await processVideoJob(JOB, BASE_INPUT, { jobs: fakeJobStore(startingJob), videos: fakeVideos(), providerFactory: providerThrowing(new Error("upstream host 10.0.0.5 refused connection")), log: (entry) => logCalls.push(entry as unknown as Record<string, unknown>), release: () => {} });
  const entry = logCalls[0];
  assert.equal(entry.success, false);
  assert.equal(entry.errorCode, "VIDEO_PROVIDER_FAILED");
  assert.equal("costUsd" in entry, false);
  const serialized = JSON.stringify(entry);
  for (const forbidden of ["10.0.0.5", BASE_INPUT.referenceImage, "instruction confidentielle"]) assert.equal(serialized.includes(forbidden), false);
});

// --- sweepStuckVideoJobsOnStartup (persistance au redémarrage, jamais un second appel payant) ------

test("sweepStuckVideoJobsOnStartup() délègue à jobs.sweepStuck() avec un message et un code clairs, sans jamais lever d'exception", async () => {
  const calls: Array<[string, string]> = [];
  const jobs = { async sweepStuck(message: string, code: string) { calls.push([message, code]); return []; } };
  await assert.doesNotReject(() => sweepStuckVideoJobsOnStartup(jobs as unknown as Parameters<typeof sweepStuckVideoJobsOnStartup>[0]));
  assert.equal(calls.length, 1);
  assert.equal(calls[0][0], VIDEO_INTERRUPTED_MESSAGE);
  assert.equal(calls[0][1], VIDEO_INTERRUPTED_CODE);
});

test("sweepStuckVideoJobsOnStartup() n'échoue jamais même si le store lève une exception (disque indisponible au démarrage)", async () => {
  const jobs = { async sweepStuck() { throw new Error("disque indisponible"); } };
  await assert.doesNotReject(() => sweepStuckVideoJobsOnStartup(jobs as unknown as Parameters<typeof sweepStuckVideoJobsOnStartup>[0]));
});
