import {roomFromDimensions} from '../projects/room-from-dimensions.ts';
import {convertUnit} from './coordinates.ts';
import type {ProjectPlan} from '../../types/index.ts';
import type {SceneEditOperation} from './types.ts';
/** Reuses the existing dimensional author and atomic edit batch. Never stretches/merges an existing wall. */
export function roomAddition(plan:ProjectPlan,levelId:string,input:{width:number;length:number;height:number;thickness:number;x:number;y:number;name:string},id:string):SceneEditOperation {
 const level=plan.levels.find(l=>l.id===levelId);if(!level)throw new Error('Choisissez un niveau.');
 if(!Number.isFinite(input.x)||!Number.isFinite(input.y))throw new Error('Position invalide.');
 const room=roomFromDimensions({...input,unit:'m'}),unit=plan.unit;
 const point=(p:{x:number;y:number})=>({x:convertUnit(p.x+input.x,'m',unit),y:convertUnit(p.y+input.y,'m',unit)});
 const bounds={left:input.x-input.thickness,right:input.x+input.width+input.thickness,top:input.y-input.thickness,bottom:input.y+input.length+input.thickness};
 for(const w of plan.walls.filter(w=>!w.levelId||w.levelId===levelId)) {
  const a={x:convertUnit(w.start.x,unit,'m'),y:convertUnit(w.start.y,unit,'m')},b={x:convertUnit(w.end.x,unit,'m'),y:convertUnit(w.end.y,unit,'m')},margin=convertUnit(w.thickness??.2,unit,'m')/2;
  if(Math.max(a.x,b.x)+margin>=bounds.left && Math.min(a.x,b.x)-margin<=bounds.right && Math.max(a.y,b.y)+margin>=bounds.top && Math.min(a.y,b.y)-margin<=bounds.bottom)throw new Error('Cette pièce touche un mur existant. Choisissez un espace libre ; aucun mur partagé ne sera déplacé ni doublé.');
 }
 for(const existing of plan.rooms.filter(r=>!r.levelId||r.levelId===levelId)) {
  const points=existing.polygon??[];
  if(points.length && Math.max(...points.map(p=>convertUnit(p.x,unit,'m')))>bounds.left && Math.min(...points.map(p=>convertUnit(p.x,unit,'m')))<bounds.right && Math.max(...points.map(p=>convertUnit(p.y,unit,'m')))>bounds.top && Math.min(...points.map(p=>convertUnit(p.y,unit,'m')))<bounds.bottom)throw new Error('Cette emprise recouvre une pièce existante. Sélectionnez cette pièce ou choisissez un espace libre.');
 }
 const walls=room.walls.map((w,i)=>({...w,id:`${id}-wall-${i}`,levelId,start:point(w.start),end:point(w.end),height:convertUnit(input.height,'m',unit),thickness:convertUnit(input.thickness,'m',unit),baseElevationZ:convertUnit(level.elevationZ,level.unit,unit)}));
 return {kind:'review-batch',entityId:id,operations:[...walls.map(wall=>({kind:'wall-add' as const,wall})),{kind:'zone-set',entityId:id,zone:{id,name:input.name.trim()||'Pièce cotée',levelId,polygon:room.rooms[0].polygon!.map(point)}}]};
}
