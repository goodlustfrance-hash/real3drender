import type { Coordinate } from '../../types/index.ts';

export const ELEMENT_TYPES = ['Project','Building','Level','Terrain','Wall','Slab','Floor','Ceiling','Roof','RoofTerrace','Parapet','Opening','Window','Door','SlidingDoor','BayWindow','FacadeSpan','Stair','ExteriorStair','Ramp','Railing','Terrace','Balcony','SwimmingPool','WaterFeature','Planter','VegetationZone','Tree','SiteBoundary','Gate','Path','Driveway','ParkingArea','SurfaceZone','SurfaceFinish','FurnitureElement'] as const;
export type ElementType = typeof ELEMENT_TYPES[number];
export type ElementStatus = 'requires_user_resolution'|'user_resolved'|'documented'|'canonicalized'|'reconstructed'|'partially_reconstructed'|'unresolved'|'missing';
export interface SourceReference { documentId:string; page:number; documentType:string; sha256?:string; label:string; scale?:number; orientation?:number; levelId?:string; confidence:number }
export type MeasurementMethod = 'element-dimension'|'schedule'|'view-dimension'|'vector'|'graphic'|'estimate';
export interface SourceMeasurement { property:string; value:number; unit:'m'; method:MeasurementMethod; source:SourceReference; uncertainty?:number }
export interface EvidenceConflict { property:string; sourceA:SourceReference; valueA:number; sourceB:SourceReference; valueB:number; decision:'higher-priority'|'unresolved'; reason:string }
export interface CanonicalElement {
 id:string; type:ElementType; label:string; levelId?:string; hostId?:string;
 /** Source mentions explicitly reconciled into this object; never matched by a project name. */
 sourceEvidenceIds?:string[];
 userResolution?:{provenance?:'user_confirmation';actor:string;confirmedAt:string;hostId:string;elevation:number;hostSources:SourceReference[];hostPreviousElevation?:number;previousStatus:ElementStatus;previousDimensions:Record<string,number>;previousConflicts:EvidenceConflict[];previousResolution?:CanonicalElement["userResolution"]};
 geometry?:{ footprint:Coordinate[]; holes?:Coordinate[][] };
 dimensions:Record<string,number>; sourceRefs:SourceReference[]; sourceMeasurements:SourceMeasurement[];
 confidence:number; status:ElementStatus; evidenceConflict:EvidenceConflict[]; reason:string;
 subtype?:'swimming_pool'|'jacuzzi'|'spa'|'ornamental_pool'|'unknown'|'unknown_water_feature';
 waterFeature?:import('./water-feature').WaterFeatureDetails;
 /** Geometry is in metres. Presentation choices never become source measurements. */
 presentation?:{ material?:string };
}
export interface CanonicalArchitecture { version:1; elements:CanonicalElement[] }
const priority:Record<MeasurementMethod,number> = {'element-dimension':0,schedule:1,'view-dimension':2,vector:3,graphic:4,estimate:5};
export const validSource = (s:SourceReference) => !!s?.documentId && Number.isInteger(s.page) && s.page>0 && !!s.label && !!s.documentType && Number.isFinite(s.confidence) && s.confidence>=0 && s.confidence<=1;
export function reconcileMeasurements(measurements:SourceMeasurement[]) {
 const dimensions:Record<string,number>={}; const conflicts:EvidenceConflict[]=[];
 const valid=measurements.filter(m=>validSource(m.source)&&m.unit==='m'&&Number.isFinite(m.value)&&m.method in priority && (m.uncertainty===undefined || Number.isFinite(m.uncertainty)&&m.uncertainty>=0));
 for(const property of new Set(valid.map(m=>m.property))){
  const candidates=valid.filter(m=>m.property===property).sort((a,b)=>priority[a.method]-priority[b.method]);
  const best=candidates[0]; let unresolved=false;
  for(const other of candidates.slice(1)){
   if(Math.abs(best.value-other.value)<=(best.uncertainty??0)+(other.uncertainty??0)+1e-9) continue;
   const equal=priority[best.method]===priority[other.method]; unresolved ||= equal;
   conflicts.push({property,sourceA:best.source,valueA:best.value,sourceB:other.source,valueB:other.value,decision:equal?'unresolved':'higher-priority',reason:equal?'Cotes de même priorité incompatibles ; décision documentaire nécessaire.':`${best.method} prioritaire sur ${other.method} ; les deux mesures sont conservées.`});
  }
  if(!unresolved) dimensions[property]=best.value;
 }
 return {dimensions,conflicts};
}
export function canonicalizeElement(input:Omit<CanonicalElement,'dimensions'|'evidenceConflict'|'status'|'reason'>):CanonicalElement {
 const {dimensions,conflicts}=reconcileMeasurements(input.sourceMeasurements);
 const qualified=input.sourceRefs.length>0&&input.sourceRefs.every(validSource);
 const unresolved=!qualified||conflicts.some(c=>c.decision==='unresolved');
 return {...input,dimensions,evidenceConflict:conflicts,status:unresolved?'unresolved':'canonicalized',reason:unresolved?'Provenance incomplète ou conflit documentaire non résolu.':'Mesures réconciliées ; reconstruction et visibilité restent à contrôler.'};
}

