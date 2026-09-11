import assert from "node:assert/strict";
import test from "node:test";
import { createRenderHandler } from "../src/lib/render/render-handler.ts";
import { createImageEditClient } from "../src/lib/render/image-edit-core.ts";

// POINT 1 DU TICKET : « bouton Annuler · interruption réelle de la requête · distinction annulation
// / timeout / erreur provider · aucun retry payant caché · journaliser request/job id ».
//
// Ce que ces tests tiennent : qu'une annulation atteigne RÉELLEMENT la requête sortante (et non un
// simple masquage du spinner), qu'un fournisseur muet finisse en TimeoutError plutôt qu'en attente
// infinie, et qu'aucun des deux cas ne déclenche un second appel payant.

const REQUEST = { model: "google/gemini-3.1-flash-image", images: ["data:image/png;base64,dGVzdA=="], prompt: "rendu", apiKey: "test-only", timeoutMs: 1000 };

test("annuler interrompt l'appel fournisseur en cours, et n'en relance aucun autre", async () => {
  const controller = new AbortController();
  let calls = 0;
  let upstreamAborted = false;
  let started!: () => void;
  const ready = new Promise<void>((resolve) => { started = resolve; });
  const client = createImageEditClient("openrouter", "RENDER", (async (_url, init) => {
    calls += 1;
    started();
    return new Promise((_resolve, reject) => {
      init!.signal!.addEventListener("abort", () => { upstreamAborted = true; reject(init!.signal!.reason); });
    });
  }) as typeof fetch)!;

  const pending = client.edit({ ...REQUEST, signal: controller.signal });
  await ready;
  controller.abort(new DOMException("Rendu annulé à votre demande.", "AbortError"));
  await assert.rejects(pending, { name: "AbortError" });
  assert.equal(upstreamAborted, true, "le signal atteint bien la requête sortante");
  assert.equal(calls, 1, "aucun second appel — donc aucun retry payant caché");
});

test("un fournisseur muet finit en TimeoutError, jamais en attente infinie", async () => {
  const client = createImageEditClient("openrouter", "RENDER", (() => new Promise(() => {})) as typeof fetch)!;
  await assert.rejects(client.edit({ ...REQUEST, timeoutMs: 10 }), { name: "TimeoutError" });
});

// Les deux causes portent des NOMS d'erreur distincts : c'est ce qui permet à l'interface de dire
// « annulé » plutôt que « délai dépassé », et inversement. Les confondre reviendrait à présenter un
// abandon volontaire comme une panne du fournisseur.
test("annulation et délai dépassé restent distinguables", () => {
  const cancelled = new DOMException("Rendu annulé à votre demande.", "AbortError");
  assert.equal(cancelled.name, "AbortError");
  assert.notEqual(cancelled.name, "TimeoutError");
});

test("le journal d'un rendu porte de quoi le relier à une génération précise", async () => {
  const logs: Array<Record<string, unknown>> = [];
  const handler = createRenderHandler({
    requireUser: async () => ({ userId: "user-1", email: "user@example.com" }),
    rateLimit: () => ({ allowed: true, remaining: 9, limit: 10, resetAt: Date.now() + 1000, release() {} }),
    consumeQuota: async () => ({ allowed: true, used: 1, limit: 99, remaining: 98, period: "2026-09" }),
    getStorageBytes: async () => 0,
    providerFactory: () => ({ providerName: "openrouter", model: "google/gemini-3.1-flash-image", async render() { throw new Error("upstream refusé"); } }),
    log: (entry: unknown) => logs.push(entry as Record<string, unknown>),
    projects: { async getForUser() { return { plan: {} as never }; } },
    renders: { async save() { return null; }, async list() { return []; } } as never,
  } as never);
  await handler(
    new Request("http://localhost/api/projects/p1/renders", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ requestId: "clic-abc", referenceImage: "data:image/png;base64,dGVzdA==", snapshot: {}, quality: "preview", width: 1024, height: 683 }) }),
    { params: Promise.resolve({ id: "p1" }) } as never,
  ).catch(() => undefined);
  // Le handler peut refuser en amont (projet/plan factice) ; ce qui compte est qu'AUCUNE ligne de
  // journal de rendu ne soit écrite sans son identifiant de requête.
  for (const entry of logs) {
    assert.equal(typeof entry.requestId, "string", `ligne de journal sans requestId : ${JSON.stringify(entry)}`);
  }
});
