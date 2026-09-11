import assert from "node:assert/strict";
import test from "node:test";
import { readDecorIntent } from "../src/lib/workspace/decor-intent.ts";

// Les SEPT phrases écrites noir sur blanc dans le ticket (point 2). Si l'une d'elles n'atteint plus
// la bonne fonction interne, DÉCORER n'est plus un outil unique : c'est un champ décoratif.

test("les sept demandes du ticket atteignent chacune la bonne fonction interne", () => {
  assert.equal(readDecorIntent("Décore ce salon en contemporain").kind, "style");
  assert.equal(readDecorIntent("Remplace ce canapé par le canapé Mira").kind, "furniture");
  assert.equal(readDecorIntent("Ajoute une table basse").kind, "furniture");
  assert.equal(readDecorIntent("Change le sol en parquet clair").kind, "material");
  assert.equal(readDecorIntent("Passe les murs en beige").kind, "material");
  assert.equal(readDecorIntent("Ajoute des plantes").kind, "furniture");
  assert.equal(readDecorIntent("Crée un jardin méditerranéen").kind, "staging");
  assert.equal(readDecorIntent("Fais une ambiance soirée chaleureuse").kind, "light");
});

test("un décor nommé ouvre le preset RÉEL du catalogue, jamais un identifiant inventé", () => {
  const intent = readDecorIntent("Crée un jardin méditerranéen");
  assert.equal(intent.stagingId, "garden-mediterranean");
  assert.match(intent.explanation, /architecture reste verrouillée/);
  assert.equal(readDecorIntent("mets une piscine resort autour de la maison").stagingId, "pool-resort");
});

test("chaque sous-section s'ouvre sur l'onglet correspondant", () => {
  assert.equal(readDecorIntent("Change le sol en parquet clair").section, "materials");
  assert.equal(readDecorIntent("Ajoute une table basse").section, "furniture");
  assert.equal(readDecorIntent("Fais une ambiance soirée chaleureuse").section, "light");
  assert.equal(readDecorIntent("Plante des arbres sur le terrain").section, "exterior");
  assert.equal(readDecorIntent("Décore ce salon en contemporain").section, "style");
});

test("« contemporain » seul reste un STYLE : il ne déclenche pas une génération de paysage", () => {
  // Sans mot d'environnement, le décor « Jardin contemporain » ne doit pas être présumé.
  const style = readDecorIntent("je veux un salon contemporain");
  assert.equal(style.kind, "style");
  assert.equal(style.stagingId, undefined);
  // Avec le mot « jardin », l'intention devient explicite.
  assert.equal(readDecorIntent("un jardin contemporain autour de la villa").stagingId, "garden-contemporary");
});

test("la décision est toujours EXPLICABLE : les mots reconnus sont rendus à l'utilisateur", () => {
  const intent = readDecorIntent("Change le sol en parquet clair");
  assert.ok(intent.matched.includes("sol") && intent.matched.includes("parquet"));
  assert.ok(intent.explanation.length > 0);
});

test("une phrase vide ou incomprise ne modifie JAMAIS la scène", () => {
  assert.equal(readDecorIntent("").kind, "render");
  assert.equal(readDecorIntent("   ").section, "all");
  // Une demande hors vocabulaire part au rendu, qui ne touche pas au modèle 3D.
  assert.equal(readDecorIntent("fais quelque chose de joli").kind, "render");
});

test("« remplace ce canapé » va au mobilier même si la phrase nomme un mur", () => {
  const intent = readDecorIntent("remplace le canapé qui est contre le mur");
  assert.equal(intent.kind, "furniture");
  assert.match(intent.explanation, /bibliothèque/);
});

test("replace and delete preserve their operation; product names are passed without a project whitelist", () => {
  const replacement = readDecorIntent("Remplace ce canapé par le canapé Atlas");
  assert.equal(replacement.furnitureAction, "replace");
  assert.equal(replacement.productQuery, "canapé Atlas");
  assert.equal(readDecorIntent("Supprime cette table").furnitureAction, "delete");
  assert.equal(readDecorIntent("Ajoute une table basse.").productQuery, "table basse");
  assert.equal(readDecorIntent("Remplace ce canapé contre le mur").productQuery, undefined);
});

test("material and lighting suggestions resolve real catalog choices without inventing an asset", () => {
  assert.equal(readDecorIntent("Passe les murs en beige").materialId, "paint-sand");
  assert.equal(readDecorIntent("Change le sol en parquet clair").materialId, "wood-oak-parquet");
  assert.equal(readDecorIntent("Fais une ambiance soirée chaleureuse").ambianceId, "evening");
  assert.equal(readDecorIntent("Change le sol").materialId, undefined);
  assert.equal(readDecorIntent("Lumière fantaisie").ambianceId, undefined);
});
