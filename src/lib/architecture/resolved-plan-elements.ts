import type { ProjectPlan } from '../../types/index.ts';
import { documentedSurfaceHosts } from './surface-hosts.ts';
import { resolveArchitecturalHost } from './host-resolution.ts';
/** Shared architectural preparation: geometry and completeness consume the same decisions. */
export function resolvedPlanElements(plan:ProjectPlan) {
 const elements=plan.canonicalArchitecture?.elements??[];
 const hosts=[...elements,...documentedSurfaceHosts(plan)];
 return elements.map(element=>['WaterFeature','SwimmingPool','Planter','VegetationZone'].includes(element.type)&&!Number.isFinite(element.dimensions.elevation)?(()=>{const result=resolveArchitecturalHost(element,hosts);return result.status==='unresolved'?{...result,status:'requires_user_resolution' as const}:result;})():element);
}
