import test from 'node:test';
import assert from 'node:assert/strict';
import { BoxGeometry, CanvasTexture, Group, Mesh, MeshBasicMaterial, MeshStandardMaterial, PerspectiveCamera, Scene, Vector3 } from 'three';
import { prepareProductRender } from '../src/lib/3d/product-render.ts';
import { snapshotScene } from '../src/lib/3d/pathtracing/snapshot.ts';

test('product studio retains world transforms and materials, excludes helpers and disposes only its own resources', () => {
  const source = new Scene(), product = new Group(), geometry = new BoxGeometry(2, 1, .6), material = new MeshStandardMaterial({color:'#53724a'});
  const mesh = new Mesh(geometry, material); mesh.name = 'Canapé'; product.add(mesh); product.position.set(2, 1, -3); product.rotation.y = .4; source.add(product);
  const helper = new Group(); helper.userData.renderHelper = true;
  helper.add(new Mesh(new BoxGeometry(100, 1, 100), new MeshBasicMaterial())); source.add(helper);
  source.updateMatrixWorld(true);
  const sourceMatrix = mesh.matrixWorld.clone(), children = [...source.children];
  let sourceDisposals = 0; geometry.addEventListener('dispose', () => sourceDisposals++); material.addEventListener('dispose', () => sourceDisposals++);
  const prepared = prepareProductRender(source), copy = prepared.scene.getObjectByName('Canapé') as Mesh;
  assert.notEqual(copy, mesh); assert.equal(copy.geometry, geometry); assert.equal(copy.material, material); assert.deepEqual(copy.matrixWorld.elements, sourceMatrix.elements);
  assert.ok(prepared.productBounds.getSize(new Vector3()).length() < 3);
  let ownedDisposals = 0;
  prepared.scene.environment!.addEventListener('dispose', () => ownedDisposals++);
  const floor = prepared.scene.getObjectByName('Fond du studio produit') as Mesh;
  floor.geometry.addEventListener('dispose', () => ownedDisposals++);
  prepared.dispose(); prepared.dispose();
  assert.equal(ownedDisposals, 2); assert.equal(sourceDisposals, 0); assert.deepEqual(source.children, children); assert.equal(mesh.material, material);
});

test('product studio with a logo can be snapshotted for the real path tracer without altering the original ink', async () => {
  const source = new Scene(), material = new MeshStandardMaterial(), geometry = new BoxGeometry();
  source.add(new Mesh(geometry, material));
  const map = new CanvasTexture({width: 2, height: 2} as HTMLCanvasElement);
  const logo = new Mesh(new BoxGeometry(.3, .1, .001), new MeshStandardMaterial({transparent:true, map}));
  logo.geometry.attributes.uv.setXY(0, -1e-16, 1);
  logo.name = 'Logo'; logo.userData.graphicDecal = true; logo.position.z = .5; source.add(logo);
  const originalPositions = Array.from(logo.geometry.attributes.position.array);
  const prepared = prepareProductRender(source), copy = prepared.scene.getObjectByName('Logo') as Mesh;
  assert.notEqual(copy.geometry, logo.geometry); assert.notDeepEqual(Array.from(copy.geometry.attributes.position.array), originalPositions);
  const snapshot = await snapshotScene(prepared.scene, new PerspectiveCamera(), new AbortController().signal, 800);
  assert.equal(snapshot.diagnostics.meshes, 3); assert.ok(snapshot.scene.environment);
  snapshot.dispose(); prepared.dispose();
  assert.deepEqual(Array.from(logo.geometry.attributes.position.array), originalPositions);
  assert.ok(logo.geometry.attributes.uv.getX(0) < 0, 'original legacy logo stays unchanged');
  assert.equal(copy.geometry.attributes.uv.getX(0), 0);
  map.dispose();
  geometry.dispose(); material.dispose(); logo.geometry.dispose(); (logo.material as MeshStandardMaterial).dispose();
});

test('empty product studio reports an actionable error', () => {
  assert.throws(() => prepareProductRender(new Scene()), /Ajoutez un objet 3D/);
});
