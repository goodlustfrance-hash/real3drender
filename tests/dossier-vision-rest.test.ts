import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { withMockedFetch, jsonResponse } from './helpers/fetch-mock.ts';

const root = mkdtempSync(join(tmpdir(),'dossier-vision-test-'));
process.env.PROVIDER_CONFIG_PATH = join(root,'providers.json');
process.env.AUTH_SESSION_SECRET = 'isolated-test-secret-never-production-0123456789';
process.env.PLAN_ANALYSIS_PROVIDER = 'openai';
delete process.env.OPENAI_API_KEY;
delete process.env.OPENROUTER_API_KEY;
const store = await import('../src/lib/ai-guard/provider-config-store.ts');
const { requestVisionJson, premiumPlanSchema } = await import('../src/lib/plan-analysis-provider.ts');
store.setPersonalProviderConfig('owner','plan-analysis','openai','fake-test-key-never-valid');
test.after(()=>rmSync(root,{recursive:true,force:true}));

test('multiple-page vision reads real REST output items, sends all labels and images, and never retries a paid call', async () => {
  let calls = 0;
  await withMockedFetch((async (url,init) => {
    calls++;
    assert.equal(String(url),'https://api.openai.com/v1/responses');
    const body = JSON.parse(String(init?.body));
    assert.equal(body.store,false);
    assert.equal(body.max_output_tokens,24000);
    assert.equal(body.text.format.type,'json_schema'); assert.equal(body.text.format.strict,true);
    const content=body.input[0].content;
    assert.equal(content.filter((part:{type:string})=>part.type==='input_image').length,3);
    assert.ok(content.some((part:{text?:string})=>part.text==='Façades page 4'));
    return jsonResponse(200,{status:'completed',output:[{type:'reasoning',summary:[]},{type:'message',role:'assistant',status:'completed',content:[{type:'output_text',text:'{"documentRead":true}'}]}]});
  }) as typeof fetch,async()=>{
    const image={bytes:new Uint8Array([1,2,3]),mimeType:'image/png'};
    const result=await requestVisionJson({userId:'owner',image,additionalImages:[{...image,label:'Façades page 4'},{...image,label:'Menuiseries page 19'}],schema:premiumPlanSchema,maxOutputTokens:24000,instruction:'Cross-reference these pages.'});
    assert.deepEqual(result,{documentRead:true}); assert.equal(calls,1);
  });
});

test('an incomplete or refused response does not become geometry and does not trigger a retry',async()=>{
  for (const output of [{status:'incomplete',output_text:'{"ok":true}'},{status:'completed',output:[{type:'message',role:'assistant',status:'completed',content:[{type:'refusal',refusal:'No'}]}]}]) {
    let calls=0;
    await withMockedFetch((async()=>{calls++;return jsonResponse(200,output);}) as typeof fetch,async()=>{
      await assert.rejects(()=>requestVisionJson({userId:'owner',image:{bytes:new Uint8Array([1]),mimeType:'image/png'},instruction:'Read.'}),/ANALYSIS_PROVIDER_/);
      assert.equal(calls,1);
    });
  }
});

test('streaming is opt-in and preserves timeout/truncation reasons without retrying', async () => {
  for (const timeout of [false, true]) {
    let calls = 0;
    await withMockedFetch((async (_url, init) => {
      calls++;
      assert.equal(JSON.parse(String(init?.body)).stream, true);
      if (timeout) throw new DOMException('expired', 'TimeoutError');
      return new Response('data: {"type":"response.incomplete"}\n\n', { headers: { 'content-type': 'text/event-stream' } });
    }) as typeof fetch, async () => {
      await assert.rejects(() => requestVisionJson({ userId: 'owner', image: { bytes: new Uint8Array([1]), mimeType: 'image/png' }, instruction: 'Read.', stream: true, timeoutMs: 900_000 }), timeout ? /ANALYSIS_PROVIDER_TIMEOUT/ : /ANALYSIS_PROVIDER_TRUNCATED/);
      assert.equal(calls, 1);
    });
  }
});
