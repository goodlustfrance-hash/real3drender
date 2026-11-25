import test from 'node:test';
import assert from 'node:assert/strict';
import {EquirectangularReflectionMapping,DataTexture,Scene,Mesh,BoxGeometry,MeshStandardMaterial,MeshBasicMaterial,InstancedMesh,Matrix4,PerspectiveCamera,Texture,AmbientLight,DirectionalLight,Group,Color} from 'three';
import {snapshotScene,assertTextureReady} from '../src/lib/3d/pathtracing/snapshot.ts';
import {bindContextLoss,capabilityProblem,abortable,validatePathSettings,PATH_BUDGET} from '../src/lib/3d/pathtracing/policy.ts';
import {roomAddition} from '../src/lib/3d/room-addition.ts';
import {roomFromDimensions} from '../src/lib/projects/room-from-dimensions.ts';
const signal=()=>new AbortController().signal;
const facts={renderer:'ANGLE NVIDIA RTX',webgl2:true,floatTarget:true,floatLinear:true,maxTextureSize:16384,maxArrayLayers:256,memoryGB:8};
test('software, unknown GPU, missing float support and low resources are refused',()=>{
 assert.equal(capabilityProblem(facts),null);
 for(const patch of [{renderer:'ANGLE SwiftShader'},{renderer:'llvmpipe'},{renderer:'WebKit WebGL'},{floatTarget:false},{floatLinear:false},{webgl2:false},{memoryGB:2},{maxArrayLayers:16}])assert.ok(capabilityProblem({...facts,...patch}));
 assert.throws(()=>validatePathSettings({longEdge:8000,samples:999} as never));
});
test('shader compilation gets its own larger budget, never the per-sample probe bound',()=>{
 assert.ok(PATH_BUDGET.compileMs>PATH_BUDGET.probeMs);
 assert.ok(PATH_BUDGET.transmissiveBounces>=2 && PATH_BUDGET.transmissiveBounces<=PATH_BUDGET.bounces);
 assert.ok(PATH_BUDGET.compileMs<=PATH_BUDGET.preparationMs);
});
test('abort immediately settles preparation even when a worker never responds',async()=>{
 const c=new AbortController();const result=abortable(new Promise(()=>{}),c.signal);c.abort();await assert.rejects(result,{name:'AbortError'});
});
test('snapshot expands transformed and tinted instances; disposal never disposes Studio resources',async()=>{
 const scene=new Scene(),camera=new PerspectiveCamera();camera.position.set(1,2,3);const parent=new Group();parent.position.x=5;scene.add(parent);
 const geometry=new BoxGeometry(),material=new MeshStandardMaterial({color:0xabcdef});const inst=new InstancedMesh(geometry,material,2);inst.setMatrixAt(0,new Matrix4().makeTranslation(2,0,0));inst.setMatrixAt(1,new Matrix4().makeTranslation(4,0,0));inst.setColorAt(1,new Color(.5,.5,.5));parent.add(inst);
 let disposed=0;geometry.addEventListener('dispose',()=>disposed++);material.addEventListener('dispose',()=>disposed++);
 const copy=await snapshotScene(scene,camera,signal());assert.equal(copy.diagnostics.instances,2);assert.equal(copy.diagnostics.triangles,24);assert.deepEqual(copy.scene.children.map(m=>m.matrix.elements[12]),[7,9]);assert.deepEqual(copy.camera.position,camera.position);
 assert.notEqual((copy.scene.children[0] as Mesh).geometry,geometry);copy.dispose();assert.equal(disposed,0);assert.equal(inst.count,2);assert.equal(parent.position.x,5);
});
test('incomplete textures, imported unlit and shader customizations fail explicitly',async()=>{
 assert.throws(()=>assertTextureReady(new Texture()),/Texture incomplète/);
 for(const material of [new MeshBasicMaterial(),Object.assign(new MeshStandardMaterial(),{map:new Texture()}),Object.assign(new MeshStandardMaterial(),{onBeforeCompile:()=>{}})]) {
 const scene=new Scene();const mesh=new Mesh(new BoxGeometry(),material);mesh.name='objet-personnel';scene.add(mesh);await assert.rejects(snapshotScene(scene,new PerspectiveCamera(),signal()));assert.equal(scene.children[0],mesh);
 }
});
test('glass conversion and ambient removal affect only the export copy',async()=>{
 const scene=new Scene();const glass=new MeshStandardMaterial({transparent:true,opacity:.4,color:0xabcdef});const mesh=new Mesh(new BoxGeometry(),glass);mesh.name='joinery-panel';scene.add(mesh,new AmbientLight(0xffffff,2),new DirectionalLight(0xffeedd,1.3));
 const copy=await snapshotScene(scene,new PerspectiveCamera(),signal());assert.equal(copy.scene.children.filter(o=>o.type==='AmbientLight').length,0);assert.equal(((copy.scene.children[0] as Mesh).material as MeshStandardMaterial).type,'MeshPhysicalMaterial');copy.dispose();assert.equal(mesh.material,glass);assert.equal(glass.opacity,.4);assert.equal(scene.children.length,3);
});
test('dimensioned addition uses one existing edit batch; shared walls are never moved',()=>{
 const plan=roomFromDimensions({width:4,length:3,height:2.6,thickness:.2});const before=JSON.stringify(plan);const input={width:3,length:3,height:2.6,thickness:.2,x:6,y:0,name:'Bureau'};
 const op=roomAddition(plan,'room-level',input,'zone-test');assert.equal(op.kind,'review-batch');if(op.kind==='review-batch'){assert.equal(op.operations.length,5);assert.equal(op.operations[4].kind,'zone-set');}
 assert.throws(()=>roomAddition(plan,'room-level',{...input,x:4},'zone-bad'),/mur existant/);assert.equal(JSON.stringify(plan),before);
});

