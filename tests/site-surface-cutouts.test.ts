import test from 'node:test';
import assert from 'node:assert/strict';
import {sitePlatformPieces} from '../src/lib/3d/site-surface-cutouts.ts';
import {deckBands,type SiteSegment} from '../src/lib/plan-import/pdf-site-plan.ts';
const rect=(x:number,y:number,w:number,h:number)=>[{x,y},{x:x+w,y},{x:x+w,y:y+h},{x,y:y+h}];
const area=(p:Array<{x:number;y:number}>)=>Math.abs(p.reduce((s,a,i)=>{const b=p[(i+1)%p.length];return s+a.x*b.y-b.x*a.y;},0)/2);
test('basins crossing a platform edge remain entirely uncovered',()=>{
 assert.equal(sitePlatformPieces(rect(0,0,10,10),[rect(4,8,2,6)]).reduce((s,p)=>s+area(p),0),96);
 assert.equal(sitePlatformPieces(rect(0,0,10,10),[rect(4,4,2,2)]).reduce((s,p)=>s+area(p),0),96);
 assert.equal(sitePlatformPieces(rect(0,0,10,10),[rect(12,4,2,2)]).reduce((s,p)=>s+area(p),0),100);
});
test('a concave basin is subtracted without a runtime error or invented enclosure',()=>{
 const basin=[{x:2,y:2},{x:6,y:2},{x:6,y:4},{x:4,y:4},{x:4,y:6},{x:2,y:6}];
 assert.ok(Math.abs(sitePlatformPieces(rect(0,0,10,10),[basin]).reduce((s,p)=>s+area(p),0)-88)<1e-8);
});
test('deck contours retain documented setbacks instead of filling the bounding rectangle',()=>{
 const seg=(ax:number,ay:number,bx:number,by:number,width=.12):SiteSegment=>({ax,ay,bx,by,width,colour:'#000000'});
 const hatches=Array.from({length:40},(_,i)=>seg(i<20?0:2,.05+i*.1,6,.05+i*.1));
 const outline=[seg(0,0,0,2,.24),seg(2,2,2,4,.24),seg(6,0,6,4,.24)];
 const bands=deckBands(hatches,1,outline);
 assert.equal(bands.length,1);assert.ok(bands[0].polygon);assert.equal(area(bands[0].polygon!),20);
});
