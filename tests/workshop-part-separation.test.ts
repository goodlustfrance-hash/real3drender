import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync, readFileSync} from 'node:fs';
import {BufferAttribute, BufferGeometry, Group, Mesh, MeshStandardMaterial, Vector3, InterleavedBuffer, InterleavedBufferAttribute} from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {MeshoptDecoder} from 'three/addons/libs/meshopt_decoder.module.js';
import {frameMockupModel} from '../src/lib/mockup/model.ts';
import {prepareImportedModel, importedPreviewSize, applyImportedEdits, dimensionsOf, disposeImportedModel, exportImportedModel} from '../src/lib/object-workshop/imported-model.ts';
import {meshComponents} from '../src/lib/object-workshop/mesh-components.ts';
import {splitImportedPart} from '../src/lib/object-workshop/split-imported-part.ts';

function fixture() {
  const geometry=new BufferGeometry();
  geometry.setAttribute('position',new BufferAttribute(new Float32Array([0,0,0,1,0,0,0,1,0,0,0,1, 3,0,0,4,0,0,3,1,0,3,0,1]),3));
  const raw=new Int16Array(8*4);for(let i=0;i<raw.length;i++)raw[i]=i*100;
  geometry.setAttribute('normal',new InterleavedBufferAttribute(new InterleavedBuffer(raw,4),3,1,true));
  geometry.setIndex([0,1,2,0,2,3,0,3,1,1,3,2,4,5,6,4,6,7,4,7,5,5,7,6]);
  geometry.addGroup(0,12,0);geometry.addGroup(12,12,1);
  const mesh=new Mesh(geometry,[new MeshStandardMaterial({color:'#ffffff'}),new MeshStandardMaterial({color:'#ffffff'})]);
  mesh.name='Canapé';mesh.position.set(2,3,4);mesh.rotation.y=.2;mesh.scale.set(1,.8,1);
  const source=new Group();source.add(mesh);const model=prepareImportedModel(frameMockupModel(source));
  return {model,mesh};
}
const near=(a:number,b:number)=>assert.ok(Math.abs(a-b)<1e-5,`${a} != ${b}`);

test('connectivity rejects malformed/overfragmented data; unused vertices do not create parts',()=>{
  const result=meshComponents(new Uint32Array([0,1,2,3,4,5]),7);
  assert.equal(result.count,2);assert.deepEqual([...result.labels],[0,0,0,1,1,1,-1]);
  assert.throws(()=>meshComponents(new Uint32Array([0,1,9]),7));
  assert.throws(()=>meshComponents(new Uint32Array([0,1]),7));
  assert.throws(()=>meshComponents(new Uint32Array([0,1,2,3,4,5]),7,1));
});

test('separation retains triangles, raw interleaved attributes, groups, appearance and world placement',async()=>{
  const {model,mesh}=fixture(),edits={size:{...model.size,width:600},parts:{'part-1':{color:'#b45566',rotation:15,y:12}}};
  applyImportedEdits(model,edits);const before=dimensionsOf(model.root),oldWorld=mesh.matrixWorld.clone();
  const result=await splitImportedPart(model,'part-1',edits);applyImportedEdits(result.model,result.edits);
  assert.equal(result.count,2);assert.equal(mesh.visible,false);
  for(const [i,part] of result.model.parts.entries()){
    assert.ok(part.pivot);assert.equal(part.mesh.geometry.index!.count,12);
    assert.deepEqual(part.mesh.geometry.groups,[{start:0,count:12,materialIndex:i}]);
    const normal=part.mesh.geometry.getAttribute('normal');assert.equal(normal.normalized,true);assert.ok(normal.array instanceof Int16Array);
    for(let v=0;v<4;v++){
      const sourcePoint=new Vector3().fromBufferAttribute(mesh.geometry.attributes.position,v+4*i).applyMatrix4(oldWorld);
      const point=new Vector3().fromBufferAttribute(part.mesh.geometry.attributes.position,v).applyMatrix4(part.mesh.matrixWorld);
      near(point.distanceTo(sourcePoint),0);
      for(let axis=0;axis<3;axis++)assert.equal(normal.array[v*3+axis],((v+4*i)*4+axis+1)*100);
    }
    assert.equal((part.mesh.material as MeshStandardMaterial[])[0].color.getHexString(),'b45566');
  }
  for(const key of ['width','height','depth'] as const)near(dimensionsOf(result.model.root)[key],before[key]);
  disposeImportedModel(result.model);
});

