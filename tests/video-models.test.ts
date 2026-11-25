import type { VideoMetadata } from '../src/lib/video/video-store';
import type { VideoJob } from '../src/lib/video/video-job-store';
import test from 'node:test';
import assert from 'node:assert/strict';
import {selectVideoModels,videoModelProblem} from '../src/lib/video/video-models.ts';
import {falVideoModel} from '../src/lib/video/video-model-catalog.ts';
import {buildFalVideoBody} from '../src/lib/video/fal-video-adapter.ts';
import {createVideoModelsHandler,modelHistory} from '../src/lib/video/video-model-handler.ts';
import {buildVideoInstruction} from '../src/lib/video/video-instruction.ts';
import {downloadFilename} from '../src/lib/download-filename.ts';
const source={data:[{id:'google/veo-3.1',name:'Veo',supported_durations:[4,6,8,99],supported_aspect_ratios:['16:9','9:16'],supported_frame_images:['first_frame','last_frame']},{id:'other/video',supported_durations:[5,10],supported_aspect_ratios:['16:9'],supported_frame_images:['first_frame']}]};
test('catalog enforces declared duration, format and end frame instead of promising generic compatibility',()=>{
  const [veo,other]=selectVideoModels(source);assert.deepEqual(veo.durations,[4,6,8]);assert.equal(videoModelProblem(veo,8,'16:9',true),null);assert.match(videoModelProblem(veo,5,'16:9',false)!,/durée/);assert.match(videoModelProblem(veo,8,'1:1',false)!,/format/);assert.match(videoModelProblem(other,5,'16:9',true)!,/fin/);
});
test('fal routes first and last image to the exact declared fields and allows the input image to define aspect',()=>{
  const fields={properties:{start_image_url:{type:'string'},end_image_url:{type:'string'},duration:{type:'string',enum:['5','10']}},required:['start_image_url']};
  assert.equal(falVideoModel('fal/model','Model',fields).unavailableReason,undefined);
  assert.deepEqual(buildFalVideoBody(fields,{prompt:'move',image:'first',endImage:'last',duration:10,format:'16:9'}),{prompt:'move',start_image_url:'first',end_image_url:'last',duration:'10'});
  const noEnd={properties:{image_url:{type:'string'},duration:{type:'number',enum:['5']}},required:['image_url']};assert.throws(()=>buildFalVideoBody(noEnd,{prompt:'move',image:'first',endImage:'last',duration:5,format:'16:9'}),/END_FRAME_UNSUPPORTED/);
  assert.ok(falVideoModel('unknown/model','Unknown',{...fields,required:['start_image_url','unknown_required']}).unavailableReason);
});
test('a two-frame prompt permits the chosen arrival view rather than locking to the first view',()=>{
  const prompt=buildVideoInstruction('visite','immobilier','',{viewName:'Façade',hasEndImage:true});assert.match(prompt,/termine sur la dernière/);assert.ok(!prompt.includes('ne bascule jamais vers un autre angle'));
});
test('availability response has only scoped history and boolean key availability',async()=>{
  let scope:unknown;const handler=createVideoModelsHandler({user:async()=>({userId:'own'}),project:async(id,user)=>id==='p'&&user==='own',models:async()=>selectVideoModels(source),available:(_p,s)=>s==='personal',videos:async s=>{scope=s;return [];},jobs:async()=>[]});
  let response=await handler(new Request('https://local/p?provider=openrouter'),{params:Promise.resolve({id:'p'})});assert.equal(response.status,200);const body=await response.json();assert.deepEqual(scope,{userId:'own',projectId:'p'});assert.equal(body.providers[0].personal,true);assert.ok(!JSON.stringify(body).includes('apiKey'));
  response=await handler(new Request('https://local/p'),{params:Promise.resolve({id:'other'})});assert.equal(response.status,404);
  const history=modelHistory('openrouter',[{providerName:'openrouter',model:'m',createdAt:'2026-10-20'}] as VideoMetadata[],[{providerName:'fal',model:'m',status:'failed',updatedAt:'2026-10-21'},{providerName:'openrouter',model:'m',status:'failed',updatedAt:'2026-10-21'}] as VideoJob[]);
  assert.deepEqual(history,{m:{successes:1,failures:1,lastSuccess:'2026-10-20',lastFailure:'2026-10-21'}});
});
test('download branding preserves extension and existing branding, strips unsafe header characters',()=>{
  assert.equal(downloadFilename('rendu-81add09.png'),'rendu-real3drender-81add09.png');assert.equal(downloadFilename('video-real3drender-id.mp4'),'video-real3drender-id.mp4');assert.equal(downloadFilename('dossier été.pdf'),'dossier-real3drender-ete.pdf');assert.ok(!/[\r\n"/]/.test(downloadFilename('../x\r\n".pdf')));
});
