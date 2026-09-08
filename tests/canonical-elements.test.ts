import test from 'node:test';
import assert from 'node:assert/strict';
import { canonicalizeElement, reconcileMeasurements, assessCanonicalArchitecture, type ElementType, type SourceReference, type SourceMeasurement } from '../src/lib/architecture/canonical-elements.ts';
import { reconcileElementObservations, elementsFromDocumentaryMentions } from '../src/lib/architecture/element-parser.ts';
import { detectArchitecturalMentions } from '../src/lib/architecture/completeness.ts';
import { canonicalSurfaceGeometry } from '../src/lib/3d/canonical-surface-geometry.ts';
import { compareDocumentaryProjection } from '../src/lib/architecture/projection-validation.ts';
const source:SourceReference={documentId:'generic-roof',page:2,documentType:'roof-plan',label:'Bassin terrasse',levelId:'upper',confidence:.95};
const measurement=(property:string,value:number,method:SourceMeasurement['method']='element-dimension'):SourceMeasurement=>({property,value,unit:'m',method,source});
const footprint=[{x:2,y:3},{x:4,y:3},{x:4,y:5},{x:2,y:5}];
const element=(type:ElementType='WaterFeature')=>canonicalizeElement({id:'generic-object',type,label:'Documented element',sourceRefs:[source],sourceMeasurements:[measurement('elevation',4.5)],geometry:{footprint},confidence:.95});

test('specific dimensions beat vector estimates while equal-priority conflicts remain unresolved',()=>{
 const result=reconcileMeasurements([measurement('width',3.7,'vector'),measurement('width',4.1,'schedule'),measurement('width',4.1)]);
 assert.equal(result.dimensions.width,4.1);assert.equal(result.conflicts.length,1);assert.equal(result.conflicts[0].valueB,3.7);
 const conflict=reconcileMeasurements([measurement('height',7),measurement('height',7.05)]);
 assert.equal(conflict.dimensions.height,undefined);assert.equal(conflict.conflicts[0].decision,'unresolved');
 assert.equal(reconcileMeasurements([{...measurement('height',7),uncertainty:-1}]).dimensions.height,undefined);
});
test('cross-source reconciliation never merges different identities by proximity',()=>{
 const rows=[{elementKey:'pool',type:'WaterFeature' as const,label:'Bassin',source,measurements:[measurement('elevation',4.5)],geometry:{footprint}},
 {elementKey:'pool',type:'WaterFeature' as const,label:'Bassin',source:{...source,documentId:'section',page:3},measurements:[measurement('depth',.6,'view-dimension')]}];
 const [pool]=reconcileElementObservations(rows);assert.equal(pool.sourceRefs.length,2);assert.equal(pool.dimensions.depth,.6);
 assert.equal(reconcileElementObservations([...rows,{...rows[0],elementKey:'separate'}]).length,2);
 assert.equal(reconcileElementObservations([...rows,{...rows[0],geometry:{footprint:footprint.map(p=>({...p,x:p.x+1}))}}])[0].status,'unresolved');
});
test('pool, roof jacuzzi and planted surfaces produce actual geometry without invented depth',()=>{
 for(const type of ['WaterFeature','SwimmingPool','VegetationZone','Planter','RoofTerrace','Roof','Slab','Parapet','Terrace'] as ElementType[]){
  const e=element(type);const built=canonicalSurfaceGeometry(e)!;assert.ok(built);assert.ok(built.geometry.getAttribute('position').count>=4);
  built.geometry.computeBoundingBox();assert.equal(built.geometry.boundingBox!.min.y,4.5);assert.equal(built.geometry.boundingBox!.max.y,4.5);
  assert.deepEqual(built.projection,footprint);assert.equal(e.dimensions.depth,undefined);built.geometry.dispose();
 }
 const invalid={...element(),geometry:{footprint:[{x:0,y:0},{x:1,y:1},{x:2,y:2}]}};assert.equal(canonicalSurfaceGeometry(invalid),null);
 assert.equal(canonicalSurfaceGeometry({...element(),dimensions:{}}),null);
 assert.equal(canonicalSurfaceGeometry({...element(),status:'unresolved'}),null);
});
test('documented types without geometry remain missing, never 100 percent from extraction confidence',()=>{
 const types:ElementType[]=['Wall','Window','SlidingDoor','BayWindow','Opening','Door','Stair','ExteriorStair','RoofTerrace','Parapet','Railing','SwimmingPool','WaterFeature','Planter','VegetationZone','SiteBoundary','SurfaceFinish','SurfaceFinish','SurfaceFinish','Terrace'];
 const elements=types.map((type,i)=>({...element(type),id:`object-${i}`,confidence:1}));
 const result=assessCanonicalArchitecture({version:1,elements},[],[]);
 assert.equal(result.counts.documentedTotal,20);assert.equal(result.counts.missing,20);assert.equal(result.ready,false);
 const partial=assessCanonicalArchitecture({version:1,elements},[elements[0].id],[]);assert.equal(partial.counts.partial,1);assert.equal(partial.counts.missing,19);
 const surfaceOnly=assessCanonicalArchitecture({version:1,elements:[element()]},['generic-object'],['generic-object']);assert.equal(surfaceOnly.ready,false);assert.equal(surfaceOnly.counts.partial,1);
});
test('jacuzzi mention reaches canonical model as unresolved instead of disappearing',()=>{
 const mentions=detectArchitecturalMentions([{text:'Jacuzzi',x:20,y:30},{text:'Jardinière',x:40,y:50}],source.documentId,2);
 const objects=elementsFromDocumentaryMentions(mentions);assert.equal(objects.length,2);assert.equal(objects[0].subtype,'jacuzzi');
 for(const e of objects){assert.equal(e.status,'unresolved');assert.equal(e.geometry,undefined);assert.equal(canonicalSurfaceGeometry(e),null);}
});
test('orthographic contour validation rejects shifted pool and changed footprint, ignores appearance',()=>{
 const reference={elementId:'pool',category:'water',source,frameId:'top-metres',contour:footprint};
 assert.equal(compareDocumentaryProjection(reference,{frameId:'top-metres',contour:footprint},.05).status,'matched');
 const moved=compareDocumentaryProjection(reference,{frameId:'top-metres',contour:footprint.map(p=>({...p,x:p.x+.4}))},.05);
 assert.equal(moved.status,'diverged');assert.ok(Math.abs(moved.errorMetres!-.4)<1e-6);
 assert.equal(compareDocumentaryProjection(reference,undefined,.05).status,'missing');
 assert.equal(compareDocumentaryProjection(reference,{frameId:'unregistered',contour:footprint},.05).status,'unresolved');
});
