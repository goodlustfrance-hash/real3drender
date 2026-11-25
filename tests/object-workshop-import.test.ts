import test from 'node:test';
import assert from 'node:assert/strict';
import {BoxGeometry,Group,Mesh,MeshStandardMaterial} from 'three';
import {prepareImportedModel,applyImportedEdits,dimensionsOf,disposeImportedModel} from '../src/lib/object-workshop/imported-model.ts';
import {frameMockupModel} from '../src/lib/mockup/model.ts';
function fixture(){const group=new Group(),material=new MeshStandardMaterial({color:'#ffffff'});const a=new Mesh(new BoxGeometry(1,1,1),material),b=new Mesh(new BoxGeometry(1,1,1),material);b.position.x=2;group.add(a,b);return {model:prepareImportedModel(frameMockupModel(group)),a,b};}
test('import retains source metres; whole resizing and part offsets use physical centimetres',()=>{
 const {model}=fixture();assert.equal(model.size.width,300);applyImportedEdits(model,{size:{width:600,height:100,depth:100},parts:{'part-1':{y:25}}});assert.equal(dimensionsOf(model.root).height,125);assert.equal(dimensionsOf(model.root).width,600);disposeImportedModel(model);
});
test('part scaling changes geometry, independent materials preserve other parts',()=>{
 const {model,a,b}=fixture();applyImportedEdits(model,{size:model.size,parts:{'part-1':{color:'#ff0000',scale:.5}}});assert.equal(dimensionsOf(model.root).width,275);assert.equal((a.material as MeshStandardMaterial).color.getHexString(),'ff0000');assert.equal((b.material as MeshStandardMaterial).color.getHexString(),'ffffff');disposeImportedModel(model);
});
test('hidden parts do not inflate dimensions; restoring edits restores the original geometry',()=>{
 const {model}=fixture();applyImportedEdits(model,{size:model.size,parts:{'part-2':{hidden:true}}});assert.equal(dimensionsOf(model.root).width,100);applyImportedEdits(model,{size:model.size,parts:{}});assert.equal(dimensionsOf(model.root).width,300);disposeImportedModel(model);
});
test('invalid edits are rejected before applying nonfinite transforms',()=>{
 const {model}=fixture();assert.throws(()=>applyImportedEdits(model,{size:{...model.size,width:NaN},parts:{}}),/dimensions/);assert.throws(()=>applyImportedEdits(model,{size:model.size,parts:{'part-1':{scale:Infinity}}}),/invalides/);disposeImportedModel(model);
});
test('axis handles resize each dimension independently and keep world-space offsets through parent scales',()=>{
 const {model,a}=fixture();
 applyImportedEdits(model,{size:{width:600,height:200,depth:100},parts:{'part-1':{scaleX:1.5,scaleY:.5,scaleZ:2,y:30}}});
 assert.ok(Math.abs(a.scale.x-1.5)<1e-8);assert.ok(Math.abs(a.scale.y-.5)<1e-8);assert.ok(Math.abs(a.scale.z-2)<1e-8);
 const matrix=a.matrixWorld.elements;assert.ok(Math.abs(matrix[0]-3)<1e-8);assert.ok(Math.abs(matrix[5]-1)<1e-8);
 assert.throws(()=>applyImportedEdits(model,{size:model.size,parts:{'part-1':{scaleY:NaN}}}));disposeImportedModel(model);
});
test('undo restores every Euler component after a gizmo rotation on an imported part',()=>{
 const {model,a}=fixture();const base=a.rotation.clone();
 applyImportedEdits(model,{size:model.size,parts:{'part-1':{rotation:35,rotationX:20,rotationZ:-15}}});assert.ok(Math.abs(a.rotation.x-base.x)>.1);
 applyImportedEdits(model,{size:model.size,parts:{}});assert.deepEqual(a.rotation.toArray(),base.toArray());disposeImportedModel(model);
});
