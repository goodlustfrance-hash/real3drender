import test from 'node:test';
import assert from 'node:assert/strict';
import { BoxGeometry, Group, Mesh, MeshBasicMaterial, Raycaster, Scene, Vector3 } from 'three';
import { pickMeasurementPoint, pointDistance, formatPointDistance } from '../src/lib/3d/point-measurement.ts';

test('two clicked world points distinguish true distance, ground distance and signed altitude', () => {
  assert.deepEqual(pointDistance({x:0,y:2,z:0},{x:3,y:-10,z:4}),{direct:13,horizontal:5,height:-12});
  assert.deepEqual(pointDistance({x:0,y:0,z:0},{x:0,y:-.01,z:0}),{direct:.01,horizontal:0,height:-.01});
  assert.equal(formatPointDistance(.038),'3,8 cm');
});

test('measurements hit actual transformed surfaces and identify the parent object', () => {
  const scene = new Scene(), group = new Group();
  group.userData = {entityId:'garage',entityType:'surface'};
  group.position.set(3,2,0);group.scale.set(2,1,1);
  const geometry=new BoxGeometry(2,2,2),material=new MeshBasicMaterial();
  group.add(new Mesh(geometry,material));scene.add(group);
  const ray = new Raycaster(new Vector3(10,2,0),new Vector3(-1,0,0));
  const point=pickMeasurementPoint(scene,ray,new Map([['garage','Toit du garage']]));
  assert.deepEqual(point,{x:5,y:2,z:0,entityId:'garage',label:'Toit du garage'});
  group.rotation.y=Math.PI/2;
  assert.ok(Math.abs(pickMeasurementPoint(scene,ray)!.x-4)<1e-8,'rotation affects the actual surface intersection');
  group.visible=false;assert.equal(pickMeasurementPoint(scene,ray),null);
  group.visible=true;group.userData.renderHelper=true;assert.equal(pickMeasurementPoint(scene,ray),null);
  delete group.userData.renderHelper;material.opacity=0;material.transparent=true;assert.equal(pickMeasurementPoint(scene,ray),null);
  geometry.dispose();material.dispose();
});

test('helpers and the reference grid never count as project surfaces; nearest visible entity wins', () => {
  const scene=new Scene(),geometry=new BoxGeometry(1,1,1),material=new MeshBasicMaterial();
  const near=new Mesh(geometry,material);near.position.set(3,0,0);near.userData={entityId:'wall-segment',sourceWallId:'wall',entityType:'wall-segment'};
  const far=new Mesh(geometry,material);far.userData={entityId:'pool',entityType:'exterior'};
  const helper=new Mesh(geometry,material);helper.position.set(6,0,0);helper.userData={entityId:'gizmo',renderHelper:true};
  const grid=new Mesh(geometry,material);grid.position.set(8,0,0);grid.name='studio-grid';
  scene.add(far,near,helper,grid);
  const ray=new Raycaster(new Vector3(10,0,0),new Vector3(-1,0,0));
  assert.equal(pickMeasurementPoint(scene,ray)?.entityId,'wall');
  near.visible=false;assert.equal(pickMeasurementPoint(scene,ray)?.entityId,'pool');
  geometry.dispose();material.dispose();
});
