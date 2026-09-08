// Sécurité « ouverture sans hauteur » (ticket « OPENING HEIGHT SAFETY »).
//
// Le moteur de segmentation savait déjà écarter une ouverture incomplète, mais la CLÉ DE CACHE
// levait avant lui : le rendu du mur, donc la scène, donc le Studio tombait pour une seule donnée
// partielle. Ces trois tests fixent le contrat : on ne plante pas, on n'invente pas, on le dit.
import assert from "node:assert/strict";
import test from "node:test";
import type { Opening, Wall } from "../src/types/index.ts";
import { cachedWallSegmentation, describeOpeningRejections, wallSegmentationKey } from "../src/lib/3d/geometry-cache.ts";
import { openingWallFillers } from "../src/lib/3d/geometry.ts";

const wall: Wall = { id: "wall-0", start: { x: 0, y: 0 }, end: { x: 6, y: 0 }, thickness: 0.2, thicknessStatus: "known", height: 2.5, baseElevationZ: 0, levelId: "level-0", confidence: 1 };

const opening = (id: string, type: Opening["type"], over: Partial<Opening> = {}): Opening =>
  ({ id, type, hostWallId: "wall-0", levelId: "level-0", position: { x: 3, y: 0 }, positionOnWall: 0.5, width: 1.2, height: 1.1, elevationZ: 0.9, confidence: 1, ...over });

test("une ouverture sans hauteur ne fait plus tomber le rendu, et aucune hauteur n'est inventée", () => {
  // Le cas exact du bug : une fenêtre ET une porte dépourvues de `height`.
  const openings = [opening("win-0", "window", { height: undefined }), opening("door-0", "door", { positionOnWall: 0.2, height: undefined })];
  // La clé de cache elle-même levait RangeError("La valeur doit être fini.") avant tout calcul.
  assert.doesNotThrow(() => wallSegmentationKey(wall, openings, "m"));
  const result = cachedWallSegmentation(wall, openings, "m");
  // Le mur reste ENTIER et rendable : c'est ce qui garde le Studio fonctionnel.
  assert.equal(result.segments.length, 1);
  assert.ok(result.segments[0].length > 5.9);
  // Aucune ouverture n'est fabriquée avec une hauteur de repli : elles sont écartées, avec un motif.
  assert.deepEqual(result.validOpenings, []);
  assert.deepEqual(result.rejectedOpenings.map((rejected) => rejected.id).sort(), ["door-0", "win-0"]);
  for (const rejected of result.rejectedOpenings) assert.match(rejected.reason, /hauteur manquante ou invalide/);
  // Une largeur ou une position manquante suit exactement le même chemin, sans exception.
  assert.doesNotThrow(() => cachedWallSegmentation(wall, [opening("win-1", "window", { width: undefined }), opening("win-2", "window", { positionOnWall: undefined })], "m"));
});

test("les données valides sont inchangées, et le cache s'invalide quand la hauteur arrive", () => {
  const complete = [opening("win-0", "window")];
  const result = cachedWallSegmentation(wall, complete, "m");
  assert.equal(result.validOpenings.length, 1);
  assert.equal(result.validOpenings[0].height, 1.1);
  assert.equal(result.validOpenings[0].elevationZ, 0.9);
  assert.deepEqual(result.rejectedOpenings, []);
  // Deux segments de mur de part et d'autre de la baie, plus l'allège et le linteau.
  assert.equal(result.segments.length, 2);
  assert.deepEqual(openingWallFillers(result.validOpenings[0], 2.5).map((filler) => filler.kind), ["sill", "lintel"]);
  // Compléter la hauteur DOIT changer la clé : sinon le mur resterait figé sur son état incomplet.
  const incomplete = [opening("win-0", "window", { height: undefined })];
  assert.notEqual(wallSegmentationKey(wall, incomplete, "m"), wallSegmentationKey(wall, complete, "m"));
  // Et deux ouvertures incomplètes distinctes ne se confondent jamais dans le cache.
  assert.notEqual(wallSegmentationKey(wall, [opening("a", "window", { height: undefined })], "m"), wallSegmentationKey(wall, [opening("b", "window", { height: undefined })], "m"));
});

test("une ouverture écartée est diagnostiquée : quel mur, laquelle, pourquoi", () => {
  const result = cachedWallSegmentation(wall, [opening("win-9", "window", { height: undefined })], "m");
  const lines = describeOpeningRejections(wall.id, result);
  assert.equal(lines.length, 1);
  assert.match(lines[0], /win-9/);
  assert.match(lines[0], /wall-0/);
  assert.match(lines[0], /hauteur manquante ou invalide/);
  assert.deepEqual(describeOpeningRejections(wall.id, cachedWallSegmentation(wall, [opening("win-ok", "window")], "m")), []);
});
