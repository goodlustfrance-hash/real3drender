import assert from "node:assert/strict";
import test from "node:test";
import { aiChoiceProblem } from "../src/lib/ai-guard/ai-choice-availability.ts";

const ready = {
  loaded: true, availability: { credits: true, personal: false }, source: "credits" as const,
  provider: "openrouter", model: "google/gemini-3.1-flash-image",
  models: [{ id: "google/gemini-3.1-flash-image" }, { id: "google/gemini-2.5-flash-image" }],
  task: "photo-replace" as const, referenceImageCount: 4,
};
test("un choix réellement disponible conserve exactement fournisseur/modèle", () => {
  const before = structuredClone(ready);
  assert.equal(aiChoiceProblem(ready), null);
  assert.deepEqual(ready, before);
});
test("chargement, erreur et absence de disponibilité bloquent avant tout appel", () => {
  assert.match(aiChoiceProblem({ ...ready, loaded: false })!, /Vérification/);
  assert.equal(aiChoiceProblem({ ...ready, error: "Connexion interrompue" }), "Connexion interrompue");
  assert.match(aiChoiceProblem({ ...ready, availability: undefined })!, /confirmée/);
});
test("la disponibilité est propre à la source de clé choisie", () => {
  assert.match(aiChoiceProblem({ ...ready, source: "personal" })!, /clé personnelle/);
  assert.match(aiChoiceProblem({ ...ready, availability: { credits: false, personal: true } })!, /pas configuré/);
  assert.equal(aiChoiceProblem({ ...ready, source: "personal", availability: { credits: false, personal: true } }), null);
});
test("un catalogue vide ou un modèle absent ne donne pas un modèle par défaut", () => {
  assert.match(aiChoiceProblem({ ...ready, models: [] })!, /Aucun modèle/);
  assert.match(aiChoiceProblem({ ...ready, model: "" })!, /Choisissez/);
  assert.match(aiChoiceProblem({ ...ready, model: "autre-fournisseur-modele" })!, /pas dans la liste/);
});
test("quatre références GLB ne passent pas dans le parcours limité à trois", () => {
  assert.match(aiChoiceProblem({ ...ready, model: "google/gemini-2.5-flash-image" })!, /4 images.*maximum 3/);
  assert.equal(aiChoiceProblem({ ...ready, model: "google/gemini-2.5-flash-image", referenceImageCount: 3 }), null);
});
test("une capacité de suppression absente bloque sans substitution", () => {
  assert.match(aiChoiceProblem({ ...ready, task: "photo-remove", model: "unknown-image-model", models: [{ id: "unknown-image-model" }] })!, /incompatible.*aucun modèle ne sera substitué/);
});

import { photoReferenceImageCount } from "../src/lib/photo-redesign/types.ts";
test("le GLB avec sa zone propre compte le guide même sans zone globale", () => {
  assert.equal(photoReferenceImageCount({ zone: false, zoneAction: "change", references: [{ origin: "user", hasModel: true, referenceImages: 2 }] }), 4);
  assert.equal(photoReferenceImageCount({ zone: true, zoneAction: "change", references: [{ origin: "user", hasModel: true, referenceImages: 2 }] }), 4);
  assert.equal(photoReferenceImageCount({ zone: true, zoneAction: "add", references: [{ origin: "user", hasModel: true }] }), 3);
  assert.equal(photoReferenceImageCount({ zone: true, zoneAction: "remove", references: [] }), 2);
  assert.equal(photoReferenceImageCount({ zone: false, zoneAction: "change", references: [{ origin: "upload" }] }), 2);
});
