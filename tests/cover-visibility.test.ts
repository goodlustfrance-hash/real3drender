import test from "node:test";
import assert from "node:assert/strict";
import { visibleCoverPolygons } from "../src/lib/3d/cover-visibility.ts";
import type { BuildingSurface } from "../src/lib/building/building-model.ts";
import type { DocumentedSurface } from "../src/lib/3d/documented-surfaces.ts";
const rect = (x: number, y: number, w: number, h: number) => [{x,y},{x:x+w,y},{x:x+w,y:y+h},{x,y:y+h}];
const cover = { id: "cover", levelId: "ground", outer: rect(0,0,10,10), holes: [], thickness: .25 } as unknown as BuildingSurface;
const roof = { id:"roof", kind:"roof-slab", levelId:"ground", polygon:rect(0,0,10,10), elevationZ:4.45, thickness:.25, evidence:{documentId:"pdf",sourceSha256:"a".repeat(64),page:1} } as DocumentedSurface;
const area = (polygons: ReturnType<typeof visibleCoverPolygons>) => polygons?.reduce((sum, polygon) => sum + Math.abs(polygon.reduce((value, p, i) => {const q=polygon[(i+1)%polygon.length];return value+p.x*q.y-q.x*p.y;},0)/2),0);
test("a documentary roof suppresses an exactly coplanar inferred cover",()=>assert.deepEqual(visibleCoverPolygons(cover,4.45,[roof]),[]));
test("only the overlap is removed, keeping the uncovered wing and source coordinates",()=>{
  const snapshot=JSON.stringify(cover);
  assert.equal(area(visibleCoverPolygons(cover,4.45,[{...roof,polygon:rect(0,0,6,10)}])),40);
  assert.equal(JSON.stringify(cover),snapshot);
});
test("roof holes are preserved and terrace labels do not override physical height",()=>{
  assert.equal(area(visibleCoverPolygons(cover,4.45,[{...roof,holes:[rect(3,3,2,2)]}])),4);
  assert.deepEqual(visibleCoverPolygons(cover,4.45,[{...roof,levelId:"upper"}]),[]);
  assert.equal(visibleCoverPolygons(cover,7.9,[roof]),null);
});
