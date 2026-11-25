import test from 'node:test';
import assert from 'node:assert/strict';
import {listVideoModels,resetVideoModelCache,falVideoModel} from '../src/lib/video/video-model-catalog.ts';
import {usableVideoModels,type VideoModel} from '../src/lib/video/video-models.ts';
import {groupVideoModels} from '../src/lib/video/video-model-groups.ts';
import {buildFalVideoBody} from '../src/lib/video/fal-video-adapter.ts';
import {resetFalSchemaCacheForTests} from '../src/lib/render/image-edit-core.ts';
import {listModelsForProviderServer} from '../src/lib/ai-guard/provider-models-server.ts';

test('fal discovers later pages, deduplicates and excludes deprecated endpoints without using keys or submitting generations',async()=>{
  resetVideoModelCache();resetFalSchemaCacheForTests();
  const reads:string[]=[],entry=(id:string,extra={})=>({id,category:'image-to-video',...extra});
  const models=await listVideoModels('fal',(async(input,init)=>{
    assert.ok(!init?.method||init.method==='GET');assert.equal(init?.headers,undefined);
    const url=new URL(String(input));reads.push(url.href);
    if(url.pathname==='/api/models'){
      const page=Number(url.searchParams.get('page')??1);
      return Response.json({pages:3,items:page===1?[entry('fal/kling')]:page===2?[entry('fal/veo'),entry('fal/kling')]:[entry('fal/grok'),entry('fal/old',{deprecated:true}),entry('fal/text',{category:'text-to-video'})]});
    }
    return Response.json({components:{schemas:{VideoInput:{properties:{image_url:{type:'string'},tail_image_url:{type:'string'},duration:{type:'string',enum:['5','10']}},required:['image_url']}}}});
  }) as typeof fetch);
  assert.deepEqual(models.map(m=>m.id),['fal/kling','fal/veo','fal/grok']);
  assert.equal(usableVideoModels(models,true).length,3);assert.equal(reads.length,6);
  // Account/admin key tests must see the same later-page models as the workshops.
  const settingsModels=await listModelsForProviderServer('fal',null,async()=>{throw Error('Unexpected extra catalogue request');},null,'video-generation');
  assert.deepEqual(settingsModels.map(m=>m.id),models.map(m=>m.id));
  resetVideoModelCache();resetFalSchemaCacheForTests();
});
test('a failed catalogue page is reported and is not cached as a complete catalogue',async()=>{
  resetVideoModelCache();
  const read=(async(input)=>String(input).includes('page=2')?new Response('',{status:503}):Response.json({pages:2,items:[]})) as typeof fetch;
  await assert.rejects(()=>listVideoModels('fal',read),/VIDEO_CATALOG_UNAVAILABLE/);
  const recovered=await listVideoModels('fal',(async()=>Response.json({items:[]})) as typeof fetch);
  assert.deepEqual(recovered,[]);resetVideoModelCache();
});
test('declared two-frame and duration contracts remain consistent from model selection to the request body',()=>{
  const fields={properties:{first_frame_url:{type:'string'},last_frame_url:{type:'string'},duration:{type:'string',enum:['4s','6s','8s']}},required:['first_frame_url','last_frame_url']};
  const model=falVideoModel('fal/veo','Veo',fields);
  assert.deepEqual(model.durations,[4,6,8]);assert.equal(model.requiresLastFrame,true);
  assert.equal(usableVideoModels([model],false).length,0);assert.equal(usableVideoModels([model],true).length,1);
  assert.deepEqual(buildFalVideoBody(fields,{prompt:'Visit',image:'start',endImage:'end',duration:8,format:'16:9'}),{prompt:'Visit',first_frame_url:'start',last_frame_url:'end',duration:'8s'});
  assert.throws(()=>buildFalVideoBody(fields,{prompt:'Visit',image:'start',endImage:'end',duration:5,format:'16:9'}),/DURATION_UNSUPPORTED/);
});
test('family search covers both provider naming conventions and preserves actual model identifiers',()=>{
  const model=(id:string,name:string):VideoModel=>({id,name,durations:[5],formats:['16:9'],firstFrame:true,lastFrame:false});
  const models=[model('x-ai/grok-imagine-video','Grok'),model('fal-ai/grok-imagine-video/image-to-video','Grok'),model('google/veo-3.1','Google Veo 3.1'),model('bytedance/seedance-2.5','Seedance')];
  const groups=groupVideoModels(models,'GROK');assert.equal(groups.length,1);assert.equal(groups[0].name,'Grok · xAI');assert.deepEqual(groups[0].models.map(m=>m.id),models.slice(0,2).map(m=>m.id));
  assert.equal(groupVideoModels(models,'Veo')[0].models[0].id,'google/veo-3.1');assert.deepEqual(groupVideoModels(models,'Claude'),[]);
});
