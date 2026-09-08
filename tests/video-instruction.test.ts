import assert from "node:assert/strict";
import test from "node:test";
import { buildVideoInstruction } from "../src/lib/video/video-instruction.ts";

test("buildVideoInstruction demande explicitement de rester fidèle à l'image de référence", () => {
  const instruction = buildVideoInstruction("produit", "cinematique", "").toLowerCase();
  assert.ok(instruction.includes("fidèlement"));
  assert.ok(instruction.includes("géométrie"));
});

test("buildVideoInstruction inclut la consigne du mode ('produit')", () => {
  assert.match(buildVideoInstruction("produit", "cinematique", ""), /Mets en valeur le produit/);
});

test("buildVideoInstruction inclut la consigne du mode ('avant-apres')", () => {
  assert.match(buildVideoInstruction("avant-apres", "cinematique", ""), /transition progressive/);
});

test("buildVideoInstruction inclut la consigne du style", () => {
  assert.match(buildVideoInstruction("produit", "reseaux-sociaux", ""), /rythme rapide/);
});

test("buildVideoInstruction ajoute l'instruction utilisateur seulement si elle est non vide ('Instruction facultative')", () => {
  const withoutPrompt = buildVideoInstruction("produit", "cinematique", "");
  assert.equal(withoutPrompt.includes("Instruction complémentaire"), false);
  const withPrompt = buildVideoInstruction("produit", "cinematique", "travelling lent, lumière chaleureuse");
  assert.match(withPrompt, /Instruction complémentaire de l'utilisateur : travelling lent, lumière chaleureuse/);
});

test("buildVideoInstruction se termine par un rappel de fidélité", () => {
  assert.match(buildVideoInstruction("produit", "cinematique", ""), /Rappel final : reste fidèle/);
});
