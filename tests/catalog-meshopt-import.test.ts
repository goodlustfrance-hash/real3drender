import test from 'node:test';
import assert from 'node:assert/strict';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { validateCatalogModel } from '../src/lib/catalog/catalog-model-validation.ts';
import { frameMockupModel, disposeMockupModel } from '../src/lib/mockup/model.ts';
import { prepareImportedModel, applyImportedEdits, dimensionsOf, disposeImportedModel } from '../src/lib/object-workshop/imported-model.ts';
import { meshoptDocument, meshoptGlb } from './fixtures/meshopt-model.ts';

const json = (value: unknown) => Buffer.from(JSON.stringify(value));

for (const name of ['EXT_meshopt_compression', 'KHR_meshopt_compression']) {
  test(`${name}: real compressed GLB and embedded glTF pass; the cube is editable at its original size`, async () => {
    const document = meshoptDocument(name), bytes = meshoptGlb(document);
    assert.deepEqual(validateCatalogModel('cube.glb', bytes), { format: 'glb' });
    assert.deepEqual(validateCatalogModel('cube.gltf', json(document)), { format: 'gltf' });
    const parsed = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(new Uint8Array(bytes).buffer, '');
    const model = prepareImportedModel(frameMockupModel(parsed.scene));
    assert.equal(model.parts.length, 1);
    assert.deepEqual(model.size, { width: 100, height: 100, depth: 100 });
    applyImportedEdits(model, { size: { width: 150, height: 100, depth: 100 }, parts: {} });
    assert.equal(dimensionsOf(model.root).width, 150);
    disposeImportedModel(model);
  });

  test(`${name}: fallback marker is optional, but compression must be required without actual fallback bytes`, () => {
    const document = meshoptDocument(name);
    delete document.buffers[1].extensions;
    assert.deepEqual(validateCatalogModel('cube.glb', meshoptGlb(document)), { format: 'glb' });
    document.extensionsRequired = [];
    assert.ok('error' in validateCatalogModel('cube.glb', meshoptGlb(document)));
  });

  test(`${name}: truncated, missing and circular compressed payloads are rejected`, () => {
    for (const patch of [{ buffer: 9 }, { buffer: 1 }, { byteOffset: 9999 }, { byteLength: 9999 }, { byteOffset: -1 }, { count: 25 }, { byteStride: 13 }, { mode: 'INVALID' }]) {
      const document = meshoptDocument(name);
      Object.assign(document.bufferViews[0].extensions[name], patch);
      assert.ok('error' in validateCatalogModel('cube.glb', meshoptGlb(document)), JSON.stringify(patch));
    }
    const document = meshoptDocument(name);
    delete document.bufferViews[0].extensions[name];
    assert.ok('error' in validateCatalogModel('cube.glb', meshoptGlb(document)));
  });

  test(`${name}: external resources and oversized decoded geometry stay blocked`, () => {
    const external = meshoptDocument(name); external.buffers[0].uri = 'https://example.invalid/payload.bin';
    assert.match((validateCatalogModel('cube.gltf', json(external)) as { error: string }).error, /textures séparés/);
    const large = meshoptDocument(name);
    large.bufferViews[0].byteLength = 12 * 12_000_000;
    large.bufferViews[0].extensions[name].count = 12_000_000;
    large.buffers[1].byteLength = large.bufferViews[0].byteLength;
    assert.match((validateCatalogModel('cube.glb', meshoptGlb(large)) as { error: string }).error, /128 Mo/);
  });
}

test('the actual decoder still rejects an intact container containing corrupt compressed bytes', async () => {
  const bytes = meshoptGlb();
  const jsonLength = bytes.readUInt32LE(12);
  bytes[28 + jsonLength] = 0; // Break the meshopt bitstream header, without altering the GLB container.
  assert.deepEqual(validateCatalogModel('cube.glb', bytes), { format: 'glb' });
  await assert.rejects(async () => {
    const parsed = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(new Uint8Array(bytes).buffer, '');
    disposeMockupModel(parsed.scene);
  });
});

test('KHR permits codec groups smaller than the accessor stride; EXT still requires matching strides', async () => {
  for (const name of ['KHR_meshopt_compression', 'EXT_meshopt_compression']) {
    const source = meshoptDocument(name);
    const document = { ...source, meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
      accessors: [{ ...source.accessors[0], count: 12 }],
      bufferViews: source.bufferViews.map((view, i) => i === 0 ? { ...view, byteStride: 24 } : view),
    };
    const result = validateCatalogModel('interleaved.gltf', json(document));
    if (name === 'EXT_meshopt_compression') assert.ok('error' in result);
    else {
      assert.deepEqual(result, { format: 'gltf' });
      const bytes = meshoptGlb(document);
      const parsed = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(new Uint8Array(bytes).buffer, '');
      assert.equal(parsed.scene.children[0].type, 'Mesh');
      disposeMockupModel(parsed.scene);
    }
  }
});
