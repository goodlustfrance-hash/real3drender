import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { applyDimensionedJoinery, readPrintedOpeningDimensions, bindDimensionedOpeningHosts } from '../src/lib/plan-import/dimensioned-joinery.ts';
import { buildSceneModel } from '../src/lib/3d/scene-model.ts';
import { segmentWallWithOpenings } from '../src/lib/3d/geometry.ts';
import { openingDisplayFrame } from '../src/lib/3d/joinery-representation.ts';
import { assembleMultiLevelPlan } from '../src/lib/projects/multi-level-plan.ts';
import type { ProjectPlan } from '../src/types/index.ts';
import type { PdfVectorPage } from '../src/lib/plan-import/pdf-vector-extract.ts';
const fixture = JSON.parse(readFileSync(new URL('./fixtures/dimensioned-plan-evidence.json', import.meta.url), 'utf8')) as { plan: ProjectPlan; page: PdfVectorPage };
const read = (p = fixture.plan, page = fixture.page) => applyDimensionedJoinery(structuredClone(p), page, .02645833333333333, 2);

test('printed width/height pairs include rotated chains and centimetres, without floor dimensions', () => {
 const pairs = readPrintedOpeningDimensions(fixture.page);
 assert.equal(pairs.length, 14);
 assert.ok(pairs.some(p => p.width === .8 && p.height === .95 && p.direction.y === -1));
 assert.ok(pairs.some(p => p.width === 2.4 && p.height === 2.15));
 assert.ok(!pairs.some(p => p.width === 18.9 || p.height === 18.9));
});
test('actual vector sample: 10 external openings and two dimensioned swing doors; all wall geometry unchanged', () => {
 const r = read();
 assert.equal(r.applied.length, 12); assert.equal(r.plan.doors.length, 4); assert.equal(r.plan.windows.length, 8);
 assert.equal(r.plan.openings.length, 4); assert.equal(r.unresolved.length, 4);
 assert.deepEqual(r.plan.walls, fixture.plan.walls);
 assert.deepEqual(r.plan.levels, fixture.plan.levels);
 assert.equal(r.plan.doors.find(o => o.id.endsWith('wv12-o0'))?.height, 2.04);
 assert.equal(r.plan.doors.find(o => o.id.endsWith('wh2-o0'))?.width, 2.4);
 for (const o of [...r.plan.doors, ...r.plan.windows]) assert.ok(openingDisplayFrame(o, o.width!, o.height!), o.id);
});
test('the real opening cuts every overlapping parallel masonry band and all accepted apertures have frames', () => {
 const {plan} = read(), accepted = new Set<string>();
 const model = buildSceneModel(plan);
 for (const view of model) for (const w of view.walls) {
  const result = segmentWallWithOpenings(w.wall, w.openings, plan.unit);
  for (const cut of result.validOpenings) accepted.add(cut.id);
 }
 for (const o of [...plan.doors, ...plan.windows]) {
  assert.ok(accepted.has(o.id), o.id);
  for (const binding of o.hostBindings ?? []) {
   const wall = model.flatMap(v => v.walls).find(w => w.wall.id === binding.hostWallId)!;
   assert.ok(segmentWallWithOpenings(wall.wall, wall.openings, plan.unit).validOpenings.some(c => c.id === o.id), binding.hostWallId);
  }
 }
 assert.ok(plan.windows.some(o => (o.hostBindings?.length ?? 0) > 1));
});
test('no height guessed: removing the printed dimensions leaves the external openings generic', () => {
 const r = read(fixture.plan, { ...fixture.page, texts: fixture.page.texts.filter(t => !/^\d/.test(t.text)) });
 assert.equal(r.applied.length, 0);
});
test('a door swing without its printed height or its host stays unresolved', () => {
 const withoutCurves = read(fixture.plan, { ...fixture.page, curves: [] });
 assert.equal(withoutCurves.plan.doors.length, 2);
 const noWalls = read({ ...fixture.plan, walls: [] }); assert.equal(noWalls.applied.length, 0);
});
test('protect user choices, conflicting dimensions, schedules and idempotence', () => {
 const original = structuredClone(fixture.plan);
 original.openings[0].userConfirmation = { fields: ['type'], confirmedAt: '2026-10-06', source: 'user' };
 original.openings[1].height = 1.8;
 const r = read(original);
 assert.deepEqual(r.plan.openings.find(o => o.id === original.openings[0].id), original.openings[0]);
 assert.deepEqual(r.plan.openings.find(o => o.id === original.openings[1].id), original.openings[1]);
 assert.deepEqual(read(r.plan).plan, r.plan);
 const legacy = structuredClone(fixture.plan);
 assert.deepEqual(bindDimensionedOpeningHosts(legacy), legacy);
});
test('a rejected opening is not recreated from its door swing', () => {
 const original = structuredClone(fixture.plan), rejected = original.openings.find(o => o.id.endsWith('wv12-o0'))!;
 original.openings = original.openings.filter(o => o.id !== rejected.id);
 original.assistedDecisions = [{questionId:'rejected-test-door',kind:'opening',answer:'not-opening',actor:'test',decidedAt:'2026-10-06',undo:{openings:[rejected]}}];
 const r = read(original);
 assert.ok(!r.plan.doors.some(d => Math.hypot(d.position.x-rejected.position.x,d.position.y-rejected.position.y)<.12));
 assert.deepEqual(r.plan.assistedDecisions, original.assistedDecisions);
});
test('registration preserves explicit zero sill and measured opening height', () => {
 const plan = read().plan;
 const assembled = assembleMultiLevelPlan([{ plan, level: 0, name: 'RDC' }]);
 const bay = assembled.plan.windows.find(o => o.id.endsWith('wh26-o0'))!;
 assert.equal(bay.elevationZ, 0); assert.equal(bay.height, 2.15);
});
