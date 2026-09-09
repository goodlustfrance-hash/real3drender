import { ShapeUtils, Vector2 } from 'three';
import type { Coordinate } from '../../types/index.ts';
const area=(p:Coordinate[])=>p.reduce((sum,a,i)=>{const b=p[(i+1)%p.length];return sum+a.x*b.y-b.x*a.y;},0)/2;
/** Subtract a convex, documented basin from a surface. The outside pieces retain its exact edges.
 * In particular a basin crossing a platform edge is not an invalid, partly-outside Shape hole. */
export function subtractSiteCutout(surface:Coordinate[],cutout:Coordinate[]):Coordinate[][] {
 if(surface.length<3||cutout.length<3)return [surface];
 if(Math.max(...surface.map(p=>p.x))<=Math.min(...cutout.map(p=>p.x))||Math.min(...surface.map(p=>p.x))>=Math.max(...cutout.map(p=>p.x))||Math.max(...surface.map(p=>p.y))<=Math.min(...cutout.map(p=>p.y))||Math.min(...surface.map(p=>p.y))>=Math.max(...cutout.map(p=>p.y)))return [surface];
 const sign=Math.sign(area(cutout));if(!sign)return [surface];
 const cross=(a:Coordinate,b:Coordinate,p:Coordinate)=>sign*((b.x-a.x)*(p.y-a.y)-(b.y-a.y)*(p.x-a.x));
 if(cutout.some((p,i)=>cross(p,cutout[(i+1)%cutout.length],cutout[(i+2)%cutout.length])< -1e-8)){
  const points=cutout.map(p=>new Vector2(p.x,p.y));
  const triangles=ShapeUtils.triangulateShape(points,[]).map(indices=>indices.map(i=>cutout[i]));
  return triangles.reduce((pieces,triangle)=>pieces.flatMap(piece=>subtractSiteCutout(piece,triangle)),[surface]);
 }
 const half=(poly:Coordinate[],a:Coordinate,b:Coordinate,inside:boolean)=>{
  const out:Coordinate[]=[];
  for(let i=0;i<poly.length;i++){
   const p=poly[i],q=poly[(i+1)%poly.length],dp=cross(a,b,p),dq=cross(a,b,q);
   const pin=inside?dp>=-1e-9:dp<=1e-9,qin=inside?dq>=-1e-9:dq<=1e-9;
   if(pin)out.push(p);
   if(pin!==qin&&Math.abs(dp-dq)>1e-12){const t=dp/(dp-dq);out.push({x:p.x+t*(q.x-p.x),y:p.y+t*(q.y-p.y)});}
  }
  return out;
 };
 let remaining=surface;const pieces:Coordinate[][]=[];
 for(let i=0;i<cutout.length&&remaining.length>=3;i++){
  const a=cutout[i],b=cutout[(i+1)%cutout.length],outside=half(remaining,a,b,false);
  if(outside.length>=3&&Math.abs(area(outside))>1e-8)pieces.push(outside);
  remaining=half(remaining,a,b,true);
 }
 return pieces;
}
export function sitePlatformPieces(surface:Coordinate[],cutouts:Coordinate[][]):Coordinate[][] {
 return cutouts.reduce((pieces,cutout)=>pieces.flatMap(piece=>subtractSiteCutout(piece,cutout)),[surface]);
}
