import { readFileSync } from "node:fs";
const VALID_MP4 = "data:video/mp4;base64," + readFileSync(new URL("./fixtures/video/moving-panel-720p.mp4", import.meta.url)).toString("base64");
import assert from "node:assert/strict";
import test from "node:test";
import { VideoGenerationError, VideoGenerationService, isValidVideoGenerationRequest } from "../src/lib/video/video-service.ts";
import { getVideoGenerationProvider } from "../src/lib/video/video-generation-provider.ts";
import { withEnv } from "./helpers/fetch-mock.ts";
import type { VideoGenerationProvider } from "../src/lib/video/types.ts";

const REFERENCE_IMAGE = "data:image/png;base64," + readFileSync(new URL("./fixtures/video/reference.png", import.meta.url)).toString("base64");
const VALID_INPUT = { source: { kind: "photo", projectId: "project-1", versionId: null }, referenceImage: REFERENCE_IMAGE, mode: "produit", style: "cinematique", duration: 5, format: "16:9", prompt: "" } as const;

function providerReturning(result: { video: string }): () => VideoGenerationProvider { return () => ({ async generate() { return result; } }); }
function providerThrowing(error: Error): () => VideoGenerationProvider { return () => ({ async generate() { throw error; } }); }

// --- isValidVideoGenerationRequest -----------------------------------------------------------------

test("isValidVideoGenerationRequest accepte une requête minimale valide, instruction VIDE comprise ('Instruction facultative')", () => {
  assert.equal(isValidVideoGenerationRequest(VALID_INPUT), true);
  assert.equal(isValidVideoGenerationRequest({ ...VALID_INPUT, prompt: "travelling lent, lumière chaleureuse" }), true);
});

test("isValidVideoGenerationRequest accepte les 4 sources connues (scene/photo/render/catalog-product) au niveau structurel", () => {
  for (const kind of ["scene", "photo", "render", "catalog-product"]) assert.equal(isValidVideoGenerationRequest({ ...VALID_INPUT, source: { kind } }), true);
});

test("isValidVideoGenerationRequest rejette une source absente ou de type inconnu", () => {
  assert.equal(isValidVideoGenerationRequest({ ...VALID_INPUT, source: undefined }), false);
  assert.equal(isValidVideoGenerationRequest({ ...VALID_INPUT, source: { kind: "visite-libre-inventee" } }), false);
  assert.equal(isValidVideoGenerationRequest({ ...VALID_INPUT, source: "pas-un-objet" }), false);
});

test("isValidVideoGenerationRequest rejette un mode/style/durée/format inconnu", () => {
  assert.equal(isValidVideoGenerationRequest({ ...VALID_INPUT, mode: "mode-invente" }), false);
  assert.equal(isValidVideoGenerationRequest({ ...VALID_INPUT, style: "style-invente" }), false);
  assert.equal(isValidVideoGenerationRequest({ ...VALID_INPUT, duration: 31 }), false);
  assert.equal(isValidVideoGenerationRequest({ ...VALID_INPUT, format: "4:3" }), false);
});

test("isValidVideoGenerationRequest accepte les valeurs 5/10/15 pour la durée (bornes du TYPE, restriction V1 appliquée séparément par le handler)", () => {
  for (const duration of [5, 10, 15]) assert.equal(isValidVideoGenerationRequest({ ...VALID_INPUT, duration }), true);
});

test("isValidVideoGenerationRequest rejette une instruction démesurée", () => {
  assert.equal(isValidVideoGenerationRequest({ ...VALID_INPUT, prompt: "x".repeat(401) }), false);
  assert.equal(isValidVideoGenerationRequest({ ...VALID_INPUT, prompt: "x".repeat(400) }), true);
});

test("isValidVideoGenerationRequest rejette une referenceImage mal formée quand elle est présente", () => {
  assert.equal(isValidVideoGenerationRequest({ ...VALID_INPUT, referenceImage: "pas-une-image" }), false);
  assert.equal(isValidVideoGenerationRequest({ ...VALID_INPUT, referenceImage: "data:image/gif;base64,x" }), false);
});

