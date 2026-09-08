import type { ProjectPlan } from '../../types/index.ts';
import type { CanonicalElement } from './canonical-elements.ts';
import { validDocumentedSurface } from '../3d/documented-surfaces.ts';
import { toMeters } from '../3d/coordinates.ts';
/** Existing documented slabs are hosts without duplicating their rendered geometry. */
export function documentedSurfaceHosts(plan:ProjectPlan):CanonicalElement[] {
 return (plan.documentedSurfaces??[]).filter(s=>validDocumentedSurface(s)&&['roof-slab','roof-terrace'].includes(s.kind)).map(s=>({
  id:s.id,type:s.kind==='roof-slab'?'Roof':'RoofTerrace',label:s.label,levelId:s.levelId,
  geometry:{footprint:s.polygon.map(p=>({x:toMeters(p.x,plan.unit),y:toMeters(p.y,plan.unit)})),holes:s.holes?.map(h=>h.map(p=>({x:toMeters(p.x,plan.unit),y:toMeters(p.y,plan.unit)})))},
  dimensions:{elevation:s.elevationZ,thickness:s.thickness},sourceRefs:[{documentId:s.evidence.documentId,page:s.evidence.page,documentType:'roof-plan',label:s.label,sha256:s.evidence.sourceSha256,confidence:1}],sourceMeasurements:[],confidence:1,status:'canonicalized',evidenceConflict:[],reason:'Support documentaire déjà rendu.'
 }));
}
