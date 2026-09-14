import test from 'node:test';
import assert from 'node:assert/strict';
import { createCanonicalDocument } from '../src/lib/cad/canonical-cad.ts';
import { canonicalToProjectPlan } from '../src/lib/cad/canonical-to-plan.ts';
import { calibrateDrawing } from '../src/lib/3d/drawing-calibration.ts';
import { createEditHistory,commitSceneEdit,undo } from '../src/lib/3d/edit-history.ts';
import { effectivePlan } from '../src/lib/3d/effective-plan.ts';
import { assembleMultiLevelPlan } from '../src/lib/projects/multi-level-plan.ts';
function source() { return canonicalToProjectPlan(createCanonicalDocument({sourceFormat:'dxf',producedBy:'fixture',units:'unknown',lines:[{id:'line',layer:'0',start:{x:-1,y:0},end:{x:4,y:0}}]}),{filename:'fixture.dxf',mimeType:'application/acad'}).plan; }
test('CAD overlay uses the same translation and scale as the imported geometry, before and after level registration',()=>{
 const p=source();assert.deepEqual(p.sourceDrawings![0].paths[0],[p.walls[0].start,p.walls[0].end].map(({x,y})=>({x,y})));
 const multi=assembleMultiLevelPlan([{level:0,name:'RDC',plan:p},{level:1,name:'Étage',plan:p}]);
 for(const d of multi.plan.sourceDrawings!){const wall=multi.plan.walls.find(w=>w.levelId===d.levelId)!;assert.deepEqual(d.paths[0],[wall.start,wall.end]);}
});
test('explicit unit calibration scales every planimetric source together and keeps assumed heights separate',()=>{
 const p=source(),before=JSON.stringify(p),height=p.walls[0].height;
 const calibration={factor:.1,unitLabel:'cm',confirmedAt:'2026-09-14T12:00:00Z'};
 const c=calibrateDrawing(p,calibration);assert.equal(c.walls[0].end.x,p.walls[0].end.x*.1);assert.equal(c.walls[0].height,height);assert.equal(c.sourceDrawings![0].paths[0][1].x,c.walls[0].end.x);
 assert.equal(calibrateDrawing(c,calibration),c);assert.equal(JSON.stringify(p),before);
 const start=createEditHistory(),commit=commitSceneEdit(start,{kind:'drawing-calibrate',entityId:'scale',calibration},{placements:[],catalog:[],walls:p.walls,openings:[],rooms:[],levelIds:p.levels.map(l=>l.id),unit:p.unit});assert.equal(commit.rejected,null);
 assert.deepEqual(effectivePlan(p,JSON.parse(JSON.stringify(commit.history.present))),effectivePlan(p,commit.history.present));
 assert.equal(effectivePlan(p,undo(commit.history).present),p);
});
