import type { Coordinate, PlanUnit, Wall } from '../../types/index.ts';
import { toMeters } from './coordinates.ts';
export interface SourceArc {kind:'arc';center:Coordinate;radius:number;startAngle:number;endAngle:number;unit:PlanUnit}
export function readSourceArc(value:unknown):SourceArc|null {
  if(typeof value!=='string')return null;
  try{const a=JSON.parse(value) as SourceArc;return a.kind==='arc'&&a.center&&[a.center.x,a.center.y,a.radius,a.startAngle,a.endAngle].every(Number.isFinite)&&a.radius>0&&['m','cm','mm'].includes(a.unit)?a:null;}catch{return null;}
}
export function sourceArcPoints(arc:SourceArc,errorM=.01):Coordinate[] {
  let sweep=((arc.endAngle-arc.startAngle)%360+360)%360;if(sweep===0)sweep=360;
  const radiusM=toMeters(arc.radius,arc.unit);
  const angle=2*Math.acos(Math.max(-1,Math.min(1,1-errorM/radiusM)));
  const count=Math.max(2,Math.ceil(sweep*Math.PI/180/angle));
  if(count>2048)throw new Error('Courbe trop étendue pour cette précision');
  return Array.from({length:count+1},(_,i)=>{const t=(arc.startAngle+sweep*i/count)*Math.PI/180;return {x:arc.center.x+arc.radius*Math.cos(t),y:arc.center.y+arc.radius*Math.sin(t)};});
}
export function wallsOnSourceArc(arc:SourceArc,id:string,levelId:string,height:number,thickness:number,confirmedAt:string):Wall[] {
  if(![height,thickness].every(n=>Number.isFinite(n)&&n>0))throw new Error('Dimensions positives requises');
  const points=sourceArcPoints(arc);
  return points.slice(0,-1).map((start,i)=>({id:`${id}:curve-${i}`,start,end:points[i+1],height,thickness,thicknessStatus:'known',heightStatus:'known',baseElevationZ:0,levelId,confidence:1,architecturalRole:'wall',reconstructionStatus:'inferred',provenance:{source:'user',provider:'source-curve-confirmation'},userConfirmation:{fields:['role','dimensions','source-curve-axis'],confirmedAt,source:'user'},reconstructionNote:'Courbe source utilisée comme axe après confirmation utilisateur ; écart de corde ≤ 1 cm'}));
}
