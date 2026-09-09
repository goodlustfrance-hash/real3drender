import type { ProjectPlan } from '../../types/index.ts';
import { validFootprint, validSource } from './canonical-elements.ts';
import { documentedSurfaceHosts } from './surface-hosts.ts';
import { resolveArchitecturalHost } from './host-resolution.ts';
/** Shared architectural preparation: geometry and completeness consume the same decisions. */
export function resolvedPlanElements(plan:ProjectPlan) {
 const elements=plan.canonicalArchitecture?.elements??[];
 const reconciled=new Map(elements.filter(e=>validFootprint(e.geometry?.footprint)&&e.sourceRefs.length>0&&e.sourceRefs.every(validSource)&&e.sourceRefs.some(s=>s.confidence>=.8)).flatMap(e=>(e.sourceEvidenceIds??[]).map(id=>[id,e.type] as const)));
 const active=elements.filter(e=>!!e.geometry||reconciled.get(e.id)!==e.type);
 const hosts=[...active,...documentedSurfaceHosts(plan)];
 return active.map(element=>!element.geometry&&element.status==='requires_user_resolution'?{...element,status:'unresolved' as const}:element.geometry && ['WaterFeature','SwimmingPool','Planter','VegetationZone'].includes(element.type)&&!Number.isFinite(element.dimensions.elevation)?(()=>{const result=resolveArchitecturalHost(element,hosts);return result.status==='unresolved'?{...result,status:'requires_user_resolution' as const}:result;})():element);
}
