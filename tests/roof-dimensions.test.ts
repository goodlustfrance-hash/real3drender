import test from 'node:test';
import assert from 'node:assert/strict';
import { roofDimensions, resizeCadRoof, validRoofDimensions } from '../src/lib/3d/roof-dimensions.ts';
import { createEditHistory, commitSceneEdit, undo, redo } from '../src/lib/3d/edit-history.ts';
import { createEditsDocument, serializeEditsDocument, restoreSceneEdits } from '../src/lib/3d/edit-persistence.ts';
import { demoProjectPlan } from '../src/lib/3d/fixture.ts';
import { effectivePlan } from '../src/lib/3d/effective-plan.ts';
import { hasSceneEdits, isSceneEdits } from '../src/lib/3d/scene-edits.ts';
import type { CadRoof, PlanUnit } from '../src/types/index.ts';
import type { SceneEditContext } from '../src/lib/3d/types.ts';

const roof: CadRoof = { id: 'garage', kind: 'flat', status: 'kept', outline: [{ x: 0, y: 0 }, { x: 6, y: 0 }, { x: 6, y: 4 }, { x: 0, y: 4 }],
  holes: [[{ x: 1, y: 1 }, { x: 2, y: 1 }, { x: 2, y: 2 }, { x: 1, y: 2 }]], thickness: .2, elevationZ: 3,
  areaM2: 23, label: 'Garage', pitchDegrees: 0, pitchStatus: 'flat', reason: 'Fixture', confidence: 1 };
const context: SceneEditContext = { walls: [], openings: [], rooms: [], placements: [], catalog: [], levelIds: [], unit: 'm', editableRoofs: [roof] };

test('rotated roof scales around its centre in its own axes, including holes, in m/cm/mm', () => {
  for (const [unit, multiplier] of [['m', 1], ['cm', 100], ['mm', 1000]] as [PlanUnit, number][]) {
    const transform = (p: {x:number;y:number}) => ({ x: (10 + (p.x-p.y)/Math.sqrt(2))*multiplier, y: (20 + (p.x+p.y)/Math.sqrt(2))*multiplier });
    const original = { ...roof, outline: roof.outline.map(transform), holes: roof.holes?.map(r => r.map(transform)) };
    const before = JSON.stringify(original), initial = roofDimensions(original, unit);
    assert.ok(Math.abs(initial.length - 6) < 1e-9); assert.ok(Math.abs(initial.width - 4) < 1e-9);
    const resized = resizeCadRoof(original, { ...initial, length: 3, width: 8, thickness: .35, elevationZ: 3.2 }, unit);
    const d = roofDimensions(resized, unit, initial.axisAngle);
    assert.ok(Math.abs(d.length - 3) < 1e-9); assert.ok(Math.abs(d.width - 8) < 1e-9);
    const centre = (r: CadRoof) => r.outline.reduce((p,a)=>({x:p.x+a.x/4,y:p.y+a.y/4}),{x:0,y:0});
    assert.ok(Math.hypot(centre(resized).x-centre(original).x, centre(resized).y-centre(original).y) < 1e-8);
    assert.notDeepEqual(resized.holes, original.holes); assert.ok(Math.abs(resized.areaM2-23)<1e-9);
    assert.equal(resized.elevationZ,3.2); assert.equal(resized.thickness,.35); assert.equal(JSON.stringify(original),before);
  }
});

