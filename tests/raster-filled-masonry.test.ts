import assert from 'node:assert/strict';
import test from 'node:test';
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { readFilledMasonry } from '../src/lib/plan-import/raster-filled-masonry.ts';
import { masonryFaceSupport } from '../src/lib/plan-import/pdf-filled-masonry.ts';
import { registerRasterSymbols } from '../src/lib/plan-import/raster-symbol-registration.ts';
import type { RasterColourJoinery } from '../src/lib/plan-import/raster-colour-joinery.ts';

const opening = (x: number, y: number, width: number, symbol: RasterColourJoinery['symbol'] = 'glazing'): RasterColourJoinery => ({
  start: { x, y }, end: { x: x + width, y }, thickness: 8, symbol,
});
const target = [opening(100, 100, 40), opening(240, 120, 45), opening(130, 300, 40), opening(380, 250, 20, 'swing'), opening(220, 400, 50)];

test('companion registration uses distributed symbols, preserves coordinates and rejects another layout', () => {
  const companion = target.map(s => ({ ...s,
    start: { x: (s.start.x - 11) / 1.1, y: (s.start.y + 25) / 1.1 },
    end: { x: (s.end.x - 11) / 1.1, y: (s.end.y + 25) / 1.1 },
  }));
  const before = structuredClone(companion), result = registerRasterSymbols(target, companion);
  assert.ok(result);
  assert.equal(result.matches, 5);
  assert.ok(Math.abs(result.scale - 1.1) < 1e-8);
  assert.ok(Math.abs(result.offset.x - 11) < 1e-8 && Math.abs(result.offset.y + 25) < 1e-8);
  assert.deepEqual(companion, before);
  assert.equal(registerRasterSymbols(target, target.map((s, i) => ({ ...s, start: { ...s.start, y: s.start.y + i * 25 }, end: { ...s.end, y: s.end.y + i * 25 } }))), null);
});

test('a row of repeated windows and competing registrations cannot anchor a different floor', () => {
  const row = [0, 150, 300, 450].map(x => opening(x, 100, 40));
  assert.equal(registerRasterSymbols(row, row), null);
  const twoCopies = [...target, ...target.map(s => ({ ...s, start: { x: s.start.x + 800, y: s.start.y }, end: { x: s.end.x + 800, y: s.end.y } }))];
  assert.equal(registerRasterSymbols(twoCopies, target), null);
  assert.equal(registerRasterSymbols(Array(100).fill(target[0]), target), null);
});

test('grey floor fills and antialiased furniture outlines alone are not masonry', () => {
  const canvas = createCanvas(800, 600), ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, 800, 600);
  ctx.fillStyle = '#c7c7c7'; ctx.fillRect(30, 30, 740, 540);
  assert.equal(readFilledMasonry(ctx.getImageData(0, 0, 800, 600).data, 800, 600, .02), null);
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, 800, 600);
  ctx.strokeStyle = '#111'; ctx.lineWidth = 1.3;
  for (let x = 20; x < 700; x += 100) ctx.strokeRect(x + .25, 100.25, 80, 160);
  assert.equal(readFilledMasonry(ctx.getImageData(0, 0, 800, 600).data, 800, 600, .02), null);
});

test('Oasis masonry crop retains the 7 m living-room bay and bedroom windows, without filling furniture', async () => {
  const image = await loadImage(new URL('./fixtures/oasis-filled-masonry.png', import.meta.url).pathname);
  const canvas = createCanvas(image.width, image.height), ctx = canvas.getContext('2d'); ctx.drawImage(image, 0, 0);
  const pixels = ctx.getImageData(0, 0, image.width, image.height).data, before = pixels.slice();
  // Diagnostic metric calibration, not a declaration that the original PDF's 1/50 is valid.
  const mpp = .0421 / 3;
  const found = readFilledMasonry(pixels, image.width, image.height, mpp);
  assert.ok(found);
  const at = (x: number, y: number) => ({ x: (x - 775) * mpp, y: (y - 415) * mpp });
  const livingBay = at(2264, 766);
  assert.ok(found.reading.openings.some(o => o.evidence === 'glazing' && Math.hypot(o.position.x - livingBay.x, o.position.y - livingBay.y) < .3 && o.width > 6.8 && o.width < 7.3), 'large black glazing strokes must survive separately from the masonry layer');
  for (const x of [1000, 1294, 1589, 1886]) {
    const centre = at(x, x === 1000 ? 1144 : 1215);
    assert.ok(found.reading.openings.some(o => o.evidence === 'glazing' && Math.hypot(o.position.x - centre.x, o.position.y - centre.y) < .3), `bedroom glazing at source x=${x}`);
  }
  const sofa = at(2420, 760);
  assert.ok(found.reading.walls.every(w => {
    const dx = w.end.x - w.start.x, dy = w.end.y - w.start.y;
    const t = Math.max(0, Math.min(1, ((sofa.x - w.start.x) * dx + (sofa.y - w.start.y) * dy) / (dx * dx + dy * dy)));
    return Math.hypot(sofa.x - w.start.x - dx * t, sofa.y - w.start.y - dy * t) > .4;
  }), 'no wall through the living-room sofa');
  assert.ok(masonryFaceSupport(found, pixels, image.width, image.height, mpp) > .9);
  assert.equal(masonryFaceSupport(found, new Uint8ClampedArray(pixels.length).fill(255), image.width, image.height, mpp), 0);
  assert.deepEqual(pixels, before);
});
