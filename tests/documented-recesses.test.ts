import {applyDimensionedJoinery} from '../src/lib/plan-import/dimensioned-joinery.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {applyDocumentedRecesses} from '../src/lib/plan-import/documented-recesses.ts';
import {segmentWallWithOpenings} from '../src/lib/3d/geometry.ts';
const f=JSON.parse(readFileSync(new URL('./fixtures/dimensioned-plan-evidence.json',import.meta.url),'utf8'));
const read=(page=f.recessPage,plan=f.plan)=>applyDocumentedRecesses(plan,page,.02645833333333333,2);
test('actual porch is not a full wall hiding the entrance; axes and measured dimensions stay unchanged',()=>{
 const p=read(),walls=p.walls.filter(w=>w.sourceVoids?.length);assert.equal(walls.length,1);
 const wall=walls[0],before=f.plan.walls.find((w:{id:string})=>w.id===wall.id),gap=wall.sourceVoids![0];
 assert.deepEqual(wall.start,before.start);assert.deepEqual(wall.end,before.end);assert.equal(wall.height,before.height);
 const x=(t:number)=>wall.start.x+(wall.end.x-wall.start.x)*t;
 assert.ok(Math.abs(x(gap.from)-14.986)<.002);assert.ok(Math.abs(x(gap.to)-18.868)<.002);
 const cut=segmentWallWithOpenings(wall,[],p.unit);
 assert.equal(cut.validOpenings.length,0,'a porch is not a door');
 assert.equal(cut.segments.length,2);assert.ok(cut.segments.every(s=>s.end.x<=14.987||s.start.x>=18.867));
 assert.deepEqual(read(f.recessPage,p),p);
});
test('do not subtract an unnamed gap, a gap on one face only, or a user wall',()=>{
 assert.equal(read({...f.recessPage,texts:[]}),f.plan);
 const missingFace={...f.recessPage,segments:f.recessPage.segments.filter((s:{ay:number})=>s.ay*.02645833333333333>5.4)};
 assert.equal(read(missingFace),f.plan);
 const user={...f.plan,walls:f.plan.walls.map((w:object)=>({...w,provenance:{source:'user'}}))};assert.equal(read(f.recessPage,user),user);
});

test('paving joints inside the source porch never screen the dimensioned entrance',()=>{
 const typed=applyDimensionedJoinery(f.plan,f.page,.02645833333333333,2).plan;
 const p=read(f.recessPage,typed),entry=p.doors.find(d=>d.id.endsWith('wh7-o0'))!;
 assert.ok(entry);assert.equal(p.walls.filter(w=>w.sourceVoids?.length).length,4);
 const blockers=p.walls.filter(w=>Math.abs(w.start.y-w.end.y)<.001&&w.start.y<entry.position.y&&w.start.y>5.3&&Math.min(w.start.x,w.end.x)<entry.position.x&&Math.max(w.start.x,w.end.x)>entry.position.x);
 for(const wall of blockers)assert.ok(segmentWallWithOpenings(wall,[],p.unit).segments.every(s=>entry.position.x<s.start.x||entry.position.x>s.end.x),wall.id);
 const noEntry={...typed,doors:typed.doors.filter(d=>d.id!==entry.id)};assert.equal(read(f.recessPage,noEntry).walls.filter(w=>w.sourceVoids?.length).length,1,'do not infer porch depth without the inset door');
 const differentDoor={...typed,doors:typed.doors.map(d=>d.id===entry.id?{...d,width:1.2}:d)};
 assert.ok(!read(f.recessPage,differentDoor).walls.find(w=>w.id.endsWith('wh5'))?.sourceVoids?.length,'a threshold must match the documented door width');
});
