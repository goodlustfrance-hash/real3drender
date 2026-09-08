import assert from "node:assert/strict";
import test from "node:test";
import { buildRenderInstruction } from "../src/lib/render/render-instruction.ts";
import type { RenderSnapshot } from "../src/lib/3d/types.ts";

// Couvre l'instruction système du rendu (étape "ImageRenderProvider", point 4) : doit
// explicitement demander de conserver l'architecture et ne jamais autoriser un "redesign" libre.

const SNAPSHOT: RenderSnapshot = {
  roof: null,
  exterior: [], levels: [],
  projectId: "project-1",
  camera: { id: "current", name: "Vue actuelle", position: { x: 8, y: 7, z: 9 }, target: { x: 0, y: 0, z: 0 }, fov: 45 },
  environment: { id: "env-evening-interior", name: "Soirée intérieure", type: "evening", intensity: 0.6, background: "#3d3a3f" },
  lighting: { id: "light-evening", name: "Soir", sunIntensity: 0.5, ambientIntensity: 0.7, temperature: 3200 },
  season: null,
  visibleWalls: ["wall-1", "wall-2"],
  materials: { "wall-1": "paint-sage-green" },
  roomMaterials: { "room-1": "paint-warm-white" },
  furnitureAssets: [{ entityId: "furniture-1", assetId: "asset-sofa-placeholder", variantId: "lin-naturel" }],
};

const EMPTY_SNAPSHOT: RenderSnapshot = { ...SNAPSHOT, environment: null, lighting: null, season: null, visibleWalls: [], materials: {}, roomMaterials: {}, furnitureAssets: [], roof: null, exterior: [] };

test("l'instruction exige explicitement la conservation des murs, ouvertures, proportions, perspective et disposition du mobilier", () => {
  const instruction = buildRenderInstruction(SNAPSHOT);
  for (const term of ["murs", "ouvertures", "perspective", "mobilier", "proportions"]) assert.ok(instruction.toLowerCase().includes(term), `terme manquant : ${term}`);
});

test("l'instruction interdit explicitement de redessiner/réagencer la pièce", () => {
  const instruction = buildRenderInstruction(SNAPSHOT);
  assert.ok(/redessine jamais|pas.*une tâche de redécoration/i.test(instruction));
});

test("l'instruction ne demande d'améliorer que le réalisme (matériaux, lumière, ombres, détails, qualité photo)", () => {
  const instruction = buildRenderInstruction(SNAPSHOT);
  for (const term of ["matériaux", "lumière", "ombres", "détails de surface", "photographique"]) assert.ok(instruction.includes(term), `terme manquant : ${term}`);
});

test("l'instruction résume les murs/matériaux/mobilier/ambiance réels du snapshot", () => {
  const instruction = buildRenderInstruction(SNAPSHOT);
  assert.ok(instruction.includes("wall-1"));
  assert.ok(instruction.includes("paint-sage-green"));
  assert.ok(instruction.includes("asset-sofa-placeholder"));
  assert.ok(instruction.includes("Soirée intérieure"));
  assert.ok(instruction.includes("3200"));
});

test("l'instruction résume aussi les matériaux de sol et la variante de mobilier (Phase 4 — Asset & Material Foundation), distincts des matériaux de mur", () => {
  const instruction = buildRenderInstruction(SNAPSHOT);
  assert.ok(instruction.includes("room-1"));
  assert.ok(instruction.includes("paint-warm-white"));
  assert.ok(instruction.includes("variante lin-naturel"));
});

test("l'instruction indique clairement l'absence de matériau de sol quand roomMaterials est vide, sans jamais l'inventer", () => {
  const instruction = buildRenderInstruction(EMPTY_SNAPSHOT);
  assert.ok(/aucun matériau de sol/i.test(instruction));
});

test("l'instruction reste cohérente pour un snapshot sans ambiance, matériau ou mobilier (jamais une exception)", () => {
  const instruction = buildRenderInstruction(EMPTY_SNAPSHOT);
  assert.equal(typeof instruction, "string");
  assert.ok(instruction.length > 0);
});

test("une nuance utilisateur facultative est ajoutée, mais accompagnée d'un rappel qu'elle ne justifie jamais un changement d'architecture", () => {
  const withNote = buildRenderInstruction(SNAPSHOT, "ambiance plus chaleureuse");
  assert.ok(withNote.includes("ambiance plus chaleureuse"));
  assert.ok(/ne justifie jamais un changement d'architecture/.test(withNote));
  const without = buildRenderInstruction(SNAPSHOT);
  assert.equal(without.includes("ambiance plus chaleureuse"), false);
});

test("une nuance utilisateur vide ou blanche est ignorée", () => {
  const withBlank = buildRenderInstruction(SNAPSHOT, "   ");
  const without = buildRenderInstruction(SNAPSHOT);
  assert.equal(withBlank, without);
});