test('independent pivot resizing, rotation, colour and name leave the neighbouring part unchanged; undo restores original',async()=>{
  const {model,mesh}=fixture(),edits={size:model.size,parts:{}};
  applyImportedEdits(model,edits);const result=await splitImportedPart(model,'part-1',edits);applyImportedEdits(result.model,result.edits);
  const [leg,seat]=result.model.parts,seatMatrix=seat.mesh.matrixWorld.clone(),center=leg.pivot!.getWorldPosition(new Vector3());
  applyImportedEdits(result.model,{...result.edits,parts:{[leg.id]:{name:'Pied avant',scaleY:1.4,rotation:35,color:'#d4af37'}}});
  assert.equal(leg.mesh.name,'Pied avant');near(center.distanceTo(leg.pivot!.getWorldPosition(new Vector3())),0);
  assert.deepEqual(seat.mesh.matrixWorld,seatMatrix);assert.equal((seat.mesh.material as MeshStandardMaterial[])[0].color.getHexString(),'ffffff');
  assert.equal((leg.mesh.material as MeshStandardMaterial[])[0].color.getHexString(),'d4af37');
  let disposals=0;leg.mesh.geometry.addEventListener('dispose',()=>disposals++);
  assert.equal(result.undo(),model);applyImportedEdits(model,edits);
  assert.equal(disposals,1);assert.equal(mesh.visible,true);assert.equal(model.parts.length,1);
  assert.equal(mesh.geometry.index!.count,24);disposeImportedModel(model);
});

test('cancellation and genuinely welded geometry never mutate the original model',async()=>{
  const {model,mesh}=fixture(),edits={size:model.size,parts:{}};
  const controller=new AbortController();controller.abort();
  await assert.rejects(splitImportedPart(model,'part-1',edits,controller.signal),{name:'AbortError'});
  assert.equal(model.parts.length,1);assert.equal(mesh.visible,true);
  const result=await splitImportedPart(model,'part-1',edits);
  await assert.rejects(splitImportedPart(result.model,result.selected,result.edits),/seul tenant/);
  assert.equal(result.model.parts.length,2);disposeImportedModel(result.model);
});

test('export/reload retains per-part pivots, names and independent transforms, excluding archived source',async()=>{
  // GLTFExporter browser FileReader shim: small fixture only, no compression worker needed.
  const previous=globalThis.FileReader;
  class Reader {
    result:unknown;onloadend:(()=>void)|null=null;
    readAsArrayBuffer(blob:Blob){void blob.arrayBuffer().then(value=>{this.result=value;this.onloadend?.();});}
    readAsDataURL(blob:Blob){void blob.arrayBuffer().then(value=>{this.result=`data:${blob.type};base64,${Buffer.from(value).toString('base64')}`;this.onloadend?.();});}
  }
  globalThis.FileReader=Reader as unknown as typeof FileReader;
  try {
    const {model}=fixture(),edits={size:model.size,parts:{}};
    const result=await splitImportedPart(model,'part-1',edits),leg=result.model.parts[0];
    applyImportedEdits(result.model,{...result.edits,parts:{[leg.id]:{name:'Pied avant',scaleY:1.4,color:'#d4af37'}}});
    const expected=dimensionsOf(result.model.root),file=await exportImportedModel(result.model);
    const {scene}=await new GLTFLoader().parseAsync(await file.arrayBuffer(),'');
    const loaded=prepareImportedModel(frameMockupModel(scene));assert.equal(loaded.parts.length,2);
    assert.ok(loaded.parts.every(part=>part.pivot));assert.ok(loaded.parts.some(part=>part.name==='Pied avant'));
    for(const key of ['width','height','depth'] as const)near(loaded.size[key],expected[key]);
    const [first,second]=loaded.parts;loaded.root.updateMatrixWorld(true);const center=first.pivot!.getWorldPosition(new Vector3()),other=second.mesh.matrixWorld.clone();
    applyImportedEdits(loaded,{size:loaded.size,parts:{[first.id]:{scaleY:1.5}}});
    near(center.distanceTo(first.pivot!.getWorldPosition(new Vector3())),0);assert.deepEqual(second.mesh.matrixWorld,other);
    disposeImportedModel(result.model);disposeImportedModel(loaded);
  } finally {globalThis.FileReader=previous;}
});

