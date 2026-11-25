import test from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import { preparePhotoReference, finishPhotoOutput } from '../src/lib/render/photographic-output.ts';
import { OpenRouterImageRenderProvider } from '../src/lib/render/image-render-provider.ts';
import type { ImageRenderInput } from '../src/lib/render/types.ts';
import { withMockedFetch, jsonResponse } from './helpers/fetch-mock.ts';
const png = (width:number,height:number) => sharp({create:{width,height,channels:3,background:'#458b8a'}}).png().toBuffer();
const uri = (b:Buffer) => 'data:image/png;base64,'+b.toString('base64');
const input = (referenceImage:string):ImageRenderInput => ({referenceImage,quality:'high',width:1536,height:1024,snapshot:{projectId:'isolated',camera:{id:'a',name:'Façade',position:{x:5,y:3,z:8},target:{x:0,y:1,z:0},fov:45},roof:null,exterior:[],levels:[],environment:null,lighting:null,season:null,visibleWalls:[],materials:{},roomMaterials:{},furnitureAssets:[]}});

test('arbitrary reference framing is padded, preserving every source pixel',async()=>{
 const bytes=await png(1001,731),ref=await preparePhotoReference(uri(bytes));
 const restored=await sharp(Buffer.from(ref.image.split(',')[1],'base64')).extract(ref.content).raw().toBuffer();
 assert.deepEqual(restored,await sharp(bytes).raw().toBuffer());
 const output=await sharp(Buffer.from(ref.image.split(',')[1],'base64')).resize(2048).png().toBuffer();
 const final=await finishPhotoOutput(output.toString('base64'),ref);const meta=await sharp(Buffer.from(final.split(',')[1],'base64')).metadata();
 assert(Math.abs(meta.width!/meta.height!-1001/731)<.003);
});
test('low resolution, wrong ratio and invalid bytes cannot be reported as a 2K photograph',async()=>{
 const ref=await preparePhotoReference(uri(await png(600,400)));
 for(const bytes of [await png(1024,683),await png(2048,2048),Buffer.from('not an image')])await assert.rejects(()=>finishPhotoOutput(bytes.toString('base64'),ref));
});
test('high quality sends a native 2K image request with the source frame, preserving cost and model',async()=>{
 const bytes=await png(1200,800),output=await png(2048,1365);let calls=0;
 await withMockedFetch(async(url,options)=>{
  calls++;assert.equal(String(url),'https://openrouter.ai/api/v1/images');const body=JSON.parse(String(options?.body));
  assert.equal(body.model,'google/gemini-3.1-flash-image');assert.equal(body.resolution,'2K');assert.equal(body.aspect_ratio,'3:2');assert.equal(body.n,1);assert.equal(body.provider.allow_fallbacks,false);
  assert(body.input_references[0].image_url.url.startsWith('data:image/png;base64,'));
  assert(body.prompt.includes('PRESERVE EXACT ARCHITECTURAL GEOMETRY'));return jsonResponse(200,{data:[{b64_json:output.toString('base64'),media_type:'image/png'}],usage:{cost:.08}});
 },async()=>{
  const result=await new OpenRouterImageRenderProvider({apiKey:'test-only',source:'personal',model:'google/gemini-3.1-flash-image'}).render(input(uri(bytes)));
  assert.equal(result.costUsd,.08);assert.equal(result.model,'google/gemini-3.1-flash-image');assert.equal((await sharp(Buffer.from(result.image.split(',')[1],'base64')).metadata()).width,2048);assert.equal(calls,1);
 });
});
test('a failed high-quality request never retries on a paid fallback',async()=>{
 const reference=uri(await png(600,400));
 let calls=0;await withMockedFetch(async()=>{calls++;return jsonResponse(502,{error:'upstream'});},async()=>{
  await assert.rejects(()=>new OpenRouterImageRenderProvider({apiKey:'test-only',source:'personal',model:'google/gemini-3.1-flash-image'}).render(input(reference)),/RENDER_PROVIDER_FAILED_502/);
 });assert.equal(calls,1);
});
