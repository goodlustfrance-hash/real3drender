import { createHash } from 'node:crypto';
import type { ProjectPlan } from '../../types/index.ts';
import { preserveArchitecturalLayers } from './persistence.ts';
import type { CanonicalElement } from './canonical-elements.ts';
export interface ArchitecturalUpgrade {
 parentPlanSha256:string;
 sources:Array<{documentId:string;sha256:string}>;
 documentedSurfaces?:ProjectPlan['documentedSurfaces'];
 stairs?:ProjectPlan['stairs'];facadeElements?:ProjectPlan['facadeElements'];surfaceFinishes?:ProjectPlan['surfaceFinishes'];openingRepresentations?:ProjectPlan['openingRepresentations'];
 elements?:CanonicalElement[];
 documentaryOpenings?:Array<{openingId:string;evidence:NonNullable<ProjectPlan['windows'][number]['documentaryOpening']>}>;
 completeness?:ProjectPlan['architecturalCompleteness'];
}
export const architectureDigest=(value:unknown)=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
/** Verified enrichment import, also usable by extraction/reconciliation producers. Never replaces walls/site. */
export async function upgradeArchitecturalEvidence(plan:ProjectPlan,bundle:ArchitecturalUpgrade,readSource:(id:string)=>Promise<Uint8Array|null>):Promise<ProjectPlan> {
 if(!bundle.sources?.length)throw Error('SOURCE_PROVENANCE_REQUIRED');
 for(const s of bundle.sources){const bytes=await readSource(s.documentId);if(!bytes||createHash('sha256').update(bytes).digest('hex')!==s.sha256)throw Error('DOCUMENT_SOURCE_CHANGED');}
 const known=new Map(bundle.sources.map(s=>[s.documentId,s.sha256]));
 const verifyRefs=(value:unknown):void=>{if(!value||typeof value!=='object')return;const object=value as Record<string,unknown>;if(typeof object.documentId==='string'){if(!known.has(object.documentId))throw Error('UNVERIFIED_DOCUMENT_REFERENCE');const hash=object.sha256??object.sourceSha256;if(hash&&hash!==known.get(object.documentId))throw Error('DOCUMENT_REFERENCE_HASH_MISMATCH');}Object.values(object).forEach(verifyRefs);};
 verifyRefs(bundle);
 const previousReceipts=(plan as ProjectPlan&{architecturalUpgradeReceipts?:string[]}).architecturalUpgradeReceipts??[];
 const digest=architectureDigest(bundle);
 if(previousReceipts.includes(digest))return preserveArchitecturalLayers(plan,plan);
 if(architectureDigest(plan)!==bundle.parentPlanSha256)throw Error('PROJECT_CHANGED_REVIEW_REQUIRED');
 const result={...plan};
 for(const key of ['documentedSurfaces','stairs','facadeElements','surfaceFinishes'] as const)if(bundle[key])Object.assign(result,{[key]:[...new Map([...(plan[key]??[]),...bundle[key]!].map(e=>[e.id,e])).values()]});
 result.openingRepresentations=bundle.openingRepresentations??plan.openingRepresentations;
 for(const key of ['windows','doors','openings'] as const)Object.assign(result,{[key]:plan[key].map(o=>{const match=bundle.documentaryOpenings?.find(e=>e.openingId===o.id);return match?{...o,documentaryOpening:match.evidence}:o;})});
 if(bundle.documentaryOpenings?.some(e=>![...plan.windows,...plan.doors,...plan.openings].some(o=>o.id===e.openingId)))throw Error('OPENING_ASSOCIATION_MISSING');
 result.canonicalArchitecture={version:1,elements:[...new Map([...(plan.canonicalArchitecture?.elements??[]),...(bundle.elements??[])].map(e=>[e.id,e])).values()]};
 result.architecturalCompleteness=bundle.completeness??plan.architecturalCompleteness;
 return {...preserveArchitecturalLayers(plan,result),architecturalUpgradeReceipts:[...previousReceipts,digest]} as ProjectPlan;
}
