import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile, access } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gzipSync, gunzipSync } from 'node:zlib';
import { serverRenderForm } from '../src/lib/3d/server-render-transfer.ts';
import { createPhysicalRenderHandlers } from '../src/lib/physical-render/handler.ts';
import { validateScene, validateSettings, validateSky, SKY_HEADER } from '../src/lib/physical-render/validation.ts';

type GltfFixture = { [key: string]: unknown; buffers: Record<string, unknown>[]; nodes: Record<string, unknown>[]; accessors: Record<string, unknown>[] };
function glb(change: (json: GltfFixture) => void = () => {}) {
  const json = { asset: { version: '2.0' }, buffers: [{ byteLength: 36 }], bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: 36 }], accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3', min: [0,0,0], max: [1,1,0] }], meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }], cameras: [{ type: 'perspective', perspective: { yfov: .78, znear: .1 } }], nodes: [{ mesh: 0 }, { camera: 0 }], scenes: [{ nodes: [0,1] }], scene: 0 };
  change(json);
  const text = Buffer.from(JSON.stringify(json)), n = Math.ceil(text.length / 4) * 4, bytes = Buffer.alloc(n + 64);
  bytes.writeUInt32LE(0x46546c67,0); bytes.writeUInt32LE(2,4); bytes.writeUInt32LE(bytes.length,8); bytes.writeUInt32LE(n,12); bytes.writeUInt32LE(0x4e4f534a,16); bytes.fill(32,20,20+n); text.copy(bytes,20); bytes.writeUInt32LE(36,20+n); bytes.writeUInt32LE(0x004e4942,24+n);
  return bytes;
}
const settings = { aspect: 16/9, exposure: 1, background: [.5,.6,.7], environmentIntensity: .55, longEdge: 1600 };
const context = { params: Promise.resolve({ id: 'project' }) };
function request(bytes = glb(), compressed = false) {
  const form = new FormData(); form.set('scene', new File([compressed ? gzipSync(bytes) : bytes], compressed ? 'scene.glb.gz' : 'scene.glb')); form.set('settings', JSON.stringify(settings));
  return new Request('http://local/api', { method: 'POST', body: form });
}

test('physical renderer accepts bounded embedded geometry and rejects external reads or oversized/cyclic input', async () => {
  assert.deepEqual(await validateScene(glb()), { triangles: 1, meshes: 1, images: 0 });
  await assert.rejects(validateScene(glb(j => { j.buffers[0].uri = 'file:///etc/passwd'; })), /intégrées/);
  await assert.rejects(validateScene(glb(j => { j.nodes[0].children = [0]; })), /Hiérarchie/);
  await assert.rejects(validateScene(glb(j => { j.extensionsUsed = ['EXT_unknown']; })), /extension/);
  await assert.rejects(validateScene(glb(j => { j.accessors[0].count = 3000000; })), /géométrie/);
  await assert.rejects(validateScene(glb(j => { j.images = [{ uri: 'https://example.com/a.png' }]; })), /intégrées/);
  assert.throws(() => validateSettings({ ...settings, aspect: 0 }), /invalides/);
  assert.throws(() => validateSettings({ ...settings, longEdge: 8192 }), /invalides/);
  assert.throws(() => validateSettings({ ...settings, aspect: 1, longEdge: 2048 }), /budget mémoire/);
  assert.equal(validateSettings({ ...settings, aspect: 1, longEdge: 1600 }).longEdge, 1600);
  assert.throws(() => validateSky(Buffer.from('bad')), /invalide/);
  validateSky(Buffer.concat([Buffer.from(SKY_HEADER),Buffer.alloc(512*256*4)]));
});

