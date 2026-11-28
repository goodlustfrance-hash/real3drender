// UN TRAIT FIN QUI SORT DE L'ENVELOPPE BÂTIE N'EST PAS UN MUR. Géométries synthétiques.
import test from "node:test";
import assert from "node:assert/strict";
import { strokesOutsideEnvelope } from "../src/lib/plan-import/outside-envelope.ts";

const wall = (id: string, ax: number, ay: number, bx: number, by: number, thickness: number) => ({ id, start: { x: ax, y: ay }, end: { x: bx, y: by }, thickness });
// Une maison de 10 × 6 m en maçonnerie de 20 cm, une cloison intérieure, une pièce close de chaque côté.
const house = [wall("n", 0, 0, 10, 0, 0.2), wall("s", 0, 6, 10, 6, 0.2), wall("w", 0, 0, 0, 6, 0.2), wall("e", 10, 0, 10, 6, 0.2), wall("cloison", 5, 0, 5, 6, 0.08)];
const rooms = [{ polygon: [{ x: 0.1, y: 0.1 }, { x: 4.9, y: 0.1 }, { x: 4.9, y: 5.9 }, { x: 0.1, y: 5.9 }] }, { polygon: [{ x: 5.1, y: 0.1 }, { x: 9.9, y: 0.1 }, { x: 9.9, y: 5.9 }, { x: 5.1, y: 5.9 }] }];
const ids = (walls: Array<{ id: string }>) => walls.map((entry) => entry.id).sort();

test("la plage d'une piscine et la rive d'une terrasse, dessinées en trait fin dans le jardin, sont écartées", () => {
  const walls = [...house, wall("plage-piscine", 8, 5, 8, 20, 0.07), wall("rive-terrasse", 0, 7.2, 9, 7.2, 0.12)];
  assert.deepEqual(ids(strokesOutsideEnvelope(walls, rooms)), ["plage-piscine", "rive-terrasse"]);
});

test("une cloison intérieure reste, même fine, et même si sa zone n'a pas été refermée en pièce", () => {
  assert.deepEqual(strokesOutsideEnvelope(house, rooms), []);
  assert.deepEqual(strokesOutsideEnvelope(house, [rooms[0]!]), [], "entourée de maçonnerie : elle est dedans");
});

test("un mur épais reste un mur où qu'il soit : clôture, muret, local isolé", () => {
  const walls = [...house, wall("cloture", -5, 15, 15, 15, 0.2)];
  assert.deepEqual(strokesOutsideEnvelope(walls, rooms), []);
});

test("sans pièce close ni maçonnerie, rien ne peut être dit dehors", () => {
  const thin = [wall("a", 0, 0, 10, 0, 0.08), wall("b", 0, 3, 10, 3, 0.08)];
  assert.deepEqual(strokesOutsideEnvelope(thin, []), []);
  assert.deepEqual(strokesOutsideEnvelope(thin, rooms), []);
});

// UNE IMAGE SURCHARGÉE NE SE CONSTRUIT PAS (chiffres mesurés sur des captures d'un plan coté).
test("une lecture d'image avec une porte pour quatre murs, ou quatre-vingts pièces, n'est pas un niveau", async () => {
  const { isCrowdedImageReading } = await import("../src/lib/plan-import/pdf-vector-plan.ts");
  assert.equal(isCrowdedImageReading({ walls: 852, doors: 390, rooms: 176 }), true);
  assert.equal(isCrowdedImageReading({ walls: 313, doors: 75, rooms: 88 }), true);
  // Un appartement, une villa, un grand plateau d'hôtel restent lus.
  assert.equal(isCrowdedImageReading({ walls: 10, doors: 6, rooms: 7 }), false);
  assert.equal(isCrowdedImageReading({ walls: 203, doors: 14, rooms: 15 }), false);
  assert.equal(isCrowdedImageReading({ walls: 420, doors: 60, rooms: 55 }), false);
});
