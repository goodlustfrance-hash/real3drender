import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { preserveRebuiltSite } from '../src/lib/architecture/rebuild-site.ts';
import { validateAndNormalizePlan } from '../src/lib/plan-analysis.ts';
import { createFileProjectStore } from '../src/lib/projects/project-store.ts';
import type { ProjectPlan, SitePlan } from '../src/types/index.ts';

const poly = [{ x: 1, y: 2 }, { x: 4, y: 2 }, { x: 4, y: 6 }, { x: 1, y: 6 }];
const site = (): SitePlan => ({
  documentId: 'site', documentName: 'Ground', page: 2, metresPerPoint: .02, scaleMatches: 2, nominalMetresPerPoint: .02, nominalDeviation: 0,
  registration: { offset: { x: 0, y: 0 }, matchRatio: .9, margin: .2, drawn: { width: 10, height: 8 }, built: { width: 8, height: 6 } }, datumOffset: .3,
  pools: [{ id: 'pool', polygon: poly, length: 4, width: 3, depth: 1.4, depthStatus: 'measured', depthMarks: [.4, 1.4], waterElevationZ: -.3, label: 'Pool', confidence: .8 }],
  surfaces: [{ id: 'deck', kind: 'pool_deck', polygon: poly, holes: [poly], elevationZ: -.1, label: null, confidence: .8 }],
  landscape: [{ id: 'tree', kind: 'tree', polygon: poly, position: { x: 1, y: 2 }, spread: 3, confidence: .8 }],
  pergolas: [{ id: 'pergola', polygon: poly, height: 2.8, label: null, confidence: .8 }],
  parcel: { polygon: poly, holes: [poly], areaM2: 12, elevationZ: -.3, platform: { polygon: poly, elevationZ: 0 }, boundaryThickness: .2, sourceDocument: 'site', page: 2, confidence: .8 },
  boundary: { runs: [{ start: poly[0], end: poly[1] }], openings: [{ id: 'gate', start: poly[0], end: poly[1], center: { x: 2.5, y: 2 }, width: 3, widthStatus: 'drawn', nature: null, confidence: .8 }], thickness: .2, height: 2, heightStatus: 'documented', heightSource: 'section', previewHeight: 2, elevationZ: -.3, totalLength: 14, sourceDocument: 'site', page: 2, confidence: .8 },
  refused: [],
});

function plan(scale = .02, offset = { x: 0, y: 0 }): ProjectPlan {
  const p = validateAndNormalizePlan({ unit: 'm', rooms: [], walls: [], windows: [], doors: [], openings: [], stairs: [], detectedElements: [], confidence: 1 });
  p.coordinateSystem = { unit: 'm', origin: { x: 0, y: 0 }, axisX: { x: 1, y: 0 }, axisY: { x: 0, y: 1 }, positiveX: 'right', positiveY: 'down', documentOrientation: 'landscape', imageToPlan: { scaleX: scale, scaleY: scale, offsetX: 0, offsetY: 0, rotationDegrees: 0 } };
  p.pdfEvidence = { page: 2, metresPerPoint: scale, segments: Array.from({ length: 8 }, (_, i) => ({ ax: i * 10, ay: i % 2 * 40, bx: i * 10 + 20, by: i % 2 * 40, colour: '#000', width: 2, paint: 1 })),
    geometry: { walls: [], openings: [], facadeSpans: [], refusedOpenings: [], extent: { width: 10, height: 8 }, totalWallLength: 0, strokeWidth: 2, layerLabel: 'masonry', dropped: { nonOrthogonal: 0, unpaired: 0, thinStrokes: 0 } } };
  p.architecturalSources = { version: 1, registered: { walls: [], windows: [], doors: [], openings: [] }, levels: [{ levelId: p.levels[0].id, offset, plan: structuredClone(p) }] };
  return p;
}

test('omitted site survives a rebuild unchanged, including all external elements', () => {
  const previous = { ...plan(), site: site() }, snapshot = structuredClone(previous);
  const next = preserveRebuiltSite(previous, plan());
  assert.deepEqual(next.site, previous.site);
  assert.deepEqual(previous, snapshot);
  assert.deepEqual(preserveRebuiltSite(previous, next), next);
  const empty = { ...site(), pools: [], surfaces: [], landscape: [], pergolas: [], parcel: undefined, boundary: undefined };
  assert.deepEqual(preserveRebuiltSite(previous, { ...plan(), site: empty }).site, empty, 'an explicit new site is authoritative');
});

