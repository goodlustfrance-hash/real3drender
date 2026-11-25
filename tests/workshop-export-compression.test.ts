import test from 'node:test';
import assert from 'node:assert/strict';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { compressWorkshopExport } from '../src/lib/object-workshop/compress-export.ts';
import { validateCatalogModel } from '../src/lib/catalog/catalog-model-validation.ts';
import { triangleGlb } from './fixtures/catalog-model.ts';

function fixture() {
  const positions = new Float32Array(3000), indices = new Uint32Array(3000);
  for(let i=0;i<positions.length;i++){ positions[i] = i % 3 === 1 ? .5 : i % 20; indices[i] = i % 1000; }
  const image = new Uint8Array([137,80,78,71,13,10,26,10]);
  const payload = new Uint8Array(positions.byteLength + indices.byteLength + image.length);
  payload.set(new Uint8Array(positions.buffer));payload.set(new Uint8Array(indices.buffer),positions.byteLength);payload.set(image,positions.byteLength + indices.byteLength);
  const document = {asset: {version: '2.0'},scene: 0,scenes: [{nodes: [0]}],nodes: [{mesh: 0,scale: [2,3,4]}],meshes: [{primitives: [{attributes: {POSITION: 0},indices: 1,material: 0}]}],materials: [{pbrMetallicRoughness: {baseColorFactor: [.5,.2,.1,1]}}],
    buffers: [{byteLength: payload.length}],bufferViews: [
      {buffer: 0,byteOffset: 0,byteLength: positions.byteLength,byteStride: 12,target: 34962},
      {buffer: 0,byteOffset: positions.byteLength,byteLength: indices.byteLength,target: 34963},
      {buffer: 0,byteOffset: positions.byteLength + indices.byteLength,byteLength: image.length}],
    accessors: [{bufferView: 0,componentType: 5126,count: 1000,type: 'VEC3'}, {bufferView: 1,componentType: 5125,count: 3000,type: 'SCALAR'}],images: [{bufferView: 2,mimeType: 'image/png'}]};
  const json=Buffer.from(JSON.stringify(document));const padded=Buffer.concat([json,Buffer.alloc((4-json.length%4)%4,32)]);
  const output=Buffer.alloc(28+padded.length+payload.length);
  output.writeUInt32LE(0x46546c67,0);output.writeUInt32LE(2,4);output.writeUInt32LE(output.length,8);output.writeUInt32LE(padded.length,12);output.writeUInt32LE(0x4e4f534a,16);output.set(padded,20);output.writeUInt32LE(payload.length,20+padded.length);output.writeUInt32LE(0x004e4942,24+padded.length);output.set(payload,28+padded.length);
  return {bytes: new Uint8Array(output).buffer, document, payload};
}

test('oversized-export compressor preserves every geometry byte, index order, image and transform', async () => {
  const {bytes,document,payload}=fixture(), result=await compressWorkshopExport(bytes);
  assert.ok(result.byteLength < bytes.byteLength);
  assert.deepEqual(validateCatalogModel('export.glb',new Uint8Array(result)),{format: 'glb'});
  const header=new DataView(result),length=header.getUint32(12,true);
  const output=JSON.parse(new TextDecoder().decode(new Uint8Array(result,20,length))),binary=new Uint8Array(result,28+length);
  for(const key of ['meshes','nodes','materials','images','accessors'] as const)assert.deepEqual(output[key],document[key]);
  await MeshoptDecoder.ready;
  for(const [index,view] of output.bufferViews.entries()) {
    const extension=view.extensions?.EXT_meshopt_compression;
    let data: Uint8Array;
    if(extension){data=new Uint8Array(view.byteLength);MeshoptDecoder.decodeGltfBuffer(data,extension.count,extension.byteStride,binary.subarray(extension.byteOffset,extension.byteOffset+extension.byteLength),extension.mode);}
    else data=binary.subarray(view.byteOffset,view.byteOffset+view.byteLength);
    const original=document.bufferViews[index];
    assert.deepEqual(data,payload.subarray(original.byteOffset,original.byteOffset+original.byteLength));
  }
  assert.equal(output.bufferViews[2].extensions,undefined);
  assert.equal(output.bufferViews[1].extensions.EXT_meshopt_compression.mode,'INDICES');
  assert.deepEqual(await compressWorkshopExport(result),result);
});

test('small export is unchanged when compression would enlarge it; malformed container is rejected', async()=>{
  const source=new Uint8Array(triangleGlb()).buffer;
  assert.deepEqual(await compressWorkshopExport(source),source);
  await assert.rejects(compressWorkshopExport(source.slice(0,24)),/invalide/);
});
