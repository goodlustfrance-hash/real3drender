import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeProjectPlan } from '../src/lib/plan-analysis.ts';
import { reconstructBuilding } from '../src/lib/building/reconstruct.ts';
import { effectivePlan } from '../src/lib/3d/effective-plan.ts';
import { createEditHistory, commitSceneEdit, undo, redo } from '../src/lib/3d/edit-history.ts';
import { isSceneEdits } from '../src/lib/3d/scene-edits.ts';
import { buildSceneModel } from '../src/lib/3d/scene-model.ts';
import { segmentWallWithOpenings } from '../src/lib/3d/geometry.ts';
import type { SceneEditContext, SceneEditOperation } from '../src/lib/3d/types.ts';

function fixture() {
 const source=normalizeProjectPlan({unit:'m',levels:[{id:'rdc',name:'RDC',index:0,height:2.8,elevationZ:0,unit:'m'}],walls:[{id:'a',start:{x:0,y:0},end:{x:8,y:0}},{id:'b',start:{x:0,y:4},end:{x:8,y:4}}].map(w=>({...w,levelId:'rdc',thickness:.2,thicknessStatus:'known',height:2.8,baseElevationZ:0,confidence:1,provenance:{source:'imported',provider:'cad-walls'}})),doors:[{id:'d',type:'door',levelId:'rdc',hostWallId:'a',position:{x:4,y:0},positionOnWall:.5,width:1,height:2.1,elevationZ:0,confidence:.7,reconstructionStatus:'needs_confirmation',reconstructionConcerns:['existence','host'],provenance:{source:'imported',provider:'cad-walls'}}],windows:[],openings:[],rooms:[],stairs:[],detectedElements:[],confidence:1})!;
 const plan=reconstructBuilding(source);
 const context:SceneEditContext={placements:[],catalog:[],walls:plan.walls,openings:plan.doors,rooms:plan.rooms,levelIds:['rdc'],unit:'m'};
 const op:SceneEditOperation={kind:'building-review',entityId:'d',changes:[{id:'d',decision:{kind:'opening',action:'confirm',fields:['existence','host','dimensions'],confirmedAt:'2026-09-14T10:00:00Z'},opening:{hostWallId:'b',width:1,height:2.1,positionOnWall:.5,elevationZ:0}}]};
 return {plan,context,op};
}

test('review changes the actual host and cut; undo, redo and reopen preserve evidence and exactly one opening',()=>{
 const {plan,context,op}=fixture(); const original=JSON.stringify(plan);
 const committed=commitSceneEdit(createEditHistory(),op,context);assert.equal(committed.rejected,null);
 const edited=effectivePlan(plan,committed.history.present);assert.equal(edited.doors[0].hostWallId,'b');assert.equal(edited.doors[0].reconstructionStatus,'inferred');assert.equal(edited.doors[0].provenance?.source,'imported');assert.equal(edited.doors[0].userConfirmation?.source,'user');
 const views=buildSceneModel(edited).flatMap(l=>l.walls);assert.equal(views.find(w=>w.wall.id==='a')!.openings.length,0);assert.equal(views.find(w=>w.wall.id==='b')!.openings.length,1);assert.equal(segmentWallWithOpenings(views[1].wall,views[1].openings,'m').rejectedOpenings.length,0);
 const restored=effectivePlan(plan,undo(committed.history).present);assert.equal(restored.doors[0].reconstructionStatus,'needs_confirmation');
 const serialized=JSON.parse(JSON.stringify(redo(undo(committed.history)).present));assert.ok(isSceneEdits(serialized));assert.deepEqual(effectivePlan(plan,serialized),edited);assert.equal(JSON.stringify(plan),original);
 assert.equal(reconstructBuilding(edited).doors[0].reconstructionStatus,'inferred');
});
test('invalid geometry rejects the entire batch, without partially confirming another item',()=>{
 const {plan,context,op}=fixture();if(op.kind!=='building-review')return;
 op.changes.push({...op.changes[0],opening:{width:90}});
 const start=createEditHistory();const result=commitSceneEdit(start,op,context);assert.ok(result.rejected);assert.equal(result.history,start);assert.equal(plan.doors[0].reconstructionStatus,'needs_confirmation');
});
test('ignoring an opening requires a reason, removes its geometry and is reversible',()=>{
 const {plan,context}=fixture();const make=(reason:string):SceneEditOperation=>({kind:'building-review',entityId:'d',changes:[{id:'d',decision:{kind:'opening',action:'ignore',reason,fields:[],confirmedAt:'2026-09-14T10:00:00Z'}}]});
 const start=createEditHistory();assert.ok(commitSceneEdit(start,make(''),context).rejected);
 const accepted=commitSceneEdit(start,make('Symbole de mobilier'),context);assert.equal(accepted.rejected,null);assert.equal(effectivePlan(plan,accepted.history.present).doors.length,0);assert.equal(effectivePlan(plan,undo(accepted.history).present).doors.length,1);
});
test('serialized malformed decisions cannot enter the saved edit contract',()=>{
 const edits=createEditHistory().present;
 assert.equal(isSceneEdits({...edits,buildingReview:{d:{kind:'opening',action:'confirm',fields:['everything'],confirmedAt:'yesterday'}}}),false);
});

test('excluded slabs are removed before diagnostics and status counts, and undo restores them',()=>{
 const {plan}=fixture();
 const source=reconstructBuilding({...plan,rooms:[{id:'room',name:'Room',levelId:'rdc',type:'unknown',position:{x:2,y:2},polygon:[{x:0,y:0},{x:8,y:0},{x:8,y:4},{x:0,y:4}],confidence:.6,provenance:{source:'imported'},reconstructionStatus:'needs_confirmation'}]});
 const slab=source.building!.slabs[0];assert.ok(slab);
 const edits=createEditHistory().present;
 const excluded=effectivePlan(source,{...edits,buildingReview:{[slab.id]:{kind:'element',action:'ignore',fields:[],reason:'Cour ouverte',confirmedAt:'2026-09-14T10:00:00Z'}}});
 assert.equal(excluded.building!.slabs.length,source.building!.slabs.length-1);
 assert.equal(Object.values(excluded.building!.statuses.slabs).reduce((n,x)=>n+x,0),excluded.building!.slabs.length);
 assert.equal(excluded.building!.stages.find(s=>s.stage==='slabs')!.data.slabs,excluded.building!.slabs.length);
 assert.ok(excluded.building!.validation.checks.find(c=>c.id==='slabs')!.measured.includes('sans dalle'));
 assert.equal(effectivePlan(source,edits).building!.slabs.length,source.building!.slabs.length);
});
