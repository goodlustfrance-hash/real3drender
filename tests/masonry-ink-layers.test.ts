import assert from "node:assert/strict";
import test from "node:test";
import { buildVectorGeometry, type VectorSegment } from "../src/lib/plan-import/pdf-vector-walls.ts";
import { plateCeilingHeight } from "../src/lib/architecture/document-marks.ts";

// LA MAÇONNERIE N'EST PAS TOUJOURS NOIRE.
//
// Mesuré sur un plan RDC réel au 1/75 : les murs y sont tracés en gris moyen (« #3b3b3b » pour les
// porteurs, « #8f8f8f » pour les cloisons) tandis que le NOIR PUR porte les axes, les chaînes de
// cotes et les appareils sanitaires. Une règle qui retient « l'encre la plus sombre » y retient
// donc exactement ce qu'il faut écarter, et rend une emprise de 22,22 m là où la planche imprime
// 18,9 m hors-tout.
//
// Ce que ces tests fixent, et qui compte autant : ce qui a été appris en écartant les couleurs ne
// doit pas être perdu. Une planche entièrement verte reste un refus — le vert est de la
// végétation, pas de la maçonnerie. Le noir reste trié PLUME PAR PLUME, jamais fondu en une seule
// couche : c'est la finesse du trait qui distingue la menuiserie de la maçonnerie.

const METRES_PER_POINT = 0.02;

/** Un rectangle de murs : deux faces parallèles par côté, à l'épaisseur demandée (en points).
 *  Chaque face est tracée en QUATRE morceaux, comme un plan réel — une couche doit compter assez de
 *  traits pour être une famille de dessin (voir MIN_STROKES_PER_CLASS). */
function room(colour: string, width: number, size: number, thickness: number, shift = 0): VectorSegment[] {
  const segments: VectorSegment[] = [];
  const pieces = 4;
  const face = (ax: number, ay: number, bx: number, by: number) => {
    for (let piece = 0; piece < pieces; piece += 1) {
      const from = piece / pieces, to = (piece + 1) / pieces;
      segments.push({ colour, width, ax: ax + (bx - ax) * from, ay: ay + (by - ay) * from, bx: ax + (bx - ax) * to, by: ay + (by - ay) * to, paint: 0 });
    }
  };
  for (const offset of [0, thickness]) {
    face(shift, offset, shift + size, offset);
    face(shift, size - offset, shift + size, size - offset);
    face(shift + offset, 0, shift + offset, size);
    face(shift + size - offset, 0, shift + size - offset, size);
  }
  return segments;
}

test("une maçonnerie tracée en gris est lue, alors qu'aucun trait noir ne s'apparie", () => {
  // Le noir ne porte ici que des axes : des traits isolés, qui ne s'apparient en aucun mur.
  const axes: VectorSegment[] = [
    { colour: "#000000", width: 1, ax: -50, ay: 150, bx: 400, by: 150, paint: 0 },
    { colour: "#000000", width: 1, ax: 150, ay: -50, bx: 150, by: 400, paint: 0 },
  ];
  const grey = buildVectorGeometry([...room("#8f8f8f", 0.7, 300, 10), ...axes], METRES_PER_POINT, "level-0");
  assert.ok(grey, "la planche porte des murs : elle ne doit pas être refusée");
  assert.ok(grey!.extent.width > 5, `emprise ${grey!.extent.width} : c'est le rectangle gris qui fait le bâtiment`);
  assert.match(grey!.layerLabel, /#8f8f8f/);
});

test("une planche sans encre NEUTRE reste un refus : le vert est de la végétation, pas un mur", () => {
  assert.equal(buildVectorGeometry(room("#00aa00", 4, 300, 10), METRES_PER_POINT, "level-0"), null);
  assert.equal(buildVectorGeometry(room("#c50000", 4, 300, 10), METRES_PER_POINT, "level-0"), null);
  assert.equal(buildVectorGeometry(room("#105689", 4, 300, 10), METRES_PER_POINT, "level-0"), null);
});

test("l'encre blanche ne peut pas être de la maçonnerie : elle ne peint rien", () => {
  // Le blanc dessine un rectangle DEUX FOIS plus grand : s'il concourait, il gagnerait.
  const drawing = [...room("#ffffff", 0.7, 600, 10), ...room("#8f8f8f", 0.7, 300, 10)];
  const geometry = buildVectorGeometry(drawing, METRES_PER_POINT, "level-0");
  assert.ok(geometry);
  assert.ok(geometry!.extent.width < 8, `emprise ${geometry!.extent.width} : le masque blanc ne doit pas faire le bâtiment`);
});

test("la cote hors-tout imprimée départage deux lectures, sans rien fabriquer", () => {
  // Deux rectangles gris : le bâtiment (300 pt = 6 m) et un cadre de repérage plus grand
  // (600 pt = 12 m) qui relève davantage de métré. Seule la planche peut dire lequel est le bâti.
  const drawing = [...room("#8f8f8f", 0.7, 300, 10), ...room("#3b3b3b", 0.7, 600, 10)];
  const sansCote = buildVectorGeometry(drawing, METRES_PER_POINT, "level-0")!;
  assert.ok(sansCote.extent.width > 10, "sans cote imprimée, c'est le métré qui décide, comme avant");
  const avecCote = buildVectorGeometry(drawing, METRES_PER_POINT, "level-0", { overall: [6] })!;
  assert.ok(avecCote.extent.width < 8, `emprise ${avecCote.extent.width} : la lecture doit s'accorder avec la cote 6 m`);
  // Une cote qu'aucune lecture n'atteint ne fabrique rien : tout le monde reste en lice.
  const coteAbsurde = buildVectorGeometry(drawing, METRES_PER_POINT, "level-0", { overall: [97] })!;
  assert.deepEqual(coteAbsurde.extent, sansCote.extent);
});

test("la hauteur sous plafond est LUE quand la planche l'imprime, et refusée quand elle hésite", () => {
  assert.deepEqual(plateCeilingHeight([{ text: "HSP 2.50" }, { text: "Cuisine" }, { text: "HSP 2.50" }]), { metres: 2.5, occurrences: 2, notes: ["HSP 2.50", "HSP 2.50"] });
  assert.equal(plateCeilingHeight([{ text: "H.S.P: 2,70" }])!.metres, 2.7);
  // Deux hauteurs différentes : rien ne dit laquelle va à quel mur.
  assert.equal(plateCeilingHeight([{ text: "HSP 2.50" }, { text: "HSP 3.20" }]), null);
  // Une valeur impossible n'est pas une hauteur sous plafond.
  assert.equal(plateCeilingHeight([{ text: "HSP 12.50" }]), null);
  assert.equal(plateCeilingHeight([{ text: "Chambre 1" }]), null);
});
