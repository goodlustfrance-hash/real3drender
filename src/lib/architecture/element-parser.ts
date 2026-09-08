import { canonicalWaterFeature, type WaterFeatureDetails } from './water-feature.ts';
import { canonicalizeElement, type CanonicalElement, type ElementType, type SourceReference, type SourceMeasurement } from './canonical-elements.ts';
import type { ArchitecturalEvidence } from './completeness.ts';

const categoryTypes:Record<string,ElementType>={wall:'Wall',opening:'Opening',door:'Door',window:'Window',interior_stair:'Stair',exterior_stair:'ExteriorStair',terrace:'Terrace',roof:'Roof',parapet:'Parapet',guardrail:'Railing',pool:'WaterFeature',water_feature:'WaterFeature',boundary:'SiteBoundary',wood:'SurfaceFinish',stone:'SurfaceFinish',plaster:'SurfaceFinish',colour:'SurfaceFinish',planting:'Planter',vegetated:'VegetationZone',tree:'Tree',parking:'ParkingArea',path:'Path'};
/** Text mentions are not positioned geometry. Do not borrow coordinates from another page. */
export function elementsFromDocumentaryMentions(entries:ArchitecturalEvidence[]):CanonicalElement[]{
 return entries.map(entry=>{
  const type=categoryTypes[entry.category]??'SurfaceZone';
  const source:SourceReference={documentId:entry.source.documentId,page:entry.source.page,documentType:'unqualified',label:entry.label,confidence:0};
  const element=canonicalizeElement({id:entry.id,type,label:entry.label,sourceRefs:[source],sourceMeasurements:[],confidence:0,
   ...(type==='WaterFeature'?{subtype:/jacuzzi/i.test(entry.label)?'jacuzzi' as const:/spa/i.test(entry.label)?'spa' as const:/piscine/i.test(entry.label)?'swimming_pool' as const:'unknown_water_feature' as const}:{})});
  return {...element,status:'unresolved',reason:'Mention extraite ; identification de l’objet, emprise et niveaux à réconcilier.'};
 });
}
/** Measurements must be explicitly attributed to one element by the upstream parser/reviewer.
 * Nearby text alone is never enough to associate a height or a footprint. */
export function reconcileElementObservations(observations:Array<{elementKey:string;type:ElementType;label:string;source:SourceReference;measurements:SourceMeasurement[];geometry?:CanonicalElement['geometry'];levelId?:string;subtype?:CanonicalElement['subtype'];waterFeature?:Omit<WaterFeatureDetails,'depthStatus'>}>) {
 return [...new Set(observations.map(o=>o.elementKey))].map(id=>{
  const rows=observations.filter(o=>o.elementKey===id),first=rows[0];
  const shapes=rows.filter(r=>r.geometry);
  const geometryConflict=shapes.some(r=>JSON.stringify(r.geometry)!==JSON.stringify(shapes[0].geometry));
  const identityConflict=rows.some(r=>r.type!==first.type || r.levelId&&first.levelId&&r.levelId!==first.levelId || r.subtype&&first.subtype&&r.subtype!==first.subtype);
  const e=canonicalizeElement({id,type:first.type,label:first.label,levelId:first.levelId,subtype:first.subtype,sourceRefs:rows.map(r=>r.source),sourceMeasurements:rows.flatMap(r=>r.measurements),confidence:Math.min(...rows.map(r=>r.source.confidence)),geometry:geometryConflict?undefined:shapes[0]?.geometry});
  const waterRows=rows.filter(r=>r.waterFeature);
  if(!geometryConflict&&!identityConflict&&first.type==='WaterFeature'&&e.geometry&&waterRows.length){
   const detail=waterRows[0].waterFeature!;
   if(waterRows.some(r=>JSON.stringify(r.waterFeature)!==JSON.stringify(detail)))return {...e,status:'unresolved' as const,reason:'Contours de bassin incompatibles ; rapprochement documentaire nécessaire.'};
   return canonicalWaterFeature({id,label:first.label,subtype:first.subtype==='unknown_water_feature'? 'unknown':first.subtype??'unknown',levelId:first.levelId,footprint:e.geometry.footprint,waterContour:detail.waterContour,sourceRefs:e.sourceRefs,sourceMeasurements:e.sourceMeasurements,rim:detail.rim,support:detail.support});
  }
  return geometryConflict||identityConflict?{...e,status:'unresolved' as const,reason:'Emprises, types ou niveaux incompatibles pour le même élément ; rapprochement à résoudre.'}:e;
 });
}
