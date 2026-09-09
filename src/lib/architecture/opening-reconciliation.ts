import type { Coordinate, Opening, ProjectPlan, Wall } from '../../types/index.ts';
import { reconcileMeasurements, validSource, type SourceReference, type SourceMeasurement, type EvidenceConflict } from './canonical-elements.ts';
import type { JoineryItem } from './menuiserie-schedule.ts';

export interface OpeningEvidence {
 sourceRefs:SourceReference[]; sourceMeasurements:SourceMeasurement[];
 /** Registered plan centre/axis, in plan units; never inferred from the facade camera. */
 axis?:{start:Coordinate;end:Coordinate};
 parts:Array<{id:string;sill:number;height:number;width?:number;offsetX?:number;leaves?:number;operation?:string}>;
 /** Masonry returns explicitly bounded by plan dimensions, in metres in the aperture frame. */
 jambs?:Array<{side:'left'|'right';width:number;depth:number;normalOffset:number;height:number;sourceRefs:SourceReference[]}>;
}
/** Called by the existing plan/schedule matcher. Only explicit reference matches supply this
 * evidence; ambiguous width-only matches keep the existing unresolved path. */
export function openingEvidenceFromSchedule(opening:Opening,item:JoineryItem,planSource:SourceReference,unit:ProjectPlan['unit']):OpeningEvidence|undefined {
 if(!item.documentId||item.sill===null||item.lintel===null||!validSource(planSource))return undefined;
 if(item.composed&&(!item.stacked||item.parts.some(p=>p.sill===undefined)))return undefined;
 const schedule:SourceReference={documentId:item.documentId,page:item.page,documentType:'schedule',label:item.reference,confidence:item.confidence};
 const measurement=(property:string,value:number):SourceMeasurement=>({property,value,unit:'m',method:'schedule',source:schedule});
 const scale=unit==='m'?1:unit==='cm'?.01:.001;
 return {sourceRefs:[planSource,schedule],sourceMeasurements:[measurement('width',item.width),measurement('height',item.height),measurement('sill',item.sill),measurement('lintel',item.lintel),...(opening.width!==undefined?[{property:'width',value:opening.width*scale,unit:'m' as const,method:'vector' as const,source:planSource}]:[])],parts:item.composed?item.parts.map((p,i)=>({id:`component-${i}`,sill:p.sill!,height:p.height,leaves:p.leaves,operation:p.operation})):[{id:'single',sill:item.sill,height:item.height,leaves:item.leaves??undefined,operation:item.operation??undefined}]};
}
export interface ResolvedOpening {
 id:string; source:Opening; width:number;height:number;sill:number;lintel:number;
 centre:Coordinate; direction:Coordinate; baseZ:number; parts:OpeningEvidence['parts'];
 sourceRefs:SourceReference[]; sourceMeasurements:SourceMeasurement[]; evidenceConflict:EvidenceConflict[];
 status:'canonicalized'|'unresolved';reason:string;confidence:number;
}
export function resolveOpening(opening:Opening,plan:ProjectPlan):ResolvedOpening|null {
 const e=opening.documentaryOpening;if(!e)return null;
 const {dimensions:d,conflicts}=reconcileMeasurements(e.sourceMeasurements);
 const level=plan.levels.find(l=>l.id===opening.levelId);
 const host=plan.walls.find(w=>w.id===opening.hostWallId);
 const axis=e.axis??(host?{start:{x:opening.position.x-(host.end.x-host.start.x)/2,y:opening.position.y-(host.end.y-host.start.y)/2},end:{x:opening.position.x+(host.end.x-host.start.x)/2,y:opening.position.y+(host.end.y-host.start.y)/2}}:{start:{x:NaN,y:NaN},end:{x:NaN,y:NaN}});
 const length=Math.hypot(axis.end.x-axis.start.x,axis.end.y-axis.start.y);
 const parts=[...e.parts].sort((a,b)=>a.sill-b.sill);
 const rectangles=parts.map(p=>({left:p.offsetX??0,right:(p.offsetX??0)+(p.width??d.width),bottom:p.sill,top:p.sill+p.height}));
 const validParts=parts.length>0&&parts.every((p,i)=>{const b=rectangles[i];return [b.left,b.right,b.bottom,b.top].every(Number.isFinite)&&b.left>=0&&b.right>b.left&&b.right<=d.width+1e-6&&b.bottom>=d.sill&&b.top>b.bottom&&b.top<=d.lintel+1e-6&&(p.leaves===undefined||Number.isInteger(p.leaves)&&p.leaves>0&&p.leaves<=8);})&&rectangles.every((a,i)=>rectangles.slice(i+1).every(b=>Math.min(a.right,b.right)-Math.max(a.left,b.left)<=1e-6||Math.min(a.top,b.top)-Math.max(a.bottom,b.bottom)<=1e-6))&&Math.abs(rectangles.reduce((area,b)=>area+(b.right-b.left)*(b.top-b.bottom),0)-d.width*d.height)<1e-6;

 const qualified=!!level&&e.sourceRefs.length>=2&&new Set(e.sourceRefs.map(s=>`${s.documentId}:${s.page}`)).size>=2&&e.sourceRefs.every(validSource)&&Number.isFinite(length)&&length>0&&[axis.start.x,axis.start.y,axis.end.x,axis.end.y].every(Number.isFinite)&&d.width>0&&d.height>0&&d.sill>=0&&Math.abs(d.sill+d.height-d.lintel)<1e-6&&validParts&&!conflicts.some(c=>c.decision==='unresolved');
 return {id:opening.id,source:opening,width:d.width,height:d.height,sill:d.sill,lintel:d.lintel,centre:{x:(axis.start.x+axis.end.x)/2,y:(axis.start.y+axis.end.y)/2},direction:{x:(axis.end.x-axis.start.x)/length,y:(axis.end.y-axis.start.y)/length},baseZ:level?level.elevationZ*(level.unit==='m'?1:level.unit==='cm'?.01:.001):0,parts,sourceRefs:e.sourceRefs,sourceMeasurements:e.sourceMeasurements,evidenceConflict:conflicts,status:qualified?'canonicalized':'unresolved',reason:qualified?'Dimensions et composition réconciliées ; contrôle des intersections hôtes requis.':Number.isFinite(d.sill+d.height-d.lintel)&&Math.abs(d.sill+d.height-d.lintel)>1e-6?`Allège ${d.sill.toFixed(2)} m + hauteur ${d.height.toFixed(2)} m incompatibles avec le linteau ${d.lintel.toFixed(2)} m. Confirmer ces cotes dans la nomenclature avant découpe.`:'Cotes, composition, repère ou provenance incomplets/incompatibles.',confidence:Math.min(...e.sourceRefs.map(s=>s.confidence))};
}
export function resolvedPlanOpenings(plan:ProjectPlan):ResolvedOpening[]{return [...plan.doors,...plan.windows,...plan.openings].flatMap(o=>{const r=resolveOpening(o,plan);return r?[r]:[];});}

