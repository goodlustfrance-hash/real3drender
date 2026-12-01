import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { withPositiveOrigin, calibrateLevel, emptyTrace, openingFits, planFromTrace, snapPoint, traceFromPlan, validateTrace, type TraceDocument } from '../src/lib/plan-trace/trace-model.ts';
import { createFileTraceStore, createTraceHandlers, traceBackgrounds } from '../src/lib/plan-trace/trace-handler.ts';
import { validateAndNormalizePlan } from '../src/lib/plan-analysis.ts';
import { reconstructBuilding } from '../src/lib/building/reconstruct.ts';
import { countCutOpenings } from '../src/lib/3d/opening-cut-count.ts';
import type { SavedProject } from '../src/lib/projects/project-store.ts';

// Une maison de 8 × 6 m tracée à la main, avec une porte, une fenêtre et un étage identique.
const house = (): TraceDocument => {
  const box = (prefix: string) => [[0,0,8,0],[8,0,8,6],[8,6,0,6],[0,6,0,0]].map(([x,y,ex,ey], i) => ({ id: `${prefix}-m${i}`, start: { x, y }, end: { x: ex, y: ey }, thickness: .2 }));
  return { version: 1, levels: [
    { id: 'rdc', name: 'Rez-de-chaussée', height: 2.7, walls: box('rdc'), openings: [
      { id: 'porte', wallId: 'rdc-m0', type: 'door', t: .25, width: .9, height: 2.1, sill: 0 },
      { id: 'fenetre', wallId: 'rdc-m0', type: 'window', t: .7, width: 1.4, height: 1.25, sill: .9 }] },
    { id: 'etage', name: 'Étage', height: 2.5, walls: box('etage'), openings: [{ id: 'fenetre-haut', wallId: 'etage-m2', type: 'window', t: .5, width: 1.2, height: 1.2, sill: .9 }] },
  ] };
};

test('a hand-traced house becomes a stacked building whose openings are really cut', () => {
  const plan = reconstructBuilding(validateAndNormalizePlan(planFromTrace(house())));
  assert.equal(plan.walls.length, 8);
  assert.deepEqual(plan.levels.map(level => [level.id, level.elevationZ, level.height]), [['rdc', 0, 2.7], ['etage', 2.7, 2.5]]);
  assert.equal(countCutOpenings(plan), 3);
  assert.equal(plan.doors[0].provenance?.source, 'user');
  assert.ok(plan.rooms.length >= 2, 'les pièces fermées par les murs sont calculées');
});

test('snapping joins wall ends, lands on a wall body, and squares a nearly straight stroke', () => {
  const walls = house().levels[0].walls;
  assert.deepEqual(snapPoint({ x: 7.9, y: .08 }, walls, .15), { point: { x: 8, y: 0 }, kind: 'end' });
  const body = snapPoint({ x: 4, y: .1 }, walls, .15);
  assert.equal(body.kind, 'wall'); assert.ok(Math.abs(body.point.y) < 1e-9 && Math.abs(body.point.x - 4) < 1e-9);
  assert.deepEqual(snapPoint({ x: 5, y: 3.1 }, walls, .15, { x: 2, y: 3 }), { point: { x: 5, y: 3 }, kind: 'axis' });
  assert.equal(snapPoint({ x: 5, y: 4.5 }, walls, .15, { x: 2, y: 3 }).kind, 'free');
});

test('calibration on a known dimension rescales the background and what is already traced', () => {
  const level = { ...house().levels[0], background: { documentId: 'doc', label: 'Plan', width: 2000, height: 1500, metresPerPixel: .01, calibrated: false } };
  const scaled = calibrateLevel(level, { x: 0, y: 0 }, { x: 8, y: 0 }, 12);
  assert.ok(Math.abs(scaled.background!.metresPerPixel - .015) < 1e-12 && scaled.background!.calibrated);
  assert.ok(Math.abs(scaled.walls[0].end.x - 12) < 1e-9);
  assert.equal(calibrateLevel(level, { x: 1, y: 1 }, { x: 1, y: 1 }, 5), level);
});

test('an opening that does not fit is flagged and never exported; invalid traces are refused', () => {
  const trace = house();
  trace.levels[0].openings.push({ id: 'trop-large', wallId: 'rdc-m1', type: 'window', t: .5, width: 7, height: 1, sill: 1 }, { id: 'chevauche', wallId: 'rdc-m0', type: 'door', t: .3, width: .9, height: 2.1, sill: 0 });
  assert.equal(openingFits(trace.levels[0].openings[2], trace.levels[0]), false);
  assert.equal(openingFits(trace.levels[0].openings[3], trace.levels[0]), false);
  assert.ok(!planFromTrace(trace).windows.some(window => window.id === 'trop-large'));
  assert.ok(validateTrace(house()));
  assert.equal(validateTrace({ version: 1, levels: [] }), null);
  const orphan = house(); orphan.levels[0].openings[0].wallId = 'absent';
  assert.equal(validateTrace(orphan), null);
  const twice = house(); twice.levels[1].walls[0].id = 'rdc-m0';
  assert.equal(validateTrace(twice), null);
  const nan = house(); nan.levels[0].walls[0].end.x = Number.NaN;
  assert.equal(validateTrace(nan), null);
});

test('an existing building is corrected in 2D: untouched elements and extra layers survive, rooms follow the walls', () => {
  const base = reconstructBuilding(validateAndNormalizePlan(planFromTrace(house())));
  base.stairs = [{ id: 'escalier', position: { x: 4, y: 3 }, levelId: 'rdc', confidence: 1 }];
  const trace = traceFromPlan(base);
  assert.equal(trace.levels.length, 2);
  assert.equal(trace.levels[0].openings.length, 2);
  // Rien n'est modifié : le bâtiment garde ses pièces et ses murs à l'identique.
  const same = planFromTrace(trace, base);
  assert.equal(same.rooms.length, base.rooms.length);
  assert.equal(same.walls[0], base.walls.find(wall => wall.id === same.walls[0].id));
  // Une cloison ajoutée et une porte supprimée : les pièces seront recalculées, l'escalier reste.
  trace.levels[0].walls.push({ id: 'cloison', start: { x: 4, y: 0 }, end: { x: 4, y: 6 }, thickness: .1 });
  trace.levels[0].openings = trace.levels[0].openings.filter(opening => opening.type !== 'door');
  const edited = reconstructBuilding(validateAndNormalizePlan(planFromTrace(trace, base)));
  assert.equal(edited.doors.length, 0);
  assert.equal(edited.stairs.length, 1);
  assert.ok(edited.walls.some(wall => wall.id === 'cloison'));
  assert.ok(edited.rooms.filter(room => room.levelId === 'rdc').length >= 2, 'la cloison sépare le rez-de-chaussée en deux pièces');
});

