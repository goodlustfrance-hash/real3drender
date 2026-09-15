import test from 'node:test';
import assert from 'node:assert/strict';
import { Vector3, PerspectiveCamera } from 'three';
import { roomCamera } from '../src/lib/3d/room-camera.ts';
import { insideRoom } from '../src/lib/3d/furnishing-zones.ts';
const rectangle=[{x:0,y:0},{x:4,y:0},{x:4,y:3.2},{x:0,y:3.2}];
const concave=[{x:0,y:0},{x:12,y:0},{x:12,y:2},{x:3,y:2},{x:3,y:9},{x:0,y:9}];
test('fits every vertex and wall top at portrait and landscape canvas sizes, translated and elevated',()=>{
 for(const outline of [rectangle,concave]) for(const aspect of [.45,1,1.8]) {
  const polygon=outline.map(p=>({x:p.x+120,y:p.y-80}));
  const view=roomCamera(polygon,5,2.7,aspect,false),camera=new PerspectiveCamera(view.fov,aspect,.01,1000);
  camera.position.set(view.position.x,view.position.y,view.position.z);camera.lookAt(view.target.x,view.target.y,view.target.z);camera.updateMatrixWorld();
  for(const p of polygon)for(const y of [5,7.7]){const screen=new Vector3(p.x,y,p.y).project(camera);assert.ok(Math.abs(screen.x)<.9);assert.ok(Math.abs(screen.y)<.9);assert.ok(screen.z<1);}
 }
});
test('interior camera remains inside concave room and looks through its interior, independent of world origin',()=>{
 for(const polygon of [rectangle,concave]) {
  const a=roomCamera(polygon,0,2.7,1.3,true);assert.ok(insideRoom({x:a.position.x,y:a.position.z},polygon));
  for(let t=.01;t<1;t+=.02)assert.ok(insideRoom({x:a.position.x+(a.target.x-a.position.x)*t,y:a.position.z+(a.target.z-a.position.z)*t},polygon));
  const b=roomCamera(polygon.map(p=>({x:p.x+100,y:p.y-50})),4,2.7,1.3,true);
  assert.ok(Math.abs(b.position.x-a.position.x-100)<1e-7);assert.ok(Math.abs(b.position.z-a.position.z+50)<1e-7);assert.ok(Math.abs(b.position.y-a.position.y-4)<1e-7);
 }
});
