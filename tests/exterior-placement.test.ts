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

test('a free-form ground is drawn point by point, validated, kept through save, and resized with its dimensions', async () => {
  const { createDrawnSurface, describeExteriorProblem, outlineCrosses, surfaceArea } = await import('../src/lib/3d/exterior-catalog.ts');
  // Un L en centimètres : 6 m × 4 m dont on retire un carré de 3 m × 2 m — 18 m².
  const L = [{ x: 0, y: 0 }, { x: 600, y: 0 }, { x: 600, y: 200 }, { x: 300, y: 200 }, { x: 300, y: 400 }, { x: 0, y: 400 }];
  const drawn = createDrawnSurface('gazon', 'sol-l', L, 'cm', .45);
  assert.ok('object' in drawn, JSON.stringify(drawn));
  const object = drawn.object;
  assert.deepEqual([object.kind, object.name, object.materialId, object.position, object.elevationZ, object.dimensions.width, object.dimensions.depth], ['surface', 'Gazon', 'outdoor-grass-natural', { x: 300, y: 200 }, .45, 6, 4]);
  assert.deepEqual(object.outline![0], { x: -3, y: -2 }, 'contour en mètres autour du centre');
  assert.equal(surfaceArea(object), 18);
  assert.equal(describeExteriorProblem(object), null);
  // Redimensionné à 12 × 4 m, la forme suit : 36 m².
  assert.equal(surfaceArea({ ...object, dimensions: { ...object.dimensions, width: 12 } }), 36);
  // Un point double et un dernier point posé sur le premier sont ignorés.
  const sloppy = createDrawnSurface('sable', 's', [{ x: 0, y: 0 }, { x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 3 }, { x: 0, y: 0.001 }], 'm', 0);
  assert.ok('object' in sloppy && sloppy.object.outline!.length === 3);
  // Refus expliqués : moins de trois points, contour en huit, sol minuscule.
  assert.match((createDrawnSurface('gazon', 'x', [{ x: 0, y: 0 }, { x: 5, y: 0 }], 'm', 0) as { error: string }).error, /trois points/);
  const eight = [{ x: 0, y: 0 }, { x: 4, y: 4 }, { x: 4, y: 0 }, { x: 0, y: 4 }];
  assert.ok(outlineCrosses(eight));
  assert.match((createDrawnSurface('gazon', 'x', eight, 'm', 0) as { error: string }).error, /recoupe/);
  assert.match((createDrawnSurface('gazon', 'x', [{ x: 0, y: 0 }, { x: .1, y: 0 }, { x: .1, y: .1 }], 'm', 0) as { error: string }).error, /trop petit/);
  // Un contour n'appartient qu'à un sol dessiné, et il est borné.
  assert.equal(describeExteriorProblem({ ...object, kind: 'terrace' }), 'seul un sol dessiné porte un contour');
  assert.match(describeExteriorProblem({ ...object, outline: object.outline!.slice(0, 2) })!, /de 3 à/);
  // Enregistré et relu avec le projet comme tout objet d'extérieur.
  const edits = applySceneEditOperation(createSceneEdits(), { kind: 'exterior-add', object }, { walls: [], openings: [], furniture: [], levels: [] } as never);
  assert.ok(edits.ok, JSON.stringify(edits));
  const reread = parseSceneEdits(serializeSceneEdits((edits as { edits: ReturnType<typeof createSceneEdits> }).edits));
  assert.deepEqual(reread?.exterior[0]?.outline, object.outline);
});