test('one server render at a time, ownership, persisted image and cancellation; no provider or credit dependency', async () => {
  const root = await mkdtemp(join(tmpdir(), 'physical-render-')); let path = '', launches = 0;
  const deps = { root, user: async () => ({ userId: 'owner', email: 'test@example.com' }), project: async (_: string, user: string) => user === 'owner' ? {} : null, available: async () => true, storageBytes: async () => 0, launch: async (directory: string) => { launches++; path = directory; return 123; } };
  const api = createPhysicalRenderHandlers(deps);
  try {
    const invalid = await api.POST(request(glb(j => { j.buffers[0].uri = 'file:///secret'; })), context);
    assert.equal(invalid.status,400); assert.equal(launches,0);
    const response = await api.POST(request(glb(), true),context); assert.equal(response.status,202); const {job} = await response.json();
    assert.equal(launches,1); assert.deepEqual(await readFile(join(path,'scene.glb')),glb());
    assert.equal((await api.POST(request(),context)).status,409); assert.equal(launches,1);
    const other = createPhysicalRenderHandlers({...deps,user:async()=>({userId:'other',email:'other@example.com'})});
    assert.equal((await other.GET(new Request(`http://local/api?job=${job.id}&image=1`),context)).status,404);
    assert.equal((await other.DELETE(new Request(`http://local/api?job=${job.id}`,{method:'DELETE'}),context)).status,404);
    const cancel = await api.DELETE(new Request(`http://local/api?job=${job.id}`,{method:'DELETE'}),context);
    assert.equal(cancel.status,200); await access(join(path,'cancel'));
    assert.equal((await api.GET(new Request(`http://local/api?job=${job.id}&image=1`),context)).status,409);
    await writeFile(join(path,'status.json'),JSON.stringify({...job,status:'done',width:1600,height:900})); await writeFile(join(path,'result.png'),Buffer.from('unchanged PNG bytes'));
    const image = await api.GET(new Request(`http://local/api?job=${job.id}&image=1&download=1`),context);
    assert.match(image.headers.get('Content-Disposition')!,/rendu-real3drender/); assert.equal(await image.text(),'unchanged PNG bytes');
    const reopened = await (await api.GET(new Request('http://local/api'),context)).json(); assert.equal(reopened.jobs[0].id,job.id); assert.equal(reopened.jobs[0].status,'done'); assert.equal('workerPid' in reopened.jobs[0],false);
  } finally { await rm(root,{recursive:true,force:true}); }
});

test('browser transfer compresses scene and sky losslessly inside the existing 30 MiB envelope',async()=>{
 const bytes=glb(),sky=Buffer.concat([Buffer.from(SKY_HEADER),Buffer.alloc(512*256*4)]);
 const form=await serverRenderForm({bytes:new Uint8Array(bytes).buffer,hdr:new Uint8Array(sky),settings:{...settings,diagnostics:{triangles:1,meshes:1,instances:0,textures:0,estimatedBytes:36,warnings:[]}}},1600,new AbortController().signal);
 const model=form.get('scene') as File,environment=form.get('sky') as File;
 assert.equal(model.name,'scene.glb.gz');assert.equal(environment.name,'sky.hdr.gz');
 assert.deepEqual(gunzipSync(Buffer.from(await model.arrayBuffer())),bytes);
 assert.deepEqual(gunzipSync(Buffer.from(await environment.arrayBuffer())),sky);
 const encoded=new Request('http://local/api',{method:'POST',body:form});assert.ok((await encoded.arrayBuffer()).byteLength<30*1024**2);
});

test('unavailable engine, storage exhaustion and failed launch do not leave a busy lock',async()=>{
 const root=await mkdtemp(join(tmpdir(),'physical-render-'));
 const base={root,user:async()=>({userId:'owner',email:'test@example.com'}),project:async()=>({}),available:async()=>true,storageBytes:async()=>0,launch:async()=>{throw Error('Failed to start');}};
 try{
  assert.equal((await createPhysicalRenderHandlers({...base,available:async()=>false}).POST(request(),context)).status,503);
  assert.equal((await createPhysicalRenderHandlers({...base,storageBytes:async()=>Number.MAX_SAFE_INTEGER}).POST(request(),context)).status,413);
  assert.equal((await createPhysicalRenderHandlers(base).POST(request(),context)).status,400);
  await assert.rejects(access(join(root,'.physical-render-lock')));
 }finally{await rm(root,{recursive:true,force:true});}
});
