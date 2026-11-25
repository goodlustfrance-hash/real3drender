import test from 'node:test';
import assert from 'node:assert/strict';
import { Mesh } from 'three';
import { newObjectDesign,validateObjectDesign } from '../src/lib/object-workshop/design.ts';
import { buildObjectDesign,disposeObjectDesign } from '../src/lib/object-workshop/geometry.ts';
test('Chesterfield quilting is recessed geometry; stitching exports as real meshes',()=>{
 const design=validateObjectDesign(newObjectDesign('chesterfield')),before=JSON.stringify(design),model=buildObjectDesign(design);
 const back=model.children.find(n=>n.name==='Dossier') as Mesh;
 const pos=back.geometry.getAttribute('position');const front:number[]=[];
 for(let i=0;i<pos.count;i++)if(Math.abs(pos.getX(i))<.5&&Math.abs(pos.getY(i))<.12&&pos.getZ(i)>0)front.push(pos.getZ(i));
 assert.ok(Math.max(...front)-Math.min(...front)>.005,'capitonnage has measurable depth');
 let threads=0;model.traverse(n=>{if(n.userData.upholsteryDetail)threads++;});assert.equal(threads,3);
 assert.deepEqual(model.userData.real3dObjectDesign,design);assert.equal(JSON.stringify(design),before);disposeObjectDesign(model);
});
test('new templates remain editable recipes and detail flags support rounded arms and reject invalid surfaces',()=>{
 for(const key of ['chesterfield','club','stitched','ottoman'] as const){const d=newObjectDesign(key);assert.doesNotThrow(()=>validateObjectDesign(d));const m=buildObjectDesign(d);assert.ok(m.children.length>=6);disposeObjectDesign(m);}
 const bad=newObjectDesign('custom');bad.parts[0].shape='sphere';bad.parts[0].upholstery='tufted';assert.doesNotThrow(()=>validateObjectDesign(bad));
 const invalid={...bad,parts:[{...bad.parts[0],upholsterySurface:'invalid'}]};assert.throws(()=>validateObjectDesign(invalid),/Surface/);
});