test('roof dimensions survive undo, redo and reload and reach the effective scene without changing walls or source', () => {
  const source = { ...demoProjectPlan, cadRoofs: [roof] }, snapshot = JSON.stringify(source);
  const dimensions = { ...roofDimensions(roof, 'm'), length: 9, width: 5, thickness: .3, offsetX: .3, offsetY: -.2 };
  const result = commitSceneEdit(createEditHistory(), { kind: 'cad-roof-dimensions', entityId: roof.id, dimensions }, context);
  assert.equal(result.rejected,null); assert.equal(hasSceneEdits(result.history.present),true);
  const restored = restoreSceneEdits(serializeEditsDocument(createEditsDocument(result.history.present)));
  assert.deepEqual(restored.cadRoofDimensions?.garage,dimensions);
  const effective = effectivePlan(source,restored);
  assert.equal(roofDimensions(effective.cadRoofs![0],'m').length,9); assert.equal(effective.cadRoofs![0].areaM2,23*1.5*1.25);
  assert.strictEqual(effective.walls,source.walls); assert.equal(JSON.stringify(source),snapshot);
  assert.equal(effectivePlan(source,undo(result.history).present).cadRoofs![0].outline[1].x,6);
  assert.deepEqual(redo(undo(result.history)).present.cadRoofDimensions,restored.cadRoofDimensions);
  const reset = commitSceneEdit(result.history,{kind:'cad-roof-dimensions',entityId:roof.id,dimensions:null},context);
  assert.deepEqual(effectivePlan(source,reset.history.present).cadRoofs,source.cadRoofs);
});

test('invalid values, unknown ids and pitched roofs are rejected without modifying the scene', () => {
  const dimensions = roofDimensions(roof,'m');
  for (const value of [NaN, Infinity, 0, -1]) {
    assert.equal(validRoofDimensions({...dimensions,length:value}),false);
    const result = commitSceneEdit(createEditHistory(),{kind:'cad-roof-dimensions',entityId:roof.id,dimensions:{...dimensions,length:value}},context);
    assert.ok(result.rejected); assert.equal(hasSceneEdits(result.history.present),false);
    assert.equal(isSceneEdits({...result.history.present,cadRoofDimensions:{garage:{...dimensions,length:value}}}),false);
  }
  assert.ok(commitSceneEdit(createEditHistory(),{kind:'cad-roof-dimensions',entityId:'unknown',dimensions},context).rejected);
  assert.ok(commitSceneEdit(createEditHistory(),{kind:'cad-roof-dimensions',entityId:roof.id,dimensions},{...context,editableRoofs:[{...roof,kind:'pitched'}]}).rejected);
});

test('one-sided resizing keeps the opposite edge fixed after repeated edits and translation', async () => {
  const { resizeRoofToward, roofEditFrame } = await import('../src/lib/3d/roof-dimensions.ts');
  for (const [unit, multiplier] of [['m',1],['cm',100],['mm',1000]] as [PlanUnit,number][]) {
    const angle = Math.PI/3;
    const original = {...roof, outline:roof.outline.map(p=>({x:(p.x*Math.cos(angle)-p.y*Math.sin(angle))*multiplier,y:(p.x*Math.sin(angle)+p.y*Math.cos(angle))*multiplier}))};
    let d: import('../src/lib/3d/roof-dimensions.ts').CadRoofDimensions = {...roofDimensions(original,unit),offsetX:2,offsetY:-1};
    const before = roofEditFrame(original,unit,d);
    d = resizeRoofToward(d,'length',d.length+.3,1);
    d = resizeRoofToward(d,'length',d.length+.3,1);
    const after = roofEditFrame(original,unit,d);
    assert.ok(Math.hypot(before.edges[0].x-after.edges[0].x,before.edges[0].y-after.edges[0].y)<1e-9);
    assert.ok(Math.abs(Math.hypot(before.edges[1].x-after.edges[1].x,before.edges[1].y-after.edges[1].y)-.6)<1e-9);
    const output = resizeCadRoof(original,d,unit);
    const actual = roofEditFrame(output,unit,{...roofDimensions(output,unit,d.axisAngle),offsetX:0,offsetY:0});
    assert.ok(Math.hypot(actual.center.x-after.center.x,actual.center.y-after.center.y)<1e-9);
    assert.equal(validRoofDimensions({...d,offsetX:NaN}),false);
  }
});
