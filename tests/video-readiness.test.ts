import test from 'node:test';
import assert from 'node:assert/strict';
import { usableVideoModels, videoModelProblem, type VideoModel } from '../src/lib/video/video-models.ts';
import { listVideoModels, resetVideoModelCache } from '../src/lib/video/video-model-catalog.ts';
import { resetFalSchemaCacheForTests } from '../src/lib/render/image-edit-core.ts';
import { testProviderConnection } from '../src/lib/ai-guard/provider-config-store.ts';
import { withMockedFetch } from './helpers/fetch-mock.ts';

const base: VideoModel = {id:'both',name:'Both frames',durations:[5,10],formats:['16:9'],firstFrame:true,lastFrame:true};
test('two-image recovery only offers models accepting both images; one-image mode excludes required end frames',()=>{
  const models=[base,{...base,id:'start',lastFrame:false},{...base,id:'end-required',requiresLastFrame:true},{...base,id:'unknown',unavailableReason:'unknown contract'},{...base,id:'no-duration',durations:[]}];
  assert.deepEqual(usableVideoModels(models,true).map(m=>m.id),['both','end-required']);
  assert.deepEqual(usableVideoModels(models,false).map(m=>m.id),['both','start']);
  assert.match(videoModelProblem(models[1],5,'16:9',true)!,/image de fin/);
  assert.equal(videoModelProblem(usableVideoModels(models,true)[0],5,'16:9',true),null);
});
test('fal catalogue checks models beyond index 24 and still rejects unknown contracts without paid requests',async()=>{
  resetVideoModelCache();resetFalSchemaCacheForTests();let reads=0;
  const models=await listVideoModels('fal',(async(url,init)=>{
    assert.ok(!init?.method||init.method==='GET');assert.ok(!init?.headers);reads++;
    if(String(url).includes('/api/models?'))return Response.json({items:Array.from({length:40},(_,i)=>({id:`test/video-${i}`,category:'image-to-video',deprecated:false}))});
    return Response.json({components:{schemas:{VideoInput:{properties:{image_url:{type:'string'},end_image_url:{type:'string'},duration:{type:'integer',enum:[5,10]}},required:['image_url']}}}});
  }) as typeof fetch);
  assert.equal(reads,41);assert.equal(models.length,40);assert.equal(models[39].lastFrame,true);assert.equal(usableVideoModels(models,true).length,40);
  resetVideoModelCache();resetFalSchemaCacheForTests();
});
test('fal connection never reports a server error, rate limit or unexpected response as a valid key',async()=>{
  for(const status of [200,401,403,404,429,500,503,422]){
    await withMockedFetch((async(_url,init)=>{assert.equal(init?.body,'{}');return new Response('{}',{status});}) as typeof fetch,async()=>{
      const result=await testProviderConnection('fal','dummy-key-for-test');assert.equal(result.ok,status===422,`status ${status}`);
    });
  }
});
