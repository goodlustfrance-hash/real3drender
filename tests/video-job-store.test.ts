import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createFileVideoJobStore } from "../src/lib/video/video-job-store.ts";

async function freshStore() {
  const dir = await mkdtemp(join(tmpdir(), "r3d-video-job-store-"));
  return { store: createFileVideoJobStore(dir), dir };
}

const SOURCE = { kind: "photo" as const, projectId: "project-1", versionId: null };
const CREATE_PARAMS = { userId: "user-1", projectId: "project-1", mode: "produit" as const, style: "cinematique" as const, duration: 5 as const, format: "16:9" as const, source: SOURCE };

test("create() persiste un job 'queued' avec un id stable, relisible via get()", async () => {
  const { store } = await freshStore();
  const job = await store.create(CREATE_PARAMS);
  assert.equal(job.status, "queued");
  assert.equal(typeof job.id, "string");
  const found = await store.get({ userId: "user-1", projectId: "project-1", jobId: job.id });
  assert.deepEqual(found, job);
});

test("update() applique un patch partiel et met à jour updatedAt, sans jamais toucher aux autres champs", async () => {
  const { store } = await freshStore();
  const job = await store.create(CREATE_PARAMS);
  const updated = await store.update({ userId: "user-1", projectId: "project-1", jobId: job.id }, { status: "processing" });
  assert.equal(updated?.status, "processing");
  assert.equal(updated?.source.kind, "photo");
  const completed = await store.update({ userId: "user-1", projectId: "project-1", jobId: job.id }, { status: "completed", videoId: "video-1" });
  assert.equal(completed?.status, "completed");
  assert.equal(completed?.videoId, "video-1");
});

test("update() renvoie null pour un job inexistant, jamais une exception", async () => {
  const { store } = await freshStore();
  const result = await store.update({ userId: "user-1", projectId: "project-1", jobId: "id-inconnu" }, { status: "failed" });
  assert.equal(result, null);
});

test("get() isole strictement par userId/projectId : jamais le job d'un autre utilisateur ou projet", async () => {
  const { store } = await freshStore();
  const job = await store.create(CREATE_PARAMS);
  assert.equal(await store.get({ userId: "attacker", projectId: "project-1", jobId: job.id }), null);
  assert.equal(await store.get({ userId: "user-1", projectId: "autre-projet", jobId: job.id }), null);
});

test("list() renvoie les jobs du plus récent au plus ancien, isolé par utilisateur/projet", async () => {
  const { store } = await freshStore();
  const first = await store.create(CREATE_PARAMS);
  await new Promise((resolve) => setTimeout(resolve, 2));
  const second = await store.create(CREATE_PARAMS);
  await store.create({ ...CREATE_PARAMS, userId: "attacker" });
  const list = await store.list({ userId: "user-1", projectId: "project-1" });
  assert.deepEqual(list.map((job) => job.id), [second.id, first.id]);
});

test("list() renvoie [] pour un projet sans aucun job", async () => {
  const { store } = await freshStore();
  assert.deepEqual(await store.list({ userId: "user-1", projectId: "jamais-de-job" }), []);
});

// --- sweepStuck() (persistance au redémarrage PM2, voir instrumentation.ts) ------------------------

test("sweepStuck() marque en échec TOUS les jobs 'queued'/'processing' de TOUS les utilisateurs, avec le message fourni", async () => {
  const { store } = await freshStore();
  const queued = await store.create(CREATE_PARAMS);
  const processing = await store.create({ ...CREATE_PARAMS, userId: "user-2" });
  await store.update({ userId: "user-2", projectId: "project-1", jobId: processing.id }, { status: "processing" });
  const completed = await store.create({ ...CREATE_PARAMS, userId: "user-3" });
  await store.update({ userId: "user-3", projectId: "project-1", jobId: completed.id }, { status: "completed", videoId: "video-1" });

  const swept = await store.sweepStuck("Génération interrompue par un redémarrage du serveur.", "VIDEO_INTERRUPTED");
  assert.equal(swept.length, 2);
  assert.ok(swept.every((job) => job.status === "failed" && job.errorCode === "VIDEO_INTERRUPTED"));

  const stillCompleted = await store.get({ userId: "user-3", projectId: "project-1", jobId: completed.id });
  assert.equal(stillCompleted?.status, "completed");
  const nowFailed = await store.get({ userId: "user-1", projectId: "project-1", jobId: queued.id });
  assert.equal(nowFailed?.status, "failed");
  assert.equal(nowFailed?.error, "Génération interrompue par un redémarrage du serveur.");
});

test("sweepStuck() sur un store vide ne lève jamais d'exception et renvoie []", async () => {
  const { store } = await freshStore();
  await assert.doesNotReject(async () => assert.deepEqual(await store.sweepStuck("x", "Y"), []));
});

// --- clé d'idempotence (ticket « FINITION PRODUIT — BUG VIDÉO EN DOUBLE ») ------------------------

test("findByRequestId() retrouve le job d'un clic, y compris depuis un process redémarré — et jamais celui d'un autre compte", async () => {
  const { store, dir } = await freshStore();
  const job = await store.create({ ...CREATE_PARAMS, requestId: "clic-abc" });
  assert.equal(job.requestId, "clic-abc");

  // Un NOUVEAU store sur le même répertoire = exactement ce que voit le serveur après un
  // redémarrage ou un rechargement de page : la clé est persistée, pas gardée en mémoire.
  const reopened = createFileVideoJobStore(dir);
  const found = await reopened.findByRequestId({ userId: "user-1", projectId: "project-1", requestId: "clic-abc" });
  assert.equal(found?.id, job.id);

  // Isolation : la clé d'un compte n'est jamais visible depuis un autre, ni depuis un autre projet.
  assert.equal(await reopened.findByRequestId({ userId: "user-2", projectId: "project-1", requestId: "clic-abc" }), null);
  assert.equal(await reopened.findByRequestId({ userId: "user-1", projectId: "project-2", requestId: "clic-abc" }), null);
  assert.equal(await reopened.findByRequestId({ userId: "user-1", projectId: "project-1", requestId: "clic-inconnu" }), null);

  // Un job créé sans clé (client antérieur à ce ticket) n'est jamais confondu avec un autre.
  const legacy = await store.create(CREATE_PARAMS);
  assert.equal(legacy.requestId, undefined);
  assert.equal((await store.findByRequestId({ userId: "user-1", projectId: "project-1", requestId: "clic-abc" }))?.id, job.id);
});