test('the points of a drawn ground can be moved after the fact, even once rotated and resized', async () => {
  const { createDrawnSurface, surfaceVertices, surfaceFromVertices, surfaceArea, describeExteriorProblem } = await import('../src/lib/3d/exterior-catalog.ts');
  const drawn = createDrawnSurface('terrasse-bois', 't', [{ x: 100, y: 100 }, { x: 500, y: 100 }, { x: 500, y: 400 }, { x: 100, y: 400 }], 'cm', 0) as { object: import('../src/lib/3d/types.ts').ExteriorObject };
  const close = (a: Array<{ x: number; y: number }>, b: Array<{ x: number; y: number }>) => a.length === b.length && a.every((point, index) => Math.abs(point.x - b[index]!.x) < .01 && Math.abs(point.y - b[index]!.y) < .01);
  // Les sommets vus sont ceux dessinés.
  assert.ok(close(surfaceVertices(drawn.object, 'cm'), [{ x: 100, y: 100 }, { x: 500, y: 100 }, { x: 500, y: 400 }, { x: 100, y: 400 }]));
  // Tourné d'un quart de tour et agrandi : les sommets suivent, et l'aller-retour les retrouve.
  const turned = { ...drawn.object, rotationZ: Math.PI / 2, dimensions: { ...drawn.object.dimensions, width: 8 } };
  const seen = surfaceVertices(turned, 'cm');
  const back = { ...turned, ...surfaceFromVertices(turned, seen, 'cm') };
  assert.ok(close(surfaceVertices(back, 'cm'), seen));
  assert.equal(Math.round(surfaceArea(back)! * 100) / 100, 24);
  // Un point tiré vers l'extérieur agrandit le sol ; un point ajouté au milieu d'un côté le garde valide.
  const moved = seen.map((point, index) => (index === 2 ? { x: point.x + 200, y: point.y } : point));
  const reshaped = { ...turned, ...surfaceFromVertices(turned, moved, 'cm') };
  assert.ok(close(surfaceVertices(reshaped, 'cm'), moved));
  assert.equal(describeExteriorProblem(reshaped), null);
  const inserted = [...moved.slice(0, 1), { x: (moved[0]!.x + moved[1]!.x) / 2, y: (moved[0]!.y + moved[1]!.y) / 2 }, ...moved.slice(1)];
  const five = { ...turned, ...surfaceFromVertices(turned, inserted, 'cm') };
  assert.equal(five.outline!.length, 5);
  assert.equal(describeExteriorProblem(five), null);
  // Le contour modifié passe par l'opération d'édition ordinaire, qui le valide.
  const ops = applySceneEditOperation(createSceneEdits(), { kind: 'exterior-add', object: drawn.object }, { walls: [], openings: [], furniture: [], levels: [] } as never) as { ok: true; edits: ReturnType<typeof createSceneEdits> };
  const patched = applySceneEditOperation(ops.edits, { kind: 'exterior-transform', entityId: 't', patch: surfaceFromVertices(drawn.object, [{ x: 100, y: 100 }, { x: 700, y: 100 }, { x: 500, y: 400 }, { x: 100, y: 400 }], 'cm') }, { walls: [], openings: [], furniture: [], levels: [] } as never) as { ok: true; edits: ReturnType<typeof createSceneEdits> };
  assert.ok(patched.ok);
  assert.equal(patched.edits.exterior[0]!.dimensions.width, 6);
  const crossed = applySceneEditOperation(ops.edits, { kind: 'exterior-transform', entityId: 't', patch: { outline: [{ x: 0, y: 0 }, { x: 4, y: 3 }, { x: 4, y: 0 }, { x: 0, y: 3 }] } }, { walls: [], openings: [], furniture: [], levels: [] } as never);
  assert.equal(crossed.ok, false, 'un contour qui se recoupe est refusé');
});

