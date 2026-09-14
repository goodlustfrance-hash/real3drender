import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeProjectPlan } from '../src/lib/plan-analysis.ts';
import { separateCadRoofRole } from '../src/lib/cad/cad-roof-role.ts';
import { reconstructBuilding } from '../src/lib/building/reconstruct.ts';

test('a roof drawing preserves source axes without inventing an extra room or full-height enclosure',()=>{
 const plan=normalizeProjectPlan({unit:'m',levels:[{id:'roof',name:'Couverture',index:3,elevationZ:9,height:2.8,unit:'m'}],walls:[{id:'ridge',start:{x:0,y:0},end:{x:5,y:4},height:2.8,heightStatus:'preview-default',thickness:.2,thicknessStatus:'known',baseElevationZ:0,levelId:'roof',confidence:.5}],rooms:[{id:'fake-room',name:'Pièce',type:'other',position:{x:2,y:2},levelId:'roof',confidence:.5}],doors:[],windows:[],openings:[],stairs:[],detectedElements:[],confidence:1})!;
 const result=reconstructBuilding(separateCadRoofRole(plan,new Set(['roof'])));
 assert.equal(result.walls.length,0);assert.equal(result.rooms.length,0);assert.equal(result.building!.slabs.length,0);
 assert.equal(result.levels[0].elevationZ,9);assert.equal(result.levels[0].role,'roof');
 assert.ok(result.building!.unresolved.some(e=>e.kind==='roof'&&e.levelId==='roof'&&e.position));
 assert.deepEqual(JSON.parse(String(result.detectedElements[0].metadata!.sourceGeometry)).end,{x:5,y:4});assert.equal(plan.walls.length,1);
 const measured={...plan,walls:plan.walls.map(w=>({...w,height:1,heightStatus:'known' as const}))};
 assert.equal(separateCadRoofRole(measured,new Set(['roof'])).walls[0].height,1);
});

test('interactive multi-level assembly applies the same CAD roof contract before Studio reconstruction',async()=>{
 const {assembleMultiLevelPlan}=await import('../src/lib/projects/multi-level-plan.ts');
 const plan=normalizeProjectPlan({unit:'m',walls:[{id:'ridge',start:{x:0,y:0},end:{x:4,y:3},height:2.7,heightStatus:'preview-default',thickness:.2,baseElevationZ:0,confidence:.5}],rooms:[],doors:[],windows:[],openings:[],stairs:[],detectedElements:[],confidence:1})!;
 plan.sourceDrawings=[{levelId:plan.levels[0].id,paths:[],unitStatus:'inferred',metresPerSourceUnit:.001,unitLabel:'mm'}];
 const result=reconstructBuilding(assembleMultiLevelPlan([{plan,level:0,name:'RDC'},{plan,level:'roof',name:'Couverture'}]).plan);
 assert.equal(result.levels[1].role,'roof');assert.equal(result.walls.filter(w=>w.levelId===result.levels[1].id).length,0);
 assert.ok(result.building!.unresolved.some(e=>e.kind==='roof'&&e.levelId===result.levels[1].id));
 assert.equal(result.building!.slabs.filter(s=>s.levelId===result.levels[1].id).length,0);
});

test('CAD stacking reuses the reader preview height and never labels it as measured',async()=>{
 const {assembleMultiLevelPlan}=await import('../src/lib/projects/multi-level-plan.ts');
 const plan=normalizeProjectPlan({unit:'m',levels:[{id:'source',name:'Source',index:0,elevationZ:0,height:2.5,heightStatus:'preview-default',unit:'m'}],walls:[{id:'w',start:{x:0,y:0},end:{x:5,y:0},height:2.5,heightStatus:'preview-default',thickness:.2,baseElevationZ:0,levelId:'source',confidence:.5}],doors:[],windows:[],openings:[],rooms:[],stairs:[],detectedElements:[],confidence:1})!;
 plan.sourceDrawings=[{levelId:'source',paths:[],unitStatus:'inferred',metresPerSourceUnit:.001,unitLabel:'mm'}];
 const result=assembleMultiLevelPlan([{plan,level:0,name:'RDC'},{plan,level:1,name:'Étage'}]);
 assert.equal(result.levels[0].height,2.5);assert.equal(result.levels[0].heightStatus,'preview-default');assert.equal(result.levels[1].elevationZ,2.75);assert.equal(result.plan.walls[0].height,2.5);assert.equal(result.verticalSources[0].heightFrom,'default');
});