test('the trace endpoints save the trace, build the plan, and refuse an unscaled background', async () => {
  const root = await mkdtemp(join(tmpdir(), 'trace-test-'));
  try {
    let saved: { walls: unknown[] } | null = null;
    const project = { id: 'p1', userId: 'u1', name: 'Maison', sourceType: 'plan-analysis', plan: null, documents: [
      { id: 'pdf', filename: 'dossier.pdf', mimeType: 'application/pdf', isViewSource: true },
      { id: 'pdf-p2', filename: 'dossier.pdf', mimeType: 'application/pdf', sourceDocumentId: 'pdf', viewId: 'p2', viewName: 'Plan RDC' },
      { id: 'img', filename: 'croquis.png', mimeType: 'image/png' }, { id: 'dwg', filename: 'plan.dwg', mimeType: 'application/acad' },
    ] } as unknown as SavedProject;
    assert.deepEqual(traceBackgrounds(project), [{ documentId: 'pdf-p2', page: 2, label: 'Plan RDC' }, { documentId: 'img', label: 'croquis.png' }, { documentId: 'dwg', cad: true, label: 'plan.dwg' }]);
    const handlers = createTraceHandlers({ requireUser: async () => ({ userId: 'u1' }), getProject: async (id, userId) => (id === 'p1' && userId === 'u1' ? project : null), savePlan: async (_id, _user, plan) => { saved = plan; }, traces: createFileTraceStore(root) });
    const context = { params: Promise.resolve({ id: 'p1' }) };
    const put = (trace: unknown) => handlers.PUT(new Request('http://x', { method: 'PUT', body: JSON.stringify({ trace }) }), context);
    assert.equal((await put(emptyTrace())).status, 400);
    const unscaled = house(), ground = unscaled.levels[0]!; ground.background = { documentId: 'img', label: 'croquis.png', width: 800, height: 600, metresPerPixel: .02, calibrated: false };
    assert.equal((await (await put(unscaled)).json()).code, 'TRACE_NOT_CALIBRATED');
    assert.equal(saved, null);
    ground.background.calibrated = true;
    assert.deepEqual(await (await put(unscaled)).json(), { ok: true, walls: 8, openings: 3 });
    assert.equal((saved as { walls: unknown[] } | null)?.walls.length, 8);
    const read = await (await handlers.GET(new Request('http://x'), context)).json();
    assert.equal(read.trace.levels[0]?.background.documentId, 'img');
    assert.equal(read.backgrounds.length, 3);
    assert.equal((await handlers.GET(new Request('http://x'), { params: Promise.resolve({ id: 'autre' }) })).status, 404);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('arbitrary and negative coordinates still build: the plan extent starts at the origin, and the trace is shifted as one block', () => {
  const trace = house();
  for (const level of trace.levels) for (const wall of level.walls) { wall.start = { x: wall.start.x - 3.3371, y: wall.start.y - 1.2049 }; wall.end = { x: wall.end.x - 3.3371, y: wall.end.y - 1.2049 }; }
  trace.levels[0]!.background = { documentId: 'img', label: 'Plan', width: 1000, height: 800, metresPerPixel: .02, calibrated: true };
  const shifted = withPositiveOrigin(trace);
  assert.ok(Math.abs(shifted.levels[0]!.walls[0]!.start.x) < 1e-9 && Math.abs(shifted.levels[1]!.walls[0]!.start.y) < 1e-9);
  assert.deepEqual(shifted.levels[0]!.background!.origin, { x: 3.3371, y: 1.2049 });
  const untouched = house();
  assert.equal(withPositiveOrigin(untouched), untouched);
  const offset = house();
  for (const wall of offset.levels[0]!.walls) { wall.start = { x: wall.start.x + 7.31234, y: wall.start.y + 6.5123 }; wall.end = { x: wall.end.x + 7.31234, y: wall.end.y + 6.5123 }; }
  assert.equal(countCutOpenings(reconstructBuilding(validateAndNormalizePlan(planFromTrace(offset)))), 3);
});

test('a traced stair becomes real steps up to the next level; traced furniture is the project furniture layer', async () => {
  const { furnitureFromPlacements, placementsFromTrace } = await import('../src/lib/plan-trace/trace-model.ts');
  const trace = house();
  trace.levels[0]!.stairs = [{ id: 'escalier-1', path: [{ x: 1, y: 3 }, { x: 5, y: 3 }], width: 1 }];
  trace.levels[0]!.furniture = [{ id: 'meuble-1', assetId: 'asset-sofa-placeholder', position: { x: 6, y: 4.5 }, rotation: Math.PI / 2, scale: { x: 1, y: 1.2 } }];
  assert.ok(validateTrace(trace));
  const plan = reconstructBuilding(validateAndNormalizePlan(planFromTrace(trace)));
  const stair = plan.stairs[0]!;
  assert.equal(stair.connectsToLevelId, 'etage');
  assert.equal(stair.steps!.length, stair.stepCount);
  assert.ok(Math.abs(stair.riserHeight! * stair.riserCount! - 2.7) < .01 && stair.provenance?.provider === 'plan-trace');
  // Relu depuis le bâtiment, l'escalier tracé revient dans le tracé ; un escalier lu automatiquement n'y entre pas.
  plan.stairs.push({ id: 'auto', position: { x: 2, y: 2 }, levelId: 'rdc', confidence: 1 });
  const again = traceFromPlan(plan);
  assert.deepEqual(again.levels[0]!.stairs!.map(item => item.id), ['escalier-1']);
  assert.deepEqual(planFromTrace(again, plan).stairs.map(item => item.id).sort(), ['auto', 'escalier-1']);
  // Mobilier : ce que le tracé ne décrit pas (variante, hauteur de pose) est gardé pour un meuble connu.
  const previous = [{ entityId: 'meuble-1', entityType: 'furniture' as const, levelId: 'rdc', assetId: 'asset-sofa-placeholder', variant: 'velours-ocre', transform: { position: { x: 1, y: 1 }, elevationZ: .1, rotationZ: 0, scale: { x: 1, y: 1, z: 1.3 } } }];
  const placed = placementsFromTrace(trace, previous);
  assert.equal(placed.length, 1);
  assert.deepEqual([placed[0]!.variant, placed[0]!.transform.elevationZ, placed[0]!.transform.scale.z, placed[0]!.transform.position.x, placed[0]!.transform.scale.y], ['velours-ocre', .1, 1.3, 6, 1.2]);
  assert.deepEqual(furnitureFromPlacements(placed, 'rdc', false)[0], trace.levels[0]!.furniture[0]);
  const bad = house(); bad.levels[0]!.stairs = [{ id: 'x', path: [{ x: 0, y: 0 }], width: 1 }];
  assert.equal(validateTrace(bad), null);
});

test('walls edited in the 3D Studio come back into the trace, and are folded into the building once on save', async () => {
  const { createSceneEdits } = await import('../src/lib/3d/scene-edits.ts');
  const root = await mkdtemp(join(tmpdir(), 'trace-test-'));
  try {
    const plan = reconstructBuilding(validateAndNormalizePlan(planFromTrace(house())));
    const added = { ...plan.walls.find(wall => wall.levelId === 'rdc')!, id: 'cloison-studio', start: { x: 4, y: 0 }, end: { x: 4, y: 6 }, thickness: .1 };
    const edits = { ...createSceneEdits(), addedWalls: [added], environmentId: 'jardin' };
    const project = { id: 'p1', userId: 'u1', name: 'Maison', sourceType: 'plan-analysis', plan, documents: [], edits: { edits } } as unknown as SavedProject;
    let savedEdits: typeof edits | null = null, savedPlan: { walls: Array<{ id: string }> } | null = null;
    const handlers = createTraceHandlers({ requireUser: async () => ({ userId: 'u1' }), getProject: async () => project, savePlan: async (_i, _u, value) => { savedPlan = value; }, saveEdits: async (_i, _u, value) => { savedEdits = value as typeof edits; }, traces: createFileTraceStore(root) });
    const context = { params: Promise.resolve({ id: 'p1' }) };
    const read = await (await handlers.GET(new Request('http://x'), context)).json();
    assert.ok(read.trace.levels[0].walls.some((wall: { id: string }) => wall.id === 'cloison-studio'));
    assert.equal((await handlers.PUT(new Request('http://x', { method: 'PUT', body: JSON.stringify({ trace: read.trace }) }), context)).status, 200);
    assert.ok(savedPlan!.walls.some(wall => wall.id === 'cloison-studio'));
    assert.deepEqual([savedEdits!.addedWalls.length, savedEdits!.environmentId], [0, 'jardin']);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('the generic furniture collection is real: every model and thumbnail exists on disk with metric dimensions', async () => {
  const { genericFurnitureCatalog } = await import('../src/lib/3d/generic-furniture-catalog.ts');
  const { existsSync, statSync } = await import('node:fs');
  assert.ok(genericFurnitureCatalog.length >= 40);
  assert.equal(new Set(genericFurnitureCatalog.map(asset => asset.id)).size, genericFurnitureCatalog.length);
  for (const asset of genericFurnitureCatalog) {
    assert.ok(existsSync(join('public', asset.modelRef)) && statSync(join('public', asset.modelRef)).size > 500, asset.id);
    assert.ok(existsSync(join('public', asset.thumbnailRef!)), asset.id);
    const size = asset.nominalDimensions!;
    assert.ok(size.width > .2 && size.width < 3 && size.depth > .03 && size.depth < 2.5 && size.height > .3 && size.height < 2.5, `${asset.id} ${JSON.stringify(size)}`);
  }
});

test('rooms come back with their area, and the quantity survey lists walls, openings and rooms per level', async () => {
  const { roomsForTrace, quantitySurvey } = await import('../src/lib/plan-trace/trace-model.ts');
  const plan = reconstructBuilding(validateAndNormalizePlan(planFromTrace(house())));
  const rooms = roomsForTrace(plan);
  const ground = rooms.filter(room => room.levelId === 'rdc');
  assert.ok(ground.length >= 1);
  // 8 × 6 m d'axe en axe, murs de 20 cm : la pièce fait entre l'intérieur (7,8 × 5,8) et l'axe (48 m²).
  const total = ground.reduce((sum, room) => sum + room.area, 0);
  assert.ok(total > 44 && total <= 48.01, String(total));
  const rows = quantitySurvey(house(), rooms);
  const cell = (level: string, label: string) => rows.find(row => row[0] === level && row[1] === label)?.[2];
  assert.equal(cell('Rez-de-chaussée', 'Murs — longueur totale'), '28,00');
  // 28 m × 2,70 m = 75,6 m², moins la porte (0,9 × 2,1) et la fenêtre (1,4 × 1,25).
  assert.equal(cell('Rez-de-chaussée', 'Murs — surface (ouvertures déduites)'), (75.6 - 1.89 - 1.75).toFixed(2).replace('.', ','));
  assert.deepEqual([cell('Rez-de-chaussée', 'Portes'), cell('Rez-de-chaussée', 'Fenêtres'), cell('Étage', 'Fenêtres')], ['1', '1', '1']);
  assert.ok(rows.some(row => row[1].startsWith('Pièce — ')) && rows.some(row => row[1] === 'Surface au sol totale des pièces'));
});

test('a wall can have its own height, and the roof chosen in the trace is laid on the top level', async () => {
  type SceneEditsValue = ReturnType<typeof import('../src/lib/3d/scene-edits.ts').createSceneEdits>;
  const trace = house();
  trace.levels[0]!.walls.push({ id: 'muret', start: { x: 2, y: 2 }, end: { x: 6, y: 2 }, thickness: .15, height: 1.1 });
  trace.levels[0]!.openings.push({ id: 'trop-haute', wallId: 'muret', type: 'door', t: .5, width: .9, height: 2.1, sill: 0 });
  trace.roof = { kind: 'gable', ridgeHeight: 2.4 };
  assert.ok(validateTrace(trace));
  assert.equal(openingFits(trace.levels[0]!.openings.at(-1)!, trace.levels[0]!), false, 'une porte de 2,10 m ne tient pas dans un muret de 1,10 m');
  const plan = planFromTrace(trace);
  assert.equal(plan.walls.find(wall => wall.id === 'muret')!.height, 1.1);
  assert.equal(traceFromPlan(reconstructBuilding(validateAndNormalizePlan(plan))).levels[0]!.walls.find(wall => wall.id === 'muret')?.height, 1.1);
  assert.equal(validateTrace({ ...trace, roof: { kind: 'dome' } }), null);
  const root = await mkdtemp(join(tmpdir(), 'trace-test-'));
  try {
    const project = { id: 'p1', userId: 'u1', name: 'Maison', sourceType: 'plan-analysis', plan: null, documents: [], edits: null } as unknown as SavedProject;
    let edits: SceneEditsValue | null = null;
    const handlers = createTraceHandlers({ requireUser: async () => ({ userId: 'u1' }), getProject: async () => project, savePlan: async () => {}, saveEdits: async (_i, _u, value) => { edits = value as SceneEditsValue; }, traces: createFileTraceStore(root) });
    assert.equal((await handlers.PUT(new Request('http://x', { method: 'PUT', body: JSON.stringify({ trace }) }), { params: Promise.resolve({ id: 'p1' }) })).status, 200);
    assert.deepEqual([edits!.roof?.kind, edits!.roof?.levelId, edits!.roof?.ridgeHeight], ['gable', 'etage', 2.4]);
    assert.ok(Math.abs(edits!.roof!.baseElevationZ - 5.2) < .01);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('the architect sheet is drawn to a real scale, with dimensions in centimetres and a title block', async () => {
  const { planSheet } = await import('../src/lib/plan-trace/plan-sheet.ts');
  const { roomsForTrace } = await import('../src/lib/plan-trace/trace-model.ts');
  const trace = house();
  const rooms = roomsForTrace(reconstructBuilding(validateAndNormalizePlan(planFromTrace(trace))));
  const sheet = planSheet(trace, rooms, { project: 'Villa <Test> & Cie', architect: 'Agence Dupont', client: 'M. Martin', header: 'Commune de Lyon\nService urbanisme' });
  // Deux niveaux de 8 × 6 m côte à côte sur un A3 (310 mm utiles à gauche du cartouche) : le 1/50
  // demanderait 358 mm, le 1/75 en demande 251 — c'est la plus grande échelle normalisée qui tient.
  assert.deepEqual([sheet.format, sheet.scale, sheet.width, sheet.height, sheet.fits], ['A3', 75, 420, 297, true]);
  assert.ok(sheet.svg.startsWith('<svg') && sheet.svg.includes('width="420mm"'));
  // Le mur de 8 m mesure 8000 / 75 = 106,67 mm sur le papier ; épais de 20 cm, il fait 2,67 mm.
  const wall = /<line x1="([\d.]+)" y1="([\d.]+)" x2="([\d.]+)" y2="\2" stroke="#000" stroke-width="2.67" stroke-linecap="square"\/>/.exec(sheet.svg)!;
  assert.ok(Math.abs(Math.abs(Number(wall[3]) - Number(wall[1])) - 8000 / 75) < .02);
  for (const text of ['>800<', '>600<', 'REZ-DE-CHAUSSÉE', 'ÉTAGE', '1/75', 'Agence Dupont', 'M. Martin', 'Commune de Lyon', 'Villa &lt;Test&gt; &amp; Cie', ' m²']) assert.ok(sheet.svg.includes(text), text);
  assert.ok(!sheet.svg.includes('<Test>'));
  // Une échelle imposée trop grande est respectée, et signalée comme débordant de la feuille.
  const forced = planSheet(trace, [], { scale: 20, format: 'A4' });
  assert.deepEqual([forced.scale, forced.format, forced.fits], [20, 'A4', false]);
  assert.equal(planSheet(trace, [], { format: 'A1' }).scale, 25);
  assert.ok(validateTrace({ ...trace, titleBlock: { project: 'P', scale: 100, format: 'A3' } }));
  assert.equal(validateTrace({ ...trace, titleBlock: { project: 5 } }), null);
  // Tous les réglages de l'export s'enregistrent avec le tracé (mise en page, niveaux, légende, surfaces).
  assert.ok(validateTrace({ ...trace, titleBlock: { project: 'P', layout: 'per-level', levels: ['rdc'], legend: false, surfaces: true, architect: 'A', contact: 'C' } }));
  assert.equal(validateTrace({ ...trace, titleBlock: { layout: 'mosaic' } } as never), null);
  assert.equal(validateTrace({ ...trace, titleBlock: { levels: [3] } } as never), null);
});

test('the CC0 model batch is real: files on disk, light textures, plausible metric sizes, unique ids across the catalogue', async () => {
  const { polyhavenCatalog } = await import('../src/lib/3d/polyhaven-catalog.ts');
  const { demoFurnitureCatalog } = await import('../src/lib/3d/furniture-catalog.ts');
  const { existsSync, readFileSync, statSync } = await import('node:fs');
  assert.ok(polyhavenCatalog.length >= 60);
  assert.equal(new Set(demoFurnitureCatalog.map(asset => asset.id)).size, demoFurnitureCatalog.length);
  for (const asset of polyhavenCatalog) {
    const file = join('public', asset.modelRef), dir = join(file, '..');
    assert.ok(existsSync(file), asset.id);
    const gltf = JSON.parse(readFileSync(file, 'utf8')) as { buffers?: Array<{ uri?: string }>; images?: Array<{ uri?: string }> };
    for (const entry of [...(gltf.buffers ?? []), ...(gltf.images ?? [])]) if (entry.uri) { const path = join(dir, decodeURIComponent(entry.uri)); assert.ok(existsSync(path), `${asset.id} ${entry.uri}`); assert.ok(statSync(path).size < 3_000_000, `${asset.id} ${entry.uri} trop lourd`); }
    assert.ok(existsSync(join('public', asset.thumbnailRef!)), `${asset.id} vignette`);
    const size = asset.nominalDimensions!;
    assert.ok(size.width > .05 && size.width < 3 && size.depth > .05 && size.depth < 3.5 && size.height > .1 && size.height < 4, `${asset.id} ${JSON.stringify(size)}`);
  }
});

test('the kitchen, bathroom and appliance kit is real: GLB files on disk, real-world footprints, visible in the Studio library', async () => {
  const { kenneyCatalog } = await import('../src/lib/3d/kenney-catalog.ts');
  const { assetCatalog } = await import('../src/lib/3d/asset-catalog.ts');
  const { existsSync, readFileSync } = await import('node:fs');
  assert.ok(kenneyCatalog.length >= 50);
  for (const asset of kenneyCatalog) {
    const bytes = readFileSync(join('public', asset.modelRef));
    assert.equal(bytes.readUInt32LE(0), 0x46546c67, `${asset.id} n'est pas un GLB`);
    assert.equal(bytes.readUInt32LE(8), bytes.length, `${asset.id} longueur`);
    assert.ok(existsSync(join('public', asset.thumbnailRef!)), `${asset.id} vignette`);
    assert.ok(assetCatalog.some((definition) => definition.id === asset.id), `${asset.id} absent de la bibliothèque du Studio`);
  }
  const size = (id: string) => kenneyCatalog.find((asset) => asset.id === id)!.nominalDimensions!;
  // Emprises d'appareils réels, à quelques centimètres près.
  assert.ok(Math.abs(size('asset-kenney-washer').width - .6) < .05 && Math.abs(size('asset-kenney-washer').height - .89) < .05);
  assert.ok(size('asset-kenney-kitchenfridge').height > 1.6 && size('asset-kenney-kitchenfridge').height < 1.95);
  assert.ok(size('asset-kenney-bathtub').width > 1.6 && size('asset-kenney-bathtub').width < 1.9);
  assert.ok(size('asset-kenney-toilet').height > .7 && size('asset-kenney-toilet').height < .95);
  const categories = new Set(assetCatalog.filter((asset) => asset.id.startsWith('asset-kenney-')).map((asset) => asset.category));
  for (const category of ['Salle de bain', 'Électroménager', 'Cuisine']) assert.ok(categories.has(category as never), category);
});

test('labels name rooms in the 3D model, dimensions and notes reach the sheet, with legend and surfaces table', async () => {
  const { planSheet } = await import('../src/lib/plan-trace/plan-sheet.ts');
  const { roomsForTrace, mapLevelPoints } = await import('../src/lib/plan-trace/trace-model.ts');
  const trace = house();
  trace.levels[0]!.walls.push({ id: 'cloison', start: { x: 4, y: 0 }, end: { x: 4, y: 6 }, thickness: .1 });
  trace.levels[0]!.labels = [{ id: 't1', position: { x: 2, y: 3 }, text: 'Séjour', kind: 'room' }, { id: 't2', position: { x: 6, y: 3 }, text: 'Cuisine', kind: 'room' }, { id: 't3', position: { x: 4, y: 7.5 }, text: 'Accès jardin', kind: 'note' }];
  trace.levels[0]!.dims = [{ id: 'c1', a: { x: 0, y: -1 }, b: { x: 4, y: -1 } }];
  assert.ok(validateTrace(trace));
  assert.equal(validateTrace({ ...trace, levels: [{ ...trace.levels[0]!, labels: [{ id: 'x', position: { x: 1, y: 1 }, text: 'A', kind: 'titre' }] }] }), null);
  // Les noms de pièces posés dans le tracé nomment les pièces de la maquette 3D.
  const plan = reconstructBuilding(validateAndNormalizePlan(planFromTrace(trace)));
  const names = plan.rooms.filter(room => room.levelId === 'rdc').map(room => room.name).sort();
  assert.deepEqual(names, ['Cuisine', 'Séjour']);
  // Un nom changé ensuite renomme la pièce : les pièces sont recalculées.
  const renamed = structuredClone(trace); renamed.levels[0]!.labels![1]!.text = 'Cuisine ouverte';
  assert.ok(reconstructBuilding(validateAndNormalizePlan(planFromTrace(renamed, plan))).rooms.some(room => room.name === 'Cuisine ouverte'));
  // Décaler un niveau déplace aussi textes et cotes.
  const moved = mapLevelPoints(trace.levels[0]!, (p) => ({ x: p.x + 1, y: p.y }));
  assert.deepEqual([moved.labels![0]!.position.x, moved.dims![0]!.b.x], [3, 5]);
  const sheet = planSheet(trace, roomsForTrace(plan), { project: 'Maison', layout: 'per-level', facades: false, section: false });
  assert.equal(sheet.pages.length, 2);
  for (const text of ['LÉGENDE', 'Mur', 'Cloison', 'Porte et sens d’ouverture', 'Fenêtre', 'Cote (cm)', 'SURFACES DES PIÈCES', 'Séjour', 'Cuisine', 'Surface totale', 'Accès jardin', 'PLANCHE 1/2']) assert.ok(sheet.svgs[0]!.includes(esc(text)), text);
  assert.ok(sheet.svgs[0]!.includes('>400<'), 'cote posée à la main');
  assert.ok(sheet.svgs[1]!.includes('PLANCHE 2/2') && sheet.svgs[1]!.includes('ÉTAGE'));
  // Une planche par niveau : chaque niveau à sa propre échelle, plus grande que côte à côte.
  assert.ok(sheet.pages[0]!.scale < planSheet(trace, [], {}).scale);
  const bare = planSheet(trace, [], { legend: false, surfaces: false, levels: ['etage'] });
  assert.ok(!bare.svg.includes('LÉGENDE') && !bare.svg.includes('SURFACES') && !bare.svg.includes('REZ-DE-CHAUSSÉE') && bare.svg.includes('ÉTAGE'));
});

test('the sheet is downloadable as a real vector PDF: right paper size, one page per sheet, text extractable', async () => {
  const { planSheet } = await import('../src/lib/plan-trace/plan-sheet.ts');
  const { sheetPdf } = await import('../src/lib/plan-trace/plan-sheet-pdf.ts');
  const trace = house();
  trace.levels[0]!.labels = [{ id: 't1', position: { x: 4, y: 3 }, text: 'Séjour – cuisine', kind: 'room' }];
  const bytes = await sheetPdf(planSheet(trace, [], { project: 'Villa Œillet', architect: 'Agence Dupont', layout: 'per-level', format: 'A3', facades: false, section: false }), 'Villa');
  assert.equal(Buffer.from(bytes.slice(0, 5)).toString(), '%PDF-');
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const doc = await pdfjs.getDocument({ data: new Uint8Array(bytes) }).promise;
  assert.equal(doc.numPages, 2);
  const page = await doc.getPage(1), view = page.getViewport({ scale: 1 });
  // A3 paysage : 420 × 297 mm, soit 1190,55 × 841,89 points.
  assert.ok(Math.abs(view.width - 1190.55) < .5 && Math.abs(view.height - 841.89) < .5);
  const text = (await page.getTextContent()).items.map((item) => ('str' in item ? item.str : '')).join(' ');
  for (const expected of ['Villa Œillet', 'Agence Dupont', 'REZ-DE-CHAUSSÉE', 'LÉGENDE', 'Séjour – cuisine', 'ÉCHELLE']) assert.ok(text.includes(expected), expected);
  await doc.cleanup();
});

const esc = (value: string) => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

test('the title block carries a logo, a north arrow, the project phase, a location plan and a stamp box, in SVG and in the PDF', async () => {
  const { planSheet } = await import('../src/lib/plan-trace/plan-sheet.ts');
  const { sheetPdf } = await import('../src/lib/plan-trace/plan-sheet-pdf.ts');
  const { validTitleBlock } = await import('../src/lib/plan-trace/trace-model.ts');
  const sharp = (await import('sharp')).default;
  const logo = `data:image/png;base64,${(await sharp({ create: { width: 300, height: 100, channels: 4, background: '#1a3a8a' } }).png().toBuffer()).toString('base64')}`;
  const situation = `data:image/jpeg;base64,${(await sharp({ create: { width: 200, height: 140, channels: 3, background: '#d8c9a8' } }).jpeg().toBuffer()).toString('base64')}`;
  const block = { project: 'Maison', architect: 'Agence', logo, logoRatio: 3, situation, situationRatio: 200 / 140, north: 30, phase: 'Permis de construire' };
  assert.ok(validTitleBlock(block));
  assert.equal(validTitleBlock({ logo: 'https://exemple.test/logo.png' }), false);
  assert.equal(validTitleBlock({ logo: 'data:image/svg+xml;base64,PHN2Zz4=' }), false);
  assert.equal(validTitleBlock({ north: 'nord' }), false);
  const svg = planSheet(house(), [], block).svg;
  for (const text of ['<image href="data:image/png;base64,', '<image href="data:image/jpeg;base64,', '>N</text>', 'PHASE :', 'Permis de construire', 'PLAN DE SITUATION :', 'CACHET ET SIGNATURE :']) assert.ok(svg.includes(text), text);
  // L'échelle graphique ne passe jamais sous la flèche du nord : elle s'arrête avant elle.
  const bars = [...svg.matchAll(/<rect x="([\d.]+)" y="[\d.]+" width="([\d.]+)" height="1.2"/g)].map((match) => Number(match[1]) + Number(match[2]));
  assert.ok(bars.length === 4 && Math.max(...bars) <= 420 - 8 - 2.5 - 13, String(bars));
  const bare = planSheet(house(), [], { northArrow: false, stamp: false }).svg;
  assert.ok(!bare.includes('>N</text>') && !bare.includes('CACHET ET SIGNATURE') && !bare.includes('<image'));
  const bytes = await sheetPdf(planSheet(house(), [], block));
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const doc = await pdfjs.getDocument({ data: new Uint8Array(bytes) }).promise, page = await doc.getPage(1);
  const operators = await page.getOperatorList();
  assert.equal(operators.fnArray.filter((op: number) => op === pdfjs.OPS.paintImageXObject).length, 2, 'logo et plan de situation intégrés au PDF');
  const text = (await page.getTextContent()).items.map((item) => ('str' in item ? item.str : '')).join(' ');
  for (const expected of ['N', 'Permis de construire', 'PLAN DE SITUATION', 'CACHET ET SIGNATURE']) assert.ok(text.includes(expected), expected);
  await doc.cleanup();
});

test('the title block alone is saved with the project, without rebuilding the model', async () => {
  const root = await mkdtemp(join(tmpdir(), 'trace-test-'));
  try {
    let rebuilt = 0;
    const plan = reconstructBuilding(validateAndNormalizePlan(planFromTrace(house())));
    const project = { id: 'p1', userId: 'u1', name: 'Maison', sourceType: 'plan-analysis', plan, documents: [], edits: null } as unknown as SavedProject;
    let saved: { wallMaterials: Record<string, string>; materialOverrides?: Record<string, { color?: string }> } | null = null;
    const handlers = createTraceHandlers({ requireUser: async () => ({ userId: 'u1' }), getProject: async () => project, savePlan: async () => { rebuilt += 1; }, saveEdits: async (_id: string, _user: string, edits: never) => { saved = edits; }, traces: createFileTraceStore(root) });
    const context = { params: Promise.resolve({ id: 'p1' }) };
    const patch = (titleBlock: unknown) => handlers.PATCH(new Request('http://x', { method: 'PATCH', body: JSON.stringify({ titleBlock }) }), context);
    assert.equal((await patch({ project: 'Villa', architect: 'Agence Dupont', north: 45, phase: 'APS' })).status, 200);
    assert.equal((await patch({ logo: 'pas une image' })).status, 400);
    assert.equal(rebuilt, 0);
    const read = await (await handlers.GET(new Request('http://x'), context)).json();
    assert.deepEqual([read.trace.titleBlock.architect, read.trace.titleBlock.north, read.trace.titleBlock.phase, read.trace.levels.length], ['Agence Dupont', 45, 'APS', 2]);
    // Les matériaux des façades, choisis dans la même fenêtre, sont enregistrés de la même façon.
    const envelope = (value: unknown) => handlers.PATCH(new Request('http://x', { method: 'PATCH', body: JSON.stringify({ envelope: value }) }), context);
    assert.equal((await envelope({ walls: 'brique', roof: 'ardoise', joinery: 'gris', plinth: 'pierre' })).status, 200);
    assert.equal((await envelope({ walls: 'papier peint' })).status, 400);
    // … et habillent la maquette 3D du Studio : face extérieure des murs, teinte des menuiseries.
    assert.equal(saved!.wallMaterials['rdc-m0:face:back'], 'stone-brick');
    assert.equal(saved!.wallMaterials['rdc-m0:face:front'], undefined, 'la face intérieure garde son enduit');
    assert.equal(saved!.materialOverrides!['porte']!.color, '#3e4348');
    // Le revêtement propre à un mur suit le mur, même quand le tracé est relu depuis le bâtiment.
    const traced = house(); traced.levels[0]!.walls[1]!.finish = 'bois';
    assert.equal((await handlers.PUT(new Request('http://x', { method: 'PUT', body: JSON.stringify({ trace: traced }) }), context)).status, 200);
    const again = await (await handlers.GET(new Request('http://x'), context)).json();
    assert.deepEqual(again.trace.envelope, { walls: 'brique', roof: 'ardoise', joinery: 'gris', plinth: 'pierre' });
    assert.equal(again.trace.levels[0].walls.find((wall: { id: string }) => wall.id === 'rdc-m1').finish, 'bois');
    assert.equal(saved!.wallMaterials['rdc-m1:face:back'], 'wood-siding');
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('façades and a section A-A are drawn from the trace, on their own sheet, with the cut line on the plans', async () => {
  const { planSheet } = await import('../src/lib/plan-trace/plan-sheet.ts');
  const { facadeViews, levelElevations, sectionPlane, sectionView } = await import('../src/lib/plan-trace/plan-views.ts');
  const { sheetPdf } = await import('../src/lib/plan-trace/plan-sheet-pdf.ts');
  const trace = house();
  trace.roof = { kind: 'gable', ridgeHeight: 2.4 };
  trace.levels[0]!.walls.push({ id: 'cloison', start: { x: 4, y: 0 }, end: { x: 4, y: 6 }, thickness: .1 });
  trace.levels[0]!.stairs = [{ id: 's', path: [{ x: 1, y: 2 }, { x: 3.6, y: 2 }], width: .9 }];
  // Altitudes : le rez-de-chaussée au sol, l'étage dessus ; un sous-sol placé avant descend sous le sol.
  assert.deepEqual([...levelElevations(trace.levels)].map(([id, value]) => [id, value.z]), [['rdc', 0], ['etage', 2.7]]);
  const withBasement = [{ ...trace.levels[0]!, id: 'ss', name: 'Sous-sol' }, ...trace.levels];
  assert.equal(levelElevations(withBasement).get('ss')!.z, -2.7);
  // Quatre façades, nommées par leur orientation (nord vers le haut de la feuille).
  const facades = facadeViews(trace, trace.levels, 0);
  assert.deepEqual(facades.map(view => view.title), ['FAÇADE SUD', 'FAÇADE EST', 'FAÇADE NORD', 'FAÇADE OUEST']);
  // Nord vers la droite de la feuille : la façade du bas regarde l'est, celle de droite le nord.
  assert.deepEqual(facadeViews(trace, trace.levels, 90).map(view => view.title).slice(0, 2), ['FAÇADE EST', 'FAÇADE NORD']);
  assert.equal(facadeViews(trace, trace.levels, null)[0]!.title, 'FAÇADE AVANT');
  // Façade sud : 8 m de large (murs de 20 cm, débord de toit de 40 cm), du sol au faîtage (2,7 + 2,5 + 2,4 + 0,2).
  const south = facades[0]!;
  assert.ok(Math.abs(south.umax - south.umin - 8.8) < .01 && Math.abs(south.zmax - 7.8) < .01 && south.zmin === 0, `${south.umin} ${south.umax} ${south.zmax}`);
  // Sa porte (0,90 × 2,10) et sa fenêtre (1,40 × 1,25 sur allège de 0,90) y sont dessinées.
  const rects = south.prims.filter(prim => prim.t === 'poly' && prim.points.length === 4).map(prim => prim.t === 'poly' ? prim.points : []);
  const size = (points: Array<[number, number]>) => [Math.round((points[1]![0] - points[0]![0]) * 100), Math.round((points[2]![1] - points[1]![1]) * 100), Math.round(points[0]![1] * 100)];
  assert.ok(rects.some(points => size(points).join() === '90,210,0'), 'porte');
  assert.ok(rects.some(points => size(points).join() === '140,125,90'), 'fenêtre');
  // Coupe horizontale au milieu : les murs latéraux et la cloison sont tranchés (pochés), les planchers aussi.
  const plane = sectionPlane(trace.levels, 'horizontal', .5)!;
  assert.equal(plane.c, 3);
  const cut = sectionView(trace, trace.levels, plane)!;
  const poche = cut.prims.filter(prim => prim.fill === '#000');
  assert.equal(poche.length, 2 * 2 + 1 + 2 + 1, 'deux murs par niveau, la cloison du rez-de-chaussée, deux planchers, le toit tranché');
  // Le toit est tranché à la hauteur où passe le plan : ici exactement sous le faîtage (3 m de profondeur), à 5,20 + 2,40.
  const roofCut = poche.at(-1)!;
  assert.ok(roofCut.t === 'poly' && Math.abs(roofCut.points[0]![1] - 7.6) < .01, JSON.stringify(roofCut));
  // Plus près de la gouttière (à 25 % de l'emprise), il est tranché plus bas.
  const lower = sectionView(trace, trace.levels, sectionPlane(trace.levels, 'horizontal', .25)!)!.prims.filter(prim => prim.fill === '#000').at(-1)!;
  assert.ok(lower.t === 'poly' && lower.points[0]![1] < 7.6 && lower.points[0]![1] > 5.2);
  // L'escalier derrière le plan de coupe est dessiné marche par marche.
  assert.ok(cut.prims.filter(prim => prim.t === 'poly' && prim.width === .18).length >= 10);
  const sheet = planSheet(trace, [], { project: 'Maison', north: 0 });
  assert.equal(sheet.pages.length, 2);
  const views = sheet.svgs[1]!;
  for (const text of ['FAÇADE SUD', 'FAÇADE EST', 'FAÇADE NORD', 'FAÇADE OUEST', 'COUPE A-A', 'COUPE B-B', '±0,00', '+2,70', '+5,20', 'Mur ou plancher coupé', 'Vitrage', 'Cote de niveau', 'PLANCHE 2/2', 'Façades', 'Coupes A-A et B-B']) assert.ok(views.includes(esc(text)), text);
  // Les traits de coupe A-A et B-B sont reportés sur les plans, en trait mixte, avec leurs repères.
  assert.ok(sheet.svgs[0]!.includes('stroke-dasharray="4 1.2 0.8 1.2"') && sheet.svgs[0]!.includes('>A</text>') && sheet.svgs[0]!.includes('>B</text>') && sheet.svgs[0]!.includes('Trait de coupe et sens de vue'));
  // Façades seules, coupe seule, ou ni l'une ni l'autre.
  assert.ok(!planSheet(trace, [], { section: false }).svgs[1]!.includes('COUPE A-A'));
  assert.equal(planSheet(trace, [], { facades: false, section: false }).pages.length, 1);
  assert.ok(validTitleBlockOk({ facades: true, section: true, sectionAxis: 'vertical', sectionAt: .3 }));
  const pdf = await sheetPdf(sheet);
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const doc = await pdfjs.getDocument({ data: new Uint8Array(pdf) }).promise;
  assert.equal(doc.numPages, 2);
  const text = (await (await doc.getPage(2)).getTextContent()).items.map((item) => ('str' in item ? item.str : '')).join(' ');
  for (const expected of ['FAÇADE SUD', 'COUPE A-A', '+2,70']) assert.ok(text.includes(expected), expected);
  await doc.cleanup();
});

test('façade materials dress the exterior faces of the Studio model, without overriding Studio choices', async () => {
  const { applyFacadeMaterials, exteriorFaces } = await import('../src/lib/plan-trace/facade-3d.ts');
  const { createSceneEdits } = await import('../src/lib/3d/scene-edits.ts');
  const { findMaterialDefinition } = await import('../src/lib/3d/material-catalog.ts');
  const trace = house();
  trace.levels[0]!.walls.push({ id: 'cloison', start: { x: 4, y: 0 }, end: { x: 4, y: 6 }, thickness: .1 }, { id: 'muret', start: { x: 10, y: 2 }, end: { x: 13, y: 2 }, thickness: .2, height: 1 });
  const plan = validateAndNormalizePlan(planFromTrace(trace));
  // Le contour tourne dans le sens des aiguilles d'une montre : la face extérieure est la face arrière.
  const faces = exteriorFaces(plan);
  assert.deepEqual(['rdc-m0', 'rdc-m1', 'rdc-m2', 'rdc-m3', 'etage-m2', 'cloison', 'muret'].map((id) => faces.get(id)), [['back'], ['back'], ['back'], ['back'], ['back'], [], ['front', 'back']]);
  const roof = { kind: 'gable', materialId: null } as never;
  const blank = { ...createSceneEdits(), roof };
  // Aucun matériau choisi : la maquette garde son apparence.
  assert.equal(applyFacadeMaterials(blank, plan, trace, null), blank);
  trace.envelope = { walls: 'brique', roof: 'ardoise', joinery: 'gris' };
  trace.levels[0]!.walls[1]!.finish = 'pierre';
  const dressed = applyFacadeMaterials(blank, plan, trace, null);
  assert.deepEqual([dressed.wallMaterials['rdc-m0:face:back'], dressed.wallMaterials['rdc-m1:face:back'], dressed.wallMaterials['etage-m3:face:back'], dressed.wallMaterials['rdc-m0:face:front'], dressed.wallMaterials['cloison:face:front']], ['stone-brick', 'stone-natural-wall', 'stone-brick', undefined, undefined]);
  assert.deepEqual([dressed.roof!.materialId, dressed.roof!.gableMaterialId], ['roof-slate-003', 'stone-brick']);
  assert.deepEqual(['porte', 'fenetre', 'fenetre-haut'].map((id) => dressed.materialOverrides![id]!.color), ['#3e4348', '#3e4348', '#3e4348']);
  for (const id of Object.values(dressed.wallMaterials)) assert.ok(findMaterialDefinition(id), id);
  assert.ok(findMaterialDefinition('roof-clay-tiles') && findMaterialDefinition('wood-siding'));
  // Une face repeinte ensuite dans le Studio reste telle quelle tant que le tracé ne change pas son matériau…
  const studio = { ...dressed, wallMaterials: { ...dressed.wallMaterials, 'rdc-m0:face:back': 'paint-sage-green' } };
  const same = structuredClone(trace);
  assert.equal(applyFacadeMaterials(studio, plan, same, trace), studio);
  // … et suit le nouveau choix quand il change : bardage bois, lames verticales et teinte bois.
  const wood = { ...structuredClone(trace), envelope: { ...trace.envelope, walls: 'bois' as const } };
  const clad = applyFacadeMaterials(studio, plan, wood, trace);
  assert.equal(clad.wallMaterials['rdc-m0:face:back'], 'wood-siding');
  assert.deepEqual(clad.materialOverrides!['rdc-m0:face:back'], { color: '#c9a684', rotationDegrees: 90 });
  assert.deepEqual([clad.roof!.gableMaterialId, clad.roof!.gableOverride], ['wood-siding', { color: '#c9a684', rotationDegrees: 90 }], 'les pignons suivent le parement');
  assert.equal(clad.wallMaterials['rdc-m1:face:back'], 'stone-natural-wall', 'le mur en pierre garde son revêtement propre');
  // Le réglage du bardage ne teinte pas la brique qui le remplace.
  const back = applyFacadeMaterials(clad, plan, trace, wood);
  assert.equal(back.wallMaterials['rdc-m0:face:back'], 'stone-brick');
  assert.equal(back.materialOverrides!['rdc-m0:face:back'], undefined);
  assert.ok(back.roof!.gableMaterialId === 'stone-brick' && !('gableOverride' in back.roof!));
  // Le soubassement : une bande de pierre au pied des murs extérieurs du rez-de-chaussée, des deux côtés du muret.
  const { isSceneEdits } = await import('../src/lib/3d/scene-edits.ts');
  const plinthed = { ...structuredClone(trace), envelope: { ...trace.envelope, plinth: 'pierre' as const } };
  const based = applyFacadeMaterials(back, plan, plinthed, trace);
  assert.deepEqual(based.wallPlinths!['rdc-m0'], { face: 'back', materialId: 'stone-natural-wall', height: .5 });
  assert.deepEqual([based.wallPlinths!['muret']!.face, based.wallPlinths!['cloison'], based.wallPlinths!['etage-m0']], ['both', undefined, undefined]);
  assert.ok(isSceneEdits({ ...createSceneEdits(), wallPlinths: based.wallPlinths }));
  assert.ok(!isSceneEdits({ ...createSceneEdits(), wallPlinths: { 'rdc-m0': { face: 'dessous', materialId: 'stone-brick', height: .5 } } }));
  assert.deepEqual(applyFacadeMaterials(based, plan, { ...plinthed, envelope: { ...plinthed.envelope, plinth: 'aucun' } }, plinthed).wallPlinths, {});
});

test('façades carry their materials and the sheet prints several sections', async () => {
  const { planSheet, sheetSections } = await import('../src/lib/plan-trace/plan-sheet.ts');
  const { facadeViews, sectionPlane, sectionView } = await import('../src/lib/plan-trace/plan-views.ts');
  const { hatchSegments, resolveEnvelope, WALL_MATERIALS } = await import('../src/lib/plan-trace/facade-materials.ts');
  const trace = house();
  trace.roof = { kind: 'gable', ridgeHeight: 2.4 };
  trace.levels[0]!.walls.push({ id: 'cloison', start: { x: 4, y: 0 }, end: { x: 4, y: 6 }, thickness: .1 });
  // Sans choix : enduit clair, tuiles, menuiseries blanches ; une couverture qui ne va pas au toit est remplacée.
  assert.deepEqual(resolveEnvelope(undefined, 'gable'), { walls: 'enduit', plinth: 'aucun', roof: 'tuiles', joinery: 'blanc' });
  assert.equal(resolveEnvelope({ roof: 'tuiles' }, 'flat').roof, 'gravillons');
  trace.envelope = { walls: 'enduit-gris', roof: 'ardoise', joinery: 'gris', plinth: 'pierre' };
  trace.levels[0]!.walls[0]!.finish = 'brique';
  const [south, east] = facadeViews(trace, trace.levels, 0);
  const hatches = (view: typeof south) => new Set(view!.prims.map((prim) => (prim.t === 'poly' ? prim.hatch : undefined)).filter(Boolean));
  // Façade sud : le mur en brique, l'étage enduit, le soubassement en pierre, l'ardoise du pan vu de face.
  assert.deepEqual([...hatches(south)].sort(), ['roof:ardoise', 'wall:brique', 'wall:enduit-gris', 'wall:pierre']);
  // Façade est : le pignon est maçonné (enduit) sous la rive de l'ardoise.
  assert.ok(east!.prims.some((prim) => prim.t === 'poly' && prim.hatch === 'wall:enduit-gris' && prim.points.length === 5));
  // Menuiseries gris anthracite, fenêtres avec appui.
  assert.ok(south!.prims.some((prim) => prim.fill === '#3e4348') && south!.prims.some((prim) => prim.fill === '#e6e3dc'));
  assert.deepEqual([...new Set(south!.materials.map((item) => `${item.role}|${item.key}`))].sort(), ['Façades|wall:brique', 'Façades|wall:enduit-gris', 'Menuiseries|joinery:gris', 'Soubassement|wall:pierre', 'Toiture|roof:ardoise']);
  // Les hachures restent dans leur polygone et gardent un pas lisible même à petite échelle.
  const square: Array<[number, number]> = [[0, 0], [40, 0], [40, 20], [0, 20]];
  for (const material of Object.values(WALL_MATERIALS)) for (const mm of [20, 5]) {
    const segments = hatchSegments(material, square, mm, { x: 0, y: 20 });
    assert.ok(segments.length > 0 && segments.length < 3000, `${material.label} ${mm}`);
    assert.ok(segments.every((item) => Math.min(item.x1, item.x2) >= -1e-6 && Math.max(item.x1, item.x2) <= 40.3 && Math.min(item.y1, item.y2) >= -1e-6 && Math.max(item.y1, item.y2) <= 20.2), material.label);
  }
  const sheet = planSheet(trace, [], { project: 'Maison' });
  for (const text of ['Façades : parement brique terre cuite', 'Façades : enduit gratté fin, gris clair', 'Soubassement : parement pierre naturelle', 'Toiture : ardoise naturelle', 'Menuiseries : teinte gris anthracite']) assert.ok(sheet.svgs[1]!.includes(esc(text)), text);
  assert.ok(sheet.svgs[1]!.includes('stroke="#7c4632"'), 'hachure de la brique');
  // Coupes : deux par défaut, une dans chaque sens ; la coupe automatique évite l'épaisseur de la cloison.
  assert.deepEqual(sheetSections({}), [{ axis: 'horizontal' }, { axis: 'vertical' }]);
  assert.deepEqual(sheetSections({ sectionAxis: 'vertical', sectionAt: .3 }), [{ axis: 'vertical', at: .3 }]);
  assert.deepEqual(sheetSections({ section: false, sections: [{ axis: 'vertical' }] }), []);
  const auto = sectionPlane(trace.levels, 'vertical')!;
  assert.ok(Math.abs(auto.c - 4) > .5 && auto.c > 0 && auto.c < 8, String(auto.c));
  // Avec un escalier, la coupe passe par lui.
  trace.levels[0]!.stairs = [{ id: 's', path: [{ x: 1, y: 2 }, { x: 3.6, y: 2 }], width: .9 }];
  assert.equal(sectionPlane(trace.levels, 'horizontal')!.c, 2);
  // Le sens de vue s'inverse : même trait, observateur de l'autre côté, lettre propre.
  const flipped = sectionPlane(trace.levels, 'horizontal', .5, true, 'C')!;
  assert.deepEqual([flipped.n.y, flipped.c, flipped.letter, flipped.share], [-1, -3, 'C', .5]);
  assert.equal(sectionView(trace, trace.levels, flipped)!.title, 'COUPE C-C');
  // Quatre coupes : les façades sur une planche, les coupes sur la suivante, à la même échelle.
  const four = planSheet(trace, [], { sections: [{ axis: 'horizontal' }, { axis: 'vertical' }, { axis: 'horizontal', at: .8, flip: true }, { axis: 'vertical', at: .2 }] });
  assert.deepEqual(four.pages.map((page) => page.title), ['Rez-de-chaussée · Étage', 'Façades', 'Coupes A-A, B-B, C-C et D-D']);
  assert.equal(four.pages[1]!.scale, four.pages[2]!.scale);
  for (const letter of ['A', 'B', 'C', 'D']) assert.ok(four.svgs[0]!.includes(`>${letter}</text>`), letter);
  assert.ok(validTitleBlockOk({ sections: [{ axis: 'vertical', at: .4, flip: true }] }));
  assert.ok(!validTitleBlockOk({ sections: [{ axis: 'diagonal' }] }));
  assert.ok(!validTitleBlockOk({ sections: Array.from({ length: 5 }, () => ({ axis: 'vertical' })) }));
  assert.equal(validateTrace({ ...house(), envelope: { roof: 'chaume' } } as never), null);
  const bad = house(); (bad.levels[0]!.walls[0] as { finish?: string }).finish = 'carton';
  assert.equal(validateTrace(bad as never), null);
});

const validTitleBlockOk = (value: unknown) => validateTrace({ ...house(), titleBlock: value } as never) !== null;
