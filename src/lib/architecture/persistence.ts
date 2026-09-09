import type { ProjectPlan } from '../../types/index.ts';
import { buildArchitecturalCompleteness } from './completeness.ts';
import { resolvedPlanElements } from './resolved-plan-elements.ts';
const mergeById=<T extends {id:string}>(old:T[]=[],next:T[]=[])=>[...new Map([...old,...next].map(e=>[e.id,e])).values()];
const frame=(p:ProjectPlan)=>JSON.stringify({unit:p.unit,levels:p.levels?.map(l=>({id:l.id,z:l.elevationZ,height:l.height})),walls:p.walls?.map(w=>({id:w.id,start:w.start,end:w.end,levelId:w.levelId,thickness:w.thickness}))});
/** Preserve qualified architecture when a rebuild only supplies fresh text mentions.
 * Changed registration must be reconciled before old coordinates can be reused. */
export function preserveArchitecturalLayers(previous:ProjectPlan|null,next:ProjectPlan):ProjectPlan {
 const hasLayers=previous&&(previous.canonicalArchitecture?.elements.length||previous.documentedSurfaces?.length||previous.facadeElements?.length||[...previous.windows,...previous.doors,...previous.openings].some(o=>o.documentaryOpening));
 if(hasLayers&&frame(previous)!==frame(next))throw Error('ARCHITECTURAL_FRAME_CHANGED_RECONCILIATION_REQUIRED');
 let result={...next};
 if(!result.architecturalUpgradeReceipts&&previous?.architecturalUpgradeReceipts)result.architecturalUpgradeReceipts=previous.architecturalUpgradeReceipts;
 if(previous&&hasLayers){
  const oldElements=previous.canonicalArchitecture?.elements??[];
  const elements=mergeById(oldElements,next.canonicalArchitecture?.elements).map(e=>{const old=oldElements.find(o=>o.id===e.id);if(old?.userResolution&&!e.userResolution)return old;return old&&['unresolved','documented'].includes(e.status)&&!['unresolved','documented'].includes(old.status)?old:e;});
  result={...result,canonicalArchitecture:{version:1,elements},...(previous.documentedSurfaces||next.documentedSurfaces?{documentedSurfaces:mergeById(previous.documentedSurfaces,next.documentedSurfaces)}:{}),...(previous.facadeElements||next.facadeElements?{facadeElements:mergeById(previous.facadeElements,next.facadeElements)}:{}),...(previous.surfaceFinishes||next.surfaceFinishes?{surfaceFinishes:mergeById(previous.surfaceFinishes,next.surfaceFinishes)}:{}),stairs:mergeById(previous.stairs,next.stairs),...(next.openingRepresentations||previous.openingRepresentations?{openingRepresentations:next.openingRepresentations??previous.openingRepresentations}:{})};
  for(const key of ['windows','doors','openings'] as const)Object.assign(result,{[key]:next[key].map(o=>{const old=previous[key].find(p=>p.id===o.id);return !o.documentaryOpening&&old?.documentaryOpening?{...o,documentaryOpening:old.documentaryOpening}:o;})});
 }
 if(result.canonicalArchitecture||result.architecturalCompleteness){
  result.canonicalArchitecture={version:1,elements:resolvedPlanElements(result)};
  result.architecturalCompleteness=buildArchitecturalCompleteness(result,mergeById(previous?.architecturalCompleteness?.entries,result.architecturalCompleteness?.entries),result.architecturalCompleteness?.coverage??previous?.architecturalCompleteness?.coverage??[]);
 }
 return result;
}