const couch=new URL('../docs/evidence/object-upload-fix/couch-compressed.glb',import.meta.url);
test('actual couch: 25 parts, independent seat and four legs, no lost triangles or changed quantized vertices', {skip:!existsSync(couch)},async()=>{
  const bytes=readFileSync(couch),{scene}=await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(new Uint8Array(bytes).buffer,'');
  const model=prepareImportedModel(frameMockupModel(scene)),edits={size:importedPreviewSize(model.size).size,parts:{'part-1':{color:'#df7886'}}};
  applyImportedEdits(model,edits);const before=dimensionsOf(model.root),source=model.parts[0].mesh,world=source.matrixWorld.clone();
  const {labels}=meshComponents(Uint32Array.from(source.geometry.index!.array),source.geometry.attributes.position.count);
  const result=await splitImportedPart(model,'part-1',edits);applyImportedEdits(result.model,result.edits);
  assert.equal(result.count,25);assert.equal(result.model.parts.reduce((sum,p)=>sum+p.mesh.geometry.index!.count/3,0),2067216);
  assert.equal(result.model.parts.filter(p=>p.mesh.geometry.index!.count/3===160).length,4);
  const seat=result.model.parts.find(p=>p.mesh.geometry.index!.count/3===176128)!;assert.ok(seat);
  const cursors=new Uint32Array(25);
  for(let vertex=0;vertex<labels.length;vertex++) {
    const p=result.model.parts[labels[vertex]],offset=cursors[labels[vertex]]++;
    for(const key of ['position','normal','uv']) {
      const original=source.geometry.attributes[key],copy=p.mesh.geometry.attributes[key];if(!original)continue;
      for(let axis=0;axis<original.itemSize;axis++)assert.equal(copy.array[offset*copy.itemSize+axis],original.array[vertex*('isInterleavedBufferAttribute' in original ? original.data.stride : original.itemSize)+('isInterleavedBufferAttribute' in original ? original.offset : 0)+axis]);
    }
    if(offset===0){const a=new Vector3().fromBufferAttribute(source.geometry.attributes.position,vertex).applyMatrix4(world);const b=new Vector3().fromBufferAttribute(p.mesh.geometry.attributes.position,offset).applyMatrix4(p.mesh.matrixWorld);near(a.distanceTo(b),0);}
  }
  for(const key of ['width','height','depth'] as const)near(dimensionsOf(result.model.root)[key],before[key]);
  const leg=result.model.parts.find(p=>p.mesh.geometry.index!.count/3===160)!,seatWorld=seat.mesh.matrixWorld.clone();
  applyImportedEdits(result.model,{...result.edits,parts:{[leg.id]:{scaleY:1.25,color:'#d4af37',name:'Pied avant'}}});
  assert.deepEqual(seat.mesh.matrixWorld,seatWorld);assert.equal((seat.mesh.material as MeshStandardMaterial).color.getHexString(),'df7886');
  disposeImportedModel(result.model);
});
