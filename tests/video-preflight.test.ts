import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {resetProviderConfigStoreForTests,setPersonalProviderConfig,setPlatformProviderConfig} from '../src/lib/ai-guard/provider-config-store.ts';
import {resolveVideoCredentials} from '../src/lib/video/video-credentials.ts';
import {prepareVideoGeneration} from '../src/lib/video/video-preflight.ts';
import {resetVideoModelCache} from '../src/lib/video/video-model-catalog.ts';
import {withMockedFetch} from './helpers/fetch-mock.ts';
const directory=await mkdtemp(join(tmpdir(),'video-keys-'));
process.env.AUTH_SESSION_SECRET='isolated-video-test-secret-do-not-use';
resetProviderConfigStoreForTests(join(directory,'providers.json'));
setPersonalProviderConfig('owner','image-render','openrouter','personal-test-key');
setPlatformProviderConfig('video-generation','openrouter','platform-test-key','test-admin',{model:'google/veo-3.1'});
const image=`data:image/png;base64,${(await readFile(new URL('./fixtures/video/reference.png',import.meta.url))).toString('base64')}`;
const input={source:{kind:'upload' as const,projectId:'p',name:'source'},referenceImage:image,endImage:image,mode:'visite' as const,style:'immobilier' as const,duration:8,format:'16:9' as const,prompt:''};
test('personal video resolution reuses the same provider key but never another owner or platform key',()=>{
  const own=resolveVideoCredentials({source:'personal',provider:'openrouter',model:'google/veo-3.1'},'owner',{NODE_ENV:'test'});assert.ok(!('error'in own));assert.equal(own.apiKey,'personal-test-key');
  assert.deepEqual(resolveVideoCredentials({source:'personal',provider:'openrouter'},'other',{NODE_ENV:'test'}),{error:'VIDEO_PERSONAL_KEY_MISSING'});
  const platform=resolveVideoCredentials({source:'credits',provider:'openrouter'},'owner',{NODE_ENV:'test'});assert.ok(!('error'in platform));assert.equal(platform.apiKey,'platform-test-key');
});
test('real preflight validates declared model, durations, end frames and decoded uploads with no paid request',async()=>{
  resetVideoModelCache();let reads=0;
  await withMockedFetch((async(url,init)=>{assert.equal(String(url),'https://openrouter.ai/api/v1/videos/models');assert.ok(!init?.method||init.method==='GET');assert.ok(!init?.headers);reads++;return Response.json({data:[{id:'google/veo-3.1',supported_durations:[4,6,8],supported_aspect_ratios:['16:9'],supported_frame_images:['first_frame','last_frame']}]});}) as typeof fetch,async()=>{
    const selection={source:'personal',provider:'openrouter',model:'google/veo-3.1'};
    const result=await prepareVideoGeneration(selection,input,'owner');assert.ok(!('error'in result));assert.equal(result.keySource,'personal');assert.equal(result.provider.model,'google/veo-3.1');
    const wrong=await prepareVideoGeneration(selection,{...input,duration:5},'owner');assert.ok('error'in wrong);assert.equal(wrong.code,'VIDEO_MODEL_INCOMPATIBLE');
    const broken=await prepareVideoGeneration(selection,{...input,endImage:'data:image/png;base64,broken'},'owner');assert.ok('error'in broken);assert.equal(broken.code,'VIDEO_INVALID_INPUT');
    const unknown=await prepareVideoGeneration({...selection,model:'unknown/model'},input,'owner');assert.ok('error'in unknown);assert.equal(unknown.code,'VIDEO_MODEL_INCOMPATIBLE');
  });assert.equal(reads,1);
});
