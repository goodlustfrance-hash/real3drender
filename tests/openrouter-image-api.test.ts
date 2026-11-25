import test from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import { selectImageApiModels, resetImageApiCatalogForTests } from '../src/lib/ai-guard/openrouter-image-catalog.ts';
import { listImageCapableModels, resetModelCatalogCacheForTests } from '../src/lib/ai-guard/provider-catalog.ts';
import { rankModelsForTask, capabilitiesFor } from '../src/lib/ai-guard/model-capabilities.ts';
import { OpenRouterImageRenderProvider } from '../src/lib/render/image-render-provider.ts';
import { generateOpenRouterImage } from '../src/lib/render/openrouter-image-api.ts';
import { createImageEditClient } from '../src/lib/render/image-edit-core.ts';
import { withMockedFetch, jsonResponse } from './helpers/fetch-mock.ts';
import type { ImageRenderInput } from '../src/lib/render/types.ts';

const model = (id: string, parameters = {}) => ({ id, name: id, architecture: { input_modalities: ['text','image'], output_modalities: ['image'] }, supported_parameters: { aspect_ratio: { type:'enum',values:['1:1','3:2','16:9'] }, input_references: {type:'range',min:0,max:4}, ...parameters } });
const catalogue = {data:[model('black-forest-labs/flux.2-pro',{output_format:{type:'enum',values:['png','jpeg']}}),model('openai/gpt-image-2',{quality:{type:'enum',values:['low','medium','high']}}),model('bytedance-seed/seedream-4.5',{resolution:{type:'enum',values:['1K','2K','4K']}})]};
const uri = async (w:number,h:number) => 'data:image/png;base64,'+(await sharp({create:{width:w,height:h,channels:3,background:'#607060'}}).png().toBuffer()).toString('base64');

test('dedicated catalogue exposes multiple image brands, excludes text-only, unconfirmed references and SVG-only',async()=>{
 resetModelCatalogCacheForTests();
 const payload={data:[...catalogue.data,{...model('text/model'),architecture:{input_modalities:['image'],output_modalities:['text']}},model('vector/model',{output_format:{type:'enum',values:['svg']}}),model('no/references',{input_references:undefined})]};
 assert.equal(selectImageApiModels(payload).length,3);
 let reads=0;const listed=await listImageCapableModels(async url=>{reads++;assert.equal(String(url),'https://openrouter.ai/api/v1/images/models');return jsonResponse(200,payload);});
 assert.equal(reads,1);assert.equal(listed.length,3);
 assert.equal(rankModelsForTask('openrouter',listed,'render-staging').length,3);
 assert.equal(capabilitiesFor('openrouter','openai/gpt-image-2').capabilities.includes('architecture_preservation'),false);
 resetModelCatalogCacheForTests();
});

test('new render models use image endpoint, selected key/model, reference and only supported settings',async()=>{
 const source=await uri(600,400),output=await uri(1536,1024);
 for(const entry of catalogue.data){
  resetImageApiCatalogForTests();let paid=0;
  await withMockedFetch(async(url,options)=>{
   if(String(url).endsWith('/images/models'))return jsonResponse(200,catalogue);
   assert.equal(String(url),'https://openrouter.ai/api/v1/images');paid++;
   const body=JSON.parse(String(options?.body));assert.equal(body.model,entry.id);assert.equal(body.provider.allow_fallbacks,false);
   assert.equal(new Headers(options?.headers).get('authorization'),'Bearer fake-test-key');assert.equal(body.aspect_ratio,'3:2');assert.equal(body.input_references.length,1);
   assert.equal(body.resolution,entry.id.includes('seedream')?'2K':undefined);assert.equal(body.quality,entry.id.startsWith('openai')?'high':undefined);
   return jsonResponse(200,{model:entry.id,data:[{b64_json:output.split(',')[1],media_type:'image/png'}],usage:{cost:.04}});
  },async()=>{
   const input={referenceImage:source,quality:'high',width:600,height:400,snapshot:{projectId:'fixture',camera:{id:'a',name:'Whole',position:{x:5,y:3,z:8},target:{x:0,y:1,z:0},fov:45},roof:null,exterior:[],levels:[],environment:null,lighting:null,season:null,visibleWalls:[],materials:{},roomMaterials:{},furnitureAssets:[]}} as ImageRenderInput;
   const result=await new OpenRouterImageRenderProvider({apiKey:'fake-test-key',source:'personal',model:entry.id}).render(input);
   assert.equal(result.model,entry.id);assert.equal(result.costUsd,.04);assert.equal((await sharp(Buffer.from(result.image.split(',')[1],'base64')).metadata()).width,1536);
  });assert.equal(paid,1);
 }resetImageApiCatalogForTests();
});

test('shared image editor sends new models to the same image API; provider errors never trigger fallback',async()=>{
 resetImageApiCatalogForTests();const image=await uri(512,512);let paid=0;
 const fetchImpl:typeof fetch=async(url,options)=>{
  if(String(url).endsWith('/images/models'))return jsonResponse(200,catalogue);
  assert.equal(String(url),'https://openrouter.ai/api/v1/images');paid++;
  assert.equal(JSON.parse(String(options?.body)).input_references.length,2);return jsonResponse(200,{data:[{b64_json:image.split(',')[1]}]});
 };
 const result=await createImageEditClient('openrouter','PHOTO',fetchImpl)!.edit({apiKey:'fake',model:catalogue.data[0].id,prompt:'Edit',images:[image,image],timeoutMs:1000});assert.equal(result.image,image);assert.equal(paid,1);
 let failed=0;await assert.rejects(generateOpenRouterImage({model:selectImageApiModels(catalogue)[0],apiKey:'fake',prompt:'test',images:[image],highQuality:true,timeoutMs:1000,errorPrefix:'RENDER',fetchImpl:async()=>{failed++;return jsonResponse(502,{});}}),/RENDER_PROVIDER_FAILED_502/);assert.equal(failed,1);
 resetImageApiCatalogForTests();
});