/** Intersect the one physical aperture with aligned wall bands, including other levels.
 * Clipping describes the wall subtraction only: it never changes the canonical joinery. */
export function openingIntersection(r:ResolvedOpening,wall:Wall,plan:ProjectPlan):Opening|null {
 if(r.status!=='canonicalized')return null;
 const scale=plan.unit==='m'?1:plan.unit==='cm'?.01:.001;
 const dx=wall.end.x-wall.start.x,dy=wall.end.y-wall.start.y,length=Math.hypot(dx,dy);if(!length)return null;
 const ux=dx/length,uy=dy/length;
 if(Math.abs(ux*r.direction.y-uy*r.direction.x)>1e-5)return null;
 const perpendicular=Math.abs((r.centre.x-wall.start.x)*uy-(r.centre.y-wall.start.y)*ux);
 if(wall.thickness===undefined||perpendicular>wall.thickness/2+1e-6)return null;
 const centre=(r.centre.x-wall.start.x)*ux+(r.centre.y-wall.start.y)*uy;
 const left=Math.max(0,centre-r.width/scale/2),right=Math.min(length,centre+r.width/scale/2);
 const level=plan.levels.find(l=>l.id===wall.levelId);if(!level)return null;
 const bottom=level.elevationZ*(level.unit==='m'?1:level.unit==='cm'?.01:.001)+wall.baseElevationZ*scale;
 const low=Math.max(bottom,r.baseZ+r.sill),high=Math.min(bottom+wall.height*scale,r.baseZ+r.lintel);
 if(right-left<1e-6||high-low<1e-6)return null;
 return {...r.source,documentaryOpening:undefined,hostBindings:undefined,hostWallId:wall.id,levelId:wall.levelId,width:right-left,height:(high-low)/scale,elevationZ:(low-bottom)/scale,positionOnWall:(left+right)/2/length,position:{x:wall.start.x+ux*(left+right)/2,y:wall.start.y+uy*(left+right)/2},heightStatus:'known',suppressJoinery:true};
}
