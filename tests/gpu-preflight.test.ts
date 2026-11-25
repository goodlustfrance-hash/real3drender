import test from 'node:test';
import assert from 'node:assert/strict';
import {Scene,Mesh,BoxGeometry,MeshStandardMaterial,InstancedMesh,Group,DataTexture} from 'three';
import {assessGpu,gpuKind,inspectSceneCost,requireGpuAdmission,preflightGpu} from '../src/lib/3d/pathtracing/preflight.ts';
const facts={renderer:'ANGLE (NVIDIA, NVIDIA GeForce RTX 3060, D3D11)',webgl2:true,floatTarget:true,floatLinear:true,maxTextureSize:16384,maxArrayLayers:256,memoryGB:8};
const settings={longEdge:800,samples:32} as const;
const signal=()=>new AbortController().signal;

test('Iris Xe in the reported screenshot is refused before any computation, even at the lowest settings',()=>{
 const renderer='ANGLE (Intel, Intel(R) Iris(R) Xe Graphics (0x00009A49) Direct3D11 vs_5_0 ps_5_0, D3D11)';
 const report=assessGpu({...facts,renderer},settings);
 assert.equal(report.gpu,'integrated');assert.equal(report.allowed,false);assert.match(report.reasons.join(' '),/figer le PC/);
 assert.throws(()=>requireGpuAdmission(report),/Rendu GPU non lancé/);
});
test('discrete Intel Arc is distinguished from integrated Intel/AMD/mobile hardware and unknown renderers fail closed',()=>{
 for(const renderer of ['Intel UHD Graphics 620','Intel Arc 140V Graphics','AMD Radeon 780M','AMD Radeon(TM) Graphics','Apple M3 Pro','Adreno 750'])assert.equal(gpuKind(renderer),'integrated',renderer);
 for(const renderer of [facts.renderer,'Intel Arc A770 Graphics','Intel Arc B580 Graphics','AMD Radeon RX 6800 XT Graphics'])assert.equal(assessGpu({...facts,renderer},settings).allowed,true,renderer);
 for(const renderer of ['ANGLE SwiftShader','unknown','WebKit WebGL','unidentified adapter'])assert.equal(assessGpu({...facts,renderer},settings).allowed,false,renderer);
});
test('high workload, insufficient capabilities and resource budgets are rejected; lower settings are checked afresh',()=>{
 assert.equal(assessGpu(facts,{longEdge:2048,samples:500}).allowed,false);
 assert.equal(assessGpu(facts,settings).allowed,true);
 assert.equal(assessGpu({...facts,floatTarget:false},settings).allowed,false);
 assert.equal(assessGpu({...facts,memoryGB:4},settings).allowed,false);
 for(const patch of [{triangles:750001},{meshes:12001},{textures:65},{estimatedBytes:513*1024**2}])assert.equal(assessGpu(facts,settings,{triangles:12,meshes:1,textures:0,textureBytes:0,estimatedBytes:1,...patch}).allowed,false);
});
test('scene analysis counts instances and shared textures without cloning geometry, creating contexts or changing the model',async()=>{
 const scene=new Scene(),geometry=new BoxGeometry(),map=new DataTexture(new Uint8Array(64),4,4),material=new MeshStandardMaterial({map});
 const instances=new InstancedMesh(geometry,material,5),single=new Mesh(geometry,material);scene.add(instances,single);
 const hidden=new Mesh(geometry,material);hidden.visible=false;scene.add(hidden);
 const helpers=new Group();helpers.userData.renderHelper=true;helpers.add(new Mesh(geometry,material));scene.add(helpers);
 geometry.clone=()=>{throw Error('Preflight must not clone geometry');};
 const report=await inspectSceneCost(scene,settings,signal());assert.equal(report.meshes,6);assert.equal(report.triangles,72);assert.equal(report.textures,1);assert.equal(report.textureBytes,64);assert.equal(instances.count,5);assert.equal(single.geometry,geometry);
 assert.equal(report.estimatedBytes,72*200+1024**2*4+64+800**2*64);
 geometry.dispose();material.dispose();map.dispose();
});
test('an aborted inspection never proceeds and integrated device rejection does not even inspect the scene',async()=>{
 const controller=new AbortController();controller.abort();await assert.rejects(inspectSceneCost(new Scene(),settings,controller.signal),{name:'AbortError'});
 const gl={getExtension(name:string){if(name==='WEBGL_debug_renderer_info')return {UNMASKED_RENDERER_WEBGL:1};return {};},getParameter(value:unknown){return value===1?'Intel Iris Xe':16384;}};
 const renderer={getContext:()=>gl};
 const scene=new Proxy(new Scene(),{get(target,property,receiver){if(property==='children')throw Error('Integrated GPU must stop before scene scan');return Reflect.get(target,property,receiver);}});
 const report=await preflightGpu(scene,renderer as never,settings,signal());assert.equal(report.allowed,false);assert.equal(report.gpu,'integrated');assert.equal(report.cost,undefined);
});
