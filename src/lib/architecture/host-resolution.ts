import { validFootprint, validSource, type CanonicalElement } from './canonical-elements.ts';
import type { Coordinate } from '../../types/index.ts';
export function containsPoint(p:Coordinate,polygon:Coordinate[]) {
 let inside=false;
 for(let i=0,j=polygon.length-1;i<polygon.length;j=i++){
  const a=polygon[j],b=polygon[i],cross=(p.x-a.x)*(b.y-a.y)-(p.y-a.y)*(b.x-a.x);
  if(Math.abs(cross)<1e-8&&p.x>=Math.min(a.x,b.x)-1e-8&&p.x<=Math.max(a.x,b.x)+1e-8&&p.y>=Math.min(a.y,b.y)-1e-8&&p.y<=Math.max(a.y,b.y)+1e-8)return true;
  if((a.y>p.y)!==(b.y>p.y)&&p.x<(b.x-a.x)*(p.y-a.y)/(b.y-a.y)+a.x)inside=!inside;
 }return inside;
}
function crosses(a:Coordinate,b:Coordinate,c:Coordinate,d:Coordinate) {
 const side=(p:Coordinate,q:Coordinate,r:Coordinate)=>(q.x-p.x)*(r.y-p.y)-(q.y-p.y)*(r.x-p.x);
 return side(a,b,c)*side(a,b,d)<-1e-12&&side(c,d,a)*side(c,d,b)<-1e-12;
}
function boundariesCross(a:Coordinate[],b:Coordinate[]) {
 return a.some((p,i)=>b.some((q,j)=>crosses(p,a[(i+1)%a.length],q,b[(j+1)%b.length])));
}
/** Vertex inclusion alone accepts concave gaps and holes enclosed by the object. */
export function supportedFootprint(footprint:Coordinate[],host:NonNullable<CanonicalElement['geometry']>) {
 if(!footprint.every(p=>containsPoint(p,host.footprint))||boundariesCross(footprint,host.footprint))return false;
 if(!footprint.every((p,i)=>{const q=footprint[(i+1)%footprint.length];return containsPoint({x:(p.x+q.x)/2,y:(p.y+q.y)/2},host.footprint);} ))return false;
 return !(host.holes??[]).some(hole=>!validFootprint(hole)||footprint.some(p=>containsPoint(p,hole))||hole.some(p=>containsPoint(p,footprint))||boundariesCross(footprint,hole));
}
/** A shared level is necessary: XY overlap alone must never move a roof object to terrain. */
export function resolveArchitecturalHost(element:CanonicalElement,hosts:CanonicalElement[]):CanonicalElement {
 if(!['WaterFeature','SwimmingPool','Planter','VegetationZone'].includes(element.type))return element;
 if(!validFootprint(element.geometry?.footprint))return element;
 if(element.evidenceConflict.some(c=>c.decision==='unresolved'&&c.property!=='depth'))return element;
 const candidates=hosts.filter(h=>['RoofTerrace','Roof','Slab','Floor','Terrain'].includes(h.type)&&h.id!==element.id&&h.levelId===element.levelId&&!!h.levelId&&h.status!=='unresolved'&&h.sourceRefs.length&&h.sourceRefs.every(validSource)&&validFootprint(h.geometry?.footprint)&&Number.isFinite(h.dimensions.elevation)&&supportedFootprint(element.geometry!.footprint,h.geometry!));
 const explicit=element.sourceMeasurements.some(m=>m.property==='elevation'&&['element-dimension','view-dimension','schedule'].includes(m.method));
 const matching=candidates.filter(h=>!explicit||Math.abs(h.dimensions.elevation-element.dimensions.elevation)<.001);
 if(matching.length!==1)return {...element,status:'unresolved',reason:matching.length?'Plusieurs supports compatibles ; association documentaire nécessaire.':'Aucun support de même niveau ne contient l’emprise documentée.'};
 const host=matching[0],elevation=explicit?element.dimensions.elevation:host.dimensions.elevation;
 return {...element,dimensions:{...element.dimensions,elevation},hostId:host.id,sourceRefs:[...element.sourceRefs,...host.sourceRefs.filter(s=>!element.sourceRefs.some(r=>r.documentId===s.documentId&&r.page===s.page))],status:'canonicalized',reason:explicit?'Altitude explicite et support réconciliés.':'Altitude héritée du support canonique documenté.'};
}
