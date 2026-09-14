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
