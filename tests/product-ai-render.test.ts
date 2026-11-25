import test from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import { mkdtemp,rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createProductRenderHandler } from '../src/lib/render/product-render-handler.ts';
import { productRenderClaim } from '../src/lib/render/product-render-claim.ts';
import { AuthError } from '../src/lib/auth/errors.ts';
type Deps=Parameters<typeof createProductRenderHandler>[0];
const image='data:image/png;base64,'+(await sharp({create:{width:32,height:24,channels:3,background:'#aabbcc'}}).png().toBuffer()).toString('base64');
function fixture(patch:Partial<Deps>={}){
  const events:string[]=[],seen=new Set<string>();
  const deps:Deps={requireUser:async()=>({userId:'user-one'}),rateLimit:()=>({allowed:true,limit:12,remaining:11,resetAt:Date.now()+60000,release:()=>events.push('free')}),
    resolve:(s)=>({apiKey:'test-only-key',model:s.model!,source:s.source==='personal'?'personal':'platform'}),models:async()=>[{id:'google/gemini-3.1-flash-image'}],
    client:provider=>({providerName:provider,supportsMultipleReferences:true,edit:async r=>{events.push(`call:${provider}:${r.model}`);assert.equal(r.images.length,1);assert.match(r.systemPrompt!,/complete object/);return {image};}}),
    credits:{reserve:async p=>{events.push(`hold:${p.personalKey}`);return p.personalKey?{status:'skipped',reason:'personal-key',credits:0}:{status:'reserved',reservationId:'hold',credits:5};},commit:async()=>{events.push('commit');},release:async()=>{events.push('refund');}},
    quota:async()=>{events.push('quota');return true;},claim:async(_,id)=>{if(seen.has(id))return false;seen.add(id);return true;},log:()=>{},...patch};
  const body={confirmed:true,image,prompt:'Catalogue',source:'credits',provider:'openrouter',model:'google/gemini-3.1-flash-image',requestId:'request-123456789012345'};
  const run=(override:Record<string,unknown>={})=>createProductRenderHandler(deps)(new Request('https://test/api/objects/render',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...body,...override})}));
  return {run,events,deps};
}
test('authentication, explicit confirmation and valid capture precede any billable work',async()=>{
  const auth=fixture({requireUser:async()=>{throw new AuthError();}});assert.equal((await auth.run()).status,401);assert.deepEqual(auth.events,[]);
  for(const override of [{confirmed:false},{image:'https://external/image.png'},{model:'text-only/unsupported'}]){const f=fixture();assert.ok((await f.run(override)).status>=400);assert.deepEqual(f.events,['free']);}
});
test('platform key renders exact chosen model, reserves/commits once, and rejects replay',async()=>{
  const f=fixture();const response=await f.run();assert.equal(response.status,200);const output=await response.json();assert.equal(output.model,'google/gemini-3.1-flash-image');assert.equal(output.source,'platform');assert.equal(output.width,32);assert.ok(!JSON.stringify(output).includes('test-only-key'));
  assert.deepEqual(f.events,['hold:false','quota','call:openrouter:google/gemini-3.1-flash-image','commit','free']);
  assert.equal((await f.run()).status,409);assert.equal(f.events.filter(e=>e.startsWith('call:')).length,1);
});
test('personal source uses the account quota without platform credits and missing key does not fall back',async()=>{
  const f=fixture();assert.equal((await f.run({source:'personal'})).status,200);assert.deepEqual(f.events,['hold:true','quota','call:openrouter:google/gemini-3.1-flash-image','free']);
  const missing=fixture({resolve:()=>({error:'PERSONAL_KEY_MISSING'})});assert.equal((await missing.run({source:'personal'})).status,409);assert.deepEqual(missing.events,['free']);
});
test('provider failure releases reservation and never exposes provider exception or key',async()=>{
  const f=fixture({client:()=>({providerName:'openrouter',supportsMultipleReferences:true,edit:async()=>{throw Error('sensitive-provider-response');}})});
  const response=await f.run();assert.equal(response.status,502);assert.ok(!(await response.text()).includes('sensitive-provider-response'));assert.deepEqual(f.events,['hold:false','quota','refund','free']);
});
test('unavailable catalogue and exhausted quota prevent the supplier call',async()=>{
  const f=fixture({models:async()=>[]});assert.equal((await f.run()).status,409);assert.deepEqual(f.events,['free']);
  const q=fixture({quota:async()=>false});assert.equal((await q.run()).status,429);assert.deepEqual(q.events,['hold:false','refund','free']);
});
test('request claims are exclusive, durable and isolated by account',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'object-render-claim-'));try{const claim=productRenderClaim(dir);const results=await Promise.all([claim('a','same'),claim('a','same'),claim('a','same')]);assert.equal(results.filter(Boolean).length,1);assert.equal(await productRenderClaim(dir)('a','same'),false);assert.equal(await claim('b','same'),true);}finally{await rm(dir,{recursive:true,force:true});}
});
