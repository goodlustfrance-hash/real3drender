import test from 'node:test';
import assert from 'node:assert/strict';
import { Mesh } from 'three';
import { prepareFreehandStroke, MAX_STROKE_POINTS } from '../src/lib/object-workshop/freehand.ts';
import { newObjectDesign, validateObjectDesign, type Point2 } from '../src/lib/object-workshop/design.ts';
import { buildObjectDesign, disposeObjectDesign, measureObjectDesign } from '../src/lib/object-workshop/geometry.ts';
import { organicProblem } from '../src/lib/object-workshop/organic.ts';

const outline = Array.from({length:361},(_,i)=>({x:.5+.36*Math.cos(i*Math.PI/180),y:.5+.32*Math.sin(i*Math.PI/180)}));
const profile = Array.from({length:241},(_,i)=>({x:.25+.12*Math.sin(i/240*Math.PI*2),y:.06+i/240*.88}));
test('dense closed freehand drawing becomes a smooth bounded extruded mesh at exact dimensions',()=>{
  const result=prepareFreehandStroke(outline,false);
  assert.equal(result.error,null);assert.ok(result.points.length>=8 && result.points.length<=32);
  assert.equal(organicProblem(result.points,false),null);
  const design=newObjectDesign('custom');design.parts[0]={...design.parts[0],shape:'spline',points:result.points,width:75,height:81,depth:12};
  const group=buildObjectDesign(design),size=measureObjectDesign(group);
  assert.ok(Math.abs(size.width-.75)<1e-6);assert.ok(Math.abs(size.height-.81)<1e-6);assert.ok(Math.abs(size.depth-.12)<1e-6);
  const mesh=group.children[0] as Mesh;
  assert.ok(mesh.geometry.attributes.position.count>100);
  assert.ok([...mesh.geometry.attributes.position.array,...mesh.geometry.attributes.normal.array].every(Number.isFinite));
  assert.deepEqual(validateObjectDesign(design).parts[0].points,result.points);
  disposeObjectDesign(group);
});
test('top-down and bottom-up strokes produce the same editable turned profile',()=>{
  const down=prepareFreehandStroke(profile,true),up=prepareFreehandStroke([...profile].reverse(),true);
  assert.equal(down.error,null);assert.deepEqual(up,down);assert.ok(down.points.length<=32);
  const design=newObjectDesign('custom');design.parts[0]={...design.parts[0],shape:'lathe',points:down.points,width:30,height:50,depth:30};
  const group=buildObjectDesign(design);const size=measureObjectDesign(group);
  assert.ok(Math.abs(size.width-.3)<1e-6);assert.ok(Math.abs(size.height-.5)<1e-6);assert.ok(Math.abs(size.depth-.3)<1e-6);disposeObjectDesign(group);
});
test('invalid, tiny, crossed or folded strokes cannot replace the existing model',()=>{
  const cases:[Point2[],boolean][]=[
    [[],false],[[{x:.1,y:.1},{x:.11,y:.11}],false],
    [[{x:NaN,y:0},{x:.3,y:.2},{x:1,y:1}],false],
    [[{x:.1,y:.1},{x:.9,y:.9},{x:.1,y:.9},{x:.9,y:.1}],false],
    [[{x:.2,y:.1},{x:.4,y:.7},{x:.3,y:.3},{x:.4,y:.9}],true],
    [Array.from({length:MAX_STROKE_POINTS+1},()=>({x:.1,y:.1})),false],
  ];
  for(const [stroke,lathe] of cases){const result=prepareFreehandStroke(stroke,lathe);assert.ok(result.error);assert.deepEqual(result.points,[]);}
});
test('lamp example is valid and produces finite normals',()=>{
  const points=[{x:.25,y:.05},{x:.52,y:.35},{x:.15,y:.44},{x:.12,y:.68},{x:.4,y:.95}];
  assert.equal(organicProblem(points,true),null);
  const design=newObjectDesign('custom');design.parts[0]={...design.parts[0],shape:'lathe',points};
  const group=buildObjectDesign(design);assert.ok([...(group.children[0] as Mesh).geometry.attributes.normal.array].every(Number.isFinite));disposeObjectDesign(group);
});
