import assert from "node:assert/strict";
import test from "node:test";
import { blackStrokeClasses, buildVectorGeometry, masonryStrokeWidth, structuralWalls, type VectorSegment } from "../src/lib/plan-import/pdf-vector-walls.ts";

// LA PLUME DE LA MAÇONNERIE, quand la plus épaisse n'est pas la bonne.
//
// Mesuré sur un dossier réel (plan RDC au 1/75, 22 760 traits) : la classe noire la plus épaisse
// était une plume de cadre. Elle donnait 5 murs bruts et AUCUN mur structurel — toute la planche
// était refusée, non pas faute d'encre, mais parce qu'on avait choisi la mauvaise plume.
//
// Ce que ces tests fixent, et qui compte autant : le RECOURS ne se déclenche QUE sur un échec
// complet. Sur Villa Mimoun, la plus épaisse donne 19 murs structurels et les autres 0 à 3 ;
// reclasser « par le plus grand nombre de faces » y cassait la lecture. Une planche qui lit
// correctement ne doit jamais être recalculée.

const METRES_PER_POINT = 0.02;

function stroke(colour: string, width: number, ax: number, ay: number, bx: number, by: number): VectorSegment {
  return { colour, width, ax, ay, bx, by, paint: 0 };
}

/** Un rectangle de murs : deux faces parallèles par côté, à l'épaisseur demandée (en points). */
function room(colour: string, width: number, size: number, thickness: number): VectorSegment[] {
  const segments: VectorSegment[] = [];
  for (const offset of [0, thickness]) {
    segments.push(stroke(colour, width, 0, offset, size, offset));
    segments.push(stroke(colour, width, 0, size - offset, size, size - offset));
    segments.push(stroke(colour, width, offset, 0, offset, size));
    segments.push(stroke(colour, width, size - offset, 0, size - offset, size));
  }
  // La classe doit être statistiquement représentée (MIN_STROKES_PER_CLASS).
  for (let index = 0; index < 20; index += 1) segments.push(stroke(colour, width, index, size + 2, index + 0.5, size + 2));
  return segments;
}

/** Une plume épaisse qui ne dessine QUE des traits isolés : un cadre, des axes — rien qui s'apparie. */
function frame(colour: string, width: number): VectorSegment[] {
  return Array.from({ length: 24 }, (_, index) => stroke(colour, width, index * 3, 0, index * 3, 60));
}

test("la plume la plus épaisse reste la maçonnerie quand elle dessine réellement des murs", () => {
  const drawing = [...room("#000000", 4, 300, 10), ...room("#000000", 1, 120, 6)];
  assert.equal(masonryStrokeWidth(drawing), 4, "la classe noire la plus épaisse est la maçonnerie");
  const geometry = buildVectorGeometry(drawing, METRES_PER_POINT, "level-0")!;
  const kept = structuralWalls(geometry.walls).kept;
  assert.ok(kept.length > 0);
  // Les murs retenus sont ceux de la plume épaisse : l'emprise est celle du grand rectangle.
  assert.ok(geometry.extent.width > 4, `emprise ${geometry.extent.width}`);
});

test("une plume épaisse qui n'appareille AUCUN mur cède la place à la suivante", () => {
  // Le cas réellement mesuré : le trait le plus gras est un cadre, la maçonnerie est en dessous.
  const drawing = [...frame("#000000", 4), ...room("#000000", 1, 300, 10)];
  assert.equal(masonryStrokeWidth(drawing), 4, "la règle de plume, elle, ne change pas");
  const geometry = buildVectorGeometry(drawing, METRES_PER_POINT, "level-0")!;
  assert.ok(structuralWalls(geometry.walls).kept.length > 0, "la planche n'est plus refusée faute de murs");
});

test("le recours ne se déclenche PAS quand la plume épaisse lit correctement", () => {
  // Une plume fine qui produirait PLUS de faces ne doit pas voler la place à la maçonnerie :
  // c'est ce qui cassait Villa Mimoun quand la règle était « le plus de faces gagne ».
  const masonry = room("#000000", 4, 300, 10);
  const furniture = [...room("#000000", 1, 40, 4), ...room("#000000", 1, 60, 4).map((s) => ({ ...s, ax: s.ax + 100, bx: s.bx + 100 }))];
  const geometry = buildVectorGeometry([...masonry, ...furniture], METRES_PER_POINT, "level-0")!;
  // L'emprise reste celle de la maçonnerie (300 pt × 0,02 = 6 m), pas celle du mobilier.
  assert.ok(geometry.extent.width > 5, `emprise ${geometry.extent.width} : la plume épaisse doit rester la maçonnerie`);
});

test("les classes de plume sont rendues de la plus épaisse à la plus fine, seuil de représentativité compris", () => {
  const drawing = [...room("#000000", 4, 300, 10), ...room("#000000", 1, 120, 6), stroke("#000000", 9, 0, 0, 5, 0)];
  // La plume 9 n'a qu'un trait : elle n'est pas une famille de dessin.
  assert.deepEqual(blackStrokeClasses(drawing), [4, 1]);
  assert.deepEqual(blackStrokeClasses([]), []);
});

test("une planche sans aucun trait noir reste un refus, pas un repli sur une autre couleur", () => {
  const green = room("#00aa00", 4, 300, 10);
  assert.equal(masonryStrokeWidth(green), null);
  assert.equal(buildVectorGeometry(green, METRES_PER_POINT, "level-0"), null);
});
