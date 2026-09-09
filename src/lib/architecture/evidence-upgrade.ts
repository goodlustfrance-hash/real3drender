import { createHash } from 'node:crypto';
import type { ProjectPlan } from '../../types/index.ts';
import { preserveArchitecturalLayers } from './persistence.ts';
import type { CanonicalElement } from './canonical-elements.ts';
export interface ArchitecturalUpgrade {
 parentPlanSha256:string;
 sources:Array<{documentId:string;sha256:string}>;
 documentedSurfaces?:ProjectPlan['documentedSurfaces'];
 siteSurfaces?:NonNullable<ProjectPlan['site']>['surfaces'];
 stairs?:ProjectPlan['stairs'];facadeElements?:ProjectPlan['facadeElements'];surfaceFinishes?:ProjectPlan['surfaceFinishes'];openingRepresentations?:ProjectPlan['openingRepresentations'];
 elements?:CanonicalElement[];
 documentaryOpenings?:Array<{openingId:string;evidence:NonNullable<ProjectPlan['windows'][number]['documentaryOpening']>}>;
 completeness?:ProjectPlan['architecturalCompleteness'];
}
export const architectureDigest=(value:unknown)=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
/** Verified enrichment import, also usable by extraction/reconciliation producers. Never replaces walls or registered site objects; reviewed surface contours can be refined. */
export async function upgradeArchitecturalEvidence(plan:ProjectPlan,bundle:ArchitecturalUpgrade,readSource:(id:string)=>Promise<Uint8Array|null>):Promise<ProjectPlan> {
 if(!bundle.sources?.length)throw Error('SOURCE_PROVENANCE_REQUIRED');
 for(const s of bundle.sources){const bytes=await readSource(s.documentId);if(!bytes||createHash('sha256').update(bytes).digest('hex')!==s.sha256)throw Error('DOCUMENT_SOURCE_CHANGED');}
 const known=new Map(bundle.sources.map(s=>[s.documentId,s.sha256]));
 const verifyRefs=(value:unknown):void=>{if(!value||typeof value!=='object')return;const object=value as Record<string,unknown>;if(typeof object.documentId==='string'){if(!known.has(object.documentId))throw Error('UNVERIFIED_DOCUMENT_REFERENCE');const hash=object.sha256??object.sourceSha256;if(hash&&hash!==known.get(object.documentId))throw Error('DOCUMENT_REFERENCE_HASH_MISMATCH');}Object.values(object).forEach(verifyRefs);};
 verifyRefs(bundle);
 const previousReceipts=(plan as ProjectPlan&{architecturalUpgradeReceipts?:string[]}).architecturalUpgradeReceipts??[];
 const digest=architectureDigest({...bundle,parentPlanSha256:undefined});
 if(previousReceipts.includes(digest)||previousReceipts.includes(architectureDigest(bundle)))return preserveArchitecturalLayers(plan,plan);
 if(architectureDigest(plan)!==bundle.parentPlanSha256)throw Error('PROJECT_CHANGED_REVIEW_REQUIRED');
 const result={...plan};
 if(bundle.siteSurfaces){if(!plan.site)throw Error('SITE_REGISTRATION_REQUIRED');result.site={...plan.site,surfaces:bundle.siteSurfaces};}
 for(const key of ['documentedSurfaces','stairs','facadeElements','surfaceFinishes'] as const)if(bundle[key])Object.assign(result,{[key]:[...new Map([...(plan[key]??[]),...bundle[key]!].map(e=>[e.id,e])).values()]});
 result.openingRepresentations=bundle.openingRepresentations??plan.openingRepresentations;
 for(const key of ['windows','doors','openings'] as const)Object.assign(result,{[key]:plan[key].map(o=>{const match=bundle.documentaryOpenings?.find(e=>e.openingId===o.id);return match?{...o,documentaryOpening:match.evidence}:o;})});
 if(bundle.documentaryOpenings?.some(e=>![...plan.windows,...plan.doors,...plan.openings].some(o=>o.id===e.openingId)))throw Error('OPENING_ASSOCIATION_MISSING');
 result.canonicalArchitecture={version:1,elements:[...new Map([...(plan.canonicalArchitecture?.elements??[]),...(bundle.elements??[])].map(e=>[e.id,e])).values()]};
 result.architecturalCompleteness=bundle.completeness??plan.architecturalCompleteness;
 return {...preserveArchitecturalLayers(plan,result),architecturalUpgradeReceipts:[...previousReceipts,digest]} as ProjectPlan;
}

/** Reuse a reviewed extraction after the same source files were imported under new IDs.
 * Content hashes and the registered architectural frame must both match. Names never match data. */
export function rebaseArchitecturalUpgrade(target:ProjectPlan, reviewed:ProjectPlan, bundle:ArchitecturalUpgrade, available:Array<{documentId:string;sha256:string}>):ArchitecturalUpgrade {
 if(architectureDigest(reviewed)!==bundle.parentPlanSha256)throw Error('REVIEWED_PLAN_HASH_MISMATCH');
 const frame=(p:ProjectPlan)=>({unit:p.unit,levels:p.levels.map(l=>({id:l.id,z:l.elevationZ,height:l.height})),walls:p.walls.map(w=>({id:w.id,start:w.start,end:w.end,height:w.height,base:w.baseElevationZ,thickness:w.thickness,levelId:w.levelId}))});
 if(architectureDigest(frame(target))!==architectureDigest(frame(reviewed)))throw Error('ARCHITECTURAL_FRAME_CHANGED_RECONCILIATION_REQUIRED');
 const ids=new Map<string,string>();
 for(const source of bundle.sources){const matches=available.filter(d=>d.sha256===source.sha256);if(matches.length!==1)throw Error('DOCUMENT_HASH_MATCH_NOT_UNIQUE');ids.set(source.documentId,matches[0].documentId);}
 const remap=(value:unknown):any=>{
  if(Array.isArray(value))return value.map(remap);
  if(value&&typeof value==='object')return Object.fromEntries(Object.entries(value).map(([key,item])=>[key,remap(item)]));
  if(typeof value==='string'){if(ids.has(value))return ids.get(value);for(const [old,id] of ids)if(value.startsWith(old+':'))return id+value.slice(old.length);}
  return value;
 };
 return {...remap(bundle),parentPlanSha256:architectureDigest(target)};
}
