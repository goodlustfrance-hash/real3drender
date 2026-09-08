import test from 'node:test';
import assert from 'node:assert/strict';
import { canonicalizeElement } from '../src/lib/architecture/canonical-elements.ts';
import { resolveArchitecturalHost } from '../src/lib/architecture/host-resolution.ts';
const source={documentId:'drawing',page:1,documentType:'roof',label:'Terrace',confidence:1};
const polygon=[{x:0,y:0},{x:4,y:0},{x:4,y:4},{x:0,y:4}];
const host=canonicalizeElement({id:'roof',type:'RoofTerrace',label:'roof',levelId:'upper',geometry:{footprint:polygon},sourceRefs:[source],sourceMeasurements:[{property:'elevation',value:6,unit:'m',method:'view-dimension',source}],confidence:1});
const basin=canonicalizeElement({id:'basin',type:'WaterFeature',label:'spa',levelId:'upper',geometry:{footprint:polygon.map(p=>({x:1+p.x/2,y:1+p.y/2}))},sourceRefs:[source],sourceMeasurements:[],confidence:1});
test('roof object inherits elevation from its unique containing documented host',()=>{const e=resolveArchitecturalHost(basin,[host]);assert.equal(e.dimensions.elevation,6);assert.equal(e.hostId,'roof');});
test('overlapping ground host cannot capture a roof object',()=>{assert.equal(resolveArchitecturalHost(basin,[{...host,levelId:'ground'}]).status,'unresolved');});
test('ambiguous hosts and host voids remain unresolved',()=>{assert.equal(resolveArchitecturalHost(basin,[host,{...host,id:'other'}]).status,'unresolved');assert.equal(resolveArchitecturalHost(basin,[{...host,geometry:{footprint:polygon,holes:[polygon]}}]).status,'unresolved');});

test('a void wholly beneath an object is not a valid supporting slab',()=>{
 const hole=[{x:1.5,y:1.5},{x:2,y:1.5},{x:2,y:2},{x:1.5,y:2}];
 assert.equal(resolveArchitecturalHost(basin,[{...host,geometry:{footprint:polygon,holes:[hole]}}]).status,'unresolved');
});
