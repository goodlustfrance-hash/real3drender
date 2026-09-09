import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp,rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { createFileProjectStore } from '../src/lib/projects/project-store.ts';
import { validateAndNormalizePlan } from '../src/lib/plan-analysis.ts';
import { upgradeArchitecturalEvidence,architectureDigest } from '../src/lib/architecture/evidence-upgrade.ts';
import { preserveArchitecturalLayers } from '../src/lib/architecture/persistence.ts';
const base=()=>validateAndNormalizePlan({unit:'m',rooms:[],walls:[],doors:[],windows:[],openings:[],stairs:[],detectedElements:[],confidence:1});
const bytes=Buffer.from('documentary fixture'),source={documentId:'roof-document',sha256:createHash('sha256').update(bytes).digest('hex')};
const element={id:'roof',type:'RoofTerrace' as const,label:'Terrace',geometry:{footprint:[{x:0,y:0},{x:3,y:0},{x:3,y:3},{x:0,y:3}]},dimensions:{elevation:3,thickness:.2},sourceRefs:[{...source,page:1,documentType:'roof-plan',label:'Terrace',confidence:1}],sourceMeasurements:[],confidence:1,status:'canonicalized' as const,evidenceConflict:[],reason:'Qualified drawing'};
const bundle=(p=base())=>({parentPlanSha256:architectureDigest(p),sources:[source],elements:[element]});
test('verified architectural upgrade survives file save/reload and repeated application is idempotent',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'architecture-save-'));try{const store=createFileProjectStore(dir),project=await store.create({userId:'owner',name:'Generic project',sourceType:'plan-analysis'});const p=base(),b=bundle(p),upgraded=await upgradeArchitecturalEvidence(p,b,async()=>bytes);await store.savePlanIfOwned(project.id,'owner',upgraded);const reloaded=(await store.getForUser(project.id,'owner'))!.plan!;assert.equal(reloaded.canonicalArchitecture!.elements[0].id,'roof');assert.ok(reloaded.architecturalCompleteness!.entries.length);assert.deepEqual(await upgradeArchitecturalEvidence(reloaded,b,async()=>bytes),reloaded);}finally{await rm(dir,{recursive:true,force:true});}
});
test('changed sources and stale project frames cannot be silently upgraded',async()=>{const p=base(),b=bundle(p);await assert.rejects(upgradeArchitecturalEvidence(p,b,async()=>Buffer.from('changed')),/SOURCE_CHANGED/);await assert.rejects(upgradeArchitecturalEvidence({...p,confidence:.5},b,async()=>bytes),/PROJECT_CHANGED/);});
test('rebuild preserves qualified layers, but changed registration requires reconciliation',async()=>{const p=base(),upgraded=await upgradeArchitecturalEvidence(p,bundle(p),async()=>bytes);const rebuilt=preserveArchitecturalLayers(upgraded,p);assert.deepEqual(rebuilt.canonicalArchitecture!.elements,upgraded.canonicalArchitecture!.elements);assert.deepEqual(rebuilt.architecturalUpgradeReceipts,upgraded.architecturalUpgradeReceipts);const userElement={...element,status:'user_resolved' as const,userResolution:{provenance:'user_confirmation' as const,actor:'operator',confirmedAt:'2026-01-01',hostId:'host',elevation:3,hostSources:[],previousStatus:'unresolved' as const,previousDimensions:{},previousConflicts:[]}};const confirmed={...upgraded,canonicalArchitecture:{version:1 as const,elements:[userElement]}};const fresh={...p,canonicalArchitecture:{version:1 as const,elements:[{...element,status:'documented' as const}]}};assert.equal(preserveArchitecturalLayers(confirmed,fresh).canonicalArchitecture!.elements[0].userResolution?.actor,'operator');assert.throws(()=>preserveArchitecturalLayers(upgraded,{...p,unit:'cm'}),/FRAME_CHANGED/);});

test('an explicitly ambiguous facade remains unresolved with source and reason after save/reload',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'unresolved-opening-'));
 try {
  const store=createFileProjectStore(dir),project=await store.create({userId:'owner',name:'Facade review',sourceType:'plan-analysis'});
  const p={...base(),architecturalCompleteness:{entries:[{id:'unmapped-window',category:'window' as const,label:'Side window',source:{documentId:'facade',page:3},state:'unresolved' as const,reason:'Host and sill cannot be associated with the floor plan.',entityIds:[],classification:'geometry' as const,evidenceKind:'element' as const}],coverage:[],ready:false}};
  await store.savePlanIfOwned(project.id,'owner',p);
  const saved=(await store.getForUser(project.id,'owner'))!.plan!;
  assert.deepEqual(saved.architecturalCompleteness!.entries[0],p.architecturalCompleteness.entries[0]);
  await store.savePlanIfOwned(project.id,'owner',saved);
  assert.equal((await store.getForUser(project.id,'owner'))!.plan!.architecturalCompleteness!.entries[0].state,'unresolved');
 }finally{await rm(dir,{recursive:true,force:true});}
});

