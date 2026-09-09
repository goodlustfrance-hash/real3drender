import test from 'node:test';
import assert from 'node:assert/strict';
import type { ProjectPlan, Opening } from '../src/types/index.ts';
import type { SourceMeasurement, SourceReference } from '../src/lib/architecture/canonical-elements.ts';
import { resolveOpening } from '../src/lib/architecture/opening-reconciliation.ts';
import { buildSceneModel } from '../src/lib/3d/scene-model.ts';
import { segmentWallWithOpenings, openingWallFillers } from '../src/lib/3d/geometry.ts';
import { validateReconciledOpenings, compareFacadeOpenings } from '../src/lib/architecture/facade-opening-check.ts';
import { buildArchitecturalCompleteness } from '../src/lib/architecture/completeness.ts';
import { applyJoinery } from '../src/lib/architecture/plan-enrichment.ts';
const planSource:SourceReference={documentId:'floor-document',page:1,documentType:'plan',label:'Opening dimension',confidence:1};
const scheduleSource:SourceReference={...planSource,documentId:'joinery-document',documentType:'schedule'};
const m=(property:string,value:number,method:SourceMeasurement['method']='schedule'):SourceMeasurement=>({property,value,method,unit:'m',source:method==='schedule'?scheduleSource:planSource});
function fixture():ProjectPlan {
 const opening:Opening={id:'aperture',type:'window',hostWallId:'wall',levelId:'ground',position:{x:4,y:0},positionOnWall:.5,width:2,height:2,elevationZ:0,heightStatus:'known',confidence:1,joinery:{reference:'generic',kind:'baie',method:'reference-mark',documentId:'joinery-document',page:1,confidence:1,leaves:2},documentaryOpening:{sourceRefs:[planSource,scheduleSource],sourceMeasurements:[m('width',2),m('height',2),m('sill',0),m('lintel',2)],axis:{start:{x:3,y:0},end:{x:5,y:0}},parts:[{id:'lower',sill:0,height:2,leaves:2}]}};
 return {schemaVersion:'1.0',unit:'m',coordinateSystem:{unit:'m',origin:{x:0,y:0},axisX:{x:1,y:0},axisY:{x:0,y:1},positiveX:'right',positiveY:'down',documentOrientation:'landscape'},levels:[{id:'ground',name:'Ground',index:0,elevationZ:0,height:3,unit:'m'}],walls:[{id:'wall',start:{x:0,y:0},end:{x:8,y:0},height:3,thickness:.2,thicknessStatus:'known',baseElevationZ:0,levelId:'ground',confidence:1}],windows:[opening as any],doors:[],openings:[],stairs:[],rooms:[],detectedElements:[],confidence:1} as ProjectPlan;
}
test('simple qualified bay subtracts masonry and reserves joinery for its canonical dimensions',()=>{
 const p=fixture(),view=buildSceneModel(p)[0].walls[0],cut=segmentWallWithOpenings(view.wall,view.openings);
 assert.equal(cut.validOpenings.length,1);assert.equal(cut.validOpenings[0].width,2);
 assert.ok(cut.segments.every(s=>s.end.x<=3||s.start.x>=5));
 const fillers=openingWallFillers(cut.validOpenings[0],3);assert.equal(fillers.length,1);assert.equal(fillers[0].elevationZ,2);
 assert.equal(view.openings[0].suppressJoinery,true);assert.equal(validateReconciledOpenings(p)[0].status,'cut_present');
});
test('composed aperture crosses level boundaries while preserving documentary subdivisions',()=>{
 const p=fixture(),o=p.windows[0],e=o.documentaryOpening!;
 e.sourceMeasurements=[m('width',2),m('height',6),m('sill',0),m('lintel',6)];e.parts=[{id:'sliding',sill:0,height:2,leaves:2},{id:'fixed',sill:2,height:4,leaves:4}];
 p.levels.push({id:'upper',name:'Upper',index:1,elevationZ:3,height:3.5,unit:'m'});p.walls.push({...p.walls[0],id:'upper-wall',levelId:'upper',height:3.5});
 const resolved=resolveOpening(o,p)!;assert.equal(resolved.height,6);assert.deepEqual(resolved.parts.map(x=>x.height),[2,4]);
 const cuts=buildSceneModel(p).flatMap(l=>l.walls.flatMap(v=>segmentWallWithOpenings(v.wall,v.openings).validOpenings));assert.deepEqual(cuts.map(c=>c.height),[3,3]);assert.equal(validateReconciledOpenings(p)[0].hostIds.length,2);
 const check=compareFacadeOpenings(p,[{id:'observation',openingId:o.id,source:{documentId:'facade',page:2},widthMetres:2,heightMetres:6}])[0];assert.equal(check.heightErrorMetres,0);
 e.parts=[{id:'left',sill:0,height:6,width:.8,offsetX:0},{id:'right',sill:0,height:6,width:1.2,offsetX:.8}];assert.equal(resolveOpening(o,p)!.status,'canonicalized');
 e.parts[1].offsetX=.7;assert.equal(resolveOpening(o,p)!.status,'unresolved');
});
test('schedule width overrides extracted width without clipping the full joinery to a short host',()=>{
 const p=fixture(),o=p.windows[0];o.documentaryOpening!.sourceMeasurements.push(m('width',3.7,'vector'));o.documentaryOpening!.sourceMeasurements[0]=m('width',4.1);
 p.walls[0].end.x=5.8;
 const r=resolveOpening(o,p)!;assert.equal(r.width,4.1);assert.equal(r.evidenceConflict[0].decision,'higher-priority');
 assert.equal(validateReconciledOpenings(p)[0].status,'cut_present');assert.equal(o.width,2);
 const raw=fixture();raw.openings=[{...raw.windows[0],type:'opening',documentaryOpening:undefined}];raw.windows=[];
 const enriched=applyJoinery(raw,[{levelId:'ground',documentId:planSource.documentId,ceilings:[],voidDeclared:false,
  matches:[{openingId:'aperture',reference:'generic',method:'reference-mark',confidence:1,distance:0,widthDelta:2.1,documentId:planSource.documentId,page:1,warnings:[]}],
  items:[{documentId:scheduleSource.documentId,reference:'generic',kind:'baie',level:'0',structure:null,width:4.1,height:2,sill:0,lintel:2,material:null,operation:'Sliding',leaves:2,composed:false,stacked:false,parts:[{width:4.1,height:2,sill:0}],page:1,confidence:1,issues:[]}]}]);
 assert.equal(resolveOpening(enriched.windows[0],enriched)!.width,4.1);assert.equal(validateReconciledOpenings(enriched)[0].status,'cut_present');
});
test('documented bay with no real host subtraction is missing, never reconstructed',()=>{
 const p=fixture();p.walls[0].start.y=2;p.walls[0].end.y=2;
 assert.equal(validateReconciledOpenings(p)[0].status,'missing');
 const report=buildArchitecturalCompleteness(p,[{id:'evidence',category:'window',label:'Bay',source:{documentId:'facade',page:1},state:'reconstructed',reason:'Documented aperture',entityIds:['aperture'],classification:'geometry'}]);
 assert.equal(report.entries[0].state,'missing');assert.equal(report.ready,false);
});
test('same-priority conflict refuses cutting; lower-priority facade measurement remains traceable',()=>{
 const p=fixture(),o=p.windows[0];o.documentaryOpening!.sourceMeasurements.push(m('height',2.05));
 assert.equal(resolveOpening(o,p)!.status,'unresolved');assert.equal(buildSceneModel(p)[0].walls[0].openings.length,0);
 o.documentaryOpening!.sourceMeasurements.at(-1)!.method='view-dimension';
 assert.equal(resolveOpening(o,p)!.status,'canonicalized');assert.equal(resolveOpening(o,p)!.height,2);
});

