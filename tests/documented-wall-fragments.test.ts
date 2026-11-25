import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { recoverDocumentedWallFragments } from '../src/lib/plan-import/documented-wall-fragments.ts';
import { segmentWallWithOpenings } from '../src/lib/3d/geometry.ts';
import { countCutOpenings } from '../src/lib/3d/opening-cut-count.ts';
import type { ProjectPlan } from '../src/types/index.ts';
import type { PdfVectorPage } from '../src/lib/plan-import/pdf-vector-extract.ts';

const fixture = JSON.parse(readFileSync(new URL('./fixtures/documented-wall-fragments.json', import.meta.url), 'utf8'));
const plan: ProjectPlan = fixture.plan;
const page: PdfVectorPage = fixture.page;
const recover = (p = plan, source = page) => recoverDocumentedWallFragments(p, source, fixture.scale, 2);
const added = (p: ProjectPlan) => p.walls.slice(plan.walls.length);

test('restore two hatched, measured wall fragments without changing existing walls or openings', () => {
  const before = JSON.stringify(plan), result = recover();
  assert.deepEqual(added(result).map(w => [w.start, w.end]), [
    [{ x: 9.868, y: 12.1 }, { x: 10.768, y: 12.1 }],
    [{ x: 18.633, y: 6.6 }, { x: 18.868, y: 6.6 }],
  ]);
  assert.deepEqual(result.walls.slice(0, plan.walls.length), plan.walls);
  assert.deepEqual({ ...result, walls: [] }, { ...plan, walls: [] });
  assert.equal(JSON.stringify(plan), before);
  assert.equal(recover(result), result, 're-reading cannot duplicate the fragments');
});

test('the missing strip becomes solid 3D masonry and all existing cuts remain available', () => {
  const result = recover(), wall = added(result)[0];
  const solid = segmentWallWithOpenings(wall, [], 'm');
  assert.equal(solid.segments.length, 1);
  assert.ok(Math.abs(solid.segments[0].length - .9) < .001);
  assert.equal(wall.height, 2.73);
  assert.equal(countCutOpenings(result), countCutOpenings(plan));
});

test('two parallel strokes alone do not turn glazing or paving into solid walls', () => {
  const unhatched = { ...page, segments: page.segments.filter(s => Math.abs(s.ax - s.bx) < .01 || Math.abs(s.ay - s.by) < .01) };
  assert.equal(recover(plan, unhatched), plan);
  const missingFace = { ...page, segments: page.segments.filter(s => Math.abs(s.ay * fixture.scale - 12.05) > .01 || Math.abs(s.by * fixture.scale - 12.05) > .01) };
  assert.ok(!added(recover(plan, missingFace)).some(w => w.start.y === 12.1));
});

test('an explicitly located opening or user correction protects the gap', () => {
  const withDoor: ProjectPlan = { ...plan, doors: [...plan.doors, { id: 'user-door', type: 'door', levelId: plan.levels[0].id,
    position: { x: 10.3, y: 12.1 }, width: .8, height: 2.1, confidence: 1, provenance: { source: 'user' } }] };
  assert.ok(!added(recover(withDoor)).some(w => w.start.y === 12.1));
  const protectedPlan = { ...plan, walls: plan.walls.map(w => ({ ...w, userConfirmation: { fields: ['geometry'], confirmedAt: '2026-10-07', source: 'user' as const } })) };
  assert.equal(recover(protectedPlan), protectedPlan);
});

test('no recovery for a detached fragment, missing scale or multiple levels', () => {
  const detached = { ...plan, walls: plan.walls.filter(w => w.start.x !== w.end.x) };
  assert.equal(recover(detached), detached);
  assert.equal(recoverDocumentedWallFragments(plan, page, NaN, 2), plan);
  const multi = { ...plan, levels: [...plan.levels, { ...plan.levels[0], id: 'upper' }] };
  assert.equal(recover(multi), multi);
});
