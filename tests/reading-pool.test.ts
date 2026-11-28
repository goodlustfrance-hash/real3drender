// LES LECTURES DE PLAN HORS DU PROCESSUS DU SITE. Tests synthétiques : le processus de lecture est
// une doublure, pilotée à la main, pour rejouer chaque situation (prêt, absent, tombé, trop long).
import test from "node:test";
import assert from "node:assert/strict";
import { createReadingPool, type WorkerProcess, type WorkerReply, type WorkerRequest } from "../src/lib/reading-worker/pool.ts";
import { describeFailure, reviveFailure } from "../src/lib/reading-worker/operations.ts";
import { VectorPlanError } from "../src/lib/plan-import/pdf-vector-plan.ts";

function fakeWorker() {
  const sent: WorkerRequest[] = [];
  let onMessage: (message: WorkerReply) => void = () => {};
  let onExit: () => void = () => {};
  let killed = false;
  const process: WorkerProcess = {
    send: (message) => { sent.push(message); },
    on: (event: string, listener: unknown) => { if (event === "message") onMessage = listener as typeof onMessage; if (event === "exit") onExit = listener as typeof onExit; },
    kill: () => { killed = true; },
  };
  return { process, sent, reply: (message: WorkerReply) => onMessage(message), exit: () => onExit(), killed: () => killed };
}
const tick = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
const never = async () => { throw new Error("lecture sur place inattendue"); };
const calls = (sent: WorkerRequest[]) => sent.filter((message) => message.type === "call") as Array<Extract<WorkerRequest, { type: "call" }>>;

test("une lecture part dans le processus à part ; la suivante attend son tour", async () => {
  const worker = fakeWorker();
  let starts = 0;
  const pool = createReadingPool({ start: () => { starts += 1; return worker.process; } });
  const first = pool.run<string>("pdf-page", { page: 1 }, never);
  const second = pool.run<string>("pdf-page", { page: 2 }, never);
  await tick();
  assert.equal(worker.sent.length, 0, "rien n'est envoyé avant que le processus soit prêt");
  worker.reply({ type: "ready" });
  assert.equal(calls(worker.sent).length, 1, "une seule lecture à la fois");
  worker.reply({ type: "result", id: calls(worker.sent)[0]!.id, ok: true, value: "page 1 lue" });
  assert.equal(await first, "page 1 lue");
  assert.deepEqual(calls(worker.sent)[1]!.input, { page: 2 });
  worker.reply({ type: "result", id: calls(worker.sent)[1]!.id, ok: true, value: "page 2 lue" });
  assert.equal(await second, "page 2 lue");
  assert.equal(starts, 1, "le même processus sert les deux lectures");
  pool.stop();
});

test("processus de lecture impossible à lancer : la lecture se fait sur place, sans réessayer à chaque page", async () => {
  let starts = 0;
  const pool = createReadingPool({ start: () => { starts += 1; return null; } });
  assert.equal(await pool.run("pdf-page", {}, async () => "lue sur place"), "lue sur place");
  assert.equal(await pool.run("pdf-page", {}, async () => "encore sur place"), "encore sur place");
  assert.equal(starts, 1);
});

test("processus qui tombe avant d'être prêt : les lectures en attente se font sur place", async () => {
  const worker = fakeWorker();
  const pool = createReadingPool({ start: () => worker.process });
  const a = pool.run("pdf-page", {}, async () => "a sur place");
  const b = pool.run("image-plan", {}, async () => "b sur place");
  worker.exit();
  assert.deepEqual(await Promise.all([a, b]), ["a sur place", "b sur place"]);
});

test("processus qui tombe PENDANT une lecture : elle échoue, n'est pas refaite sur place, et la file continue", async () => {
  const workers = [fakeWorker(), fakeWorker()];
  let starts = 0;
  const pool = createReadingPool({ start: () => workers[starts++]!.process });
  const heavy = pool.run("pdf-page", { page: "énorme" }, never);
  const next = pool.run<string>("pdf-page", { page: "suivante" }, never);
  workers[0]!.reply({ type: "ready" });
  workers[0]!.exit();
  await assert.rejects(heavy, /interrompue/);
  workers[1]!.reply({ type: "ready" });
  workers[1]!.reply({ type: "result", id: calls(workers[1]!.sent)[0]!.id, ok: true, value: "lue" });
  assert.equal(await next, "lue");
  pool.stop();
});

test("une lecture qui ne finit pas : le processus est arrêté et la lecture échoue", async () => {
  const worker = fakeWorker();
  const pool = createReadingPool({ start: () => worker.process, timeoutMs: 20 });
  const stuck = pool.run("pdf-page", {}, never);
  worker.reply({ type: "ready" });
  await assert.rejects(stuck, /interrompue/);
  assert.equal(worker.killed(), true);
});

test("la question posée en cours de lecture est répondue par le site, et sa réponse repart", async () => {
  const worker = fakeWorker();
  const pool = createReadingPool({ start: () => worker.process });
  let asked = 0;
  const reading = pool.run<string>("pdf-page", {}, never, async () => { asked += 1; return { pools: [] }; });
  worker.reply({ type: "ready" });
  const call = calls(worker.sent)[0]!;
  assert.equal(call.callback, true);
  worker.reply({ type: "callback", id: call.id });
  await tick();
  assert.equal(asked, 1);
  assert.deepEqual(worker.sent.at(-1), { type: "callback-result", id: call.id, value: { pools: [] } });
  worker.reply({ type: "result", id: call.id, ok: true, value: "lue avec compréhension" });
  assert.equal(await reading, "lue avec compréhension");
  pool.stop();
});

test("un refus traverse avec sa classe et sa phrase : un constat sur la page reste un constat", async () => {
  const worker = fakeWorker();
  const pool = createReadingPool({ start: () => worker.process, revive: reviveFailure });
  const reading = pool.run("pdf-page", {}, never);
  worker.reply({ type: "ready" });
  worker.reply({ type: "result", id: calls(worker.sent)[0]!.id, ok: false, error: describeFailure(new VectorPlanError("NO_SCALE", "Aucune échelle lisible dans le cartouche.", "pdf_vector")) });
  await assert.rejects(reading, (error: unknown) => error instanceof VectorPlanError && error.code === "NO_SCALE" && error.detail === "Aucune échelle lisible dans le cartouche." && error.sourceKind === "pdf_vector");
  pool.stop();
});

test("inactif, le processus de lecture est rendu au système", async () => {
  const worker = fakeWorker();
  const pool = createReadingPool({ start: () => worker.process, idleMs: 10 });
  const reading = pool.run("pdf-page", {}, never);
  worker.reply({ type: "ready" });
  worker.reply({ type: "result", id: calls(worker.sent)[0]!.id, ok: true, value: 1 });
  await reading;
  await new Promise((resolve) => setTimeout(resolve, 40));
  assert.equal(worker.killed(), true);
});
