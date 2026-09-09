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
