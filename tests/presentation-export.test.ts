import test from 'node:test';
import assert from 'node:assert/strict';
import { exportDimensions } from '../src/lib/3d/capture-presentation.ts';
import { metricBoxGeometry } from '../src/lib/3d/metric-box.ts';
test('export resolution comes from the renderer target and remains within texture and memory limits',()=>{
 assert.deepEqual(exportDimensions(800,600,2560,8192),{width:2560,height:1920});
 assert.deepEqual(exportDimensions(390,780,1600,8192),{width:800,height:1600});
 const large=exportDimensions(800,800,8192,16384);assert.ok(large.width*large.height<=8_001_000);assert.ok(large.width<=4096);
 assert.equal(exportDimensions(800,600,2560,1024).width,1024);
 assert.throws(()=>exportDimensions(0,600,2560,8192));
});
test('one metre of wall keeps the same UV scale across long/short/oblique wall boxes',()=>{
 for(const length of [1,3,8]) {
  const geometry=metricBoxGeometry(length,2.7,.2,12),p=geometry.getAttribute('position'),n=geometry.getAttribute('normal'),uv=geometry.getAttribute('uv');
  const front=Array.from({length:p.count},(_,i)=>i).filter(i=>n.getZ(i)>.5);
  const us=front.map(i=>uv.getX(i)),vs=front.map(i=>uv.getY(i));
  assert.ok(Math.abs(Math.max(...us)-Math.min(...us)-length)<1e-5);
  assert.ok(Math.abs(Math.max(...vs)-Math.min(...vs)-2.7)<1e-5);
  geometry.dispose();
 }
});
