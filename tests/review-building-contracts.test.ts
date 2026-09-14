import test from 'node:test';
import assert from 'node:assert/strict';
import { cadRooms, cadRoomCandidates, cadPerimeter } from '../src/lib/cad/cad-perimeter.ts';
import { normalizeProjectPlan } from '../src/lib/plan-analysis.ts';
import { createCanonicalDocument } from '../src/lib/cad/canonical-cad.ts';
import { canonicalToProjectPlan } from '../src/lib/cad/canonical-to-plan.ts';
import { completeOpenings } from '../src/lib/building/opening-completion.ts';
import { reconstructBuilding } from '../src/lib/building/reconstruct.ts';
import { segmentWallWithOpenings } from '../src/lib/3d/geometry.ts';
import type { Opening, Wall, PlanUnit } from '../src/types/index.ts';

function rectangle(width = 1.1, height = 1.3, turn = 0, factor = 1): Wall[] {
  const points = [[0,0],[width,0],[width,height],[0,height]].map(([x,y]) => ({x:factor*(x*Math.cos(turn)-y*Math.sin(turn)),y:factor*(x*Math.sin(turn)+y*Math.cos(turn))}));
  return points.map((start,i) => ({id:`w${i}`,start,end:points[(i+1)%4],thickness:.1*factor,thicknessStatus:'known',height:2.7*factor,baseElevationZ:0,levelId:'rdc',confidence:1,provenance:{source:'imported',provider:'cad-walls'}}));
}
const plan = (walls = rectangle(8,6), doors: Opening[] = []) => normalizeProjectPlan({unit:'m',walls,doors,windows:[],openings:[],rooms:[],stairs:[],detectedElements:[],confidence:1,levels:[{id:'rdc',name:'RDC',index:0,height:2.7,elevationZ:0,unit:'m'}]})!;
const door = (patch: Partial<Opening> = {}): Opening => ({id:'door',type:'door',hostWallId:'w0',levelId:'rdc',position:{x:4,y:0},positionOnWall:.5,width:.9,height:2,elevationZ:0,confidence:.6,...patch});

