import { usableFaithfulRender } from "../src/lib/render/render-review.ts";
import sharp from "sharp";
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, readFile, chmod, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { renderSourceFixture as fixture } from "./fixtures/render-source.ts";
import { PerspectiveCamera, Scene, Mesh, BoxGeometry, MeshBasicMaterial, Group, Color, Vector2, type WebGLRenderer } from "three";
import { createRenderEvidenceStore, inputFromEvidence, type RenderEvidenceStore } from "../src/lib/render/render-evidence-store.ts";
import { createFileRenderStore } from "../src/lib/render/render-store.ts";
import { createRenderHandler } from "../src/lib/render/render-handler.ts";
import { createRateLimiter } from "../src/lib/ai-guard/rate-limiter.ts";
import { ImageRenderService } from "../src/lib/render/image-render-service.ts";
import { OpenRouterImageRenderProvider } from "../src/lib/render/image-render-provider.ts";
import { captureGeometryGuides, guideClass } from "../src/lib/3d/capture-guides.ts";
import { compareRenderGeometry } from "../src/lib/render/geometry-validation.ts";
import { messageForRenderResponse } from "../src/lib/render/render-messages.ts";
import type { ImageRenderInput } from "../src/lib/render/types.ts";
import type { ProjectPlan } from "../src/types/index.ts";


function handlerFor(evidence:RenderEvidenceStore|undefined, renders:ReturnType<typeof createFileRenderStore>, image:string, counters:{calls:number;commits:number;releases:number}, providerFails=false) {
 return createRenderHandler({evidence,requireUser:async()=>({userId:"u",email:"test@example.com"}),rateLimit:createRateLimiter().rateLimit,consumeQuota:async()=>({allowed:true,used:1,limit:10,remaining:9,period:"2026-09"}),getStorageBytes:async()=>0,projects:{getForUser:async()=>({plan:{} as ProjectPlan})},renders,log:entry=>{if(entry.success)assert.equal(entry.architectureValidation?.mode,"enforced");},credits:{reserve:async()=>({status:"reserved",reservationId:"r",credits:1}),commit:async()=>{counters.commits++;},release:async()=>{counters.releases++;}},providerFactory:()=>({source:"platform",provider:{render:async input=>{counters.calls++;if(providerFails)throw new Error("provider failure");input.referenceImage="provider mutated its copy";return{image,providerName:"mock"};}}})});
}
const request=(input:ImageRenderInput,id:string)=>new Request("http://local/render",{method:"POST",body:JSON.stringify({...input,source:"credits",provider:"openrouter",requestId:id})});
const context={params:Promise.resolve({id:"p"})};

test("faithful rendering without staging rejects altered architecture and preserves the immutable pair and releases the platform credits on rejection",async()=>{
 const dir=await mkdtemp(join(tmpdir(),"r3d-shadow-"));
 try{
  const evidence=createRenderEvidenceStore(dir),renders=createFileRenderStore(dir),source=await fixture();
  for(const shift of [0,12]){
   const output=await fixture(shift),counters={calls:0,commits:0,releases:0};
   const handler=handlerFor(evidence,renders,output.referenceImage,counters);
   const response=await handler(request(source,`click-${shift}`),context);const body=await response.json();
   assert.equal(response.status,shift?422:200);
   if(shift){assert.equal(body.code,"RENDER_GEOMETRY_REJECTED");assert.equal(body.render,undefined);body.render=body;}
   else {assert.equal(body.render.image,output.referenceImage);assert.equal(body.render.saved,true);}
   assert.equal(body.render.architectureValidation.mode,"enforced");assert.equal(body.render.architectureValidation.potentialVerdict,shift?"REJECTED":null);assert.equal(body.render.architectureValidation.calibrated,false);
   assert.deepEqual(counters,{calls:1,commits:shift?0:1,releases:shift?1:0});
   const stored=await evidence.read({userId:"u",projectId:"p",jobId:body.render.renderJobId});
   assert.deepEqual(inputFromEvidence(stored),source);assert.equal(stored.sourceHash,body.render.sourceHash);assert.equal(stored.output!.image,output.referenceImage);assert.equal(stored.comparison!.mode,"enforced");assert.equal(stored.comparison!.potentialVerdict,body.render.architectureValidation.potentialVerdict);
   for(const name of ["silhouette","building","upper","opening","pool","terrace","fence"])assert.ok(stored.comparison!.comparison!.groups.some(g=>g.name===name));
   assert.equal((await handler(request(source,`click-${shift}`),context)).status,409);assert.equal(counters.calls,1);
  }
  const history=await renders.list({userId:"u",projectId:"p"});assert.equal(history.length,2);assert.equal(history.filter(usableFaithfulRender).length,0);assert.equal(history.filter(m=>m.review?.status==="rejected").length,1);assert.ok(history.every(m=>m.renderJobId&&m.sourceHash&&m.architectureValidation?.mode==="enforced"));
 }finally{await rm(dir,{recursive:true,force:true});}
});

