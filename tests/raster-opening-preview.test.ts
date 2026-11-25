import assert from 'node:assert/strict';
import test from 'node:test';
import type { ProjectPlan } from '../src/types/index.ts';
import { withRasterOpeningPreview } from '../src/lib/plan-import/raster-opening-preview.ts';
import { canonicalizeArchitecture } from '../src/lib/architecture/canonical-architecture.ts';
import { reconstructBuilding } from '../src/lib/building/reconstruct.ts';
import { countCutOpenings } from '../src/lib/3d/opening-cut-count.ts';

function plan(): ProjectPlan {
  const wall = { id: 'w', start: { x: 0, y: 0 }, end: { x: 10, y: 0 }, axis: 'h' as const, thickness: .3, thicknessStatus: 'known' as const, height: 3, heightStatus: 'known' as const, baseElevationZ: 0, levelId: 'ground', confidence: 1 };
  return {
    schemaVersion: '1.0', unit: 'm', coordinateSystem: { unit: 'm', origin: { x: 0, y: 0 }, axisX: { x: 1, y: 0 }, axisY: { x: 0, y: 1 }, positiveX: 'right', positiveY: 'down', documentOrientation: 'landscape' },
    confidence: 1, source: { filename: 'fixture.pdf', mimeType: 'application/pdf', page: 1, pdfFirstPageOnly: false }, dimensions: { width: 10, height: 8 }, rooms: [], walls: [wall], stairs: [], detectedElements: [],
    levels: [{ id: 'ground', name: 'RDC', index: 0, elevationZ: 0, height: 3, heightStatus: 'known', unit: 'm' }],
    doors: [{ id: 'd', type: 'door', levelId: 'ground', hostWallId: 'w', position: { x: 2, y: 0 }, positionOnWall: .2, width: .9, drawnSymbol: 'swing', reconstructionStatus: 'documented', confidence: .8 }],
    windows: [{ id: 'f', type: 'window', levelId: 'ground', hostWallId: 'w', position: { x: 7, y: 0 }, positionOnWall: .7, width: 1.2, drawnSymbol: 'glazing', reconstructionStatus: 'documented', confidence: .8 }], openings: [],
    pdfEvidence: { page: 2, metresPerPoint: .04, segments: [], geometry: { walls: [wall], facadeSpans: [], openings: [], refusedOpenings: [], extent: { width: 10, height: 8 }, totalWallLength: 10, strokeWidth: null, layerLabel: 'test', dropped: { nonOrthogonal: 0, unpaired: 0, thinStrokes: 0 } } },
  };
}

test('provisional heights survive canonicalization, persistence and the actual wall-cut engine', () => {
  const original = plan(), before = structuredClone(original);
  const preview = withRasterOpeningPreview(original);
  assert.deepEqual(original, before);
  assert.equal(preview.doors[0].heightStatus, 'preview-default');
  assert.deepEqual(preview.windows[0].reconstructionConcerns, ['dimensions']);
  assert.deepEqual(preview.walls, original.walls);
  assert.equal(preview.doors[0].width, original.doors[0].width);
  const canonical = canonicalizeArchitecture(preview, [{ levelId: 'ground', offset: { x: 0, y: 0 }, plan: preview }]);
  assert.ok(canonical.doors[0].canonical);
  const reloaded = reconstructBuilding(JSON.parse(JSON.stringify(canonical)));
  assert.equal(countCutOpenings(reloaded), 2);
  assert.equal(reloaded.doors[0].heightStatus, 'preview-default');
  assert.equal(reloaded.windows[0].reconstructionStatus, 'needs_confirmation');
});

test('uncertain symbols, unknown hosts and documented dimensions are never completed by guessing', () => {
  const original = plan();
  original.doors[0] = { ...original.doors[0], drawnSymbol: 'swing-ambiguous', reconstructionStatus: 'needs_confirmation', reconstructionConcerns: ['host'] };
  original.windows[0] = { ...original.windows[0], height: 1.7, heightStatus: 'known', elevationZ: 1.1 };
  assert.deepEqual(withRasterOpeningPreview(original), original);
  original.doors[0] = { ...original.doors[0], reconstructionStatus: 'documented', drawnSymbol: 'swing', hostWallId: 'missing' };
  assert.deepEqual(withRasterOpeningPreview(original), original);
  const canonical = canonicalizeArchitecture(plan(), [{ levelId: 'ground', offset: { x: 0, y: 0 }, plan: plan() }]);
  assert.deepEqual(withRasterOpeningPreview(canonical), canonical, 'an existing canonical bay without height must remain without height');
});