/** A valid footprint has nonzero area; a list of finite points alone is insufficient. */
export function validFootprint(points:Coordinate[]|undefined):boolean {
 if(!points||points.length<3||!points.every(p=>Number.isFinite(p.x)&&Number.isFinite(p.y))) return false;
 return Math.abs(points.reduce((a,p,i)=>{const q=points[(i+1)%points.length];return a+p.x*q.y-q.x*p.y;},0))>1e-8;
}
export function canonicalSurfaceEligibility(e:CanonicalElement):{eligible:boolean;reason:string} {
 if(!['WaterFeature','SwimmingPool','VegetationZone','RoofTerrace','Roof','Slab','Floor','Terrace','SurfaceZone','Planter','Parapet'].includes(e.type)) return {eligible:false,reason:'Adaptateur géométrique non disponible pour ce type.'};
 if(e.status==='unresolved'||e.evidenceConflict.some(c=>c.decision==='unresolved')) return {eligible:false,reason:'Conflit documentaire non résolu.'};
 if(!e.sourceRefs.length||!e.sourceRefs.every(validSource)||!validFootprint(e.geometry?.footprint)||!Number.isFinite(e.dimensions.elevation)) return {eligible:false,reason:'Emprise, altitude ou provenance non qualifiée.'};
 if(e.geometry?.holes?.length) return {eligible:false,reason:'Validation des trémies et de leur inclusion nécessaire.'};
 if(e.dimensions.depth!==undefined && !(e.dimensions.depth>0)) return {eligible:false,reason:'Profondeur invalide.'};
 return {eligible:true,reason:'Emprise et altitude documentées ; profondeur absente conservée inconnue.'};
}

export function assessCanonicalArchitecture(architecture:CanonicalArchitecture, geometryIds:readonly string[], visibleIds:readonly string[], completeGeometryIds:readonly string[] = []) {
 const geometry=new Set(geometryIds),visible=new Set(visibleIds),complete=new Set(completeGeometryIds);
 const elements=architecture.elements.map(e=>{
  if(e.status==='unresolved'||e.evidenceConflict.some(c=>c.decision==='unresolved')) return {...e,status:'unresolved' as const};
  if(!geometry.has(e.id)) return {...e,status:'missing' as const,reason:'Élément documenté absent de la géométrie contrôlée.'};
  if(!complete.has(e.id)) return {...e,status:'partially_reconstructed' as const,reason:'Présence géométrique prouvée ; complétude de l’objet non validée.'};
  if(!visible.has(e.id)) return {...e,status:'partially_reconstructed' as const,reason:'Géométrie présente ; visibilité non prouvée dans les vues contrôlées.'};
  return {...e,status:'reconstructed' as const,reason:'Géométrie et visibilité contrôlées.'};
 });
 const counts={documentedTotal:elements.length,reconstructed:0,partial:0,unresolved:0,missing:0};
 for(const e of elements){if(e.status==='partially_reconstructed')counts.partial++;else if(e.status==='reconstructed')counts.reconstructed++;else if(e.status==='unresolved')counts.unresolved++;else counts.missing++;}
 return {elements,counts,ready:elements.length>0&&counts.reconstructed===elements.length};
}