test("missing guides prevent any paid call; archive failures stay explicit; provider errors retain their credit handling",async()=>{
 const dir=await mkdtemp(join(tmpdir(),"r3d-shadow-fault-"));
 try{
  const source=await fixture(),renders=createFileRenderStore(dir);
  for(const failure of ["source","output","metrics","guides","provider"]){
   const normal=createRenderEvidenceStore(dir),faulty={...normal};
   if(failure==="source")faulty.begin=async()=>{throw new Error("disk unavailable");};
   if(failure==="output")faulty.output=async()=>{throw new Error("disk unavailable");};
   if(failure==="metrics")faulty.comparison=async()=>{throw new Error("disk unavailable");};
   const counters={calls:0,commits:0,releases:0};const handler=handlerFor(faulty,renders,source.referenceImage,counters,failure==="provider");
   const response=await handler(request(failure==="guides"?{...source,geometryGuides:undefined}:source,failure),context);const body=await response.json();
   assert.equal(response.status,failure==="provider"?502:failure==="guides"?422:200);
   if(failure==="guides"){assert.deepEqual(counters,{calls:0,commits:0,releases:0});continue;}
   assert.deepEqual(counters,{calls:1,commits:failure==="provider"?0:1,releases:failure==="provider"?1:0});
   if(failure!=="provider"){
    assert.equal(body.render.image,source.referenceImage);assert.equal(body.render.architectureValidation.mode,"enforced");
    if(failure==="guides")assert.equal(body.render.architectureValidation.status,"unavailable");
    else assert.ok(body.render.architectureValidation.archiveErrors.includes(failure));
   }
  }
  const invalid={...source,geometryGuides:{...source.geometryGuides!,width:99}};
  await assert.rejects(()=>new ImageRenderService(()=>({render:async()=>({image:source.referenceImage})})).render(invalid),{code:"RENDER_GEOMETRY_UNVERIFIED"});
 }finally{await rm(dir,{recursive:true,force:true});}
});

