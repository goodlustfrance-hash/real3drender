import test from 'node:test';
import assert from 'node:assert/strict';
import { rasterSettings } from '../src/lib/3d/raster-policy.ts';
const facts={renderer:'Intel Iris Xe Graphics',webgl2:true,floatTarget:true,floatLinear:true,maxTextureSize:16384,maxArrayLayers:256,memoryGB:8};

test('Iris Xe cannot bypass GPU precautions via a high-resolution raster or presentation export',()=>{
  for(const quality of ['studio','presentation'] as const){
    const result=rasterSettings(facts,2048,quality);
    assert.equal(result.quality,'studio');assert.equal(result.longEdge,1200);assert.match(result.warning!,/mode léger/);
  }
  assert.deepEqual(rasterSettings(facts,800,'studio'),{quality:'studio',longEdge:800,warning:undefined});
});
test('unknown, software and limited-memory adapters use the same lightweight fallback',()=>{
  for(const renderer of ['unknown','WebKit WebGL','SwiftShader'])assert.equal(rasterSettings({...facts,renderer},2560,'presentation').quality,'studio');
  assert.equal(rasterSettings({...facts,renderer:'NVIDIA RTX 4070',memoryGB:4},2560,'presentation').longEdge,1200);
});
test('recognized discrete graphics retain the selected raster settings',()=>{
  assert.deepEqual(rasterSettings({...facts,renderer:'NVIDIA RTX 4070'},2048,'presentation'),{quality:'presentation',longEdge:2048,warning:undefined});
});
