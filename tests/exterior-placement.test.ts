import test from 'node:test';
import assert from 'node:assert/strict';
import { placeExterior } from '../src/lib/3d/exterior-placement.ts';
import { createExteriorObject } from '../src/lib/3d/exterior-catalog.ts';
import { createSceneEdits, applySceneEditOperation, serializeSceneEdits, parseSceneEdits } from '../src/lib/3d/scene-edits.ts';

test('ground is centred on an offset plan in metres, centimetres and millimetres, below the floor', () => {
  for (const [unit, scale] of [['m',1],['cm',100],['mm',1000]] as const) {
    const walls = [{start:{x:-20*scale,y:40*scale},end:{x:-10*scale,y:50*scale}}];
    const before = JSON.stringify(walls);
    const ground = placeExterior(createExteriorObject('ground','grass',{x:0,y:0})!,walls,[],unit);
    assert.deepEqual(ground.position,{x:-15*scale,y:45*scale});
    assert.equal(ground.dimensions.width,22);
    assert.equal(ground.elevationZ + ground.dimensions.height,0);
    assert.equal(JSON.stringify(walls),before);
    const pool = placeExterior(createExteriorObject('pool','pool',{x:0,y:0})!,walls,[ground],unit);
    assert.equal(pool.position.y / scale - pool.dimensions.depth / 2,52);
  }
});

test('successive additions avoid overlapping rotated exterior objects and survive edit persistence', () => {
  const pool = placeExterior(createExteriorObject('pool','pool',{x:0,y:0})!,[],[],'m');
  pool.rotationZ = Math.PI / 4;
  const palm = placeExterior(createExteriorObject('palm','palm',{x:0,y:0})!,[],[pool],'m');
  assert.ok(palm.position.x - pool.position.x >= (pool.dimensions.width + pool.dimensions.depth) / Math.sqrt(2) / 2 + palm.dimensions.width/2 + 1 - 1e-8);
  const before = JSON.stringify(pool);
  const second = placeExterior(createExteriorObject('palm','second',{x:0,y:0})!,[],[pool,palm],'m');
  assert.ok(second.position.x - palm.position.x >= 6);
  assert.equal(JSON.stringify(pool),before);
  let edits = createSceneEdits();
  for (const object of [pool,palm,second]) {
    const result = applySceneEditOperation(edits,{kind:'exterior-add',object},{placements:[],levelIds:[],catalog:[],walls:[],openings:[],rooms:[],unit:'m'});
    assert.ok(result.ok); edits = result.edits;
  }
  const restored = parseSceneEdits(serializeSceneEdits(edits));
  assert.deepEqual(restored?.exterior,[pool,palm,second]);
});

test('every ground preset (terrace, road, lawn, sand…) is a valid exterior object with a real material, at the chosen level', async () => {
  const { GROUND_PRESETS, createGroundObject, describeExteriorProblem } = await import('../src/lib/3d/exterior-catalog.ts');
  const { findMaterialDefinition } = await import('../src/lib/3d/material-catalog.ts');
  assert.ok(['terrasse-bois', 'route', 'gazon', 'sable'].every((id) => GROUND_PRESETS.some((preset) => preset.id === id)));
  for (const preset of GROUND_PRESETS) {
    const object = createGroundObject(preset.id, `sol-${preset.id}`, { x: 3, y: 4 }, 2.7)!;
    assert.equal(describeExteriorProblem(object), null, preset.id);
    assert.ok(findMaterialDefinition(object.materialId!), preset.materialId);
    assert.deepEqual([object.name, object.position, object.elevationZ], [preset.label, { x: 3, y: 4 }, 2.7]);
  }
  assert.equal(createGroundObject('inconnu', 'x', { x: 0, y: 0 }, 0), null);
});