test("source replacement/tampering is detected, GPU state restored on failure, and current OpenRouter receives RGB only",async()=>{
 const dir=await mkdtemp(join(tmpdir(),"r3d-shadow-proof-")),originalFetch=globalThis.fetch;
 try{
  const input=await fixture(),store=createRenderEvidenceStore(dir),job=await store.begin({userId:"u",projectId:"p"},"click",input,{source:"credits",provider:"openrouter"});
  await assert.rejects(()=>store.begin({userId:"u",projectId:"p"},"click",input,{source:"credits",provider:"openrouter"}),{code:"EEXIST"});
  await assert.rejects(()=>store.read({userId:"other",projectId:"p",jobId:job.source.jobId}));
  const file=join(dir,"u","p",".jobs",job.source.jobId,"source.json");const data=JSON.parse(await readFile(file,"utf8"));data.source.camera.fov=90;await chmod(file,0o600);await writeFile(file,JSON.stringify(data));
  await assert.rejects(()=>store.read({userId:"u",projectId:"p",jobId:job.source.jobId}),/INTEGRITY/);
  const scene=new Scene(),group=new Group(),mesh=new Mesh(new BoxGeometry(),new MeshBasicMaterial());group.userData.entityType="site-pool";group.add(mesh);scene.add(group);const material=mesh.material;
  assert.equal(guideClass(mesh,{}),"pool");
  const fake={xr:{enabled:false},toneMapping:0,autoClear:true,getDrawingBufferSize:(v:Vector2)=>v.set(192,192),getRenderTarget:()=>null,getClearColor:(c:Color)=>c.set(0),getClearAlpha:()=>1,setClearColor:()=>{},setRenderTarget:()=>{},clear:()=>{},render:()=>{throw new Error("GPU failure");}};
  assert.throws(()=>captureGeometryGuides(fake as unknown as WebGLRenderer,scene,new PerspectiveCamera()),/GPU failure/);assert.equal(mesh.material,material);assert.equal(scene.overrideMaterial,null);
  let sentImages:string[]=[];
  globalThis.fetch=(async(_url,init)=>{const body=JSON.parse(String(init?.body));sentImages=body.messages.flatMap((m:{content:unknown})=>Array.isArray(m.content)?m.content.filter((c:{type:string})=>c.type==="image_url").map((c:{image_url:{url:string}})=>c.image_url.url):[]);return Response.json({choices:[{message:{images:[{image_url:{url:input.referenceImage}}]}}]});}) as typeof fetch;
  const result=await new OpenRouterImageRenderProvider({apiKey:"test-key",model:"google/gemini-3.1-flash-image",source:"personal"}).render(input);
  assert.deepEqual(sentImages,[input.referenceImage]);assert.deepEqual(result.guideUsage,{sentToProvider:["rgb"],nativeConditioning:[],validationOnly:["depth","normals","segmentation"]});
 }finally{globalThis.fetch=originalFetch;await rm(dir,{recursive:true,force:true});}
});

test("staging checks visible architecture individually, permits vegetation changes, never certifies a match", async () => {
  const source = { ...await fixture(), stagingId: "garden-mediterranean" };
  const identical = await compareRenderGeometry(source, source.referenceImage);
  assert.equal(identical.status, "unverified");
  assert.ok(identical.groups.every(g => g.missingFraction === 0));
  const names: Record<number, string> = { 1: "building", 2: "upper", 3: "opening", 4: "pool", 6: "terrace", 9: "roof" };
  for (const [id, name] of Object.entries(names)) {
    const changed = await fixture(0, [Number(id)]);
    const comparison = await compareRenderGeometry(source, changed.referenceImage);
    assert.equal(comparison.status, "rejected", name);
    assert.ok(comparison.groups.find(g => g.name === name)!.missingFraction > .2, name);
  }
  const garden = await fixture(0, [7]);
  const decorated = await compareRenderGeometry(source, garden.referenceImage);
  assert.equal(decorated.status, "unverified");
  assert.ok(!decorated.groups.some(g => g.name === "vegetation"));
  const blank = `data:image/png;base64,${(await sharp({ create: { width: 192, height: 192, channels: 3, background: "white" } }).png().toBuffer()).toString("base64")}`;
  const invisible = await compareRenderGeometry({ ...source, referenceImage: blank }, blank);
  assert.equal(invisible.status, "unverified");
  assert.ok(invisible.groups.every(g => g.samples === 0 && g.unmeasurableSamples! > 0));
});

