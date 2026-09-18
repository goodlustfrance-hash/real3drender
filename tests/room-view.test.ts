import test from 'node:test';
import assert from 'node:assert/strict';
import {roomFromDimensions} from '../src/lib/projects/room-from-dimensions.ts';
import {buildSceneModel} from '../src/lib/3d/scene-model.ts';
import {isolateRoomView,furnitureWallDistances,ceilingSlabLevels} from '../src/lib/3d/room-view.ts';
import {createSceneEdits,applySceneEditOperation,isSceneEdits} from '../src/lib/3d/scene-edits.ts';
import {openingDisplayFrame} from '../src/lib/3d/joinery-representation.ts';
import type {ResolvedEntity,LevelView} from '../src/lib/3d/types.ts';

test('isolation preserves original shared walls and cuts, excludes neighbour furniture and restores by dropping the view filter',()=>{
 const plan=roomFromDimensions({width:4,length:3.2,height:2.6,thickness:.2});
 const room=plan.rooms[0], baseline=structuredClone(plan);
 const view:LevelView={level:plan.levels[0],walls:plan.walls.map(wall=>({wall,openings:[]})),rooms:[room,{...room,id:'neighbour'}],furniture:[{entityId:'mine',entityType:'furniture' as const,assetId:'a',roomId:room.id,levelId:room.levelId,transform:{position:{x:2,y:2},elevationZ:0,rotationZ:0,scale:{x:1,y:1,z:1}},confidence:1},{entityId:'theirs',entityType:'furniture' as const,assetId:'a',roomId:'neighbour',transform:{position:{x:2,y:2},elevationZ:0,rotationZ:0,scale:{x:1,y:1,z:1}},confidence:1}],facadeSpans:[],stairs:[]};
 const isolated=isolateRoomView(view,room,'m');
 assert.equal(isolated.rooms.length,1);assert.equal(isolated.furniture.length,1);assert.equal(isolated.walls.length,4);
 assert.equal(isolated.walls[0],view.walls[0]);assert.equal(view.furniture.length,2);assert.deepEqual(plan,baseline);
 assert.equal(isolateRoomView({...view,level:{...view.level,id:'upper'}},room,'m').walls.length,0);
 assert.ok(buildSceneModel(plan,[]));
});
test('face finish survives serialization without repainting the reverse face or moving the shared wall',()=>{
 const plan=roomFromDimensions({width:4,length:3.2,height:2.6,thickness:.2}),wall=plan.walls[0];
 const context={walls:plan.walls,rooms:plan.rooms,openings:[],placements:[],catalog:[],unit:plan.unit,levelIds:plan.levels.map(l=>l.id)};
 const original=createSceneEdits();original.wallMaterials[wall.id]='paint-white';
 const result=applySceneEditOperation(original,{kind:'wall-material',entityId:wall.id,face:'front',materialId:'paint-beige'},context);
 assert.ok(result.ok);if(!result.ok)return;
 assert.equal(result.edits.wallMaterials[wall.id],'paint-white');assert.equal(result.edits.wallMaterials[wall.id+':face:front'],'paint-beige');assert.equal(result.edits.wallMaterials[wall.id+':face:back'],undefined);
 assert.ok(isSceneEdits(JSON.parse(JSON.stringify(result.edits))));assert.deepEqual(result.edits.walls,{});assert.equal(original.wallMaterials[wall.id+':face:front'],undefined);
});
test('clearance accounts for rotated footprint, finished wall thickness and centimetre source units',()=>{
 const entity:ResolvedEntity={entityId:'a',entityType:'furniture',unit:'cm',position:{x:200,y:100},nominalDimensions:{width:2,depth:1,height:1},scale:{x:1,y:1,z:1},rotationZ:0};
 const wall={id:'w',start:{x:0,y:0},end:{x:400,y:0},height:260,baseElevationZ:0,thickness:20,thicknessStatus:'known' as const,confidence:1};
 assert.ok(Math.abs(furnitureWallDistances(entity,[wall])[0].distance-.4)<1e-9);
 assert.ok(Math.abs(furnitureWallDistances({...entity,rotationZ:Math.PI/2},[wall])[0].distance+.1)<1e-9);
});
test('imported accepted windows gain only a presentation frame, ambiguous cuts remain unresolved',()=>{
 const source={id:'window',type:'window' as const,position:{x:1,y:0},width:1.2,height:1,confidence:.9};
 assert.equal(openingDisplayFrame(source,1.2,1)?.leaves,1);
 assert.equal(openingDisplayFrame({...source,heightStatus:'preview-default'},1.2,1),null);
 assert.equal(openingDisplayFrame({...source,type:'opening'},1.2,1),null);
});

test('interior restores only the existing next-floor slab; work and whole-house level sets stay unchanged',()=>{
 const plan=roomFromDimensions({width:4,length:3.2,height:2.6,thickness:.2}),base=plan.levels[0];
 const levels=[base,{...base,id:'upper',elevationZ:2.8},{...base,id:'roof',elevationZ:5.6}];
 const active=new Set([base.id]);assert.deepEqual([...ceilingSlabLevels(levels,active)],[base.id,'upper']);assert.deepEqual([...active],[base.id]);
 assert.deepEqual([...ceilingSlabLevels(levels,new Set(['roof']))],['roof']);
});