test('reviewed evidence follows identical source bytes into a new import, never a changed frame',async()=>{
 const {rebaseArchitecturalUpgrade}=await import('../src/lib/architecture/evidence-upgrade.ts');
 const p=base(),b=bundle(p),newSource={...source,documentId:'reimported-document'};
 const rebased=rebaseArchitecturalUpgrade(p,p,b,[newSource]);
 assert.equal(rebased.elements![0].sourceRefs[0].documentId,newSource.documentId);
 const upgraded=await upgradeArchitecturalEvidence(p,rebased,async id=>id===newSource.documentId?bytes:null);
 assert.deepEqual(await upgradeArchitecturalEvidence(upgraded,rebaseArchitecturalUpgrade(upgraded,p,b,[newSource]),async()=>bytes),upgraded);
 assert.throws(()=>rebaseArchitecturalUpgrade({...p,unit:'cm'},p,b,[newSource]),/FRAME_CHANGED/);
 assert.throws(()=>rebaseArchitecturalUpgrade(p,p,b,[{...newSource,sha256:'changed'}]),/HASH_MATCH/);
});
test('qualified evidence consumes explicit duplicate mentions without asking for empty host geometry',()=>{
 const raw={...element,id:'mention',type:'WaterFeature' as const,geometry:undefined,dimensions:{},status:'requires_user_resolution' as const};
 const qualified={...element,type:'WaterFeature' as const,sourceEvidenceIds:['mention']};
 const p={...base(),canonicalArchitecture:{version:1 as const,elements:[raw,qualified]}};
 const saved=preserveArchitecturalLayers(null,p);
 assert.equal(saved.canonicalArchitecture!.elements.length,1);
 assert.deepEqual(saved.canonicalArchitecture!.elements[0].sourceEvidenceIds,['mention']);
 const unresolved=preserveArchitecturalLayers(null,{...p,canonicalArchitecture:{version:1 as const,elements:[raw]}});
 assert.equal(unresolved.canonicalArchitecture!.elements[0].status,'unresolved');
});

test('reviewed site contours survive persistence without replacing the pool or parcel',async()=>{
 const footprint=[{x:0,y:0},{x:10,y:0},{x:10,y:20},{x:0,y:20}];
 const p:ReturnType<typeof base>={...base(),site:{documentId:source.documentId,documentName:'Site',page:1,metresPerPoint:.04,scaleMatches:4,nominalMetresPerPoint:null,nominalDeviation:null,registration:{offset:{x:0,y:0},matchRatio:1,margin:.5,drawn:{width:10,height:20},built:{width:10,height:20}},datumOffset:0,pools:[{id:'existing-pool',polygon:footprint,length:20,width:10,depth:null,depthStatus:'undocumented',depthMarks:[],waterElevationZ:0,label:'Pool',confidence:1}],parcel:{polygon:footprint,holes:[],areaM2:200,elevationZ:0,platform:null,boundaryThickness:null,sourceDocument:'Site',page:1,confidence:1},surfaces:[],landscape:[],pergolas:[],refused:[]}};
 const surface={id:'terrace',kind:'terrace' as const,polygon:[{x:0,y:0},{x:4,y:0},{x:4,y:2},{x:0,y:2}],elevationZ:0,confidence:.9,label:'Documented terrace'};
 const b={...bundle(p),siteSurfaces:[surface]};
 const next=await upgradeArchitecturalEvidence(p,b,async()=>bytes);
 const reloaded=preserveArchitecturalLayers(next,JSON.parse(JSON.stringify(next)));
 assert.deepEqual(reloaded.site!.surfaces,[surface]);assert.deepEqual(reloaded.site!.pools,p.site!.pools);assert.deepEqual(reloaded.site!.parcel,p.site!.parcel);
});

test('rebuild supplements reviewed apertures without erasing explicit axes or higher-priority dimensions',async()=>{
 const {resolveOpening}=await import('../src/lib/architecture/opening-reconciliation.ts');
 const p=base(),levelId=p.levels[0].id;
 p.walls=[{id:'host',levelId,start:{x:0,y:0},end:{x:10,y:0},height:3,thickness:.2,thicknessStatus:'known',baseElevationZ:0,confidence:1}];
 const planSource={documentId:'plan',page:1,documentType:'plan',label:'Dimension',confidence:1};
 const schedule={...planSource,documentId:'schedule',documentType:'schedule'};
 const m=(property:string,value:number,method:'schedule'|'element-dimension'='schedule')=>({property,value,unit:'m' as const,method,source:method==='schedule'?schedule:planSource});
 const evidence={sourceRefs:[planSource,schedule],sourceMeasurements:[m('width',2),m('height',2),m('sill',0),m('lintel',2)],parts:[{id:'single',sill:0,height:2,leaves:2}]};
 p.windows=[{id:'bay',levelId,type:'window',hostWallId:'host',position:{x:5,y:0},width:2,height:2,confidence:1,documentaryOpening:{...evidence,axis:{start:{x:3,y:0},end:{x:5,y:0}},jambs:[{side:'left',width:.1,depth:.2,normalOffset:0,height:2,sourceRefs:[planSource]}],sourceMeasurements:[...evidence.sourceMeasurements,m('width',2.1,'element-dimension')]}}];
 const fresh={...p,windows:[{...p.windows[0],documentaryOpening:evidence}]};
 const rebuilt=preserveArchitecturalLayers(p,fresh),resolved=resolveOpening(rebuilt.windows[0],rebuilt)!;
 assert.equal(resolved.width,2.1);assert.equal(resolved.centre.x,4);assert.equal(resolved.status,'canonicalized');assert.equal(rebuilt.windows[0].documentaryOpening!.jambs!.length,1);
 assert.deepEqual(preserveArchitecturalLayers(rebuilt,fresh).windows,rebuilt.windows);
 const changed={...fresh,windows:[{...fresh.windows[0],documentaryOpening:{...evidence,sourceMeasurements:[...evidence.sourceMeasurements,m('width',2.2,'element-dimension')]}}]};
 const conflicting=preserveArchitecturalLayers(rebuilt,changed);
 assert.equal(resolveOpening(conflicting.windows[0],conflicting)!.status,'unresolved');
});
