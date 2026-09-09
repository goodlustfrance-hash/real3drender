import type { ProjectPlan } from '../../types/index.ts';
import { documentedSurfaceHosts } from './surface-hosts.ts';
import { supportedFootprint } from './host-resolution.ts';
import { validFootprint,validSource,type CanonicalElement } from './canonical-elements.ts';
export function resolutionCandidates(plan:ProjectPlan,element:CanonicalElement) {
 return [...(plan.canonicalArchitecture?.elements??[]),...documentedSurfaceHosts(plan)].filter(h=>['RoofTerrace','Roof','Slab','Floor','Terrain'].includes(h.type)&&h.id!==element.id&&h.status!=='unresolved'&&h.sourceRefs.length>0&&h.sourceRefs.every(validSource)&&validFootprint(h.geometry?.footprint)&&Number.isFinite(h.dimensions.elevation)).map(host=>({host,sameLevel:host.levelId===element.levelId,contains:!!element.geometry&&supportedFootprint(element.geometry.footprint,host.geometry!)}));
}
export function confirmArchitecturalResolution(plan:ProjectPlan,input:{elementId:string;hostId:string;elevation:number;confirmed:boolean;expectedElement:string;newHost?:{x:number;y:number;width:number;length:number;thickness:number}},actor:string,at:string):ProjectPlan {
 const element=plan.canonicalArchitecture?.elements.find(e=>e.id===input.elementId);
 if(!element||JSON.stringify(element)!==input.expectedElement)throw Error('STALE_ELEMENT');
 if(input.confirmed!==true||!actor||!Number.isFinite(input.elevation)||Math.abs(input.elevation)>10000)throw Error('INVALID_CONFIRMATION');
 let workingPlan=plan;
 if(input.newHost){
  const n=input.newHost;
  if(![n.x,n.y,n.width,n.length,n.thickness].every(Number.isFinite)||n.width<=0||n.length<=0||n.thickness<=0||n.width>1000||n.length>1000||n.thickness>10||Math.abs(n.x)>100000||Math.abs(n.y)>100000)throw Error('INVALID_CONFIRMATION');
  const hostId=`user-support:${element.id}:${at}`;
  const host:CanonicalElement={id:hostId,type:'Slab',label:'Support défini par l’utilisateur',levelId:element.levelId,geometry:{footprint:[{x:n.x,y:n.y},{x:n.x+n.width,y:n.y},{x:n.x+n.width,y:n.y+n.length},{x:n.x,y:n.y+n.length}]},dimensions:{elevation:input.elevation,thickness:n.thickness},sourceRefs:[{documentId:`user-confirmation:${actor}:${at}`,page:1,documentType:'user-confirmation',label:'Emprise, altitude et épaisseur saisies et confirmées par l’utilisateur ; non extraites du PDF',confidence:1}],sourceMeasurements:[],evidenceConflict:[],confidence:1,status:'user_resolved',reason:'Surface porteuse définie explicitement par l’utilisateur.'};
  workingPlan={...plan,canonicalArchitecture:{version:1,elements:[...plan.canonicalArchitecture!.elements,host]}};
  input={...input,hostId};
 }
 const candidate=resolutionCandidates(workingPlan,element).find(c=>c.host.id===input.hostId);
 if(!candidate||!candidate.contains)throw Error('HOST_DOES_NOT_SUPPORT_FOOTPRINT');
 const host=candidate.host;
 // This workflow resolves altitude, never silently dismisses an unrelated dimensional conflict.
 if(element.evidenceConflict.some(c=>c.decision==='unresolved'&&!['elevation','depth'].includes(c.property)))throw Error('OTHER_CONFLICT_REMAINS');
 const resolved:CanonicalElement={...element,hostId:host.id,levelId:host.levelId,dimensions:{...element.dimensions,elevation:input.elevation},status:'user_resolved',reason:'Support et altitude confirmés par l’utilisateur.',userResolution:{provenance:'user_confirmation',actor,confirmedAt:at,hostId:host.id,elevation:input.elevation,hostSources:host.sourceRefs,hostPreviousElevation:host.dimensions.elevation,previousStatus:element.status,previousDimensions:element.dimensions,previousConflicts:element.evidenceConflict,previousResolution:element.userResolution}};
 return {...workingPlan,documentedSurfaces:workingPlan.documentedSurfaces?.map(s=>s.id===host.id?{...s,elevationZ:input.elevation}:s),canonicalArchitecture:{version:1,elements:workingPlan.canonicalArchitecture!.elements.map(e=>e.id===element.id?resolved:e.id===host.id?{...e,dimensions:{...e.dimensions,elevation:input.elevation},status:'user_resolved',userResolution:resolved.userResolution}:e)}};
}
