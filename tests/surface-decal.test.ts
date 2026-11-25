import test from 'node:test';
import assert from 'node:assert/strict';
import {BoxGeometry,Mesh,MeshStandardMaterial,Vector3} from 'three';
import {surfaceDecal} from '../src/lib/3d/surface-decal.ts';
function coverage(geometry:ReturnType<typeof surfaceDecal>['geometry']){const uv=geometry.attributes.uv;let area=0;for(let i=0;i<uv.count;i+=3)area+=Math.abs((uv.getX(i+1)-uv.getX(i))*(uv.getY(i+2)-uv.getY(i))-(uv.getY(i+1)-uv.getY(i))*(uv.getX(i+2)-uv.getX(i)))/2;return area;}
test('entire wide image fits even near an edge or rotated; opposite and perpendicular faces stay untouched',()=>{
 const mesh=new Mesh(new BoxGeometry(2,.8,.2),new MeshStandardMaterial());mesh.updateMatrixWorld();
 for(const angle of [0,Math.PI/4,Math.PI/2])for(const width of [.2,8]){
  const result=surfaceDecal(mesh,new Vector3(.95,.3,.1),new Vector3(0,0,1),width,2,angle);
  assert.ok(coverage(result.geometry)>=.995);assert.ok(Math.abs(coverage(result.geometry)-1)<1e-5);
  const pos=result.geometry.attributes.position;for(let i=0;i<pos.count;i++){assert.ok(Math.abs(pos.getZ(i)-.1)<1e-6);assert.ok(Math.abs(pos.getX(i))<=1.00001);assert.ok(Math.abs(pos.getY(i))<=.40001);}
  result.geometry.dispose();
 }
 mesh.geometry.dispose();mesh.material.dispose();
});
test('reducing size changes the actual projected geometry and maintains the full aspect ratio',()=>{
 const mesh=new Mesh(new BoxGeometry(2,2,.2),new MeshStandardMaterial());mesh.updateMatrixWorld();
 const sizes=[.8,.2].map(width=>{const result=surfaceDecal(mesh,new Vector3(0,0,.1),new Vector3(0,0,1),width,2,0);result.geometry.computeBoundingBox();const size=result.geometry.boundingBox!.getSize(new Vector3());assert.ok(Math.abs(size.x/size.y-2)<1e-5);result.geometry.dispose();return size;});assert.ok(Math.abs(sizes[0].x/sizes[1].x-4)<1e-5);mesh.geometry.dispose();mesh.material.dispose();
});

test('enlarging a rotated logo reaches the face limit smoothly, without an 18 percent backwards jump',()=>{
 const mesh=new Mesh(new BoxGeometry(1,1,.1),new MeshStandardMaterial());mesh.updateMatrixWorld();
 let previous=0;
 for(let width=.65;width<=1.2;width+=.005){
  const fit=surfaceDecal(mesh,new Vector3(0,0,.05),new Vector3(0,0,1),width,1,Math.PI/4);
  assert.ok(fit.width>=previous-.0001,`Dragging outward must not shrink ${previous} to ${fit.width}`);
  assert.ok(coverage(fit.geometry)>=.9999);previous=fit.width;fit.geometry.dispose();
 }
 assert.ok(Math.abs(previous-Math.SQRT1_2)<.001,'Uses the available face instead of stopping 18% short');
 mesh.geometry.dispose();mesh.material.dispose();
});
