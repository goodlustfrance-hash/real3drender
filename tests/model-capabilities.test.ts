import assert from "node:assert/strict";
import test from "node:test";
import { capabilitiesFor, missingCapabilities, modelSupportsTask, rankModelsForTask, recommendModelForTask, TASK_PROFILES } from "../src/lib/ai-guard/model-capabilities.ts";

// POINT 8/9/10 DU TICKET : « Ne pas afficher comme compatible un modèle incapable d'effectuer la
// tâche demandée. » Ces tests protègent exactement ça — et le fait que la recommandation vienne de
// la configuration, jamais d'un nom écrit en dur dans un composant.

const GEMINI = "google/gemini-3.1-flash-image";
const KONTEXT = "black-forest-labs/flux-kontext-pro";

test("les lots de meubles utilisent la capacité documentée sans élargir les autres modèles", () => {
  assert.equal(capabilitiesFor("openrouter", GEMINI).maxReferenceImages, 14);
  assert.equal(capabilitiesFor("google", "gemini-3.1-flash-image").maxReferenceImages, 14);
  assert.equal(rankModelsForTask("openrouter", [{ id: GEMINI }], "photo-replace", 14).length, 1);
  assert.equal(rankModelsForTask("openrouter", [{ id: GEMINI }], "photo-replace", 15).length, 0);
  assert.equal(capabilitiesFor("openrouter", "google/gemini-2.5-flash-image").maxReferenceImages, 3);
  assert.equal(capabilitiesFor("fal", "fal-ai/nano-banana/edit").maxReferenceImages, 4);
});

test("un modèle mono-référence n'est JAMAIS proposé pour remplacer un produit", () => {
  // Le produit est une image SUPPLÉMENTAIRE : sans multi-références, le modèle ne le voit pas.
  assert.equal(modelSupportsTask("replicate", KONTEXT, "photo-replace"), false);
  assert.deepEqual(missingCapabilities("replicate", KONTEXT, "photo-replace"), ["multi_image_reference"]);
  // La même famille reste parfaitement valable pour une suppression, qui n'exige aucune référence.
  assert.equal(modelSupportsTask("replicate", KONTEXT, "photo-remove"), true);
});

test("le modèle testé expose séparément ses aptitudes annoncées et les capacités observées", () => {
  assert.equal(modelSupportsTask("openrouter", GEMINI, "photo-replace"), true);
  assert.equal(modelSupportsTask("openrouter", GEMINI, "render-staging"), true);
  const profile = capabilitiesFor("openrouter", GEMINI);
  assert.equal(profile.evidence, "mixed");
  assert.ok(profile.verifiedCapabilities.includes("image_edit"));
  assert.ok(!profile.verifiedCapabilities.includes("product_identity"));
  assert.ok(!profile.verifiedCapabilities.includes("architecture_preservation"));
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
  // Une simple modalité image ne prouve ni la suppression ni la préservation architecturale.
  assert.equal(modelSupportsTask("openrouter", "acme/mystere-v9", "photo-remove"), false);
  // Rendering can be attempted from an image without pretending the model guarantees fidelity.
  assert.equal(modelSupportsTask("openrouter", "acme/mystere-v9", "render-architecture"), true);
  assert.equal(profile.capabilities.includes('architecture_preservation'), false);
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
  // Sur une suppression, seuls les modèles dont cette aptitude est déclarée restent éligibles.
  assert.equal(recommendModelForTask("openrouter", models, "photo-remove")?.profile.model, GEMINI);
  assert.equal(rankModelsForTask("openrouter", models, "photo-remove").length, 2);
});

test("une tâche dont le moteur n'existe pas ne recommande RIEN plutôt qu'un modèle incapable", () => {
  // Visite 360 : aucun modèle de ce dépôt ne produit un équirectangulaire 2:1.
  assert.equal(recommendModelForTask("openrouter", [{ id: GEMINI }, { id: KONTEXT }], "tour-panorama"), null);
  assert.deepEqual(TASK_PROFILES["tour-panorama"].required, ["panorama"]);
});

test("les preuves d'un modèle OpenRouter ne sont pas transmises à un autre modèle ou fournisseur", () => {
  for (const [provider, model] of [["google", "gemini-3.1-flash-image"], ["openrouter", "google/gemini-3-pro-image-preview"], ["replicate", "google/nano-banana"], ["fal", "fal-ai/nano-banana/edit"]]) {
    assert.deepEqual(capabilitiesFor(provider, model).verifiedCapabilities, []);
    assert.equal(capabilitiesFor(provider, model).evidence, "declared");
  }
  const earlier = capabilitiesFor("openrouter", "google/gemini-2.5-flash-image");
  assert.deepEqual(earlier.verifiedCapabilities, ["image_edit", "environment_generation"]);
});

// Nighty Nine, mise en situation « Jardin contemporain », vue axonométrique : gemini-2.5-flash-image,
// recommandé parce qu'il précède 3.1 dans l'alphabet, a déplacé la caméra deux fois (rejet architectural
// justifié). Rejoué à l'identique avec gemini-3.1-flash-image, le modèle configuré par la plateforme :
// accepté (silhouette 5 %, bâtiment 4 %, toiture 1 %). Le départage suit donc la configuration.
test("à score égal, le modèle configuré par la plateforme est recommandé avant l'ordre alphabétique", () => {
  const OLDER = "google/gemini-2.5-flash-image";
  const models = [{ id: OLDER }, { id: GEMINI }];
  const tie = rankModelsForTask("openrouter", models, "render-staging");
  assert.equal(tie[0].score, tie[1].score, "les deux modèles doivent être réellement à égalité");
  // Sans configuration : comportement historique, strictement alphabétique.
  assert.equal(recommendModelForTask("openrouter", models, "render-staging")?.profile.model, OLDER);
  // Configuration présente parmi les candidats : elle départage.
  assert.equal(recommendModelForTask("openrouter", models, "render-staging", 1, GEMINI)?.profile.model, GEMINI);
  assert.equal(recommendModelForTask("openrouter", [...models].reverse(), "render-staging", 1, GEMINI)?.profile.model, GEMINI);
  // Configuration absente des candidats : rien ne change.
  assert.equal(recommendModelForTask("openrouter", models, "render-staging", 1, "google/gemini-3-pro-image")?.profile.model, OLDER);
  // Le choix de l'exploitant ne remonte jamais un modèle moins capable.
  assert.equal(recommendModelForTask("openrouter", [{ id: KONTEXT }, { id: GEMINI }], "photo-replace", 1, KONTEXT)?.profile.model, GEMINI);
});
