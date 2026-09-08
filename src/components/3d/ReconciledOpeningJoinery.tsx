'use client';
import { useMemo } from 'react';
import type { ProjectPlan } from '@/types';
import { resolvedPlanOpenings, openingIntersection } from '@/lib/architecture/opening-reconciliation';
import { buildSceneModel } from '@/lib/3d/scene-model';
import { segmentWallWithOpenings } from '@/lib/3d/geometry';
import { JoineryMesh } from './JoineryMesh';
import { toMeters } from '@/lib/3d/coordinates';
import type { SceneSelection } from '@/lib/3d/types';
import { validSource } from '@/lib/architecture/canonical-elements';
import { sceneMaterial } from './materials';

export function ReconciledOpeningJoinery({plan,visibleLevelIds,onSelect}:{plan:ProjectPlan;visibleLevelIds:string[];onSelect:(selection:SceneSelection)=>void}) {
 const objects=useMemo(()=>{
  const accepted=new Set<string>();
  for(const level of buildSceneModel(plan))for(const view of level.walls)for(const cut of segmentWallWithOpenings(view.wall,view.openings,plan.unit).validOpenings)accepted.add(`${view.wall.id}:${cut.id}`);
  return resolvedPlanOpenings(plan).filter(r=>{
   if(r.status!=='canonicalized')return false;
   const hosts=plan.walls.filter(w=>openingIntersection(r,w,plan));
   return hosts.length>0&&hosts.every(w=>accepted.has(`${w.id}:${r.id}`));
  });
 },[plan]);
 return <group name="reconciled-opening-joinery">{objects.filter(r=>plan.walls.some(w=>(!w.levelId||visibleLevelIds.includes(w.levelId))&&openingIntersection(r,w,plan))).map(r=><group key={r.id} name={r.id} position={[toMeters(r.centre.x,plan.unit),r.baseZ,toMeters(r.centre.y,plan.unit)]} rotation={[0,-Math.atan2(r.direction.y,r.direction.x),0]} userData={{entityId:r.id,entityType:r.source.type,sourceRefs:r.sourceRefs,evidenceConflict:r.evidenceConflict,canonicalWidth:r.width,canonicalHeight:r.height}}>
  {(r.source.documentaryOpening?.jambs??[]).filter(j=>j.sourceRefs.length>=2&&j.sourceRefs.every(validSource)&&[j.width,j.depth,j.height].every(v=>Number.isFinite(v)&&v>0)&&Number.isFinite(j.normalOffset)).map((j,i)=><mesh key={`jamb-${i}`} name={`${r.id}:jamb-${j.side}`} position={[(j.side==='left'?-1:1)*(r.width+j.width)/2,j.height/2,j.normalOffset]} material={sceneMaterial('wall')} userData={{entityType:'wall-segment',sourceOpeningId:r.id,sourceRefs:j.sourceRefs}}><boxGeometry args={[j.width,j.height,j.depth]}/></mesh>)}
  {r.parts.map(part=><group key={part.id} name={`${r.id}:${part.id}`} position={[-r.width/2+(part.offsetX??0)+(part.width??r.width)/2,part.sill+part.height/2,0]} userData={{sourceOpeningId:r.id,operation:part.operation}}><JoineryMesh model={{width:part.width??r.width,height:part.height,profile:Math.min(.04,r.width*.04,part.height*.04),panelDepth:.02,leaves:part.leaves??1,glazing:r.source.type==='window',material:r.source.joinery?.material??'',reference:r.source.joinery?.reference??r.id}} selected={false} onSelect={()=>onSelect({entityId:r.id,entityType:r.source.type,levelId:r.source.levelId})}/></group>)}
 </group>)}</group>;
}
