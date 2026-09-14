import { toMeters } from "./coordinates.ts";
import type { ProjectPlan } from '../../types/index.ts';
import type { SceneEditOperation } from './types.ts';
export function levelReviewOperation(plan:ProjectPlan,id:string,height:number,elevationZ:number,shiftAbove:boolean,confirmedAt:string):SceneEditOperation {
 const level=plan.levels.find(l=>l.id===id);
 if(!level)throw new Error('Niveau inconnu');
 const delta=elevationZ-level.elevationZ+height-level.height;
 const operations:SceneEditOperation[]=[{kind:'level-update',levelId:id,patch:{height,elevationZ,confirmedAt}}];
 const walls=plan.walls.filter(w=>w.levelId===id && (w.heightStatus==='preview-default'||w.userConfirmation?.fields.includes('level-height')));
 if(walls.length)operations.push({kind:'building-review',entityId:id,changes:walls.map(w=>({id:w.id,decision:{kind:'wall',action:'confirm',fields:['dimensions','level-height'],confirmedAt},wall:{height:toMeters(height,level.unit)/toMeters(1,plan.unit)}}))});
 if(shiftAbove)for(const above of plan.levels.filter(l=>l.elevationZ>level.elevationZ))operations.push({kind:'level-update',levelId:above.id,patch:{elevationZ:above.elevationZ+toMeters(delta,level.unit)/toMeters(1,above.unit),confirmedAt}});
 return {kind:'review-batch',entityId:id,operations};
}
