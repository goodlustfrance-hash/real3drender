import type { OpeningEvidence } from './opening-reconciliation.ts';
import type { ProjectPlan } from '../../types/index.ts';
import { buildArchitecturalCompleteness } from './completeness.ts';
import { resolvedPlanElements } from './resolved-plan-elements.ts';
const mergeById=<T extends {id:string}>(old:T[]=[],next:T[]=[])=>[...new Map([...old,...next].map(e=>[e.id,e])).values()];
const frame=(p:ProjectPlan)=>JSON.stringify({unit:p.unit,levels:p.levels?.map(l=>({id:l.id,z:l.elevationZ,height:l.height})),walls:p.walls?.map(w=>({id:w.id,start:w.start,end:w.end,levelId:w.levelId,thickness:w.thickness}))});
/** A fresh schedule match supplements a reviewed aperture; it must not erase its
 * registered axis, documented jambs, subdivisions or higher-priority measurements. */
function mergeOpeningEvidence(previous:OpeningEvidence,next:OpeningEvidence):OpeningEvidence {
 const unique=<T>(values:T[])=>[...new Map(values.map(value=>[JSON.stringify(value),value])).values()];
 return {...previous,...next,axis:next.axis??previous.axis,jambs:next.jambs??previous.jambs,
  parts:previous.axis&&!next.axis?previous.parts:next.parts,
  sourceRefs:unique([...previous.sourceRefs,...next.sourceRefs]),
  sourceMeasurements:unique([...previous.sourceMeasurements,...next.sourceMeasurements])};
}
/** Preserve qualified architecture when a rebuild only supplies fresh text mentions.
 * Changed registration must be reconciled before old coordinates can be reused. */
export function preserveArchitecturalLayers(previous:ProjectPlan|null,next:ProjectPlan):ProjectPlan {
 // QUALIFIÉ PAR QUELQU'UN : une résolution d'utilisateur, un reçu d'amélioration, une surface
 // documentée. Les couches posées par la SEULE MACHINE (mentions d'un moteur précédent, plan
 // d'analyse d'image sans confirmation) ne sont pas un travail à protéger — les remplacer par la
 // reconstruction d'un moteur corrigé est exactement ce que la reconstruction demande ; sinon un
 // dossier scanné reconstruit par un ancien moteur resterait verrouillé sur lui à jamais.
 const userQualified=(p:ProjectPlan)=>Boolean(
  p.architecturalUpgradeReceipts?.length
  ||p.canonicalArchitecture?.elements.some(e=>e.userResolution)
  ||p.documentedSurfaces?.length
  ||p.facadeElements?.length
  ||[...p.windows,...p.doors,...p.openings].some(o=>o.documentaryOpening));
 const hasLayers=previous&&userQualified(previous);
 if(hasLayers&&frame(previous)!==frame(next))throw Error('ARCHITECTURAL_FRAME_CHANGED_RECONCILIATION_REQUIRED');
 let result={...next};
 if(!result.architecturalUpgradeReceipts&&previous?.architecturalUpgradeReceipts)result.architecturalUpgradeReceipts=previous.architecturalUpgradeReceipts;
 if(previous&&hasLayers){
  const oldElements=previous.canonicalArchitecture?.elements??[];
  const elements=mergeById(oldElements,next.canonicalArchitecture?.elements).map(e=>{const old=oldElements.find(o=>o.id===e.id);if(old?.userResolution&&!e.userResolution)return old;return old&&['unresolved','documented'].includes(e.status)&&!['unresolved','documented'].includes(old.status)?old:e;});
  result={...result,canonicalArchitecture:{version:1,elements},...(previous.documentedSurfaces||next.documentedSurfaces?{documentedSurfaces:mergeById(previous.documentedSurfaces,next.documentedSurfaces)}:{}),...(previous.facadeElements||next.facadeElements?{facadeElements:mergeById(previous.facadeElements,next.facadeElements)}:{}),...(previous.surfaceFinishes||next.surfaceFinishes?{surfaceFinishes:mergeById(previous.surfaceFinishes,next.surfaceFinishes)}:{}),stairs:mergeById(previous.stairs,next.stairs),...(next.openingRepresentations||previous.openingRepresentations?{openingRepresentations:next.openingRepresentations??previous.openingRepresentations}:{})};
  for(const key of ['windows','doors','openings'] as const)Object.assign(result,{[key]:next[key].map(o=>{const old=previous[key].find(p=>p.id===o.id);return old?.documentaryOpening?{...o,documentaryOpening:o.documentaryOpening?mergeOpeningEvidence(old.documentaryOpening,o.documentaryOpening):old.documentaryOpening}:o;})});
 }
 if(result.canonicalArchitecture||result.architecturalCompleteness){
  result.canonicalArchitecture={version:1,elements:resolvedPlanElements(result)};
  result.architecturalCompleteness=buildArchitecturalCompleteness(result,mergeById(previous?.architecturalCompleteness?.entries,result.architecturalCompleteness?.entries),result.architecturalCompleteness?.coverage??previous?.architecturalCompleteness?.coverage??[]);
 }
 return result;
}
