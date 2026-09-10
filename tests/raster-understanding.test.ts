import assert from "node:assert/strict";
import test from "node:test";
import { normalizeUnderstanding, UNDERSTANDING_PROMPT_VERSION } from "../src/lib/plan-import/raster-understanding.ts";

// Mission « PIPELINE RASTER PROFESSIONNEL » : la couche de compréhension visuelle produit des
// CANDIDATS sémantiques validés — jamais une géométrie. Ce test fixe la discipline du schéma :
// un modèle bavard, une coordonnée hors bornes, un polygone dégénéré ne peuvent pas faire
// dérailler le pipeline, et aucune dimension métrique ne transite par cette couche.

test("normalizeUnderstanding rejette l'illisible et garde le lisible", () => {
  const normalized = normalizeUnderstanding({
    pageRole: "plan_rdc",
    buildingRegion: [{ x: 0.1, y: 0.1 }, { x: 0.9, y: 0.1 }, { x: 0.9, y: 0.8 }, { x: 0.1, y: 0.8 }],
    walls: [{ polygon: [{ x: -0.5, y: 0.2 }, { x: 2, y: 0.2 }, { x: 0.5, y: 0.3 }], type: "mur", confidence: 0.9 }],
    openings: [
      { polygon: [{ x: 0.3, y: 0.4 }, { x: 0.5, y: 0.4 }, { x: 0.5, y: 0.45 }, { x: 0.3, y: 0.45 }], type: "baie", text: "A10", confidence: 1.7 },
      { polygon: [{ x: 0.1, y: 0.1 }], type: "baie" },
      "pas un objet",
    ],
    pools: [{ polygon: [{ x: 0.0, y: 0.0 }, { x: 0.2, y: 0.0 }, { x: 0.2, y: 0.2 }, { x: 0.0, y: 0.2 }], type: "piscine" }],
    ignoredRegions: [{ polygon: [{ x: 0.6, y: 0.6 }, { x: 0.7, y: 0.6 }, { x: 0.7, y: 0.7 }, { x: 0.6, y: 0.7 }], type: "mobilier", confidence: 0.85 }],
    champInconnu: { sneaky: true },
  }, 7);

  assert.equal(normalized.promptVersion, UNDERSTANDING_PROMPT_VERSION);
  assert.equal(normalized.page, 7);
  assert.equal(normalized.pageRole, "plan_rdc");
  assert.ok(normalized.buildingRegion && normalized.buildingRegion.length === 4);
  // Coordonnées resserrées sur [0,1] — un modèle qui sort de la page ne sort pas du cadre.
  assert.deepEqual(normalized.walls[0].polygon, [{ x: 0, y: 0.2 }, { x: 1, y: 0.2 }, { x: 0.5, y: 0.3 }]);
  assert.equal(normalized.walls[0].confidence, 0.9);
  // Le candidat à un seul sommet est rejeté ; la confiance hors bornes est resserrée ; le
  // non-objet est ignoré — le tableau reste typé et prévisible.
  assert.equal(normalized.openings.length, 1);
  assert.equal(normalized.openings[0].text, "A10");
  assert.equal(normalized.openings[0].confidence, 1);
  assert.equal(normalized.pools[0].confidence, 0.5, "confiance absente = 0,5, jamais une invention");
  assert.equal((normalized as unknown as Record<string, unknown>)["champInconnu"], undefined, "champ hors schéma ignoré");

test("normalizeUnderstanding accepte les paires compactes [x,y] des modèles de vision", () => {
  const normalized = normalizeUnderstanding({
    pageRole: "plan_toiture",
    pools: [{ polygon: [[0.1, 0.2], [0.4, 0.2], [0.4, 0.5], [0.1, 0.5]], type: "piscine", confidence: 0.9 }],
    ignoredRegions: [{ polygon: [[0.6, 0.6], [0.7, 0.6], [0.7, 0.7], [0.6, 0.7]], type: "mobilier" }],
  }, 3);
  assert.deepEqual(normalized.pools[0].polygon, [{ x: 0.1, y: 0.2 }, { x: 0.4, y: 0.2 }, { x: 0.4, y: 0.5 }, { x: 0.1, y: 0.5 }]);
  assert.equal(normalized.ignoredRegions[0].type, "mobilier");
});
});

test("normalizeUnderstanding produit un objet complet depuis n'importe quelle entrée", () => {
  const fromGarbage = normalizeUnderstanding("n'importe quoi", 2);
  assert.equal(fromGarbage.pageRole, "autre");
  assert.deepEqual(fromGarbage.openings, []);
  assert.deepEqual(fromGarbage.ignoredRegions, []);
  assert.equal(fromGarbage.buildingRegion, undefined);
  const fromNull = normalizeUnderstanding(null, 3);
  assert.equal(fromNull.pageRole, "autre");
  assert.equal(fromNull.walls.length, 0);
});
