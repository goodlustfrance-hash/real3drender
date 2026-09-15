import test from 'node:test';
import assert from 'node:assert/strict';
import { validFurnishingZone, zoneRoom } from '../src/lib/3d/furnishing-zones.ts';
import { roomFromDimensions } from '../src/lib/projects/room-from-dimensions.ts';
import { createSceneEdits, applySceneEditOperation, isSceneEdits } from '../src/lib/3d/scene-edits.ts';
import { effectivePlan } from '../src/lib/3d/effective-plan.ts';
const zone={id:'zone-test',name:'Espace libre',levelId:'room-level',polygon:[{x:1,y:1},{x:3,y:1},{x:3,y:4},{x:1,y:4}]};
test('zone sélectionnable sauvegardée sans modifier la reconstruction ni créer des murs',()=>{
 const source=roomFromDimensions({width:4,length:5,height:2.7,thickness:.2}), baseline=structuredClone(source);
 const edits=createSceneEdits(), context={rooms:source.rooms,walls:source.walls,openings:[],placements:[],catalog:[],unit:source.unit,levelIds:['room-level']};
 const result=applySceneEditOperation(edits,{kind:'zone-set',entityId:zone.id,zone},context);assert.ok(result.ok);if(!result.ok)return;
 assert.ok(isSceneEdits(JSON.parse(JSON.stringify(result.edits))));
 const plan=effectivePlan(source,result.edits);assert.equal(plan.rooms.length,2);assert.equal(plan.walls,source.walls);assert.equal(plan.building,source.building);assert.deepEqual(source,baseline);assert.equal(zoneRoom(zone).estimatedArea,6);
 assert.equal(effectivePlan(source,edits),source);
 const removed=applySceneEditOperation(result.edits,{kind:'zone-set',entityId:zone.id,zone:null},context);assert.ok(removed.ok);if(removed.ok)assert.equal(effectivePlan(source,removed.edits).rooms.length,1);
});
test('zones malformées et croisées refusées à la création et à la relecture',()=>{
 for(const polygon of [[],[{x:0,y:0},{x:3,y:3},{x:0,y:4},{x:4,y:0}], [{x:0,y:0},null,{x:3,y:3}], [{x:0,y:0},{x:1,y:1},{x:2,y:2}]]) {
  assert.equal(validFurnishingZone({...zone,polygon}),false);
  assert.equal(isSceneEdits({...createSceneEdits(),furnishingZones:[{...zone,polygon}]}),false);
 }
});
