import assert from "node:assert/strict";
import test from "node:test";
import { facadeRowsOf, matchFacadeConstraints, clipToBays, type FacadeRow, type LineOpenings } from "../src/lib/plan-import/semantic-constraints.ts";

// Mission « SÉMANTIQUE CORRECTE MAIS CANONICAL ARCHITECTURE FAUSSE » : la séquence d'une planche
// de façade est une CONTRAINTE, pas une annotation. Ces tests fixent les deux invariants :
// la classification trumeau/murereau est RELATIVE AU DOCUMENT (médiane des ouvertures), et une
// ouverture qui recouvre un trumeau projeté est scindée — jamais laissée en baie continue.

const candidate = (x0: number, x1: number, y0 = 0.4, y1 = 0.46, type = "fenetre") => ({
  polygon: [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }],
  type,
  confidence: 0.9,
});

test("facadeRowsOf sépare les baies aux trumeaux, joint aux murereaux", () => {
  // Deux groupes de trois fenêtres : écarts internes 0,006 (murereau), écart entre groupes 0,06
  // (large comme une ouverture médiane 0,05) → deux baies distinctes, un trumeau.
  const rows = facadeRowsOf([
    candidate(0.20, 0.25), candidate(0.256, 0.306), candidate(0.312, 0.362),
    candidate(0.422, 0.472), candidate(0.478, 0.528), candidate(0.534, 0.584),
  ]);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].bays.length, 2, "trois fenêtres jointes par leurs murereaux = UNE baie");
  assert.deepEqual(rows[0].piers.map(([p0, p1]) => [Number(p0.toFixed(3)), Number(p1.toFixed(3))]), [[0.362, 0.422]]);
});

test("une rangée sans trumeau ne contraint rien", () => {
  const rows: FacadeRow[] = facadeRowsOf([candidate(0.3, 0.4)]);
  const line: LineOpenings = { lineKey: "h1.0", lineLo: 0, lineHi: 10, windows: [{ id: "w", lo: 1, hi: 9 }] };
  assert.equal(matchFacadeConstraints(rows, [line]).length, 0, "une baie unique recouvre trivialement tout — aucune alternation à imposer");
});

test("clipToBays borne chaque ouverture aux intervalles vitrés de la façade", () => {
  // La baie continue du plan recouvre deux baies source : deux morceaux DISTINCTS, chacun DANS
  // sa baie — jamais sur le trumeau [3,4], jamais plus large que la zone vitrée prouvée.
  const spans = clipToBays({ lo: 1, hi: 9 }, [[2, 3], [4, 8]]);
  assert.deepEqual(spans, [[2, 3], [4, 8]]);
  // Le débord sur les pleins de bord est retiré : l'ouverture vit dans sa baie, point.
  assert.deepEqual(clipToBays({ lo: 1, hi: 9 }, [[2, 7]]), [[2, 7]]);
  // Le plan lit une ouverture où la façade dessine plein : contradiction rendue à l'utilisateur.
  assert.deepEqual(clipToBays({ lo: 1, hi: 9 }, [[20, 25]]), []);
});
