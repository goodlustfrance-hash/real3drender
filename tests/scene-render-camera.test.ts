import assert from "node:assert/strict";
import test from "node:test";
import { BoxGeometry, Group, InstancedMesh, Matrix4, Mesh, MeshStandardMaterial, PerspectiveCamera, Scene, Vector3 } from "three";
import { sceneRenderCamera, sceneRenderAspect, visibleModelBounds, snapshotCamera } from "../src/lib/3d/scene-render-camera.ts";

test('whole-project landscape uses the same 16:9 frame on ultrawide and mobile screens',()=>{
  for(const [w,h] of [[1800,600],[390,740],[1200,900]]) {
    assert.equal(sceneRenderAspect(w,h,true),16/9);
    assert.equal(sceneRenderAspect(w,h,false),w/h);
  }
});

test("export keeps the clicked view even if the live camera moves underneath during preparation", () => {
  const scene=new Scene();scene.add(new Mesh(new BoxGeometry(12,4,8),new MeshStandardMaterial()));
  const camera=new PerspectiveCamera(45,2.58,.1,1000);
  camera.position.set(14,12,16);camera.lookAt(3,1,2);
  const frozen=snapshotCamera(camera),direction=frozen.getWorldDirection(new Vector3());
  camera.position.set(14,-8,16);camera.lookAt(3,1,2);camera.updateMatrixWorld(true);
  assert.ok(camera.getWorldDirection(new Vector3()).y>0);
  for(const whole of [true,false]) {
    const exported=sceneRenderCamera(scene,frozen,2.58,whole);
    assert.ok(exported.getWorldDirection(new Vector3()).distanceTo(direction)<1e-10);
    assert.ok(exported.getWorldDirection(new Vector3()).y<0);
  }
});

test("a frozen camera is detached in world space and retains its projection",()=>{
  const parent=new Group();parent.position.set(4,3,2);parent.rotation.y=.5;
  const camera=new PerspectiveCamera(55,1.6,.1,100);camera.position.set(3,5,7);camera.rotation.x=-.4;parent.add(camera);
  const helper=new Group();helper.clone=()=>{throw Error('Camera capture must not copy attached scene content');};camera.add(helper);
  const frozen=snapshotCamera(camera),position=camera.getWorldPosition(new Vector3()),direction=camera.getWorldDirection(new Vector3());
  assert.equal(frozen.parent,null);assert.equal(frozen.children.length,0);
  parent.position.set(80,80,80);camera.rotation.x=.6;
  assert.ok(frozen.position.distanceTo(position)<1e-10);assert.ok(frozen.getWorldDirection(new Vector3()).distanceTo(direction)<1e-10);
  assert.deepEqual(frozen.projectionMatrix.elements,camera.projectionMatrix.elements);
});

test("whole-project framing includes ground, roof and distant palms, excluding helpers and hidden storeys", () => {
  const scene = new Scene(), material = new MeshStandardMaterial();
  const building = new Mesh(new BoxGeometry(12, 4, 8), material); building.position.y = 2;
  const ground = new Mesh(new BoxGeometry(25, .1, 20), material);
  const palm = new InstancedMesh(new BoxGeometry(3, 7, 3), material, 2);
  palm.setMatrixAt(0, new Matrix4().makeTranslation(-10, 3.5, 5));
  palm.setMatrixAt(1, new Matrix4().makeTranslation(10, 3.5, 5));
  const helper = new Group(); helper.userData.renderHelper = true;
  helper.add(new Mesh(new BoxGeometry(1000, 1000, 1000), material));
  const hidden = new Group(); hidden.visible = false; hidden.add(new Mesh(new BoxGeometry(2000, 2000, 2000), material));
  const legacyGizmo = new Group(); Object.assign(legacyGizmo, { isTransformControls: true }); legacyGizmo.add(new Mesh(new BoxGeometry(10000,10000,10000),material));
  scene.add(building, ground, palm, helper, hidden, legacyGizmo);
  const bounds = visibleModelBounds(scene);
  assert.equal(bounds.max.x, 12.5); assert.equal(bounds.max.y, 7); assert.equal(bounds.min.z, -10);
  for (const aspect of [.6, 1, 16 / 9, 3]) {
    const camera = new PerspectiveCamera(40, aspect, .1, 1000);
    camera.position.set(1, 3, 4); camera.lookAt(0, 1, 0); camera.updateMatrixWorld();
    const before = camera.matrixWorld.clone();
    const fitted = sceneRenderCamera(scene, camera, aspect, true);
    for (const [cx,cy,cz,w,h,d] of [[0,2,0,12,4,8],[0,0,0,25,.1,20],[-10,3.5,5,3,7,3],[10,3.5,5,3,7,3]]) {
      for(const x of [-1,1])for(const y of [-1,1])for(const z of [-1,1]){
        const p = new Vector3(cx+x*w/2,cy+y*h/2,cz+z*d/2).project(fitted);
        assert.ok(Math.abs(p.x)<.9&&Math.abs(p.y)<.9&&Math.abs(p.z)<1);
      }
    }
    assert.deepEqual(camera.matrixWorld.elements, before.elements);
    assert.equal(sceneRenderCamera(scene, camera, aspect, false), camera);
  }
});
