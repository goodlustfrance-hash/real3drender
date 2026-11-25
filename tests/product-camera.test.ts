import test from 'node:test';
import assert from 'node:assert/strict';
import { Box3, OrthographicCamera, PerspectiveCamera, Vector3 } from 'three';
import { productCamera } from '../src/lib/3d/product-camera.ts';
import { alphaBounds } from '../src/lib/object-workshop/graphic-crop.ts';

test('whole product export contains every corner at narrow, wide and portrait ratios, without changing the editor camera',()=>{
  const box=new Box3(new Vector3(-1.1,0,-.5),new Vector3(1.1,.85,.5));
  for(const aspect of [.5,1,2,3])for(const camera of [new PerspectiveCamera(35,aspect,.1,100),new OrthographicCamera(-1,1,1,-1,.1,100)]){
    camera.position.set(.15,.5,.7);camera.lookAt(0,.5,0);camera.zoom=2;camera.updateProjectionMatrix();camera.updateMatrixWorld();
    const original=camera.matrixWorld.clone(),projection=camera.projectionMatrix.clone();
    const fitted=productCamera(camera,box,aspect);
    for(const x of [box.min.x,box.max.x])for(const y of [box.min.y,box.max.y])for(const z of [box.min.z,box.max.z]){
      const p=new Vector3(x,y,z).project(fitted);assert.ok(Math.abs(p.x)<.9&&Math.abs(p.y)<.9&&p.z>-1&&p.z<1,JSON.stringify(p));
    }
    assert.deepEqual(camera.matrixWorld.elements,original.elements);assert.deepEqual(camera.projectionMatrix.elements,projection.elements);
  }
});
test('current framing remains an explicit option',()=>{
  const camera=new PerspectiveCamera();camera.position.set(1,2,3);camera.updateMatrixWorld();
  assert.deepEqual(productCamera(camera,new Box3(),2,false).matrixWorld.elements,camera.matrixWorld.elements);
});
test('transparent margin bounds preserve all visible pixels and reject blank images',()=>{
  const data=new Uint8ClampedArray(10*10*4);data[(3*10+2)*4+3]=1;data[(8*10+7)*4+3]=255;
  assert.deepEqual(alphaBounds(data,10,10),{x:2,y:3,width:6,height:6});
  assert.throws(()=>alphaBounds(new Uint8ClampedArray(400),10,10),/transparente/);
});
