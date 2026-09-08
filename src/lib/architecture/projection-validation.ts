import type { Coordinate } from '../../types/index.ts';
import type { SourceReference } from './canonical-elements.ts';
import { validSource } from './canonical-elements.ts';

export interface DocumentaryProjection { elementId:string; category:string; source:SourceReference; frameId:string; contour:Coordinate[] }
const distance=(p:Coordinate,a:Coordinate,b:Coordinate)=>{
 const dx=b.x-a.x,dy=b.y-a.y,l=dx*dx+dy*dy;
 const t=l?Math.max(0,Math.min(1,((p.x-a.x)*dx+(p.y-a.y)*dy)/l)):0;
 return Math.hypot(p.x-a.x-t*dx,p.y-a.y-t*dy);
};
function sample(contour:Coordinate[],step:number){
 const points:Coordinate[]=[];
 contour.forEach((a,i)=>{const b=contour[(i+1)%contour.length];const n=Math.max(1,Math.ceil(Math.hypot(b.x-a.x,b.y-a.y)/step));for(let j=0;j<n;j++)points.push({x:a.x+(b.x-a.x)*j/n,y:a.y+(b.y-a.y)*j/n});});return points;
}
/** Registered orthographic contours in metres, not RGB similarity. The sampling error is
 * bounded by the declared step; this is not a facade detector or an image-based verdict. */
export function compareDocumentaryProjection(source:DocumentaryProjection,model:{frameId:string;contour:Coordinate[]}|undefined,toleranceMetres:number,sampleStepMetres=.02){
 const valid=(p:Coordinate[])=>p.length>=3&&p.length<=2048&&p.every(v=>Number.isFinite(v.x)&&Number.isFinite(v.y));
 if(!validSource(source.source)||!valid(source.contour)||!source.frameId||!Number.isFinite(toleranceMetres)||toleranceMetres<0||!Number.isFinite(sampleStepMetres)||sampleStepMetres<=0)return {status:'unresolved' as const,errorMetres:null};
 if(!model)return {status:'missing' as const,errorMetres:null};
 if(model.frameId!==source.frameId||!valid(model.contour))return {status:'unresolved' as const,errorMetres:null};
 // Bound work on malformed/unbounded geometry instead of blocking the UI indefinitely.
 const perimeter=(p:Coordinate[])=>p.reduce((n,a,i)=>n+Math.hypot(a.x-p[(i+1)%p.length].x,a.y-p[(i+1)%p.length].y),0);
 if((perimeter(source.contour)+perimeter(model.contour))/sampleStepMetres>100000)return {status:'unresolved' as const,errorMetres:null};
 const directed=(a:Coordinate[],b:Coordinate[])=>sample(a,sampleStepMetres).reduce((max,p)=>Math.max(max,Math.min(...b.map((v,i)=>distance(p,v,b[(i+1)%b.length])))),0);
 const errorMetres=Math.max(directed(source.contour,model.contour),directed(model.contour,source.contour));
 return {status:errorMetres>toleranceMetres?'diverged' as const:errorMetres+sampleStepMetres<=toleranceMetres?'matched' as const:'review' as const,errorMetres,samplingBoundMetres:sampleStepMetres};
}