test('holes can be cut in a drawn ground: inside it, not overlapping, kept through edits and saves', async () => {
  const { createDrawnSurface, addSurfaceHole, surfaceRings, surfaceFromRings, surfaceFromVertices, surfaceArea, describeExteriorProblem } = await import('../src/lib/3d/exterior-catalog.ts');
  const { mergeExteriorObject } = await import('../src/lib/3d/scene-edits.ts');
  type Exterior = import('../src/lib/3d/types.ts').ExteriorObject;
  // Une terrasse de 10 × 10 m (en centimètres) ; un trou de 2 × 2 m au milieu pour un arbre.
  const square = (x: number, y: number, size: number) => [{ x, y }, { x: x + size, y }, { x: x + size, y: y + size }, { x, y: y + size }];
  const ground = (createDrawnSurface('terrasse-dallee', 't', square(0, 0, 1000), 'cm', 0) as { object: Exterior }).object;
  const one = addSurfaceHole(ground, square(400, 400, 200), 'cm');
  assert.ok('holes' in one, JSON.stringify(one));
  const holed: Exterior = { ...ground, holes: one.holes };
  assert.equal(describeExteriorProblem(holed), null);
  assert.equal(surfaceArea(holed), 96);
  // Refus expliqués : trou qui dépasse du sol, trou qui en chevauche un autre, trou minuscule.
  assert.match((addSurfaceHole(holed, square(900, 900, 200), 'cm') as { error: string }).error, /entièrement à l’intérieur/);
  assert.match((addSurfaceHole(holed, square(500, 500, 200), 'cm') as { error: string }).error, /chevauche/);
  assert.match((addSurfaceHole(holed, square(100, 100, 5), 'cm') as { error: string }).error, /trop petit/);
  const two = addSurfaceHole(holed, square(100, 100, 200), 'cm') as { holes: Exterior['holes'] };
  assert.equal(surfaceArea({ ...holed, holes: two.holes }), 92);
  // Tourné et agrandi, puis rendu et relu : tour et trous retrouvent leurs places.
  const turned: Exterior = { ...holed, rotationZ: .7, dimensions: { ...holed.dimensions, width: 15 } };
  const rings = surfaceRings(turned, 'cm');
  const back = { ...turned, ...surfaceFromRings(turned, rings.outline, rings.holes, 'cm') };
  const again = surfaceRings(back, 'cm');
  const close = (a: Array<{ x: number; y: number }>, b: Array<{ x: number; y: number }>) => a.every((point, index) => Math.abs(point.x - b[index]!.x) < .5 && Math.abs(point.y - b[index]!.y) < .5);
  assert.ok(close(again.outline, rings.outline) && close(again.holes[0]!, rings.holes[0]!));
  // Un angle du sol déplacé : le trou ne bouge pas sur le plan.
  const moved = surfaceRings(holed, 'cm').outline.map((point, index) => (index === 2 ? { x: point.x + 300, y: point.y + 300 } : point));
  const reshaped = { ...holed, ...surfaceFromVertices(holed, moved, 'cm') };
  assert.ok(close(surfaceRings(reshaped, 'cm').holes[0]!, surfaceRings(holed, 'cm').holes[0]!));
  assert.equal(describeExteriorProblem(reshaped), null);
  // Un angle rentré sur le trou : refusé par la validation ordinaire.
  const crushing = surfaceRings(holed, 'cm').outline.map((point, index) => (index === 2 ? { x: 450, y: 450 } : point));
  assert.equal(describeExteriorProblem(mergeExteriorObject(holed, surfaceFromVertices(holed, crushing, 'cm'))), 'un trou dépasse du sol');
  // Un trou n'appartient qu'à un sol dessiné ; une liste vide retire les trous.
  assert.equal(describeExteriorProblem({ ...holed, outline: undefined, kind: 'terrace' }), 'seul un sol dessiné porte des trous');
  assert.equal(mergeExteriorObject(holed, { holes: [] }).holes, undefined);
  // Enregistré et relu avec le projet.
  const added = applySceneEditOperation(createSceneEdits(), { kind: 'exterior-add', object: holed }, { walls: [], openings: [], furniture: [], levels: [] } as never) as { ok: true; edits: ReturnType<typeof createSceneEdits> };
  assert.deepEqual(parseSceneEdits(serializeSceneEdits(added.edits))?.exterior[0]?.holes, holed.holes);
});
