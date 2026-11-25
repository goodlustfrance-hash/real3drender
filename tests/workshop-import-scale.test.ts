import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { BoxGeometry, Group, Mesh, MeshStandardMaterial } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { frameMockupModel } from '../src/lib/mockup/model.ts';
import { importedPreviewSize, importedSizeInUnit, prepareImportedModel, applyImportedEdits, dimensionsOf, disposeImportedModel } from '../src/lib/object-workshop/imported-model.ts';

test('oversized source units no longer prevent import; preview fits proportionally without rewriting vertices', () => {
  const source = new Group(), mesh = new Mesh(new BoxGeometry(1389.3, 745.8, 626.4), new MeshStandardMaterial());
  source.add(mesh);const vertices = [...mesh.geometry.attributes.position.array];
  const model = prepareImportedModel(frameMockupModel(source)), preview = importedPreviewSize(model.size);
  assert.equal(preview.adjusted, true);assert.equal(preview.size.width, 200);
  applyImportedEdits(model, {size: preview.size, parts: {}});
  assert.ok(Math.abs(dimensionsOf(model.root).width - 200) < 1e-6);
  const millimetres = importedSizeInUnit(model.size, 'mm');
  assert.ok(Math.abs(millimetres.width - 138.93) < .001);
  assert.ok(Math.abs(millimetres.width / millimetres.height - model.size.width / model.size.height) < 1e-10);
  applyImportedEdits(model, {size: millimetres, parts: {}});
  assert.deepEqual([...mesh.geometry.attributes.position.array], vertices);
  disposeImportedModel(model);
});

test('normal metre models and STL default millimetres retain dimensions; invalid scales remain rejected', () => {
  const size = {width: 200, height: 100, depth: 90};
  assert.deepEqual(importedPreviewSize(size), {size, adjusted: false});
  assert.deepEqual(importedSizeInUnit(size, 'm'), size);
  assert.deepEqual(importedSizeInUnit(size, 'mm', 'mm'), size);
  assert.deepEqual(importedSizeInUnit(size, 'cm'), {width: 2, height: 1, depth: .9});
  for (const width of [0, -1, NaN, Infinity]) assert.throws(() => importedPreviewSize({...size, width}));
  assert.throws(() => importedPreviewSize({width: 1e20, height: 1, depth: 1}));
  assert.throws(() => importedSizeInUnit({width: 138930, height: 74580, depth: 62640}, 'm'));
  assert.throws(() => importedSizeInUnit(size, 'bad' as 'm'));
});

const couch = new URL('../docs/evidence/object-upload-fix/couch-compressed.glb', import.meta.url);
test('customer couch: actual Meshopt/quantized GLB imports with all 2,067,216 triangles', {skip: !existsSync(couch)}, async () => {
  const bytes = readFileSync(couch);
  const {scene} = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(new Uint8Array(bytes).buffer, '');
  const model = prepareImportedModel(frameMockupModel(scene));
  assert.equal(model.parts.length, 1);
  assert.equal(model.parts[0].mesh.geometry.attributes.position.count, 1_033_736);
  assert.equal(model.parts[0].mesh.geometry.index!.count / 3, 2_067_216);
  assert.equal(importedPreviewSize(model.size).size.width, 200);
  assert.ok(Math.abs(importedSizeInUnit(model.size, 'mm').width - 138.92999267578125) < 1e-6);
  disposeImportedModel(model);
});
