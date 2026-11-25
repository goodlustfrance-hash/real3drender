import test from 'node:test';
import assert from 'node:assert/strict';
import { newObjectDesign, validateObjectDesign } from '../src/lib/object-workshop/design.ts';
import { applyFinish, preferredPart } from '../src/lib/object-workshop/guided-workflow.ts';
import { frontContour } from '../src/lib/object-workshop/dimension-outline.ts';

test('a beginner edits a visible backrest or tabletop, not a small foot',()=>{
  assert.equal(preferredPart(newObjectDesign('sofa')).name,'Dossier');
  assert.equal(preferredPart(newObjectDesign('table')).name,'Plateau');
  assert.equal(preferredPart(newObjectDesign('custom')).name,'Mon volume');
});
test('bulk finish uses the original material group, preserving feet, dimensions and source recipe',()=>{
  const design=newObjectDesign('sofa'),before=JSON.stringify(design),id=preferredPart(design).id;
  const result=applyFinish(design,id,'material',{color:'#355a74',finish:'plastic'});
  validateObjectDesign(result);
  for(let i=0;i<design.parts.length;i++){
    const original=design.parts[i],part=result.parts[i];
    if(original.finish==='fabric'){assert.equal(part.color,'#355a74');assert.equal(part.finish,'plastic');}
    else assert.equal(part,original);
    for(const k of ['x','y','z','width','height','depth'] as const)assert.equal(part[k],original[k]);
  }
  assert.equal(JSON.stringify(design),before);
  assert.equal(applyFinish(design,'missing','all',{color:'#ffffff'}),design);
});
test('single/all scopes and color reference invalidation follow the chosen targets',()=>{
  const design=newObjectDesign('table');design.parts[0].colorReference={system:'RAL',code:'private',name:'Import',hex:design.parts[0].color};
  const one=applyFinish(design,design.parts[0].id,'element',{color:'#123456'});
  assert.equal(one.parts[0].colorReference,undefined);assert.equal(one.parts[1],design.parts[1]);
  const all=applyFinish(design,design.parts[0].id,'all',{color:'#123456'});
  assert.ok(all.parts.every(p=>p.color==='#123456'));
});
test('dimension drawing follows curved and turned profiles instead of showing a box',()=>{
  const part=newObjectDesign('custom').parts[0];
  const points=[{x:.1,y:.15},{x:.5,y:.05},{x:.9,y:.15},{x:.8,y:.8},{x:.2,y:.8}];
  const curved=frontContour({...part,shape:'spline',points})!;
  assert.equal(curved.length,97);assert.ok(curved.some(p=>p.x>0&&p.x<1&&p.y>0&&p.y<1));
  assert.equal(Math.min(...curved.map(p=>p.x)),0);assert.equal(Math.max(...curved.map(p=>p.y)),1);
  const turned=frontContour({...part,shape:'lathe',points:[{x:.18,y:.05},{x:.4,y:.2},{x:.2,y:.55},{x:.3,y:.95}]})!;
  assert.equal(turned.length,130);
  for(let i=0;i<turned.length/2;i++)assert.ok(Math.abs(turned[i].x+turned[turned.length-1-i].x-1)<1e-12);
  assert.equal(frontContour(part),null);
});