test("staging rejection archives the real pair, logs provider cost but releases platform credits, and cannot retry silently", async () => {
  const dir = await mkdtemp(join(tmpdir(), "r3d-enforced-"));
  try {
    const evidence = createRenderEvidenceStore(dir), renders = createFileRenderStore(dir);
    const source = { ...await fixture(), stagingId: "garden-mediterranean" };
    const output = await fixture(12);
    let calls = 0, commits = 0, releases = 0;
    const logs: import("../src/lib/ai-guard/ai-call-log.ts").AiCallLogEntry[] = [];
    const handler = createRenderHandler({ evidence, renders, requireUser: async () => ({ userId: "u", email: "test@example.com" }), rateLimit: createRateLimiter().rateLimit,
      consumeQuota: async () => ({ allowed: true, used: 1, limit: 10, remaining: 9, period: "2026-09" }), getStorageBytes: async () => 0,
      projects: { getForUser: async () => ({ plan: {} as ProjectPlan }) }, log: entry => logs.push(entry),
      credits: { reserve: async () => ({ status: "reserved", reservationId: "r", credits: 1 }), commit: async () => { commits++; }, release: async () => { releases++; } },
      providerFactory: () => ({ source: "platform", provider: { render: async input => {
        calls++; assert.equal(input.stagingId, source.stagingId); assert.equal(input.referenceImage, source.referenceImage);
        return { image: output.referenceImage, providerName: "fixture", model: "chosen-model", costUsd: .04, timings: { provider: 12 } };
      } } }),
    });
    const response = await handler(request(source, "staging-click"), context), body = await response.json();
    assert.equal(response.status, 422);
    assert.equal(body.error, "Architecture modifiée — résultat rejeté");
    assert.equal(messageForRenderResponse(response.status, body.code), body.error);
    assert.equal(body.architectureValidation.mode, "enforced");
    assert.equal(body.render, undefined);
    assert.equal((await renders.list({ userId: "u", projectId: "p" })).filter(usableFaithfulRender).length, 0);
    assert.equal((await renders.list({userId:"u",projectId:"p"}))[0]?.review?.status,"rejected");
    const archived = await evidence.read({ userId: "u", projectId: "p", jobId: body.renderJobId });
    assert.equal(archived.source.sourceRgb, source.referenceImage);
    assert.equal(archived.output!.image, output.referenceImage);
    assert.equal(archived.comparison!.potentialVerdict, "REJECTED");
    assert.equal(logs.length, 1); assert.equal(logs[0].success, false); assert.equal(logs[0].costUsd, .04);
    assert.equal(logs[0].model, "chosen-model"); assert.equal(logs[0].timings!.provider, 12);
    assert.equal(logs[0].errorCode, "RENDER_GEOMETRY_REJECTED");
    assert.equal((await handler(request(source, "staging-click"), context)).status, 409);
    assert.deepEqual({ calls, commits, releases }, { calls: 1, commits: 0, releases: 1 });
    assert.deepEqual(body.billing, { platformCredits: "not-charged", source: "platform", providerMayCharge: true });
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test("invalid staging guides cannot consume an AI call; a passing comparison is not ACCEPTED", async () => {
  const source = { ...await fixture(), stagingId: "garden-mediterranean" };
  let calls = 0;
  const service = new ImageRenderService(() => ({ render: async () => { calls++; return { image: source.referenceImage }; } }));
  await assert.rejects(service.render({ ...source, geometryGuides: undefined }), { code: "RENDER_GEOMETRY_UNVERIFIED" });
  assert.equal(calls, 0);
  const result = await service.render(source);
  assert.equal(result.architectureValidation!.potentialVerdict, null);
  assert.equal(result.architectureValidation!.comparison!.status, "unverified");
  assert.equal(result.architectureValidation!.mode, "enforced");
  assert.equal(calls, 1);
});

test("an unreadable staging output cannot bypass validation or enter usable history", async () => {
  const dir = await mkdtemp(join(tmpdir(), "r3d-unmeasured-"));
  try {
    const renders = createFileRenderStore(dir), evidence = createRenderEvidenceStore(dir);
    const counters = { calls: 0, commits: 0, releases: 0 };
    const handler = handlerFor(evidence, renders, "data:image/png;base64,Y29ycnVwdA==", counters);
    const source = { ...await fixture(), stagingId: "garden-mediterranean" };
    const response = await handler(request(source, "corrupt-output"), context);
    assert.equal(response.status, 422);
    const body = await response.json();
    assert.equal(body.code, "RENDER_GEOMETRY_UNVERIFIED");
    assert.equal((await renders.list({ userId: "u", projectId: "p" })).filter(usableFaithfulRender).length, 0);
    assert.deepEqual(counters, { calls: 1, commits: 0, releases: 1 });
    assert.equal(body.billing.platformCredits, "not-charged");
  } finally { await rm(dir, { recursive: true, force: true }); }
});

for (const field of ['position','target','fov'] as const) test(`camera ${field} must match the captured guides before any provider call`,async()=>{
 const source=await fixture();let calls=0;
 if(field==='fov')source.snapshot.camera.fov=75;else source.snapshot.camera[field].x+=3;
 await assert.rejects(()=>new ImageRenderService(()=>({render:async()=>{calls++;return {image:source.referenceImage};}})).render(source),{code:'RENDER_GEOMETRY_UNVERIFIED'});
 assert.equal(calls,0);
});