for (const angle of [0,.37,1.1]) for (const [unit,factor] of [['m',1],['cm',100],['mm',1000]] as [PlanUnit,number][]) {
  test(`small unlabelled CAD room survives orientation ${angle} and unit ${unit}`, () => {
    const walls=rectangle(1.1,1.3,angle,factor), rooms=cadRooms(walls,'rdc',{unit});
    assert.equal(rooms.length,1);assert.ok(Math.abs(rooms[0].estimatedArea!-1.2)<.08);
    assert.equal(rooms[0].reconstructionStatus,'inferred');
    assert.equal(cadPerimeter(rectangle()).status,'resolved');
  });
}
test('small room and narrow circulation use visible access without losing the support cycle',()=>{
  assert.equal(cadRooms(rectangle(),'rdc',{openings:[door({width:.6})]}).length,1);
  assert.equal(cadRooms(rectangle(.75,3),'rdc',{openings:[door({width:.6})]}).length,1);
});
test('shaft, sliver and inaccessible narrow space are localized questions, not invented rooms',()=>{
  for(const [width,height] of [[.4,.5],[.2,4],[.75,3]]) {
    const result=cadRoomCandidates(rectangle(width,height),'rdc');
    assert.equal(result.rooms.length,0);assert.equal(result.unresolved.length,1);
    assert.ok(result.unresolved[0].position);assert.ok(result.unresolved[0].polygon!.length>=3);
  }
});
test('ambiguous room cells survive common reconstruction and reload',()=>{
  const input=plan([...rectangle(8,6),...rectangle(.4,.5).map(w=>({...w,id:'shaft'+w.id,start:{x:w.start.x+2,y:w.start.y+2},end:{x:w.end.x+2,y:w.end.y+2}}))]);
  const result=reconstructBuilding(input), again=reconstructBuilding(JSON.parse(JSON.stringify(result)));
  assert.ok(result.building!.unresolved.some(e=>e.kind==='room'));
  assert.deepEqual(again.building!.unresolved.filter(e=>e.kind==='room'),result.building!.unresolved.filter(e=>e.kind==='room'));
});
for(const provider of ['raster','cad-walls','ifc']) {
  test(`complete dimensions never settle existing existence or semantic questions (${provider})`,()=>{
    for(const concern of ['existence','host','semantic'] as const) {
      const source=door({reconstructionStatus:'needs_confirmation',reconstructionConcerns:[concern],reconstructionNote:'preuve à confirmer',provenance:{source:'imported',provider}});
      const first=completeOpenings(plan(undefined,[source]),new Set());
      const second=completeOpenings(JSON.parse(JSON.stringify(first.plan)),new Set());
      assert.equal(first.plan.doors[0].reconstructionStatus,'needs_confirmation');
      assert.equal(first.report.cut,0);assert.equal(first.report.unresolved.length,1);
      assert.deepEqual(second.plan.doors,first.plan.doors);
      assert.equal(segmentWallWithOpenings(first.plan.walls[0],first.plan.doors).validOpenings.length,0);
    }
  });
  test(`height-only preview retains its reservation and estimation (${provider})`,()=>{
    const source=door({height:undefined,reconstructionStatus:'needs_confirmation',reconstructionConcerns:['dimensions'],provenance:{source:'imported',provider}});
    const first=completeOpenings(plan(undefined,[source]),new Set()), second=completeOpenings(JSON.parse(JSON.stringify(first.plan)),new Set());
    assert.equal(first.plan.doors[0].heightStatus,'preview-default');assert.equal(first.report.cut,1);
    assert.equal(second.plan.doors[0].reconstructionStatus,'needs_confirmation');
    assert.deepEqual(first.plan.doors,second.plan.doors);
  });
}
test('explicit confirmation is user provenance, and undo restores the original reservation',()=>{
  const source=door({reconstructionStatus:'needs_confirmation',reconstructionNote:'à confirmer'});
  const confirmed=door({...source,reconstructionStatus:'inferred',reconstructionConcerns:[],userConfirmation:{source:'user',fields:['existence','host','dimensions'],confirmedAt:'2026-09-14T00:00:00Z'}});
  const result=completeOpenings(plan(undefined,[confirmed]),new Set());
  assert.equal(result.plan.doors[0].reconstructionStatus,'inferred');assert.equal(result.report.cut,1);
  assert.deepEqual(result.plan.doors[0].userConfirmation,confirmed.userConfirmation);
  assert.equal(completeOpenings(plan(undefined,[source]),new Set()).report.cut,0);
});
test('two equidistant host walls require an explicit attachment',()=>{
  const walls=rectangle(8,6), other={...walls[0],id:'other',start:{x:0,y:.2},end:{x:8,y:.2}};
  const source=door({hostWallId:undefined,position:{x:4,y:.1}});
  const result=completeOpenings(plan([...walls,other],[source]),new Set());
  assert.equal(result.plan.doors[0].hostWallId,undefined);
  assert.equal(result.plan.doors[0].reconstructionStatus,'needs_confirmation');
  assert.equal(result.report.cut,0);
});
test('neutral closed CAD linework is constructible but never automatically verified',()=>{
  const doc=createCanonicalDocument({units:'m',sourceFormat:'dxf',producedBy:'synthetic',lines:rectangle(8,6).map(w=>({id:w.id,layer:'0',start:w.start,end:w.end}))});
  const raw=canonicalToProjectPlan(doc,{filename:'neutral.dxf',mimeType:'application/dxf'}).plan;
  const built=reconstructBuilding(raw);
  assert.equal(built.walls.length,4);assert.equal(built.building!.validation.ok,false);
  assert.equal(built.building!.validation.geometryConstructible,true);
  assert.equal(built.building!.validation.sourceCorrespondence,'unverified');
  assert.ok(built.building!.validation.checks.some(c=>c.id==='cad-linework-role'&&c.status==='fail'));
  assert.ok(built.building!.validation.checks.some(c=>c.id.startsWith('cad-perimeter:')));
  const confirmed=reconstructBuilding({...raw,walls:raw.walls.map(w=>({...w,architecturalRole:'wall',reconstructionStatus:'inferred',userConfirmation:{source:'user',fields:['role'],confirmedAt:'2026-09-14T00:00:00Z'}}))});
  assert.equal(confirmed.building!.validation.sourceCorrespondence,'user_confirmed');
  assert.ok(!confirmed.building!.validation.checks.some(c=>c.id==='cad-linework-role'));
});
