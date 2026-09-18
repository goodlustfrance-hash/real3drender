import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createFileRenderStore} from '../src/lib/render/render-store.ts';
import {createRenderReviewHandler} from '../src/lib/render/render-review-handler.ts';
import {createRenderFileHandler} from '../src/lib/render/render-handler.ts';
import {RENDER_REVIEW_CHECKS,usableFaithfulRender} from '../src/lib/render/render-review.ts';
import type {RenderJobEvidence} from '../src/lib/render/render-evidence-store.ts';
const image='data:image/png;base64,aGVsbG8=',scope={userId:'test-user',projectId:'test-project'},user=async()=>({userId:scope.userId,email:'review@example.invalid'});
const sourceHash='abc123', evidence={read:async()=>({sourceHash,source:{sourceRgb:image}} as RenderJobEvidence)};
const request=(body:unknown)=>new Request('http://localhost/review',{method:'PATCH',body:JSON.stringify(body)});
test('attente → comparaison explicite → acceptation → rejet persistant, accès normal retiré',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'r3d-review-'));
 try {
  const renders=createFileRenderStore(dir),saved=await renders.save({...scope,image,quality:'preview',renderJobId:'job',sourceHash}),context={params:Promise.resolve({id:scope.projectId,renderId:saved.id})};
  const file=createRenderFileHandler({requireUser:user,renders}),review=createRenderReviewHandler({requireUser:user,renders,evidence});
  assert.equal(saved.review?.status,'pending');assert.equal(usableFaithfulRender(saved),false);
  assert.equal((await file(new Request('http://localhost/image'),context)).status,409);
  assert.equal((await file(new Request('http://localhost/image?review=1'),context)).status,200);
  assert.equal((await review(request({status:'accepted',reason:'Conforme'}),context)).status,400);
  assert.equal((await review(request({status:'accepted',reason:'Conforme',checks:RENDER_REVIEW_CHECKS,sourceHash:'wrong'}),context)).status,409);
  assert.equal((await review(request({status:'accepted',reason:'Tous les critères comparés',checks:RENDER_REVIEW_CHECKS,sourceHash}),context)).status,200);
  assert.equal((await file(new Request('http://localhost/image'),context)).status,200);
  assert.equal((await review(request({status:'rejected',reason:'Ouverture rectangulaire devenue une arche'}),context)).status,200);
  const reopened=createFileRenderStore(dir),item=await reopened.get({...scope,renderId:saved.id});assert.ok(item);assert.equal(item.metadata.review?.status,'rejected');assert.equal(item.metadata.reviewHistory?.length,2);assert.equal(item.image,image);assert.equal(usableFaithfulRender(item.metadata),false);
  const reloaded=createRenderFileHandler({requireUser:user,renders:reopened});assert.equal((await reloaded(new Request('http://localhost/image'),context)).status,409);assert.equal((await reloaded(new Request('http://localhost/image?review=1'),context)).status,200);
  const foreign=createRenderReviewHandler({requireUser:async()=>({userId:'other',email:'other@example.invalid'}),renders,evidence});assert.equal((await foreign(request({status:'rejected',reason:'test'}),context)).status,404);
 }finally{await rm(dir,{recursive:true,force:true});}
});
test('un rejet architectural automatique ne peut pas être levé par les cases de comparaison',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'r3d-review-'));try{
  const renders=createFileRenderStore(dir),saved=await renders.save({...scope,image,quality:'preview',renderJobId:'job',sourceHash,architectureValidation:{mode:'enforced',potentialVerdict:'REJECTED',calibrated:false,status:'measured',archiveErrors:[]}});
  const handler=createRenderReviewHandler({requireUser:user,renders,evidence});assert.equal(saved.review?.status,'rejected');
  assert.equal((await handler(request({status:'accepted',reason:'Belle image',checks:RENDER_REVIEW_CHECKS,sourceHash}),{params:Promise.resolve({id:scope.projectId,renderId:saved.id})})).status,409);
 }finally{await rm(dir,{recursive:true,force:true});}
});
