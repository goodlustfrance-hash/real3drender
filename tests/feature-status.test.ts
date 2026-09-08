import assert from "node:assert/strict";
import test from "node:test";
import { getFeatureStatus } from "../src/lib/feature-status.ts";

test("getFeatureStatus : sans aucun provider configuré, seul planStudio (le cœur du produit) est actif", () => {
  assert.deepEqual(getFeatureStatus({}), { planStudio: true, imagine: false, renders: false, photoStudio: false, videoStudio: false });
});

test("getFeatureStatus : une capacité devient active dès que son provider réel est configuré, jamais par défaut", () => {
  const status = getFeatureStatus({ DESIGN_SUGGESTION_PROVIDER: "openrouter", IMAGE_RENDER_PROVIDER: "openrouter", PHOTO_REDESIGN_PROVIDER: "openrouter", VIDEO_GENERATION_PROVIDER: "openrouter" });
  assert.deepEqual(status, { planStudio: true, imagine: true, renders: true, photoStudio: true, videoStudio: true });
});

test("getFeatureStatus : aucun drapeau inventé — une variable inconnue n'ajoute jamais de capacité", () => {
  assert.deepEqual(Object.keys(getFeatureStatus({ MATERIALS_PROVIDER: "anything" })), ["planStudio", "imagine", "renders", "photoStudio", "videoStudio"]);
});

test("getFeatureStatus : n'active une capacité que pour SA propre variable, jamais par contagion d'une autre", () => {
  const status = getFeatureStatus({ IMAGE_RENDER_PROVIDER: "openrouter" });
  assert.equal(status.renders, true);
  assert.equal(status.imagine, false);
  assert.equal(status.photoStudio, false);
  assert.equal(status.videoStudio, false);
});