test('completion replaces obsolete dimensional conflicts with current cut evidence without claiming visual proof',()=>{
 const p=fixture();
 const report=buildArchitecturalCompleteness(p,[{id:'review',category:'window',label:'Bay',source:{documentId:'floor-document',page:1},state:'partially_reconstructed',reason:'Old dimensional conflict',entityIds:['aperture'],classification:'geometry'}]);
 assert.match(report.entries[0].reason,/2 × 2 m/);
 assert.doesNotMatch(report.entries[0].reason,/Old dimensional conflict/);
 assert.equal(report.entries[0].state,'partially_reconstructed');
 assert.equal(report.ready,false);
});

test('documentary ambiguity stays unresolved across completion and does not claim an absent qualified cut',()=>{
 const p=fixture();
 const entries=['unmapped','aperture'].map((id)=>({id,category:'window' as const,label:'Uncertain facade opening',source:{documentId:'floor-document',page:1},state:'unresolved' as const,reason:'Sill and facade association need confirmation',entityIds:id==='unmapped'?[]:[id],classification:'geometry' as const,evidenceKind:'element' as const}));
 const first=buildArchitecturalCompleteness(p,entries);
 assert.ok(first.entries.every(e=>e.state==='unresolved'));
 assert.deepEqual(buildArchitecturalCompleteness(p,first.entries).entries,first.entries);
 assert.equal(first.ready,false);
 const claimed=buildArchitecturalCompleteness(p,[{...entries[0],state:'reconstructed',entityIds:['absent-qualified-opening']}]);
 assert.equal(claimed.entries[0].state,'missing');
});
