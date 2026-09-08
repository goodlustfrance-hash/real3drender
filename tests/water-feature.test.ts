import test from 'node:test';
import { reconcileElementObservations } from '../src/lib/architecture/element-parser.ts';
import assert from 'node:assert/strict';
import { canonicalWaterFeature, validateWaterFeature } from '../src/lib/architecture/water-feature.ts';
import { waterFeatureGeometry } from '../src/lib/3d/water-feature-geometry.ts';
import type { SourceReference, SourceMeasurement } from '../src/lib/architecture/canonical-elements.ts';
const source:SourceReference={documentId:'terrace-document',page:2,documentType:'roof-plan',label:'Documented basin',confidence:1};
const outer=[{x:0,y:.3},{x:.3,y:0},{x:1.7,y:0},{x:2,y:.3},{x:2,y:1.7},{x:1.7,y:2},{x:.3,y:2},{x:0,y:1.7}];
const inner=outer.map(p=>({x:.2+p.x*.8,y:.2+p.y*.8}));
function feature(elevation:number,depth?:number){
 const sourceMeasurements:SourceMeasurement[]=[{property:'elevation',value:elevation,method:'view-dimension',unit:'m',source}];
 if(depth!==undefined)sourceMeasurements.push({property:'depth',value:depth,method:'element-dimension',unit:'m',source});
 return canonicalWaterFeature({id:'basin',label:'Basin',subtype:elevation?'jacuzzi':'swimming_pool',levelId:elevation?'roof':'ground',footprint:outer,waterContour:inner,sourceRefs:[source],sourceMeasurements,rim:{outer,sourceRefs:[source]}});
}
test('roof jacuzzi produces documentary polygon, raised 3D rim and support at its actual level',()=>{
 const extracted=feature(4.5);const [e]=reconcileElementObservations([{elementKey:extracted.id,type:'WaterFeature',label:extracted.label,source,measurements:extracted.sourceMeasurements,geometry:extracted.geometry,subtype:'jacuzzi',waterFeature:extracted.waterFeature}]);assert.ok(e.waterFeature);e.waterFeature!.support={footprint:[{x:-1,y:-1},{x:3,y:-1},{x:3,y:3},{x:-1,y:3}],elevation:4.5,thickness:.2,sourceRefs:[source]};
 const built=waterFeatureGeometry(e)!;assert.ok(built);assert.equal(built.elevation,4.5);assert.deepEqual(built.footprint,outer);
 const rim=built.parts.find(p=>p.kind==='rim')!;rim.geometry.computeBoundingBox();assert.ok(rim.geometry.boundingBox!.max.y>rim.geometry.boundingBox!.min.y);assert.ok(rim.geometry.getAttribute('position').count>20);
 const support=built.parts.find(p=>p.kind==='support')!;support.geometry.computeBoundingBox();assert.ok(Math.abs(support.geometry.boundingBox!.max.y-4.5)<1e-5);
 built.parts.forEach(p=>p.geometry.dispose());
});
test('ground swimming pool uses documented depth for basin walls and floor',()=>{
 const e=feature(0,1.4),built=waterFeatureGeometry(e)!;assert.equal(e.subtype,'swimming_pool');assert.equal(e.depth,1.4);
 const basin=built.parts.filter(p=>p.kind==='basin');assert.equal(basin.length,2);for(const p of basin){p.geometry.computeBoundingBox();assert.ok(Math.abs(p.geometry.boundingBox!.min.y+1.4)<1e-5);}
 built.parts.forEach(p=>p.geometry.dispose());
});
test('unknown depth does not hide an object or invent a basin floor',()=>{
 const e=feature(3.6),built=waterFeatureGeometry(e)!;assert.ok(built);assert.equal(e.depth,undefined);assert.equal(built.depthStatus,'unresolved');assert.ok(built.parts.some(p=>p.kind==='rim'));assert.ok(!built.parts.some(p=>p.kind==='basin'));
 assert.equal(validateWaterFeature(e,{geometry:true,visible:true}).status,'partially_reconstructed');
 built.parts.forEach(p=>p.geometry.dispose());
});
test('documented WaterFeature without renderer is missing and invisible geometry cannot be reconstructed',()=>{
 const e=feature(0,1);e.status='reconstructed';assert.equal(validateWaterFeature(e,{geometry:false,visible:false}).status,'missing');
 assert.equal(validateWaterFeature(e,{geometry:true,visible:false}).status,'partially_reconstructed');
 assert.equal(validateWaterFeature(e,{geometry:true,visible:true}).status,'reconstructed');
});
