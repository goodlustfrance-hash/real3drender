import assert from "node:assert/strict";
import test from "node:test";
import { capabilitiesFor, missingCapabilities, modelSupportsTask, rankModelsForTask, recommendModelForTask, TASK_PROFILES } from "../src/lib/ai-guard/model-capabilities.ts";

// POINT 8/9/10 DU TICKET : « Ne pas afficher comme compatible un modèle incapable d'effectuer la
// tâche demandée. » Ces tests protègent exactement ça — et le fait que la recommandation vienne de
// la configuration, jamais d'un nom écrit en dur dans un composant.

const GEMINI = "google/gemini-3.1-flash-image";
const KONTEXT = "black-forest-labs/flux-kontext-pro";

test("un modèle mono-référence n'est JAMAIS proposé pour remplacer un produit", () => {
  // Le produit est une image SUPPLÉMENTAIRE : sans multi-références, le modèle ne le voit pas.
  assert.equal(modelSupportsTask("replicate", KONTEXT, "photo-replace"), false);
  assert.deepEqual(missingCapabilities("replicate", KONTEXT, "photo-replace"), ["multi_image_reference"]);
  // La même famille reste parfaitement valable pour une suppression, qui n'exige aucune référence.
  assert.equal(modelSupportsTask("replicate", KONTEXT, "photo-remove"), true);
});

test("la famille vérifiée dans ce dépôt couvre le remplacement produit et la mise en situation", () => {
  assert.equal(modelSupportsTask("openrouter", GEMINI, "photo-replace"), true);
  assert.equal(modelSupportsTask("openrouter", GEMINI, "render-staging"), true);
  const profile = capabilitiesFor("openrouter", GEMINI);
  assert.equal(profile.evidence, "verified");
  assert.ok(profile.maxReferenceImages >= 3, "photo + masque + produit");
});

test("aucun modèle ne prétend accepter un masque natif : le masque est une image", () => {
  for (const provider of ["openrouter", "google", "replicate", "fal"]) {
    assert.equal(capabilitiesFor(provider, GEMINI).capabilities.includes("mask_input"), false);
  }
});

test("un modèle inconnu ne reçoit aucune capacité qualitative inventée", () => {
  const profile = capabilitiesFor("openrouter", "acme/mystere-v9");
  assert.deepEqual(profile.capabilities, ["text_to_image", "image_edit"]);
  assert.equal(profile.evidence, "declared");
  // Il peut donc supprimer un objet, mais jamais prétendre préserver une architecture.
  assert.equal(modelSupportsTask("openrouter", "acme/mystere-v9", "photo-remove"), true);
  assert.equal(modelSupportsTask("openrouter", "acme/mystere-v9", "render-architecture"), false);
});

test("un fournisseur sans client d'édition d'image n'exécute aucune tâche image", () => {
  const profile = capabilitiesFor("mistral", GEMINI);
  assert.deepEqual(profile.capabilities, []);
  assert.equal(modelSupportsTask("mistral", GEMINI, "photo-add"), false);
});

test("sur fal.ai, seul un endpoint réellement multi-images promet le multi-références", () => {
  assert.equal(capabilitiesFor("fal", "fal-ai/nano-banana/edit").capabilities.includes("multi_image_reference"), true);
  // Même famille, endpoint non vérifié comme multi : la promesse est retirée, pas maintenue.
  assert.equal(capabilitiesFor("fal", "fal-ai/nano-banana").capabilities.includes("multi_image_reference"), false);
});

test("la recommandation classe par capacités utiles, pas par ordre d'arrivée", () => {
  const models = [{ id: KONTEXT }, { id: GEMINI }, { id: "acme/mystere-v9" }];
  const ranked = rankModelsForTask("openrouter", models, "photo-replace");
  assert.deepEqual(ranked.map((entry) => entry.profile.model), [GEMINI], "les incompatibles sont absents, pas classés derniers");
  assert.equal(recommendModelForTask("openrouter", models, "photo-replace")?.profile.model, GEMINI);
  // Sur une suppression, les trois sont éligibles et c'est le plus prouvé qui sort en tête.
  assert.equal(recommendModelForTask("openrouter", models, "photo-remove")?.profile.model, GEMINI);
  assert.equal(rankModelsForTask("openrouter", models, "photo-remove").length, 3);
});

test("une tâche dont le moteur n'existe pas ne recommande RIEN plutôt qu'un modèle incapable", () => {
  // Visite 360 : aucun modèle de ce dépôt ne produit un équirectangulaire 2:1.
  assert.equal(recommendModelForTask("openrouter", [{ id: GEMINI }, { id: KONTEXT }], "tour-panorama"), null);
  assert.deepEqual(TASK_PROFILES["tour-panorama"].required, ["panorama"]);
});
