import assert from 'node:assert/strict';
import test from 'node:test';
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { readRasterColourJoinery, applyRasterColourJoinery } from '../src/lib/plan-import/raster-colour-joinery.ts';
import { countCutOpenings } from '../src/lib/3d/opening-cut-count.ts';
import type { ProjectPlan, Wall } from '../src/types';

const base = (): ProjectPlan => ({ schemaVersion: '1.0', unit: 'm', coordinateSystem: { unit: 'm', origin: { x: 0, y: 0 }, axisX: { x: 1, y: 0 }, axisY: { x: 0, y: 1 }, positiveX: 'right', positiveY: 'down', documentOrientation: 'landscape' }, confidence: 1, source: { filename: 'fixture.pdf', mimeType: 'application/pdf', page: 1, pdfFirstPageOnly: false }, dimensions: { width: 10, height: 8 }, rooms: [], walls: [], doors: [], windows: [], openings: [], stairs: [], detectedElements: [], levels: [{ id: 'ground', name: 'RDC', index: 0, elevationZ: 0, height: 2.7, heightStatus: 'known', unit: 'm' }] });
const symbol = { start: { x: 100, y: 100 }, end: { x: 160, y: 100 }, thickness: 10, symbol: 'glazing' as const };
const host = (id: string, y = 2): Wall => ({ id, start: { x: 0, y }, end: { x: 10, y }, thickness: .2, thicknessStatus: 'known', height: 2.7, heightStatus: 'known', baseElevationZ: 0, levelId: 'ground', confidence: 1 });

test('une menuiserie colorée avec deux jambages crée une vraie découpe et reste provisoire en hauteur', () => {
  const p = base(); p.walls = [host('wall')];
  const copy = structuredClone(p);
  const next = applyRasterColourJoinery(p, [symbol], .02, 'ground');
  assert.deepEqual(p, copy);
  assert.equal(next.walls.length, 1);
  assert.equal(next.windows.length, 1);
  assert.equal(next.windows[0].hostWallId, 'wall');
  assert.equal(next.windows[0].heightStatus, 'preview-default');
  assert.equal(countCutOpenings(next), 1);
  assert.equal(applyRasterColourJoinery(next, [symbol], .02, 'ground').windows.length, 1);
});

test('un intervalle entre jambages se referme localement sans déplacer les murs existants', () => {
  const p = base(); p.walls = [host('unrelated', 5)];
  const next = applyRasterColourJoinery(p, [{ ...symbol, symbol: 'swing' }], .02, 'ground');
  assert.deepEqual(next.walls[0], p.walls[0]);
  assert.equal(next.walls.length, 2);
  assert.equal(next.doors.length, 1);
  assert.equal(countCutOpenings(next), 1);
});

test('deux hôtes concurrents ne sont pas départagés arbitrairement', () => {
  const p = base(); p.walls = [host('first'), host('second', 2.01)];
  const next = applyRasterColourJoinery(p, [symbol], .02, 'ground');
  assert.equal(next.walls.length, 2);
  assert.equal(next.windows.length, 0);
});

test('couleurs seules, rectangle de piscine et façade sans deux jambages ne créent aucune ouverture', () => {
  const canvas = createCanvas(500, 300), ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, 500, 300);
  ctx.fillStyle = '#12a9be'; ctx.fillRect(20, 20, 200, 90);
  ctx.strokeStyle = '#0000ff'; ctx.lineWidth = 3; ctx.strokeRect(270, 30, 150, 90);
  ctx.beginPath(); ctx.moveTo(30, 200); ctx.lineTo(150, 200); ctx.stroke();
  ctx.strokeStyle = '#eeaa77'; ctx.beginPath(); ctx.moveTo(250, 230); ctx.lineTo(450, 230); ctx.stroke();
  const pixels = ctx.getImageData(0, 0, 500, 300).data, before = pixels.slice();
  assert.deepEqual(readRasterColourJoinery(pixels, 500, 300, 2), []);
  assert.deepEqual(pixels, before, 'le PDF source ne doit pas être modifié');
});

test('le vrai scan conserve les vitrages et le battant en couleur sans lire le mobilier', async () => {
  for (const [filename, expected] of [['oasis-colour-windows.png', ['glazing', 'glazing', 'glazing', 'glazing']], ['oasis-colour-door.png', ['swing']]] as const) {
    const image = await loadImage(new URL(`./fixtures/${filename}`, import.meta.url).pathname);
    const canvas = createCanvas(image.width, image.height), ctx = canvas.getContext('2d'); ctx.drawImage(image, 0, 0);
    const found = readRasterColourJoinery(ctx.getImageData(0, 0, image.width, image.height).data, image.width, image.height, 3);
    assert.deepEqual(found.map(s => s.symbol), expected);
  }
});
