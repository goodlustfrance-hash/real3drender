import type { Coordinate, ProjectPlan } from '../../types/index.ts';
export interface DrawingCalibration {factor:number;unitLabel:string;confirmedAt:string}
export function validDrawingCalibration(value:unknown):value is DrawingCalibration {
 const c=value as DrawingCalibration;return !!c&&Number.isFinite(c.factor)&&c.factor>=.000001&&c.factor<=1000000&&['mm','cm','m','in','ft'].includes(c.unitLabel)&&Number.isFinite(Date.parse(c.confirmedAt));
}
/** Planimetric CAD calibration. Heights derived from floors/metre dimensions stay separate.
 * Every level uses one common factor, preserving the relative positions of buildings. */
export function calibrateDrawing(plan:ProjectPlan,calibration?:DrawingCalibration):ProjectPlan {
 if(!calibration||!plan.sourceDrawings?.length)return plan;
 const f=calibration.factor/(plan.sourceCalibration?.factor??1);if(f===1&&plan.sourceCalibration)return plan;
 const point=(p:Coordinate):Coordinate=>({...p,x:p.x*f,y:p.y*f});
 const metadata=(value:Record<string,string|number>|undefined)=>{
  if(typeof value?.sourceGeometry!=='string')return value;
  try{const g=JSON.parse(value.sourceGeometry);if(g.center)g.center=point(g.center);if(g.start)g.start=point(g.start);if(g.end)g.end=point(g.end);if(typeof g.radius==='number')g.radius*=f;if(typeof g.thickness==='number')g.thickness*=f;return {...value,sourceGeometry:JSON.stringify(g)};}catch{return value;}
 };
 const opening=<T extends ProjectPlan['openings'][number]>(o:T):T=>({...o,position:point(o.position),...(o.width!==undefined?{width:o.width*f}:{}),...(o.estimatedWidth!==undefined?{estimatedWidth:o.estimatedWidth*f}:{})});
 return {...plan,building:undefined,sourceCalibration:calibration,
  walls:plan.walls.map(w=>({...w,start:point(w.start),end:point(w.end),...(w.thickness!==undefined?{thickness:w.thickness*f}:{})})),
  doors:plan.doors.map(opening),windows:plan.windows.map(opening),openings:plan.openings.map(opening),
  rooms:plan.rooms.map(r=>({...r,position:point(r.position),polygon:r.polygon?.map(point),estimatedArea:r.estimatedArea===undefined?undefined:r.estimatedArea*f*f,dimensions:r.dimensions?{width:r.dimensions.width*f,height:r.dimensions.height*f}:undefined})),
  detectedElements:plan.detectedElements.map(e=>({...e,position:point(e.position),metadata:metadata(e.metadata)})),
  sourceDrawings:plan.sourceDrawings.map(d=>({...d,paths:d.paths.map(p=>p.map(point)),labels:d.labels?.map(l=>({...l,position:point(l.position),height:l.height*f}))})),
  dimensions:plan.dimensions?{width:plan.dimensions.width*f,height:plan.dimensions.height*f}:undefined,
 };
}
