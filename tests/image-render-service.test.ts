import assert from "node:assert/strict";
import test from "node:test";
import { ImageRenderService, RenderError } from "../src/lib/render/image-render-service.ts";
import { buildImageRenderInput } from "../src/lib/render/render-input.ts";
import type { ImageRenderProvider, ImageRenderResult } from "../src/lib/render/types.ts";
import type { RenderSnapshot } from "../src/lib/3d/types.ts";

// Couvre l'abstraction ImageRenderProvider (étape "ImageRenderProvider", point 2) : le service ne
// dépend que de l'interface, jamais d'un fournisseur concret — ce fichier n'importe ni OpenRouter
// ni aucun autre provider réel, uniquement un faux provider construit ici.

const SNAPSHOT: RenderSnapshot = {
  roof: null,
  exterior: [], levels: [],
  projectId: "project-1",
  camera: { id: "current", name: "Vue actuelle", position: { x: 8, y: 7, z: 9 }, target: { x: 0, y: 0, z: 0 }, fov: 45 },
  environment: null, lighting: null, season: null, visibleWalls: [], materials: {}, roomMaterials: {}, furnitureAssets: [],
};

function validInput() {
  return buildImageRenderInput({ referenceImage: "data:image/jpeg;base64,/9j/aaaa", captureWidth: 1200, captureHeight: 800, snapshot: SNAPSHOT, quality: "preview" });
}

function fakeProvider(behavior: { result?: ImageRenderResult; error?: Error }): ImageRenderProvider {
  return {
    providerName: "fake",
    model: "fake-model",
    async render() {
      if (behavior.error) throw behavior.error;
      return behavior.result!;
    },
  };
}

test("une entrée invalide est refusée avant tout appel au provider (RENDER_INVALID_INPUT)", async () => {
  let called = false;
  const provider = fakeProvider({ result: { image: "data:image/png;base64,x" } });
  const service = new ImageRenderService(() => { called = true; return provider; });
  await assert.rejects(() => service.render({ referenceImage: "pas-une-image" } as never), (error) => error instanceof RenderError && error.code === "RENDER_INVALID_INPUT");
  assert.equal(called, false);
});

test("aucun provider configuré (factory renvoie null) : RENDER_PROVIDER_NOT_CONFIGURED", async () => {
  const service = new ImageRenderService(() => null);
  await assert.rejects(() => service.render(validInput()), (error) => error instanceof RenderError && error.code === "RENDER_PROVIDER_NOT_CONFIGURED");
});

test("un provider qui réussit renvoie le résultat tel quel, plus la mesure shadow", async () => {
  const result: ImageRenderResult = { image: "data:image/png;base64,abc", providerName: "fake", model: "fake-model" };
  const service = new ImageRenderService(() => fakeProvider({ result }));
  const rendered = await service.render(validInput());
  // L'IMAGE, le fournisseur et le modèle sortent inchangés : c'est ce que ce test protège.
  const { architectureValidation, timings, ...provided } = rendered;
  assert.ok(typeof timings?.validation === "number" && timings.validation >= 0);
  assert.deepEqual(provided, result);
  // La validation architecturale « shadow » est attachée à chaque rendu depuis l'étape du même nom.
  // Elle est en OBSERVATION SEULE : elle n'a pas modifié le résultat ci-dessus, et sur une entrée de
  // test sans frame mesurable elle le dit ("unavailable") plutôt que d'inventer un verdict.
  assert.equal(architectureValidation?.mode, "shadow");
  assert.equal(architectureValidation?.potentialVerdict, null);
  assert.equal(architectureValidation?.status, "unavailable");
});

test("un provider qui échoue avec une erreur générique -> RENDER_PROVIDER_FAILED", async () => {
  const service = new ImageRenderService(() => fakeProvider({ error: new Error("upstream exploded with internal details") }));
  await assert.rejects(() => service.render(validInput()), (error) => error instanceof RenderError && error.code === "RENDER_PROVIDER_FAILED" && !error.message.includes("upstream exploded"));
});

test("un provider qui échoue avec un timeout (name TimeoutError/AbortError) -> RENDER_PROVIDER_TIMEOUT", async () => {
  const timeoutError = new Error("timed out"); timeoutError.name = "TimeoutError";
  const service = new ImageRenderService(() => fakeProvider({ error: timeoutError }));
  await assert.rejects(() => service.render(validInput()), (error) => error instanceof RenderError && error.code === "RENDER_PROVIDER_TIMEOUT");
});

test("un provider qui échoue avec RENDER_INVALID_RESULT -> RENDER_INVALID_RESULT", async () => {
  const service = new ImageRenderService(() => fakeProvider({ error: new Error("RENDER_INVALID_RESULT") }));
  await assert.rejects(() => service.render(validInput()), (error) => error instanceof RenderError && error.code === "RENDER_INVALID_RESULT");
});

test("le RenderSnapshot transmis au provider n'est jamais muté par le service", async () => {
  const snapshotBefore = structuredClone(SNAPSHOT);
  const input = validInput();
  const service = new ImageRenderService(() => fakeProvider({ result: { image: "data:image/png;base64,abc" } }));
  await service.render(input);
  assert.deepEqual(input.snapshot, snapshotBefore);
});