test('context loss cancels pending work and cleanup removes the listener',async()=>{
 const canvas=new EventTarget(),controller=new AbortController();const cleanup=bindContextLoss(canvas,controller);
 const pending=abortable(new Promise(()=>{}),controller.signal);canvas.dispatchEvent(new Event('webglcontextlost',{cancelable:true}));await assert.rejects(pending,/Contexte graphique perdu/);cleanup();
 const second=new AbortController(),detach=bindContextLoss(canvas,second);detach();canvas.dispatchEvent(new Event('webglcontextlost'));assert.equal(second.signal.aborted,false);
});

test('dimensioned room is an atomic, undoable addition using the common engine',async()=>{
 const {createEditHistory,commitSceneEdit,undo,redo}=await import('../src/lib/3d/edit-history.ts');
 const plan=roomFromDimensions({width:4,length:3,height:2.6,thickness:.2});
 const operation=roomAddition(plan,'room-level',{width:3,length:3,height:2.6,thickness:.2,x:6,y:0,name:'Bureau'},'zone-test');
 const initial=createEditHistory();const result=commitSceneEdit(initial,operation,{placements:[],catalog:[],levelIds:['room-level'],levels:plan.levels,walls:plan.walls,openings:[],rooms:plan.rooms,unit:'m'});
 assert.equal(result.rejected,null);assert.equal(result.history.present.addedWalls.length,4);assert.equal(result.history.present.furnishingZones?.length,1);assert.deepEqual(undo(result.history).present,initial.present);assert.deepEqual(redo(undo(result.history)).present,result.history.present);
});

test('daylight PMREM uses its original equirectangular sky in the ray-tracing copy',async()=>{
 const scene=new Scene(),sky=new DataTexture(new Uint8Array(4*4*4),4,4);sky.mapping=EquirectangularReflectionMapping;
 const pmrem=new Texture({width:16,height:16});pmrem.isRenderTargetTexture=true;
 scene.background=sky;scene.environment=pmrem;scene.add(new Mesh(new BoxGeometry(),new MeshStandardMaterial()));
 const copy=await snapshotScene(scene,new PerspectiveCamera(),signal());
 assert.equal(copy.scene.environment?.mapping,EquirectangularReflectionMapping);
 assert.equal(copy.scene.environment?.image,sky.image);
 assert.equal(copy.scene.environment,copy.scene.background);
 copy.dispose();assert.equal(scene.environment,pmrem);assert.equal(scene.background,sky);
});
