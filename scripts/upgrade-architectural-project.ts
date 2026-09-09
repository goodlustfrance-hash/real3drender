import { confirmArchitecturalResolution } from '../src/lib/architecture/user-resolution.ts';
import { readFile,mkdir,writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { projectStore } from '../src/lib/projects/project-store.ts';
import { projectDocumentFileStore } from '../src/lib/projects/project-document-store.ts';
import { createHash } from 'node:crypto';
import { upgradeArchitecturalEvidence, rebaseArchitecturalUpgrade } from '../src/lib/architecture/evidence-upgrade.ts';
const args=process.argv.slice(2),option=(key:string)=>args.find(v=>v.startsWith(key+'='))?.slice(key.length+1);
const id=option('--project'),bundlePath=option('--bundle'),resolutionPath=option('--resolution');
if(!id||!/^[a-zA-Z0-9_-]+$/.test(id)||(!bundlePath&&!resolutionPath))throw Error('Usage: --project=<id> --bundle=<verified-evidence.json> OR --resolution=<confirmed-decision.json> --actor=<identity> [--apply]');
if(bundlePath&&resolutionPath)throw Error('CHOOSE_ONE_UPGRADE_OPERATION');
const path=join(process.env.PROJECT_DATA_DIR??join(process.cwd(),'data/projects'),id+'.json');
const raw=await readFile(path,'utf8'),owner=JSON.parse(raw).userId;
const project=await projectStore.getForUser(id,owner);if(!project?.plan)throw Error('PROJECT_NOT_FOUND');
let upgraded;
if(bundlePath){let bundle=JSON.parse(await readFile(bundlePath,'utf8'));
 const baselinePath=option('--rebase-from');
 if(baselinePath){
  const baseline=JSON.parse(await readFile(baselinePath,'utf8'));
  const available=[];
  for(const document of project.documents.filter(d=>!d.sourceDocumentId)){
   const bytes=await projectDocumentFileStore.get({userId:owner,projectId:id,documentId:document.id});
   if(bytes)available.push({documentId:document.id,sha256:createHash('sha256').update(bytes).digest('hex')});
  }
  bundle=rebaseArchitecturalUpgrade(project.plan,baseline.plan??baseline,bundle,available);
  if(option('--write-bundle'))await writeFile(option('--write-bundle')!,JSON.stringify(bundle),{mode:0o600});
 }
upgraded=await upgradeArchitecturalEvidence(project.plan,bundle,documentId=>projectDocumentFileStore.get({userId:owner,projectId:id,documentId}));}
else {const decision=JSON.parse(await readFile(resolutionPath!,'utf8'));const actor=option('--actor');if(!actor)throw Error('CONFIRMATION_ACTOR_REQUIRED');upgraded=confirmArchitecturalResolution(project.plan,{...decision,expectedElement:JSON.stringify(project.plan.canonicalArchitecture?.elements.find(e=>e.id===decision.elementId))},actor,new Date().toISOString());}
if(args.includes('--apply')&&JSON.stringify(upgraded)!==JSON.stringify(project.plan)){
 // Backups stay in runtime storage, never in the release or Git.
 const backup=join(process.env.PROJECT_DATA_DIR??join(process.cwd(),'data/projects'),'.architectural-backups');await mkdir(backup,{recursive:true});await writeFile(join(backup,`${id}-${Date.now()}.json`),raw,{mode:0o600});
 if(await readFile(path,'utf8')!==raw)throw Error('PROJECT_CHANGED_DURING_UPGRADE');
 await projectStore.savePlanIfOwned(id,owner,upgraded);
}
console.log(JSON.stringify({applied:args.includes('--apply'),changed:JSON.stringify(upgraded)!==JSON.stringify(project.plan),canonicalElements:upgraded.canonicalArchitecture?.elements.length,documentedSurfaces:upgraded.documentedSurfaces?.length,stairs:upgraded.stairs.length,completionEntries:upgraded.architecturalCompleteness?.entries.length}));
