import test from 'node:test';
import assert from 'node:assert/strict';
import { readSourceArc, sourceArcPoints, wallsOnSourceArc } from '../src/lib/3d/source-curve.ts';
import { commitSceneEdit,createEditHistory,undo,redo } from '../src/lib/3d/edit-history.ts';
import { effectivePlan } from '../src/lib/3d/effective-plan.ts';
import { normalizeProjectPlan } from '../src/lib/plan-analysis.ts';
import { reconstructBuilding } from '../src/lib/building/reconstruct.ts';
for(const [unit,factor] of [['m',1],['mm',1000]] as const) test(`source curve chord error bounded in world metres (${unit})`,()=>{
 const arc={kind:'arc' as const,center:{x:4*factor,y:7*factor},radius:3*factor,startAngle:25,endAngle:135,unit};
 const points=sourceArcPoints(arc);for(let i=1;i<points.length;i++) {
  const p={x:(points[i].x+points[i-1].x)/2,y:(points[i].y+points[i-1].y)/2};
  assert.ok((arc.radius-Math.hypot(p.x-arc.center.x,p.y-arc.center.y))/factor<=.010001);
 }
 assert.deepEqual(readSourceArc(JSON.stringify(arc)),arc);assert.equal(readSourceArc('{"kind":"arc","radius":-1}'),null);
});
test('tracing an explicitly confirmed source curve creates one reversible architectural decision',()=>{
 const arc={kind:'arc' as const,center:{x:4,y:7},radius:3,startAngle:25,endAngle:135,unit:'m' as const};
 const plan=reconstructBuilding(normalizeProjectPlan({unit:'m',walls:[],rooms:[],doors:[],windows:[],openings:[],stairs:[],levels:[{id:'l',name:'RDC',index:0,height:3,elevationZ:0,unit:'m'}],detectedElements:[{id:'curve',type:'other',name:'Courbe',position:arc.center,confidence:.5,metadata:{cadStatus:'needs_confirmation',sourceId:'arc1',reason:'Nature du tracé à préciser',sourceGeometry:JSON.stringify(arc)}}],confidence:1})!);
 const time='2026-09-14T12:00:00Z',walls=wallsOnSourceArc(arc,'curve','l',2.7,.2,time);
 const change=commitSceneEdit(createEditHistory(),{kind:'building-review',entityId:'curve',changes:[{id:'curve',decision:{kind:'element',action:'confirm',fields:['role','dimensions'],confirmedAt:time},createdWalls:walls}]},{placements:[],catalog:[],walls:[],openings:[],rooms:[],levelIds:['l'],unit:'m',reviewIds:['curve']});
 assert.equal(change.rejected,null);const edited=effectivePlan(plan,change.history.present);assert.equal(edited.walls.length,walls.length);assert.ok(!edited.building!.unresolved.some(e=>e.id==='curve'));
 assert.equal(effectivePlan(plan,undo(change.history).present).walls.length,0);
 assert.deepEqual(effectivePlan(plan,JSON.parse(JSON.stringify(redo(undo(change.history)).present))),edited);
 assert.equal(plan.detectedElements[0].metadata!.cadStatus,'needs_confirmation');
});
