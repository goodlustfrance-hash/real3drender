import assert from "node:assert/strict";
import test from "node:test";
import { buildPhotoRedesignInstruction } from "../src/lib/photo-redesign/photo-redesign-instruction.ts";

const PROMPT = "remplace uniquement le sol par un parquet chêne clair";

// --- sans zone : comportement historique inchangé (étape "Photo Studio V1") -----------------------

test("sans zone : préserve la structure ET autorise la transformation libre de toute l'image", () => {
  const instruction = buildPhotoRedesignInstruction(PROMPT).toLowerCase();
  for (const preserved of ["géométrie", "perspective", "ouvertures", "cadrage", "structure architecturale"]) assert.ok(instruction.includes(preserved), `doit préserver : ${preserved}`);
  for (const editable of ["mobilier", "décoration", "couleurs", "matériaux", "éclairage", "ambiance"]) assert.ok(instruction.includes(editable), `doit autoriser : ${editable}`);
  assert.ok(instruction.includes(PROMPT));
  assert.equal(instruction.includes("zone précise"), false);
});

// --- avec zone : édition ciblée (étape "édition ciblée par zone") ----------------------------------

test("avec zone : préserve TOUJOURS la structure architecturale, quelle que soit l'action demandée", () => {
  const instruction = buildPhotoRedesignInstruction(PROMPT, { x: 0.1, y: 0.6, width: 0.3, height: 0.3 }, "change").toLowerCase();
  for (const preserved of ["géométrie", "perspective", "ouvertures", "cadrage", "structure architecturale"]) assert.ok(instruction.includes(preserved), `doit préserver : ${preserved}`);
});

test("avec zone : demande explicitement de prioriser la zone et de préserver le reste de l'image", () => {
  const instruction = buildPhotoRedesignInstruction(PROMPT, { x: 0.1, y: 0.6, width: 0.3, height: 0.3 }, "change").toLowerCase();
  assert.ok(instruction.includes("zone précise"));
  assert.ok(instruction.includes("en dehors de cette zone, ne modifie rien"));
});

test("avec zone : décrit la position ET les coordonnées en pourcentage de la zone", () => {
  const instruction = buildPhotoRedesignInstruction(PROMPT, { x: 0.1, y: 0.6, width: 0.3, height: 0.3 }, "change");
  assert.ok(instruction.includes("en bas à gauche"));
  assert.ok(instruction.includes("(10%, 60%)"));
  assert.ok(instruction.includes("(40%, 90%)"));
});

test("avec zone : n'autorise plus la transformation libre de toute l'image (paragraphe remplacé)", () => {
  const instruction = buildPhotoRedesignInstruction(PROMPT, { x: 0.1, y: 0.6, width: 0.3, height: 0.3 }, "change");
  assert.equal(instruction.includes("Tu PEUX en revanche transformer librement"), false);
});

test("avec zone, action 'change' : verbe de remplacement", () => {
  const instruction = buildPhotoRedesignInstruction(PROMPT, { x: 0.1, y: 0.6, width: 0.3, height: 0.3 }, "change");
  assert.match(instruction, /Remplace ou modifie ce qui se trouve dans cette zone/);
});

test("avec zone, action 'add' : verbe d'ajout, sans rien retirer en dehors", () => {
  const instruction = buildPhotoRedesignInstruction(PROMPT, { x: 0.1, y: 0.6, width: 0.3, height: 0.3 }, "add");
  assert.match(instruction, /Ajoute dans cette zone/);
});

test("avec zone, action 'remove' : verbe de suppression", () => {
  const instruction = buildPhotoRedesignInstruction(PROMPT, { x: 0.1, y: 0.6, width: 0.3, height: 0.3 }, "remove");
  assert.match(instruction, /Supprime ce qui se trouve dans cette zone/);
});

test("avec zone, zoneAction omise : retombe sur le verbe de 'change' par défaut", () => {
  const withAction = buildPhotoRedesignInstruction(PROMPT, { x: 0.1, y: 0.6, width: 0.3, height: 0.3 }, "change");
  const withoutAction = buildPhotoRedesignInstruction(PROMPT, { x: 0.1, y: 0.6, width: 0.3, height: 0.3 });
  assert.equal(withoutAction, withAction);
});

test("le rappel final change selon la présence d'une zone", () => {
  const withZone = buildPhotoRedesignInstruction(PROMPT, { x: 0.1, y: 0.6, width: 0.3, height: 0.3 }, "change");
  const withoutZone = buildPhotoRedesignInstruction(PROMPT);
  assert.match(withZone, /limite tes changements à la zone sélectionnée/);
  assert.match(withoutZone, /transforme uniquement le mobilier/);
});