test('same PDF traces carry every XY element through scale and registration without scaling Z', () => {
  const previous = { ...plan(.02, { x: 1, y: 2 }), site: site() };
  const rebuilt = preserveRebuiltSite(previous, plan(.04, { x: 4, y: 5 }));
  const s = rebuilt.site!, transformed = poly.map(p => ({ x: p.x * 2 + 2, y: p.y * 2 + 1 }));
  assert.deepEqual(s.pools[0].polygon, transformed); assert.equal(s.pools[0].length, 8); assert.equal(s.pools[0].width, 6);
  assert.equal(s.pools[0].depth, 1.4); assert.equal(s.pools[0].waterElevationZ, -.3); assert.deepEqual(s.pools[0].depthMarks, [.4, 1.4]);
  assert.deepEqual(s.surfaces[0].polygon, transformed); assert.deepEqual(s.surfaces[0].holes, [transformed]); assert.equal(s.surfaces[0].elevationZ, -.1);
  assert.deepEqual(s.landscape[0].position, transformed[0]); assert.equal(s.landscape[0].spread, 6); assert.deepEqual(s.landscape[0].polygon, transformed);
  assert.deepEqual(s.pergolas[0].polygon, transformed); assert.equal(s.pergolas[0].height, 2.8);
  assert.deepEqual(s.parcel!.polygon, transformed); assert.deepEqual(s.parcel!.holes, [transformed]); assert.equal(s.parcel!.areaM2, 48);
  assert.deepEqual(s.parcel!.platform, { polygon: transformed, elevationZ: 0 }); assert.equal(s.parcel!.elevationZ, -.3);
  assert.deepEqual(s.boundary!.runs[0], { start: transformed[0], end: transformed[1] }); assert.equal(s.boundary!.openings[0].width, 6);
  assert.deepEqual(s.boundary!.openings[0].center, { x: 7, y: 5 }); assert.equal(s.boundary!.height, 2); assert.equal(s.boundary!.elevationZ, -.3);
  assert.equal(s.datumOffset, .3); assert.equal(s.metresPerPoint, .04); assert.equal(s.scaleMatches, 0); assert.equal(s.registration.matchRatio, 0);
  assert.deepEqual(s.rebuildRegistration, { page: 2, scale: 2, offset: { x: 2, y: 1 }, method: 'identical-primary-pdf-traces' });
  assert.deepEqual(preserveRebuiltSite(previous, rebuilt), rebuilt, 'second preservation must not apply the transform twice');
});

test('unknown, rotated, changed-page and vertical frames cannot silently erase or displace the site', () => {
  const previous = { ...plan(), site: site() };
  for (const alter of [
    (p: ProjectPlan) => { delete p.architecturalSources; },
    (p: ProjectPlan) => { p.architecturalSources!.levels[0].plan.pdfEvidence!.segments[0].ax++; },
    (p: ProjectPlan) => { p.architecturalSources!.levels[0].plan.pdfEvidence!.page++; },
    (p: ProjectPlan) => { p.architecturalSources!.levels[0].plan.coordinateSystem.imageToPlan!.rotationDegrees = 90; },
    (p: ProjectPlan) => { p.levels[0].elevationZ = 1; },
  ]) {
    const next = plan(.04); alter(next);
    assert.throws(() => preserveRebuiltSite(previous, next), /SITE_FRAME_CHANGED/);
  }
  previous.site.boundary!.openings[0].widthStatus = 'measured';
  assert.throws(() => preserveRebuiltSite(previous, plan(.04)), /SITE_FRAME_CHANGED/, 'documented gate width cannot be rescaled');
});

test('carried site survives the real file store and reconstruction without duplicate scaling', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'rebuild-site-'));
  try {
    const store = createFileProjectStore(dir), project = await store.create({ userId: 'owner', name: 'Site', sourceType: 'plan-analysis' });
    const previous = { ...plan(), site: site() };
    await store.savePlanIfOwned(project.id, 'owner', previous);
    const next = preserveRebuiltSite(previous, plan(.04));
    await store.savePlanIfOwned(project.id, 'owner', next);
    const saved = (await store.getForUser(project.id, 'owner'))!.plan!;
    assert.deepEqual(saved.site, next.site);
    await store.savePlanIfOwned(project.id, 'owner', saved);
    assert.deepEqual((await store.getForUser(project.id, 'owner'))!.plan!.site, next.site);
    const removed = { ...saved }; delete removed.site;
    await store.savePlanIfOwned(project.id, 'owner', removed);
    assert.equal((await store.getForUser(project.id, 'owner'))!.plan!.site, undefined, 'ordinary edits can still delete a site explicitly');
  } finally { await rm(dir, { recursive: true, force: true }); }
});
