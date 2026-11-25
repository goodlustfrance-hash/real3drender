import test from 'node:test';
import assert from 'node:assert/strict';
import { BoxGeometry, Group, Mesh, MeshStandardMaterial, Vector3 } from 'three';
import { createCanvas } from '@napi-rs/canvas';
import { applyMockupDecorations, mockupHit, projectMockupLogo, type MockupArtwork, type MockupLogo } from '../src/lib/mockup/branding.ts';
import { compositionRect, constrainPhotoPlacement, drawPhotoComposition, hitCompositionProduct, DEFAULT_PHOTO_PLACEMENT } from '../src/lib/mockup/photo-composition.ts';
import { disposeMockupModel } from '../src/lib/mockup/model.ts';

const artwork: MockupArtwork = {id: 'logo', name: 'Logo', canvas: {width: 200, height: 100} as HTMLCanvasElement};
test('logo projection uses the actual transformed face and does not rewrite the source mesh', () => {
  const model = new Group(), mesh = new Mesh(new BoxGeometry(1, 1, 1), new MeshStandardMaterial());
  model.add(mesh); model.rotation.y = Math.PI / 4; model.scale.setScalar(2); model.updateMatrixWorld(true);
  const point = mesh.localToWorld(new Vector3(0, 0, .5)), hit = mockupHit(mesh, point, new Vector3(0, 0, 1));
  assert.ok(Math.abs(hit.normal[0] - Math.SQRT1_2) < 1e-6); assert.equal(hit.meshId, mesh.uuid);
  const source = [...mesh.geometry.attributes.position.array];
  const logo: MockupLogo = {id: 'one', meshId: mesh.uuid, artwork, position: hit.position, normal: hit.normal, width: .4, rotation: 30};
  const geometry = projectMockupLogo(mesh, logo);
  assert.ok(geometry.attributes.position.count > 0);
  for (let i = 0; i < geometry.attributes.position.count; i++) {
    const position = new Vector3().fromBufferAttribute(geometry.attributes.position, i);
    assert.ok(Math.abs(position.clone().sub(point).dot(new Vector3(...hit.normal))) < 1e-5);
  }
  assert.deepEqual([...mesh.geometry.attributes.position.array], source); geometry.dispose(); mesh.geometry.dispose(); mesh.material.dispose();
});
test('patterns are per-mesh, original shared materials are restored, and owned graphics are disposed', () => {
  const model = new Group(), material = new MeshStandardMaterial({color: '#123456'}), geometry = new BoxGeometry();
  const first = new Mesh(geometry, material), second = new Mesh(geometry, material); model.add(first, second);
  const applied = applyMockupDecorations(model, {logos: [], patterns: [{meshId: first.uuid, artwork, repeat: 4, rotation: 45}]});
  assert.notEqual(first.material, material); assert.equal(second.material, material); assert.equal(material.color.getHexString(), '123456');
  const modified = first.material as MeshStandardMaterial, map = modified.map!;
  assert.deepEqual(map.repeat.toArray(), [4, 4]); assert.equal(map.rotation, Math.PI / 4);
  let disposed = 0; map.addEventListener('dispose', () => disposed++);
  applied.dispose(); assert.equal(first.material, material); assert.equal(disposed, 1); geometry.dispose(); material.dispose();
});
test('manual photo placement matches the export pixels; preview guide never leaks into the exported composition', () => {
  const photo = createCanvas(400, 300), product = createCanvas(100, 50), output = createCanvas(1, 1);
  const bg = photo.getContext('2d'); bg.fillStyle = '#112233'; bg.fillRect(0, 0, 400, 300);
  const fg = product.getContext('2d'); fg.fillStyle = '#ff0000'; fg.fillRect(0, 0, 100, 50);
  const placement = {...DEFAULT_PHOTO_PLACEMENT, x: .5, y: .5, width: .25};
  drawPhotoComposition(output as unknown as HTMLCanvasElement, photo as unknown as HTMLCanvasElement, product as unknown as HTMLCanvasElement, placement);
  const pixel = (x: number, y: number) => [...output.getContext('2d').getImageData(x, y, 1, 1).data];
  assert.deepEqual(pixel(200, 150), [255, 0, 0, 255]); assert.deepEqual(pixel(5, 5), [17, 34, 51, 255]);
  assert.deepEqual(pixel(149, 150), [17, 34, 51, 255]);
  drawPhotoComposition(output as unknown as HTMLCanvasElement, photo as unknown as HTMLCanvasElement, null, placement);
  assert.deepEqual(pixel(200, 150), [17, 34, 51, 255]);
});
test('placement math handles rotated hit targets and constrains invalid transforms', () => {
  const rect = compositionRect({width: 400, height: 300}, {width: 100, height: 50}, {x: .5, y: .5, width: .25, rotation: 90});
  assert.ok(hitCompositionProduct(200, 195, rect)); assert.equal(hitCompositionProduct(240, 150, rect), false);
  assert.deepEqual(constrainPhotoPlacement({x: -20, y: 4, width: NaN, rotation: Infinity}), {x: 0, y: 1, width: .45, rotation: 0});
});
test('replacing a branded model restores originals before disposing, regardless of React cleanup order', () => {
  const model = new Group(), material = new MeshStandardMaterial(), geometry = new BoxGeometry(), mesh = new Mesh(geometry, material); model.add(mesh);
  let originalDisposed = 0, patternDisposed = 0;
  material.addEventListener('dispose', () => originalDisposed++);
  const applied = applyMockupDecorations(model, {logos: [], patterns: [{meshId: mesh.uuid, artwork, repeat: 2, rotation: 0}]});
  (mesh.material as MeshStandardMaterial).map!.addEventListener('dispose', () => patternDisposed++);
  disposeMockupModel(model); applied.dispose();
  assert.equal(originalDisposed, 1); assert.equal(patternDisposed, 1); assert.equal(mesh.material, material);
});
