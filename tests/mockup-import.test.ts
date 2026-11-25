import assert from 'node:assert/strict';
import test from 'node:test';
import { Box3, BoxGeometry, Group, Mesh, MeshStandardMaterial, Texture, Vector3 } from 'three';
import { mockupSources } from '../src/lib/mockup/sources.ts';
import { disposeMockupModel, frameMockupModel, MOCKUP_MAX_BYTES, validateMockupFile } from '../src/lib/mockup/model.ts';
import type { CatalogProduct } from '../src/lib/catalog/catalog-product-types';
import type { ResolvedCommonAsset } from '../src/lib/catalog/common-catalog-types';
import { triangleDocument, triangleGlb } from './fixtures/catalog-model.ts';

const product = (id: string, ownerId: string, status: CatalogProduct['status']): CatalogProduct => ({
  id, ownerId, name: id, slug: id, status, category: 'canape', createdAt: '', updatedAt: '',
  files: {model: {file: 'meuble.glb', format: 'glb'}, gallery: []}, tags: ['object-workshop-v1'],
});
test('mockup: only owned or published models are exposed, without duplicates or owner IDs', () => {
  const own = product('own', 'me', 'draft'), shared = product('shared', 'them', 'published');
  const photo = product('photo', 'me', 'draft'); delete photo.files.model;
  const legacy = product('legacy', 'me', 'draft'); legacy.files.model!.format = 'obj';
  const common = ['published', 'hidden', 'archived'].map((status, i) => ({id: `common-${i}`, name: status, status, modelRef: '/models/real.gltf'})) as ResolvedCommonAsset[];
  common.push({id: 'fake', status: 'published', modelRef: 'placeholder:sofa'} as ResolvedCommonAsset);
  const sources = mockupSources('me', [own, own, shared, product('secret', 'them', 'draft'), product('hidden', 'them', 'hidden'), photo, legacy], common);
  assert.deepEqual(sources.map(source => source.id), ['product:own', 'product:shared', 'common:common-0']);
  assert.equal(sources[0].origin, 'private'); assert.match(sources[0].workshopHref!, /produit=own/);
  assert.equal(sources[1].workshopHref, undefined); assert.ok(sources.every(source => !('ownerId' in source)));
});
test('local import accepts real GLB/glTF and rejects images, external dependencies and oversized files', () => {
  assert.equal(validateMockupFile('sofa.glb', triangleGlb()).format, 'glb');
  assert.equal(validateMockupFile('sofa.gltf', new TextEncoder().encode(JSON.stringify(triangleDocument()))).format, 'gltf');
  const external = triangleDocument(); external.buffers[0].uri = 'geometry.bin';
  assert.throws(() => validateMockupFile('sofa.gltf', new TextEncoder().encode(JSON.stringify(external))), /textures séparés/);
  assert.throws(() => validateMockupFile('fake.glb', new Uint8Array([1, 2, 3])), /GLB/);
  assert.throws(() => validateMockupFile('photo.jpg', new Uint8Array([255, 216, 255])), /GLB/);
  assert.throws(() => validateMockupFile('big.glb', new Uint8Array(MOCKUP_MAX_BYTES + 1)), /30 Mo/);
});
test('framing puts the model on the floor and centers it without rewriting its geometry', () => {
  const model = new Group(), mesh = new Mesh(new BoxGeometry(400, 100, 200), new MeshStandardMaterial());
  mesh.position.set(500, 300, -200); model.add(mesh);
  const original = mesh.position.clone(), positions = [...mesh.geometry.attributes.position.array];
  const framed = frameMockupModel(model), box = new Box3().setFromObject(framed), center = box.getCenter(new Vector3());
  assert.ok(Math.abs(center.x) < 1e-10 && Math.abs(center.z) < 1e-10 && Math.abs(box.min.y) < 1e-10);
  assert.equal(box.getSize(new Vector3()).x, 2); assert.ok(mesh.position.equals(original));
  assert.deepEqual([...mesh.geometry.attributes.position.array], positions);
  assert.throws(() => frameMockupModel(new Group()), /volume/);
  disposeMockupModel(framed);
});
test('switching products disposes shared mesh resources once', () => {
  const group = new Group(), geometry = new BoxGeometry(), texture = new Texture(), material = new MeshStandardMaterial({map: texture});
  group.add(new Mesh(geometry, material), new Mesh(geometry, material));
  const counts = {geometry: 0, material: 0, texture: 0};
  geometry.addEventListener('dispose', () => counts.geometry++); material.addEventListener('dispose', () => counts.material++); texture.addEventListener('dispose', () => counts.texture++);
  disposeMockupModel(group); assert.deepEqual(counts, {geometry: 1, material: 1, texture: 1});
});
