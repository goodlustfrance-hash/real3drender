import { test } from 'node:test';
import assert from 'node:assert/strict';
import { detectDrawingBounds, drawingPixels, drawingTexts } from '../src/lib/plan-import/raster-sheet-layout.ts';

const width = 1000, height = 700, scale = 2;
function sheet(options: { frame?: boolean; fullSeparator?: boolean } = {}) {
  const pixels = new Uint8ClampedArray(width * height * 4).fill(255);
  const rect = (x0: number, y0: number, x1: number, y1: number, colour = [20, 20, 20]) => {
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) pixels.set([...colour, 255], (y * width + x) * 4);
  };
  if (options.frame !== false) {
    // A coloured frame is ink too; it must not become a building enclosure.
    rect(10, 10, 989, 12, [180, 125, 40]); rect(10, 687, 989, 689, [180, 125, 40]);
    rect(10, 10, 12, 689, [180, 125, 40]); rect(987, 10, 989, 689, [180, 125, 40]);
  }
  rect(options.fullSeparator === false ? 740 : 12, 620, 987, 622);
  rect(740, 620, 742, 687); // title block division
  // Real building and an exterior pool, with fixed pixel positions.
  rect(200, 140, 700, 151); rect(200, 480, 700, 491);
  rect(200, 140, 211, 491); rect(689, 140, 700, 491);
  rect(70, 220, 150, 380, [40, 180, 195]);
  return pixels;
}
const texts = [
  { text: 'Cuisine', x: 150, y: 100 },
  { text: 'Piscine', x: 50, y: 145 },
  { text: 'Échelle', x: 395, y: 330 },
  { text: '1/50', x: 395, y: 322 },
  { text: 'Format', x: 440, y: 330 },
  { text: 'A3', x: 440, y: 322 },
  { text: 'Bureau', x: 380, y: 337 },
];

test('cadre et cartouche exclus, bâtiment et piscine préservés pixel par pixel dans leur repère', () => {
  const source = sheet(), snapshot = source.slice();
  const bounds = detectDrawingBounds(source, width, height, scale, texts);
  assert.ok(bounds, 'cadre complet et deux champs administratifs reconnus');
  const cleaned = drawingPixels(source, width, height, scale, bounds);
  assert.deepEqual(source, snapshot, 'source non modifiée');
  for (let y = 80; y < 550; y++) {
    assert.ok(cleaned.subarray((y * width + 50) * 4, (y * width + 750) * 4)
      .every((value, i) => value === source[(y * width + 50) * 4 + i]), 'dessin inchangé');
  }
  for (const [x, y] of [[10, 100], [500, 11], [500, 621], [741, 660], [500, 688]]) {
    assert.deepEqual([...cleaned.subarray((y * width + x) * 4, (y * width + x) * 4 + 4)], [255, 255, 255, 255]);
  }
  assert.deepEqual(drawingTexts(texts, bounds).map((t) => t.text), ['Cuisine', 'Piscine']);
  assert.ok(texts.some((t) => t.text === '1/50'), 'échelle conservée dans l’OCR complet');
});

test('rectangle de bâtiment sans cartouche : aucun effacement', () => {
  const pixels = sheet();
  const bounds = detectDrawingBounds(pixels, width, height, scale, texts.slice(0, 2));
  assert.equal(bounds, undefined);
  assert.equal(drawingPixels(pixels, width, height, scale, bounds), pixels);
});

test('plan recadré sans cadre de feuille : aucun effacement même avec une légende', () => {
  assert.equal(detectDrawingBounds(sheet({ frame: false }), width, height, scale, texts), undefined);
});

test('cartouche local dans un angle : ne pas couper le bâtiment adjacent', () => {
  assert.equal(detectDrawingBounds(sheet({ fullSeparator: false }), width, height, scale, texts), undefined);
});

test('un mot OCR répété ne prouve pas un cartouche', () => {
  const one = texts.find((t) => t.text === 'Échelle')!;
  assert.equal(detectDrawingBounds(sheet(), width, height, scale, [one, { ...one }]), undefined);
});

test('les champs au-dessus du séparateur ne justifient pas de retirer le bas de la page', () => {
  assert.equal(detectDrawingBounds(sheet(), width, height, scale, texts.map((t) => ({ ...t, y: 280 }))), undefined);
});

test('une ligne de cote en pleine largeur au-dessus du cartouche ne coupe pas le dessin', () => {
  const pixels = sheet();
  for (let x = 12; x <= 987; x++) pixels.set([20, 20, 20, 255], (470 * width + x) * 4);
  const bounds = detectDrawingBounds(pixels, width, height, scale, texts);
  assert.ok(bounds && bounds.y1 * scale > 600, 'le séparateur retenu est celui du cartouche');
  const cleaned = drawingPixels(pixels, width, height, scale, bounds);
  assert.equal(cleaned[(480 * width + 200) * 4], 20, 'façade sous la cote conservée');
});
