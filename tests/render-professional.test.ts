import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { PROFESSIONAL_PRESETS, presetPrompt, duplicatePreset, resetPreset, parsePresets, fidelityLabel, LANDSCAPES, GROUNDS, FACADES } from '../src/lib/render/professional-presets.ts';
import { buildRenderInstruction } from '../src/lib/render/render-instruction.ts';
import { buildImageRenderInput } from '../src/lib/render/render-input.ts';
import { OpenRouterImageRenderProvider } from '../src/lib/render/image-render-provider.ts';
import { compareRenderGeometry } from '../src/lib/render/geometry-validation.ts';
import { LOCK_SYSTEM } from '../src/lib/render/geometry-lock.ts';
import type { RenderSnapshot } from '../src/lib/3d/types.ts';
const snapshot={projectId:'p',camera:{name:'camera',fov:45},visibleWalls:[],materials:{},roomMaterials:{},furnitureAssets:[],exterior:[],levels:[]} as unknown as RenderSnapshot;
test('professional presets persist edits/duplicates/reset and every appearance choice reaches the actual provider alongside immutable lock',async()=>{
 assert.equal(PROFESSIONAL_PRESETS.length,6);assert.equal(new Set(PROFESSIONAL_PRESETS.map(p=>presetPrompt(p))).size,6);
 const custom={...duplicatePreset(PROFESSIONAL_PRESETS[0],'copy'),name:'Personnel',ambiance:'Test lumière'};
 assert.deepEqual(parsePresets(JSON.stringify([custom])),[custom]);assert.equal(resetPreset(custom).ambiance,PROFESSIONAL_PRESETS[0].ambiance);
 for(const [field,choices] of [['landscape',LANDSCAPES],['ground',GROUNDS],['facade',FACADES]] as const)for(const choice of choices)assert.ok(presetPrompt({...custom,[field]:choice}).includes(choice));
 const edited='Prompt final modifié : '+presetPrompt(custom);
 const input=buildImageRenderInput({snapshot,referenceImage:'data:image/png;base64,AA==',captureWidth:1000,captureHeight:500,quality:'high',finalPrompt:edited});
 assert.equal(input.finalPrompt,edited);assert.equal(input.width,1536);
 const instruction=buildRenderInstruction(snapshot,undefined,undefined,edited);
 assert.ok(instruction.includes(edited));assert.match(instruction,/PRESERVE EXACT ARCHITECTURAL GEOMETRY/);
 const original=globalThis.fetch;let body:any;
 globalThis.fetch=async(_url,init)=>{if(!init?.body)return Response.json({data:[]});body=JSON.parse(init.body as string);return Response.json({choices:[{message:{images:[{image_url:{url:input.referenceImage}}]}}]});};
 try{await new OpenRouterImageRenderProvider({apiKey:'test-only',model:'test-image',source:'platform'}).render(input);}finally{globalThis.fetch=original;}
 assert.equal(body.messages[0].content,LOCK_SYSTEM);assert.match(body.messages[0].content,/STRICT ARCHITECTURAL PRESERVATION/);assert.ok(body.messages[1].content[0].text.includes(edited));assert.ok(body.messages[1].content[0].text.includes('1536'));
 assert.equal(fidelityLabel({potentialVerdict:'ACCEPTED',calibrated:false}),'À vérifier');assert.equal(fidelityLabel({potentialVerdict:'REJECTED',calibrated:false}),'Architecture dérivée');
});
test('real source integrity and stored geometric metrics replay without generation',{skip:!process.env.R3D_RENDER_PROJECT},async()=>{
 const project=JSON.parse(await readFile(process.env.R3D_RENDER_PROJECT!,'utf8'));const id=project.id;const root=`data/renders/${project.userId}/${id}/.jobs`;
 const jobs=await Promise.all((await readdir(root)).map(async id=>({id,...JSON.parse(await readFile(`${root}/${id}/source.json`,'utf8'))})));
 jobs.sort((a,b)=>b.source.capturedAt.localeCompare(a.source.capturedAt));const job=jobs[0];
 assert.equal(createHash('sha256').update(JSON.stringify(job.source)).digest('hex'),job.sourceHash);
 const output=JSON.parse(await readFile(`${root}/${job.id}/output.json`,'utf8')),stored=JSON.parse(await readFile(`${root}/${job.id}/comparison.json`,'utf8'));
 const measured=await compareRenderGeometry({...job.source.input,referenceImage:job.source.sourceRgb},output.image);
 assert.deepEqual(measured.groups,stored.comparison.groups);assert.equal(measured.status,'rejected');
 for(const name of ['silhouette','building','upper','opening','pool','terrace','fence'])assert.ok(measured.groups.find(g=>g.name===name)!.missingFraction>.2);
 console.log('Real pair:',job.source.capturedAt,output.model,JSON.stringify(measured.groups),JSON.stringify(measured.perspective));
});
