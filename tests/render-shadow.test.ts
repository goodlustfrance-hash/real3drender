import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, readFile, chmod, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import { PerspectiveCamera, Scene, Mesh, BoxGeometry, MeshBasicMaterial, Group, Color, Vector2, type WebGLRenderer } from "three";
import { createRenderEvidenceStore, inputFromEvidence, type RenderEvidenceStore } from "../src/lib/render/render-evidence-store.ts";
import { createFileRenderStore } from "../src/lib/render/render-store.ts";
import { createRenderHandler } from "../src/lib/render/render-handler.ts";
import { createRateLimiter } from "../src/lib/ai-guard/rate-limiter.ts";
import { ImageRenderService } from "../src/lib/render/image-render-service.ts";
import { OpenRouterImageRenderProvider } from "../src/lib/render/image-render-provider.ts";
import { captureGeometryGuides, guideClass } from "../src/lib/3d/capture-guides.ts";
import type { ImageRenderInput } from "../src/lib/render/types.ts";
import type { ProjectPlan } from "../src/types/index.ts";

async function fixture(shift = 0): Promise<ImageRenderInput> {
 const encode=async(labels:boolean)=>{
  const rects=Array.from({length:9},(_,i)=>`<rect x="${10+i%3*60+shift}" y="${10+Math.floor(i/3)*60}" width="28" height="28" fill="${labels?`#${(i+1).toString(16).padStart(2,"0")}0000`:"#777777"}"/>`).join("");
  return `data:image/png;base64,${(await sharp(Buffer.from(`<svg width="192" height="192"><rect width="192" height="192" fill="${labels?"black":"white"}"/>${rects}</svg>`)).png().toBuffer()).toString("base64")}`;
 };
 const rgb=await encode(false),labels=await encode(true),camera=new PerspectiveCamera(45,1,.1,100);
 return {referenceImage:rgb,quality:"preview",width:192,height:192,snapshot:{projectId:"p",camera:{id:"current",name:"Actual frame",position:{x:4,y:3,z:5},target:{x:0,y:0,z:0},fov:45},levels:[],environment:null,lighting:null,season:null,visibleWalls:[],furnitureAssets:[],materials:{},roomMaterials:{},roof:null,exterior:[]},geometryGuides:{version:1,width:192,height:192,depth:rgb,normal:rgb,segmentation:labels,camera:{projection:camera.projectionMatrix.toArray(),world:camera.matrixWorld.toArray(),near:.1,far:100}}};
}

function handlerFor(evidence:RenderEvidenceStore|undefined, renders:ReturnType<typeof createFileRenderStore>, image:string, counters:{calls:number;commits:number;releases:number}, providerFails=false) {
 return createRenderHandler({evidence,requireUser:async()=>({userId:"u",email:"test@example.com"}),rateLimit:createRateLimiter().rateLimit,consumeQuota:async()=>({allowed:true,used:1,limit:10,remaining:9,period:"2026-09"}),getStorageBytes:async()=>0,projects:{getForUser:async()=>({plan:{} as ProjectPlan})},renders,log:entry=>{if(entry.success)assert.equal(entry.architectureValidation?.mode,"shadow");},credits:{reserve:async()=>({status:"reserved",reservationId:"r",credits:1}),commit:async()=>{counters.commits++;},release:async()=>{counters.releases++;}},providerFactory:()=>({source:"platform",provider:{render:async input=>{counters.calls++;if(providerFails)throw new Error("provider failure");input.referenceImage="provider mutated its copy";return{image,providerName:"mock"};}}})});
}
const request=(input:ImageRenderInput,id:string)=>new Request("http://local/render",{method:"POST",body:JSON.stringify({...input,source:"credits",provider:"openrouter",requestId:id})});
const context={params:Promise.resolve({id:"p"})};

test("shadow ACCEPTED and REJECTED both return/succeed/charge normally and archive the exact immutable pair",async()=>{
 const dir=await mkdtemp(join(tmpdir(),"r3d-shadow-"));
 try{
  const evidence=createRenderEvidenceStore(dir),renders=createFileRenderStore(dir),source=await fixture();
  for(const shift of [0,12]){
   const output=await fixture(shift),counters={calls:0,commits:0,releases:0};
   const handler=handlerFor(evidence,renders,output.referenceImage,counters);
   const response=await handler(request(source,`click-${shift}`),context);const body=await response.json();
   assert.equal(response.status,200);assert.equal(body.render.image,output.referenceImage);assert.equal(body.render.saved,true);
   assert.equal(body.render.architectureValidation.mode,"shadow");assert.equal(body.render.architectureValidation.potentialVerdict,shift?"REJECTED":"ACCEPTED");assert.equal(body.render.architectureValidation.calibrated,false);
   assert.deepEqual(counters,{calls:1,commits:1,releases:0});
   const stored=await evidence.read({userId:"u",projectId:"p",jobId:body.render.renderJobId});
   assert.deepEqual(inputFromEvidence(stored),source);assert.equal(stored.sourceHash,body.render.sourceHash);assert.equal(stored.output!.image,output.referenceImage);assert.equal(stored.comparison!.mode,"shadow");assert.equal(stored.comparison!.potentialVerdict,body.render.architectureValidation.potentialVerdict);
   for(const name of ["silhouette","building","upper","opening","pool","terrace","fence"])assert.ok(stored.comparison!.comparison!.groups.some(g=>g.name===name));
   assert.equal((await handler(request(source,`click-${shift}`),context)).status,409);assert.equal(counters.calls,1);
  }
  const history=await renders.list({userId:"u",projectId:"p"});assert.equal(history.length,2);assert.ok(history.every(m=>m.renderJobId&&m.sourceHash&&m.architectureValidation?.mode==="shadow"));
 }finally{await rm(dir,{recursive:true,force:true});}
});

test("missing guides and source/output/metrics collection failures never hide an image or change credits; provider errors remain errors",async()=>{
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
   assert.equal(response.status,failure==="provider"?502:200);
   assert.deepEqual(counters,{calls:1,commits:failure==="provider"?0:1,releases:failure==="provider"?1:0});
   if(failure!=="provider"){
    assert.equal(body.render.image,source.referenceImage);assert.equal(body.render.architectureValidation.mode,"shadow");
    if(failure==="guides")assert.equal(body.render.architectureValidation.status,"unavailable");
    else assert.ok(body.render.architectureValidation.archiveErrors.includes(failure));
   }
  }
  const invalid={...source,geometryGuides:{...source.geometryGuides!,width:99}};
  const result=await new ImageRenderService(()=>({render:async()=>({image:source.referenceImage})})).render(invalid);
  assert.equal(result.architectureValidation!.potentialVerdict,null);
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
