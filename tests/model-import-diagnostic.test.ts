import assert from 'node:assert/strict';
import test from 'node:test';
import { validateCatalogModel } from '../src/lib/catalog/catalog-model-validation.ts';
import { formatModelImportDiagnostic, ModelImportValidationError, type ModelValidationFailure } from '../src/lib/catalog/model-import-diagnostic.ts';
import { validateMockupFile } from '../src/lib/mockup/model.ts';
import { triangleDocument, triangleGlb } from './fixtures/catalog-model.ts';
import { meshoptDocument, meshoptGlb } from './fixtures/meshopt-model.ts';

function failure(bytes: Uint8Array, format = 'glb'): ModelValidationFailure {
  const result = validateCatalogModel(`client-confidential.${format}`, bytes);
  assert.ok('error' in result);
  return result;
}
const json = (document: unknown) => Buffer.from(JSON.stringify(document));

test('diagnostics distinguish truncated GLB, unsupported version and invalid chunks', () => {
  const full = triangleGlb(), truncated = full.subarray(0, 40);
  const result = failure(truncated);
  assert.equal(result.diagnostic.code, 'GLB_LENGTH');
  assert.equal(result.diagnostic.path, 'header.length');
  assert.equal(result.diagnostic.expected, full.byteLength);
  assert.equal(result.diagnostic.actual, 40);
  assert.match(result.error, /quantité de données/);
  const old = Buffer.from(full); old.writeUInt32LE(1, 4);
  assert.equal(failure(old).diagnostic.code, 'GLB_VERSION');
  const chunk = Buffer.from(full); chunk.writeUInt32LE(full.byteLength * 4, 12);
  assert.equal(failure(chunk).diagnostic.code, 'GLB_CHUNK_LENGTH');
  chunk.writeUInt32LE(3, 12);
  assert.equal(failure(chunk).diagnostic.code, 'GLB_CHUNK_ALIGNMENT');
  const malformed = Buffer.from(full); malformed[20] = 0;
  assert.equal(failure(malformed).diagnostic.code, 'GLTF_JSON');
});

test('resource, scene and geometry failures identify the precise stage without changing rejection', () => {
  const cases: [unknown, string, string][] = [];
  const short = triangleDocument(); short.buffers[0].byteLength += 4;
  cases.push([short, 'BUFFER_TRUNCATED', 'buffers[0].byteLength']);
  const missing = triangleDocument(); Reflect.deleteProperty(missing.buffers[0], 'uri');
  cases.push([missing, 'BUFFER_MISSING', 'buffers[0]']);
  const view = triangleDocument(); view.bufferViews[0].byteLength += 4;
  cases.push([view, 'BUFFER_VIEW_BOUNDS', 'bufferViews[0]']);
  cases.push([{ ...triangleDocument(), images: [{bufferView: 999}] }, 'IMAGE_RESOURCE', 'images[0]']);
  cases.push([{ asset: { version: '2.0' } }, 'SCENE_CONTENT', 'meshes/nodes/scenes']);
  const position = triangleDocument(); position.meshes[0].primitives[0].attributes.POSITION = 9;
  cases.push([position, 'POSITION_ACCESSOR', 'meshes[0].primitives[0].attributes.POSITION']);
  const data = triangleDocument(); Reflect.deleteProperty(data.accessors[0], 'bufferView');
  cases.push([data, 'POSITION_DATA', 'meshes[0].primitives[0].attributes.POSITION.bufferView']);
  const indices = triangleDocument(); Object.assign(indices.meshes[0].primitives[0], { indices: 9 });
  cases.push([indices, 'INDICES_ACCESSOR', 'meshes[0].primitives[0].indices']);
  const material = triangleDocument(); Object.assign(material.meshes[0].primitives[0], { material: 9 });
  cases.push([material, 'MATERIAL_REFERENCE', 'meshes[0].primitives[0].material']);
  for (const [document, code, path] of cases) {
    const result = failure(json(document), 'gltf');
    assert.equal(result.diagnostic.code, code);
    assert.equal(result.diagnostic.path, path);
  }
});

test('compressed GLB bounds failures retain compression diagnostics and allocation limit', () => {
  const name = 'EXT_meshopt_compression';
  const broken = meshoptDocument(); broken.bufferViews[0].extensions[name].count++;
  assert.equal(failure(meshoptGlb(broken)).diagnostic.code, 'COMPRESSION_LAYOUT');
  const large = meshoptDocument();
  large.bufferViews[0].byteLength = 12 * 12_000_000;
  large.bufferViews[0].extensions[name].count = 12_000_000;
  large.buffers[1].byteLength = large.bufferViews[0].byteLength;
  const result = failure(meshoptGlb(large));
  assert.equal(result.diagnostic.code, 'COMPRESSION_LIMIT');
  assert.match(result.error, /128 Mo/);
});

test('workshop receives typed validation failure; diagnostic never contains model data or resource URIs', () => {
  const secret = 'confidential-client-texture-access-token';
  const document = { ...triangleDocument(), asset: { version: '2.0', generator: secret }, extras: { secret }, images: [{ uri: `https://example.invalid/${secret}` }] };
  const bytes = json(document);
  assert.throws(() => validateMockupFile(`${secret}.gltf`, bytes), (error: unknown) => {
    assert.ok(error instanceof ModelImportValidationError);
    const report = formatModelImportDiagnostic(error.diagnostic), parsed = JSON.parse(report);
    assert.equal(parsed.code, 'EXTERNAL_RESOURCE');
    assert.equal(parsed.path, 'images[0].uri');
    assert.equal(parsed.bytes, bytes.byteLength);
    assert.deepEqual(parsed.counts, {buffers: 1, bufferViews: 1, images: 1, meshes: 1, nodes: 1, scenes: 1, accessors: 1});
    assert.ok(!report.includes(secret));
    assert.ok(!report.includes('base64') && !report.includes('https:'));
    return true;
  });
});

test('copied report strips added fields and invalid numbers; valid imports return no diagnostic', () => {
  const diagnostic = failure(triangleGlb().subarray(0, 40)).diagnostic;
  const report = JSON.parse(formatModelImportDiagnostic({ ...diagnostic, expected: Infinity, actual: NaN, counts: {meshes: 1, ...{secret: 'do-not-copy'}}, ...{secret: 'do-not-copy'} }));
  assert.equal(report.expected, undefined); assert.equal(report.actual, undefined);
  assert.equal(report.secret, undefined); assert.deepEqual(report.counts, { meshes: 1 });
  assert.deepEqual(validateCatalogModel('good.glb', triangleGlb()), { format: 'glb' });
  assert.deepEqual(validateCatalogModel('compressed.glb', meshoptGlb()), { format: 'glb' });
});
