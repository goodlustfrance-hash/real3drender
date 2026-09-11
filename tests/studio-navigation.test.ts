import assert from "node:assert/strict";
import test from "node:test";
import { DECOR_ALIASES, isToolActive, STUDIO_TOOLS } from "../src/lib/workspace/studio-tools.ts";
import { DECOR_SECTION_LABELS } from "../src/lib/workspace/decor-intent.ts";
import { TOOL_CATALOG } from "../src/lib/workspace/tool-catalog.ts";

// LE CRITÈRE FINAL DU TICKET, en toutes lettres : « BARRE SIMPLE : Structure / Décorer / Rendu /
// Visite 360 / Sources ». C'est la promesse la plus visible, et celle qu'un futur ajout d'outil
// ferait régresser sans bruit.

test("la barre principale porte les cinq outils du ticket, et rien qui les double", () => {
  const labels = STUDIO_TOOLS.map((tool) => tool.label);
  for (const expected of ["Structure", "Décorer", "Rendu", "Visite 360°", "Sources"]) {
    assert.ok(labels.includes(expected), `« ${expected} » a disparu de la barre`);
  }
  // Les cinq entrées que le ticket demande de regrouper ne doivent PLUS être des outils principaux.
  for (const removed of ["Mobilier", "Matériaux", "Extérieur", "Lumière", "Imagine"]) {
    assert.equal(labels.includes(removed), false, `« ${removed} » est redevenu un outil de la barre`);
  }
  // Sélection (l'état par défaut) et Caméra, que le ticket autorise, complètent la liste.
  assert.deepEqual(labels, ["Sélection", "Structure", "Décorer", "Rendu", "Visite 360°", "Sources", "Caméra"]);
});

test("les anciens identifiants restent des destinations valides, vers le bon onglet de Décorer", () => {
  // Un lien profond /projets/<id>?outil=materials ne doit atterrir nulle part ailleurs.
  assert.equal(DECOR_ALIASES.materials, "materials");
  assert.equal(DECOR_ALIASES.add, "furniture");
  assert.equal(DECOR_ALIASES.exterior, "exterior");
  assert.equal(DECOR_ALIASES.light, "light");
  assert.equal(DECOR_ALIASES.imagine, "style");
  // Et chaque cible est un onglet qui existe réellement dans Décorer.
  for (const section of Object.values(DECOR_ALIASES)) {
    assert.ok(section && section in DECOR_SECTION_LABELS, `onglet inconnu : ${section}`);
  }
});

test("aucun outil du catalogue ne pointe vers un panneau qui n'existe plus", () => {
  const known = new Set(STUDIO_TOOLS.map((tool) => tool.id));
  for (const tool of TOOL_CATALOG) {
    if (!tool.action) continue;
    assert.ok(known.has(tool.action) || tool.action in DECOR_ALIASES, `« ${tool.label} » ouvre « ${tool.action} », qui n'est ni un outil ni un onglet de Décorer`);
  }
});

test("« Décorer » reste allumé quand on y arrive par une de ses anciennes sous-sections", () => {
  assert.equal(isToolActive("decor", "materials"), true);
  assert.equal(isToolActive("decor", "imagine"), true);
  assert.equal(isToolActive("decor", "render"), false);
  // « Sélection » n'est actif que lorsqu'aucun panneau n'est ouvert : c'est l'état par défaut.
  assert.equal(isToolActive("select", null), true);
  assert.equal(isToolActive("select", "structure"), false);
  assert.equal(isToolActive("structure", "structure"), true);
});

test("un lien profond initialise réellement Décorer sur la sous-section demandée", async () => {
  const { initialStudioTool } = await import("../src/lib/workspace/studio-tools.ts");
  for (const [action, section] of Object.entries(DECOR_ALIASES)) {
    assert.deepEqual(initialStudioTool(action as keyof typeof DECOR_ALIASES), { action: "decor", decorSection: section });
  }
  assert.deepEqual(initialStudioTool("render"), { action: "render", decorSection: "all" });
  assert.deepEqual(initialStudioTool("select"), { action: null, decorSection: "all" });
});
