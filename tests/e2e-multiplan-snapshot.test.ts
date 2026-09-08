import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { RenderSnapshot } from "../src/lib/3d/types.ts";
import { ARCHITECTURE_LOCK, buildRenderInstruction } from "../src/lib/render/render-instruction.ts";
import { guessDocumentRole } from "../src/lib/projects/project-document.ts";

// Verrouille ce que le parcours E2E « MULTI-PLANS → 3D → RENDU » a réellement produit en
// production : le snapshot capturé à l'appel de rendu est rejoué ici tel quel.
const SNAPSHOT = JSON.parse(readFileSync(new URL("./fixtures/e2e-render-snapshot.json", import.meta.url), "utf8")) as RenderSnapshot;

test("les trois documents du dossier sont classés dans le bon niveau", () => {
  assert.equal(guessDocumentRole("PLAN_RDC.png").level, 0);
  assert.equal(guessDocumentRole("PLAN_R1.png").level, 1);
  assert.equal(guessDocumentRole("PLAN_TOITURE.png").level, "roof");
});

test("le RenderSnapshot décrit UN bâtiment multi-étages, toiture et terrasse comprises", () => {
  const levels = SNAPSHOT.levels;
  assert.ok(levels.length >= 3, `${levels.length} niveaux`);
  // Empilement strictement croissant : jamais deux niveaux à la même altitude.
  for (let index = 1; index < levels.length; index += 1) assert.ok(levels[index].elevationZ > levels[index - 1].elevationZ);
  assert.ok(levels.some((level) => level.kind === "roof-terrace"), "aucune terrasse de toit");
  assert.notEqual(SNAPSHOT.roof, null);
  assert.ok(SNAPSHOT.visibleWalls.length > 10, `${SNAPSHOT.visibleWalls.length} murs`);
});

test("le RenderSnapshot porte les quatre ajouts du Studio", () => {
  assert.ok(SNAPSHOT.exterior.some((object) => object.kind === "palm"), "palmier absent");
  assert.ok(SNAPSHOT.furnitureAssets.length > 0, "mobilier absent");
  assert.ok(Object.keys(SNAPSHOT.materials).length + Object.keys(SNAPSHOT.roomMaterials).length > 0, "matériau absent");
  assert.ok(SNAPSHOT.environment !== null || SNAPSHOT.lighting !== null || SNAPSHOT.season !== null, "ambiance absente");
  assert.ok(SNAPSHOT.camera && SNAPSHOT.camera.fov > 0, "cadrage absent");
});

test("l'instruction envoyée au fournisseur verrouille l'architecture et décrit les étages", () => {
  const instruction = buildRenderInstruction(SNAPSHOT);
  // Verrou d'architecture : présent en TÊTE et répété dans le rappel final (redondance voulue).
  assert.ok(instruction.split(ARCHITECTURE_LOCK).length - 1 >= 2, "verrou d'architecture absent ou unique");
  assert.ok(instruction.startsWith(ARCHITECTURE_LOCK), "le verrou doit ouvrir l'instruction");
  assert.match(instruction, new RegExp(`Bâtiment à ${SNAPSHOT.levels.length} niveaux`));
  assert.match(instruction, /terrasse à ciel ouvert sur le toit/);
  assert.match(instruction, /Toiture présente dans la scène/);
  assert.match(instruction, /ne rends jamais un plain-pied/);
});

test("l'instruction interdit d'ajouter ou de retirer murs, ouvertures et aménagements", () => {
  const instruction = buildRenderInstruction(SNAPSHOT, "ambiance plus chaleureuse");
  assert.match(instruction, /N'ajoute, ne supprime et ne déplace AUCUN mur, AUCUNE ouverture/);
  assert.match(instruction, /SANS jamais changer leur position, leurs dimensions ni leur nombre/);
  // Une nuance utilisateur ne peut jamais lever la contrainte : le rappel final la suit toujours.
  const nuanceIndex = instruction.indexOf("ambiance plus chaleureuse");
  assert.ok(nuanceIndex > 0 && instruction.indexOf("Rappel final", nuanceIndex) > nuanceIndex);
});
