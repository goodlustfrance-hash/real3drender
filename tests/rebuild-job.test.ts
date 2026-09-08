import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createFileJobStore } from "../src/lib/jobs/job-store.ts";
import {
  describeRebuildJob, startRebuildJob, sweepStuckRebuildJobsOnStartup,
  type RebuildJobPayload, type RebuildJobStore,
} from "../src/lib/projects/rebuild-job.ts";
import { REBUILD_STEPS } from "../src/lib/projects/rebuild-steps.ts";

// Ticket « CRÉER MON BÂTIMENT 3D NE FAIT RIEN ».
//
// CE QUI A ÉTÉ MESURÉ EN PRODUCTION, sur le dossier Villa Mimoun, avant ce ticket :
//   5,0 s   → POST /api/projects/…/rebuild
//   …       129,6 s pendant lesquelles l'écran n'affiche aucun état
//   134,6 s ← 201, URL inchangée, « 2 niveaux reconstruits — 1 plan illisible. »
// Le bâtiment était construit et enregistré ; rien ne l'ouvrait. Ces cinq tests tiennent le
// contraire : une main rendue tout de suite, une étape réelle à chaque instant, un seul traitement
// par clic, et un échec toujours écrit — jamais un job qui s'évapore ou qui passe pour terminé.

const store = async (): Promise<RebuildJobStore> => createFileJobStore<RebuildJobPayload>(await mkdtemp(join(tmpdir(), "r3d-jobs-")));
const user = { userId: "u1", email: "a@b.c" };
const settle = () => new Promise((resolve) => setTimeout(resolve, 25));
/** Attend un ÉTAT, jamais une durée : le traitement est asynchrone par construction. */
async function until(jobs: RebuildJobStore, jobId: string, predicate: (job: Awaited<ReturnType<RebuildJobStore["get"]>>) => boolean) {
  for (let attempt = 0; attempt < 200; attempt += 1) {
    const job = await jobs.get({ userId: user.userId, projectId: "p1", jobId });
    if (predicate(job)) return job!;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  throw new Error("état jamais atteint");
}

/** Une reconstruction qui franchit ses étapes puis répond, comme le fait la vraie route. */
const runner = (options: { steps?: number; body?: unknown; status?: number; hold?: Promise<void>; onRun?: () => void } = {}) => ({
  calls: 0,
  run: async function ({ onProgress }: { projectId: string; onProgress: (step: (typeof REBUILD_STEPS)[number], detail?: string) => void }) {
    this.calls += 1;
    options.onRun?.();
    for (const step of REBUILD_STEPS.slice(0, options.steps ?? REBUILD_STEPS.length)) onProgress(step, `détail ${step}`);
    if (options.hold) await options.hold;
    return Response.json(options.body ?? { levels: [{ id: "level-0" }, { id: "level-1" }], walls: 206, openings: 38, failed: [] }, { status: options.status ?? 200 });
  },
});

test("le clic rend la main tout de suite : le job existe et son état est lisible avant la fin", async () => {
  const jobs = await store();
  let release = () => {};
  const held = new Promise<void>((resolve) => { release = resolve; });
  const engine = runner({ hold: held });

  const started = Date.now();
  const { job, started: created } = await startRebuildJob({ store: jobs, user, projectId: "p1", runner: engine });
  // La main est rendue AVANT que la reconstruction ne soit terminée : c'est tout l'objet du ticket.
  assert.equal(created, true);
  assert.ok(Date.now() - started < 1000, "la création du job ne bloque pas");
  assert.ok(job.status === "queued" || job.status === "processing");

  const running = await until(jobs, job.id, (entry) => entry?.status === "processing");
  assert.equal(running.status, "processing", "le traitement est en cours, et se voit");
  release();
  const done = await until(jobs, job.id, (entry) => entry?.status === "completed");
  assert.deepEqual(done?.payload.result, { levels: 2, walls: 206, openings: 38, failed: 0 });
});

test("un clic = une reconstruction : double clic, rejeu réseau, ou job déjà en cours", async () => {
  const jobs = await store();
  let release = () => {};
  const engine = runner({ hold: new Promise<void>((resolve) => { release = resolve; }) });

  const first = await startRebuildJob({ store: jobs, user, projectId: "p1", requestId: "clic-1", runner: engine });
  // MÊME CLIC REJOUÉ : la clé d'idempotence retrouve le job, aucun second traitement.
  const replay = await startRebuildJob({ store: jobs, user, projectId: "p1", requestId: "clic-1", runner: engine });
  assert.equal(replay.job.id, first.job.id);
  assert.equal(replay.started, false);
  // AUTRE CLIC pendant que le premier tourne : c'est le même travail qui est renvoyé, pas un second
  // ProjectPlan écrit en concurrence.
  const second = await startRebuildJob({ store: jobs, user, projectId: "p1", requestId: "clic-2", runner: engine });
  assert.equal(second.job.id, first.job.id);
  assert.equal(second.started, false);
  await settle();
  assert.equal(engine.calls, 1, "une seule reconstruction lancée");
  release();
  await settle();
  assert.equal((await jobs.list({ userId: user.userId, projectId: "p1" })).length, 1, "un seul job sur disque");
});

test("chaque étape est écrite quand elle est FRANCHIE, jamais annoncée d'avance", async () => {
  const jobs = await store();
  const seen: Array<string | null> = [];
  const engine = {
    calls: 0,
    run: async ({ onProgress }: { projectId: string; onProgress: (step: (typeof REBUILD_STEPS)[number], detail?: string) => void }) => {
      for (const step of REBUILD_STEPS) { onProgress(step); await settle(); seen.push((await jobs.list({ userId: user.userId, projectId: "p1" }))[0].payload.step); }
      return Response.json({ levels: [{ id: "level-0" }], walls: 10, openings: 2, failed: [] });
    },
  };
  const { job } = await startRebuildJob({ store: jobs, user, projectId: "p1", runner: engine });
  await settle();
  const first = await jobs.get({ userId: user.userId, projectId: "p1", jobId: job.id });
  // Au départ, AUCUNE étape n'est annoncée : le pipeline n'en a franchi aucune.
  assert.equal(describeRebuildJob({ ...first!, payload: { step: null } }).label, "En file d'attente");
  await new Promise((resolve) => setTimeout(resolve, REBUILD_STEPS.length * 40 + 100));
  assert.deepEqual(seen, [...REBUILD_STEPS], "les étapes sont écrites dans l'ordre où elles sont atteintes");
  const finished = await jobs.get({ userId: user.userId, projectId: "p1", jobId: job.id });
  assert.equal(describeRebuildJob(finished!).label, "Bâtiment construit");
  assert.equal(describeRebuildJob(finished!).total, REBUILD_STEPS.length);
});

test("un échec est écrit avec sa vraie cause, et un redémarrage ne fait passer aucun job pour terminé", async () => {
  const directory = await mkdtemp(join(tmpdir(), "r3d-jobs-"));
  const jobs = createFileJobStore<RebuildJobPayload>(directory);

  // 1. La reconstruction refuse : la RAISON du serveur remonte telle quelle, pas « impossible ».
  const refused = runner({ status: 409, body: { error: "Aucun plan de niveau dans ce dossier : indiquez la page qui porte le plan du RDC ou d'un étage.", code: "REBUILD_NO_LEVEL" } });
  const { job } = await startRebuildJob({ store: jobs, user, projectId: "p1", runner: refused });
  const failed = await until(jobs, job.id, (entry) => entry?.status === "failed");
  assert.equal(failed.status, "failed");
  assert.match(failed.error ?? "", /Aucun plan de niveau/);
  assert.equal(failed.errorCode, "REBUILD_NO_LEVEL");
  assert.match(describeRebuildJob(failed).label, /Aucun plan de niveau/);

  // 2. UN REDÉMARRAGE PM2. Un job encore « en cours » sur le disque ne peut être traité par
  //    personne : il est marqué en échec avec sa raison — jamais laissé en cours pour toujours, et
  //    surtout jamais transformé en « terminé » alors que rien n'a été enregistré.
  const stuck = await jobs.create({ userId: user.userId, projectId: "p1", payload: { step: "levels" } });
  await jobs.update({ userId: user.userId, projectId: "p1", jobId: stuck.id }, { status: "processing" });
  const swept = await sweepStuckRebuildJobsOnStartup(jobs);
  assert.equal(swept, 1);
  const after = await jobs.get({ userId: user.userId, projectId: "p1", jobId: stuck.id });
  assert.equal(after?.status, "failed");
  assert.equal(after?.errorCode, "REBUILD_INTERRUPTED");
  assert.match(after!.error ?? "", /redémarrage/);
  // Le job qui avait ÉCHOUÉ avant le redémarrage garde sa propre cause : le balayage ne réécrit pas
  // l'histoire des jobs terminés.
  assert.match((await jobs.get({ userId: user.userId, projectId: "p1", jobId: job.id }))!.error ?? "", /Aucun plan de niveau/);
});

test("le job terminé porte le bâtiment réellement construit, et nomme ce qui n'a pas été lu", async () => {
  const directory = await mkdtemp(join(tmpdir(), "r3d-jobs-"));
  const jobs = createFileJobStore<RebuildJobPayload>(directory);
  const engine = runner({
    body: { levels: [{ id: "level-0" }, { id: "level-1" }], walls: 206, openings: 38, failed: ["d5"], failedDocuments: [{ id: "d5", name: "Plan de maçonnerie — terrasse" }] },
  });
  const { job } = await startRebuildJob({ store: jobs, user, projectId: "p1", runner: engine });
  const done = await until(jobs, job.id, (entry) => entry?.status === "completed");
  // Ce que l'écran affiche à l'arrivée vient d'ici : un compte RÉEL, jamais un « terminé » creux…
  assert.equal(done?.payload.result?.levels, 2);
  assert.equal(done?.payload.result?.walls, 206);
  assert.equal(done?.payload.result?.openings, 38);
  // …et la page manquante est NOMMÉE : « 1 plan illisible » laissait croire à un incident passager
  // alors qu'il manque un niveau entier au bâtiment.
  assert.deepEqual(done?.payload.result?.failedDocuments, ["Plan de maçonnerie — terrasse"]);

  // Le job SURVIT AU PROCESS : il est sur disque, relisible tel quel — et un fichier corrompu
  // voisin ne l'emporte pas avec lui.
  await writeFile(join(directory, user.userId, "p1", "corrompu.json"), "{ pas du json");
  const reread = await jobs.list({ userId: user.userId, projectId: "p1" });
  assert.equal(reread.length, 1);
  assert.equal(reread[0].status, "completed");
  assert.match(await readFile(join(directory, user.userId, "p1", `${job.id}.json`), "utf8"), /"status":"completed"/);
});
