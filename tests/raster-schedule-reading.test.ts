import assert from "node:assert/strict";
import test from "node:test";
import { withoutTableRules } from "../src/lib/plan-import/raster-table-ocr.ts";
import { readMenuiserieSchedule } from "../src/lib/architecture/menuiserie-schedule.ts";
import { readRuledGrid } from '../src/lib/plan-import/pdf-ruled-grid.ts';

const word = (text: string, x: number, y: number) => ({ text, x, y });
const headers = [word("REFERENCES", 10, 10), word("DESCRIPTIONS", 100, 10), word("Largeur (cm)", 300, 10), word("Hauteur (cm)", 400, 10), word("Quantité", 500, 10)];
function read(rows: ReturnType<typeof word>[]) {
  return readMenuiserieSchedule({ texts: [...headers, ...rows], segments: [], documentId: "scan", documentName: "Menuiseries", page: 1 });
}

test('une grille détectée avec REF: A1 garde le lecteur des colonnes largeur et hauteur', () => {
  const segment = (ax: number, ay: number, bx: number, by: number) => ({ ax, ay, bx, by, width: 1, colour: '#000000', paint: 20 });
  const segments = [
    ...[0, 80, 280, 380, 480, 550].map(x => segment(x, 0, x, 140)),
    ...[0, 30, 70, 110, 140].map(y => segment(0, y, 550, y)),
  ];
  const texts = [...headers,
    word('REF: A1', 10, 50), word('Fenêtre', 100, 50), word('120', 300, 50), word('140', 400, 50), word('3', 500, 50),
    word('REF: P1', 10, 90), word('Porte', 100, 90), word('90', 300, 90), word('215', 400, 90), word('1', 500, 90),
    word('REF: A13', 10, 125), word('Fenêtre', 100, 125), word('300', 400, 125), word('60', 500, 125),
  ];
  assert.ok(readRuledGrid(segments, texts), 'la régression exige une vraie grille détectée');
  const result = readMenuiserieSchedule({ segments, texts, documentId: 'scan', documentName: 'Menuiseries', page: 20 });
  assert.ok(result);
  assert.deepEqual(result.items.map(i => [i.reference, i.width, i.height]), [['A-1', 1.2, 1.4], ['P-1', .9, 2.15]]);
  assert.ok(result.unreadable.some(i => i.reference === 'A-13'), 'une largeur absente reste absente');
});

test("les largeurs de 60 et 90 cm sont lues sans confondre les quantités", () => {
  const result = read([
    word("REF:", 10, 50), word("A5", 45, 50), word("Fenêtre", 100, 50), word("60", 300, 50), word("300", 400, 50), word("12", 500, 50),
    word("REF:", 10, 80), word("P1", 45, 80), word("Porte", 100, 80), word("90", 300, 80), word("300", 400, 80), word("90", 500, 80),
    word("REF:", 10, 110), word("P2", 45, 110), word("Porte", 100, 110), word("300", 400, 110), word("60", 500, 110),
  ]);
  assert.ok(result);
  assert.deepEqual(result.items.map(i => [i.reference, i.width, i.height]), [["A-5", 0.6, 3], ["P-1", 0.9, 3]]);
  assert.equal(result.unreadable[0]?.reference, "P-2", "une case largeur vide ne récupère ni la hauteur ni la quantité");
});

test("AT lu par l'OCR ne fabrique pas une seconde menuiserie A7", () => {
  const result = read([
    word("REF:", 10, 50), word("AT", 45, 50), word("Châssis", 100, 50), word("220", 300, 50), word("300", 400, 50),
    word("REF:", 10, 80), word("A7", 45, 80), word("Fenêtre", 100, 80), word("120", 300, 80), word("120", 400, 80),
  ]);
  assert.ok(result);
  assert.deepEqual(result.items.map(i => [i.reference, i.width, i.height]), [["A-7", 1.2, 1.2]]);
  assert.equal(result.unreadable.length, 1);
  assert.equal(result.unreadable[0].reference, null);
});

test("une hauteur décalée par une description sur deux lignes rejoint sa fiche", () => {
  const result = read([
    word("Fixe bas:100", 430, 40),
    word("REF:", 10, 48), word("A5", 45, 48), word("Fenêtre", 100, 48), word("60", 300, 48), word("300", 400, 51),
    word("REF:", 10, 80), word("A6", 45, 80), word("Fixe", 100, 80), word("300", 300, 80), word("300", 400, 80),
    word("Maitre:", 10, 150), word("A3", 500, 150), word("Format", 500, 155),
  ]);
  assert.ok(result);
  assert.deepEqual(result.items.map(i => [i.reference, i.width, i.height]), [["A-5", 0.6, 3], ["A-6", 3, 3]]);
  assert.deepEqual(result.unreadable, [], "le format A3 du cartouche n'est pas une menuiserie");
});

test("le nettoyage OCR retire les réglures, conserve les caractères et le raster source", () => {
  const width = 400, height = 300, pixels = new Uint8ClampedArray(width * height * 4).fill(255);
  const black = (x: number, y: number) => { for (let c = 0; c < 3; c++) pixels[(y * width + x) * 4 + c] = 0; };
  for (let x = 20; x < 380; x++) black(x, 100);
  for (let y = 20; y < 280; y++) black(200, y);
  // Deux traits courts, de l'ordre d'un caractère, entre les réglures.
  for (let y = 50; y < 70; y++) black(150, y);
  for (let x = 150; x < 162; x++) black(x, 50);
  const source = pixels.slice(), clean = withoutTableRules(pixels, width, height);
  assert.deepEqual(pixels, source);
  assert.equal(clean[(100 * width + 100) * 4], 255);
  assert.equal(clean[(150 * width + 200) * 4], 255);
  assert.equal(clean[(60 * width + 150) * 4], 0);
  assert.equal(clean[(50 * width + 155) * 4], 0);
  assert.equal(clean[(150 * width + 200) * 4 + 3], 255);
});
