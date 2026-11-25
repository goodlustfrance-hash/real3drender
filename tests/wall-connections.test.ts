import test from 'node:test';
import assert from 'node:assert/strict';
import { wallConnections } from '../src/lib/3d/wall-connections.ts';
import { createEditHistory, commitSceneEdit, undo } from '../src/lib/3d/edit-history.ts';
import { applyWallEdits } from '../src/lib/3d/scene-edits.ts';
import type { Wall, PlanUnit } from '../src/types/index.ts';
const wall: Wall = {id:'a',start:{x:0,y:0},end:{x:4,y:0},height:2.5,thickness:.2,thicknessStatus:'known',baseElevationZ:0,confidence:1,levelId:'ground'};
test('join closes a 30cm gap, without moving adjacent walls, and can be undone',()=>{
  const other = {...wall,id:'b',start:{x:4.3,y:-2},end:{x:4.3,y:2}};
  const walls = [wall,other], before=JSON.stringify(walls), [candidate]=wallConnections(wall,walls,'m');
  assert.equal(candidate.end,'end');assert.ok(Math.abs(candidate.distanceCm-30)<1e-8);
  const result=commitSceneEdit(createEditHistory(),{kind:'wall-transform',entityId:'a',patch:{end:candidate.point}},{walls,openings:[],rooms:[],placements:[],catalog:[],levelIds:['ground'],unit:'m'});
  assert.equal(result.rejected,null);
  const edited=applyWallEdits(walls,result.history.present);
  assert.equal(edited[0].end.x,4.3);assert.deepEqual(edited[1],other);
  assert.deepEqual(applyWallEdits(walls,undo(result.history).present),walls);assert.equal(JSON.stringify(walls),before);
});
test('join is unit aware and ignores other levels, distant, parallel and already overlapping walls',()=>{
  for(const [unit,k] of [['m',1],['cm',100],['mm',1000]] as [PlanUnit,number][]){
    const source={...wall,start:{x:0,y:0},end:{x:4*k,y:0}},target={...source,id:'b',start:{x:4.3*k,y:0},end:{x:8*k,y:0}};
    assert.ok(Math.abs(wallConnections(source,[source,target],unit)[0].distanceCm-30)<1e-8);
    assert.equal(wallConnections(source,[{...target,levelId:'upper'}],unit).length,0);
    assert.equal(wallConnections(source,[{...target,start:{x:6*k,y:0}}],unit).length,0);
    assert.equal(wallConnections(source,[{...target,start:{x:3*k,y:0}}],unit).length,0);
    assert.equal(wallConnections(source,[{...target,start:{x:0,y:k},end:{x:4*k,y:k}}],unit).length,0);
  }
});
