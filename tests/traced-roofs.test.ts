import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {readPlanRoofTrace} from '../src/lib/plan-import/roof-traces.ts';
import {readAltitudeMarks} from '../src/lib/architecture/document-marks.ts';
import {readFlatRoofLines,resolveTracedRoofs} from '../src/lib/architecture/traced-roofs.ts';
import {pitchedRoofGeometry,roofRidgeHeight} from '../src/lib/3d/cad-roof-geometry.ts';
import {documentedRoofFor} from '../src/lib/3d/roof.ts';
const f=JSON.parse(readFileSync(new URL('./fixtures/dimensioned-plan-evidence.json',import.meta.url),'utf8'));
const trace=readPlanRoofTrace(f.page,.02645833333333333,2)!;
const marks=readAltitudeMarks({texts:f.facades.texts,documentId:'facades',documentName:'Façades',page:4});
const flats=readFlatRoofLines(f.facades,.035277777777777776,'facades',4);
const resolve=()=>resolveTracedRoofs(f.plan,trace,marks,flats);
test('recover three closed roof planes, stepped outline and real ridge, deduplicating overprinted colour',()=>{
 assert.ok(trace);assert.equal(trace.panes.length,3);assert.equal(trace.outline.length,7);
 assert.ok(Math.abs(trace.ridge[0].y-9.39986)<.001);
 assert.equal(readPlanRoofTrace({...f.page,segments:[]},.02645833333333333,2),null);
 assert.equal(readPlanRoofTrace({...f.page,segments:f.page.segments.filter((s:{ax:number;bx:number})=>s.ax<900&&s.bx<900)},.02645833333333333,2),null);
});
test('flat garage is separate from the three sloping planes; no wall or room moved',()=>{
 const plan=resolve();assert.equal(plan.cadRoofs?.length,2);assert.deepEqual(plan.walls,f.plan.walls);assert.deepEqual(plan.rooms,f.plan.rooms);
 const [roof,garage]=plan.cadRoofs!;assert.equal(roof.panes?.length,3);assert.equal(garage.kind,'flat');assert.equal(garage.elevationZ+garage.thickness,2.73);
 const xs=garage.outline.map(p=>p.x),ys=garage.outline.map(p=>p.y);assert.ok(Math.abs(Math.max(...xs)-Math.min(...xs)-3.3)<.01);assert.ok(Math.abs(Math.max(...ys)-Math.min(...ys)-8)<.01);
 assert.equal(roofRidgeHeight(roof,'m')+roof.elevationZ,4.37);
 assert.equal(documentedRoofFor(plan.walls,plan.levels[0].id,0,plan.documentedRoof,{roof:null}),null,'no bounding-box roof over the garage');
});
test('concave rear roof triangulation respects the terrace cutout and all source altitudes',()=>{
 const roof=resolve().cadRoofs![0], geometry=pitchedRoofGeometry(roof,'m');
 let triangleArea=0;
 for(let i=0;i<geometry.indices.length;i+=3){const [a,b,c]=geometry.indices.slice(i,i+3).map(k=>({x:geometry.positions[k*3],y:geometry.positions[k*3+2]}));triangleArea+=Math.abs((b.x-a.x)*(c.y-a.y)-(b.y-a.y)*(c.x-a.x))/2;}
 // Plan XY becomes world XZ: the exterior roof normal must point up for correct light/shadow bias.
 for(let i=0;i<geometry.indices.length;i+=3){const [a,b,c]=geometry.indices.slice(i,i+3).map(k=>({x:geometry.positions[k*3],z:geometry.positions[k*3+2]}));assert((b.z-a.z)*(c.x-a.x)-(b.x-a.x)*(c.z-a.z)>0);}
 assert.ok(Math.abs(triangleArea-roof.areaM2)<.002);
 const z=geometry.positions.filter((_,i)=>i%3===1);assert.equal(Math.max(...z),4.37);assert.equal(Math.min(...z),2.73);
 assert.ok(z.some(z=>z>3.16&&z<3.21));
});
test('missing annex proof, contradictory elevations or multiple levels never produce a guessed compound roof',()=>{
 assert.equal(resolveTracedRoofs(f.plan,trace,marks,[]),f.plan);
 assert.equal(resolveTracedRoofs(f.plan,trace,marks.filter(m=>m.altitude!==3.16),flats),f.plan);
 const multi={...f.plan,levels:[...f.plan.levels,{...f.plan.levels[0],id:'upper'}]};assert.equal(resolveTracedRoofs(multi,trace,marks,flats),multi);
 assert.deepEqual(resolveTracedRoofs(resolve(),trace,marks,flats),resolve());
});
