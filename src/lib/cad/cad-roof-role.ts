import type { ProjectPlan } from '../../types/index.ts';

/** A roof drawing locates coverage, not an extra habitable storey. Keep every rejected
 * extrusion as source evidence with its exact axis; a user can complete the coverage locally. */
export function separateCadRoofRole(plan:ProjectPlan, roofLevelIds:Set<string>):ProjectPlan {
  if(!roofLevelIds.size)return plan;
  const roofWalls=plan.walls.filter(w=>w.levelId&&roofLevelIds.has(w.levelId));
  // Only an explicit source measurement of height establishes an upstand/roof enclosure.
  const pending=roofWalls.filter(w=>w.heightStatus!=='known');
  const pendingIds=new Set(pending.map(w=>w.id));
  const pendingOpenings=[...plan.doors,...plan.windows,...plan.openings].filter(o=>o.hostWallId&&pendingIds.has(o.hostWallId));
  const keepOpening=(o:{hostWallId?:string})=>!o.hostWallId||!pendingIds.has(o.hostWallId);
  return {...plan,building:undefined,
    levels:plan.levels.map(l=>roofLevelIds.has(l.id)?{...l,role:'roof' as const}:l),
    walls:plan.walls.filter(w=>!pendingIds.has(w.id)),
    rooms:plan.rooms.filter(r=>!r.levelId||!roofLevelIds.has(r.levelId)),
    doors:plan.doors.filter(keepOpening),windows:plan.windows.filter(keepOpening),openings:plan.openings.filter(keepOpening),
    detectedElements:[...plan.detectedElements,...pending.map(w=>({id:`${w.id}:roof-evidence`,type:'other' as const,name:'Trait de toiture à interpréter',position:{x:(w.start.x+w.end.x)/2,y:(w.start.y+w.end.y)/2},confidence:w.confidence,provenance:w.provenance,metadata:{cadStatus:'needs_confirmation',reviewKind:'roof',levelId:w.levelId!,sourceId:w.id,reason:'Trait du plan de toiture : faîtage, rive, garde-corps ou édicule à préciser ; aucune extrusion pleine hauteur',sourceGeometry:JSON.stringify({start:w.start,end:w.end,thickness:w.thickness,unit:plan.unit})}})),...pendingOpenings.map(o=>({id:`${o.id}:roof-evidence`,type:'other' as const,name:'Ouverture de toiture à interpréter',position:o.position,confidence:o.confidence,provenance:o.provenance,metadata:{cadStatus:'needs_confirmation',reviewKind:'roof',levelId:o.levelId??'',sourceId:o.id,reason:'Ouverture sur support de toiture non confirmé',sourceGeometry:JSON.stringify(o)}}))],
  };
}
