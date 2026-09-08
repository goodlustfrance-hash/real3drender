import type { ProjectPlan } from '../../types/index.ts';
import { buildSceneModel } from '../3d/scene-model.ts';
import { segmentWallWithOpenings } from '../3d/geometry.ts';
import { resolvedPlanOpenings, openingIntersection } from './opening-reconciliation.ts';

export function validateReconciledOpenings(plan:ProjectPlan) {
  const cuts=new Set<string>();
  for(const level of buildSceneModel(plan))for(const view of level.walls)for(const cut of segmentWallWithOpenings(view.wall,view.openings,plan.unit).validOpenings)cuts.add(`${view.wall.id}:${cut.id}`);
  return resolvedPlanOpenings(plan).map(opening=>{
    const hosts=plan.walls.filter(w=>openingIntersection(opening,w,plan));
    const missingHosts=hosts.filter(w=>!cuts.has(`${w.id}:${opening.id}`)).map(w=>w.id);
    return {opening,hostIds:hosts.map(w=>w.id),missingHosts,status:opening.status==='unresolved'?'unresolved' as const:!hosts.length||missingHosts.length?'missing' as const:'cut_present' as const};
  });
}

export interface FacadeOpeningObservation {
  id: string;
  source: { documentId: string; page: number };
  /** Match must come from cross-document review, not nearest pixel or colour similarity. */
  openingId: string;
  widthMetres: number;
  heightMetres: number;
}
/** Analytic cut verification, not a substitute for orthographic visibility / silhouette tests. */
export function compareFacadeOpenings(plan: ProjectPlan, observations: FacadeOpeningObservation[]) {
  const cuts = new Map<string, { width: number; height: number }>();
  for (const level of buildSceneModel(plan)) for (const view of level.walls) {
    for (const cut of segmentWallWithOpenings(view.wall, view.openings, plan.unit).validOpenings) cuts.set(cut.id, cut);
  }
  for(const result of validateReconciledOpenings(plan)) {
    cuts.delete(result.opening.id);
    if(result.status==='cut_present')cuts.set(result.opening.id,{width:result.opening.width,height:result.opening.height});
  }
  return observations.map(observation => {
    const cut = cuts.get(observation.openingId);
    const qualified = observation.source.documentId && observation.source.page > 0 && observation.widthMetres > 0 && observation.heightMetres > 0;
    return { ...observation, status: !qualified ? 'unresolved' : cut ? 'cut_present' : 'documented_opening_not_cut',
      widthErrorMetres: cut && qualified ? cut.width - observation.widthMetres : null,
      heightErrorMetres: cut && qualified ? cut.height - observation.heightMetres : null };
  });
}