test("isValidVideoGenerationRequest accepte l'absence de referenceImage (résolution différée à la charge du handler)", () => {
  const withoutImage = { source: VALID_INPUT.source, mode: VALID_INPUT.mode, style: VALID_INPUT.style, duration: VALID_INPUT.duration, format: VALID_INPUT.format, prompt: VALID_INPUT.prompt };
  assert.equal(isValidVideoGenerationRequest(withoutImage), true);
});

// --- VideoGenerationService --------------------------------------------------------------------------

test("getVideoGenerationProvider() renvoie null tant que VIDEO_GENERATION_PROVIDER n'est pas explicitement ajouté au .env réel", () => withEnv({ VIDEO_GENERATION_PROVIDER: undefined }, async () => {
  assert.equal(getVideoGenerationProvider(), null);
}));

test("provider non configuré (comportement de production réel) : VIDEO_PROVIDER_NOT_CONFIGURED, jamais une vidéo simulée", async () => {
  const service = new VideoGenerationService(getVideoGenerationProvider);
  await assert.rejects(() => service.generate(VALID_INPUT), (error: unknown) => error instanceof VideoGenerationError && error.code === "VIDEO_PROVIDER_NOT_CONFIGURED");
});

test("entrée invalide : VIDEO_INVALID_INPUT, aucun appel au fournisseur", async () => {
  let providerCalled = false;
  const service = new VideoGenerationService(() => { providerCalled = true; return providerReturning({ video: "data:video/mp4;base64,x" })(); });
  await assert.rejects(() => service.generate({ ...VALID_INPUT, mode: "mode-invente" as never }), (error: unknown) => error instanceof VideoGenerationError && error.code === "VIDEO_INVALID_INPUT");
  assert.equal(providerCalled, false);
});

test("génération réussie : renvoie exactement le résultat du fournisseur", async () => {
  const service = new VideoGenerationService(providerReturning({ video: VALID_MP4 }));
  const result = await service.generate(VALID_INPUT);
  assert.equal(result.video, VALID_MP4);
});

test("le fournisseur échoue (erreur réseau) : VIDEO_PROVIDER_FAILED, jamais de détail interne exposé", async () => {
  const service = new VideoGenerationService(providerThrowing(new Error("upstream host 10.0.0.5 refused connection")));
  await assert.rejects(() => service.generate(VALID_INPUT), (error: unknown) => error instanceof VideoGenerationError && error.code === "VIDEO_PROVIDER_FAILED" && !error.message.includes("10.0.0.5"));
});

test("timeout du fournisseur (AbortError) : VIDEO_PROVIDER_TIMEOUT", async () => {
  const timeoutError = new Error("timed out"); timeoutError.name = "AbortError";
  const service = new VideoGenerationService(providerThrowing(timeoutError));
  await assert.rejects(() => service.generate(VALID_INPUT), (error: unknown) => error instanceof VideoGenerationError && error.code === "VIDEO_PROVIDER_TIMEOUT");
});

test("timeout du fournisseur (VIDEO_PROVIDER_TIMEOUT explicite, boucle de sondage épuisée) : traduit de la même façon", async () => {
  const service = new VideoGenerationService(providerThrowing(new Error("VIDEO_PROVIDER_TIMEOUT")));
  await assert.rejects(() => service.generate(VALID_INPUT), (error: unknown) => error instanceof VideoGenerationError && error.code === "VIDEO_PROVIDER_TIMEOUT");
});

test("résultat invalide du fournisseur : VIDEO_INVALID_RESULT", async () => {
  const service = new VideoGenerationService(providerThrowing(new Error("VIDEO_INVALID_RESULT")));
  await assert.rejects(() => service.generate(VALID_INPUT), (error: unknown) => error instanceof VideoGenerationError && error.code === "VIDEO_INVALID_RESULT");
});
