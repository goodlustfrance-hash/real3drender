import assert from "node:assert/strict";
import test from "node:test";
import { exteriorFootprint, measureFootprints, rectangleFootprint, centimeters, type PlacementFootprint } from "../src/lib/3d/placement-measurements.ts";
import { createExteriorObject } from "../src/lib/3d/exterior-catalog.ts";
import { createSceneEdits, applySceneEditOperation, serializeSceneEdits, parseSceneEdits } from "../src/lib/3d/scene-edits.ts";

const rect=(x:number,y:number,w:number,d:number,r=0):PlacementFootprint=>({id:`${x},${y}`,label:"Test",center:{x,y},polygon:rectangleFootprint({x,y},w,d,r),elevation:0});
test("edge distances distinguish axis gaps, diagonal gaps, centre spacing and intersections",()=>{
  const source=rect(0,0,2,2);
  assert.equal(measureFootprints(source,rect(5,0,2,2)).gap,3);
  assert.equal(measureFootprints(source,rect(5,0,2,2)).centerDistance,5);
  assert.equal(measureFootprints(source,rect(5,6,2,2)).gap,5);
  assert.equal(measureFootprints(source,rect(0,0,20,20)).gap,0);
  assert.equal(measureFootprints(rect(0,0,10,1),rect(0,0,10,1,Math.PI/2)).gap,0);
  assert.equal(measureFootprints(source,rect(2,0,2,2)).overlapping,true);
});
test("rotated emprises use their real edges, not an axis-aligned bounding box",()=>{
  const rotated=rect(5,0,4,2,Math.PI/2);
  assert.ok(Math.abs(measureFootprints(rect(0,0,2,2),rotated).gap-3)<1e-10);
  const diagonal=rect(5,0,2,2,Math.PI/4);
  assert.ok(Math.abs(measureFootprints(rect(0,0,2,2),diagonal).gap-(4-Math.SQRT2))<1e-10);
});
test("metres, centimetres and millimetres return the same distance and negative altitude",()=>{
  for(const [unit,scale] of [["m",1],["cm",100],["mm",1000]] as const){
    const palm=createExteriorObject("palm","palm",{x:0,y:0})!;
    palm.dimensions={width:2,depth:2,height:6};palm.elevationZ=-.01;
    const other={...palm,entityId:"other",position:{x:5*scale,y:0},elevationZ:0};
    const result=measureFootprints(exteriorFootprint(palm,unit),exteriorFootprint(other,unit));
    assert.equal(result.gap,3);assert.equal(centimeters(result.elevationDifference),1);
  }
});
test("minus one centimetre persists without changing existing objects or source walls",()=>{
  const context={placements:[],levelIds:[],catalog:[],walls:[],openings:[],rooms:[],unit:"m" as const};
  const palm=createExteriorObject("palm","palm",{x:0,y:0})!;
  const added=applySceneEditOperation(createSceneEdits(),{kind:"exterior-add",object:palm},context);
  assert.ok(added.ok);
  const changed=applySceneEditOperation(added.edits,{kind:"exterior-transform",entityId:"palm",patch:{elevationZ:-.01,position:{x:1.23,y:4.56}}},context);
  assert.ok(changed.ok);
  const restored=parseSceneEdits(serializeSceneEdits(changed.edits));
  assert.equal(restored?.exterior[0].elevationZ,-.01);
  assert.deepEqual(restored?.exterior[0].position,{x:1.23,y:4.56});
  assert.equal(added.edits.exterior[0].elevationZ,0);
});
