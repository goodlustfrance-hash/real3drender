import type { Coordinate } from '../../types/index.ts';
import { canonicalizeElement, validFootprint, validSource, type CanonicalElement, type SourceReference, type SourceMeasurement } from './canonical-elements.ts';

export interface WaterFeatureDetails {
 depthStatus:'documented'|'unresolved';
 /** Documentary plan contours, in registered metres. */
 waterContour:Coordinate[];
 rim?:{outer:Coordinate[];sourceRefs:SourceReference[]};
 support?:{footprint:Coordinate[];elevation:number;thickness:number;sourceRefs:SourceReference[]};
}
export interface CanonicalWaterFeature extends CanonicalElement {
 type:'WaterFeature'; footprint:Coordinate[];position:Coordinate;elevation?:number;depth?:number;orientation:number;
}
export function canonicalWaterFeature(input:{id:string;label:string;subtype:'swimming_pool'|'jacuzzi'|'spa'|'ornamental_pool'|'unknown'|'unknown_water_feature';levelId?:string;footprint:Coordinate[];waterContour:Coordinate[];sourceRefs:SourceReference[];sourceMeasurements:SourceMeasurement[];rim?:WaterFeatureDetails['rim'];support?:WaterFeatureDetails['support']}) {
 const element=canonicalizeElement({id:input.id,type:'WaterFeature',subtype:input.subtype,label:input.label,levelId:input.levelId,geometry:{footprint:input.footprint},sourceRefs:input.sourceRefs,sourceMeasurements:input.sourceMeasurements,confidence:Math.min(...input.sourceRefs.map(s=>s.confidence))});
 const depthStatus=Number.isFinite(element.dimensions.depth)&&element.dimensions.depth>0?'documented':'unresolved';
 // A disagreement on optional depth must not erase a qualified position/footprint.
 if(element.status==='unresolved'&&input.sourceRefs.length&&input.sourceRefs.every(validSource)&&element.evidenceConflict.every(c=>c.decision!=='unresolved'||c.property==='depth'))element.status='canonicalized';
 const xs=input.footprint.map(p=>p.x),ys=input.footprint.map(p=>p.y);
 return {...element,type:'WaterFeature',footprint:input.footprint,position:{x:(Math.min(...xs)+Math.max(...xs))/2,y:(Math.min(...ys)+Math.max(...ys))/2},elevation:element.dimensions.elevation,depth:depthStatus==='documented'?element.dimensions.depth:undefined,orientation:input.sourceRefs.find(s=>s.orientation!==undefined)?.orientation??0,waterFeature:{depthStatus,waterContour:input.waterContour,rim:input.rim,support:input.support}} as CanonicalWaterFeature;
}
export function waterFeatureEligibility(e:CanonicalElement) {
 const w=e.waterFeature;
 if(e.type!=='WaterFeature'&&e.type!=='SwimmingPool')return false;
 if((e.status==='unresolved'||e.status==='requires_user_resolution'))return false;
 if(!w||!e.sourceRefs.length||!e.sourceRefs.every(validSource)||!Number.isFinite(e.dimensions.elevation)||!validFootprint(e.geometry?.footprint)||!validFootprint(w.waterContour))return false;
 if(e.evidenceConflict.some(c=>c.decision==='unresolved'&&c.property!=='depth'&&!(c.property==='elevation'&&e.userResolution)))return false;
 if(w.rim&&(!validFootprint(w.rim.outer)||!w.rim.sourceRefs.length||!w.rim.sourceRefs.every(validSource)))return false;
 if(w.support&&(!validFootprint(w.support.footprint)||!w.support.sourceRefs.length||!w.support.sourceRefs.every(validSource)||!Number.isFinite(w.support.elevation)||!Number.isFinite(w.support.thickness)||w.support.thickness<=0||Math.abs(w.support.elevation-e.dimensions.elevation)>1e-6))return false;
 return true;
}
/** Renderer evidence is separate from documentary confidence. A mesh ID alone is not visibility. */
export function validateWaterFeature(e:CanonicalElement,proof:{geometry:boolean;visible:boolean}) {
 if(!proof.geometry)return {status:'missing' as const,reason:'WaterFeature documenté sans géométrie rendue.'};
 if(!waterFeatureEligibility(e))return {status:'unresolved' as const,reason:'Emprise ou altitude non qualifiée.'};
 if(!proof.visible)return {status:'partially_reconstructed' as const,reason:'Visibilité du bassin non prouvée.'};
 return {status:e.waterFeature!.depthStatus==='unresolved'?'partially_reconstructed' as const:'reconstructed' as const,reason:e.waterFeature!.depthStatus==='unresolved'?'Bassin visible ; profondeur non documentée.':'Bassin et profondeur documentés, géométrie visible.'};
}
