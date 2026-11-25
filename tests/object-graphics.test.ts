import test from 'node:test';
import assert from 'node:assert/strict';
import {Mesh,MeshStandardMaterial,Vector3} from 'three';
import {newObjectDesign,validateObjectDesign} from '../src/lib/object-workshop/design.ts';
import {buildObjectDesign,disposeObjectDesign,measureObjectDesign} from '../src/lib/object-workshop/geometry.ts';
import {createGraphicDecals,decalAtHit,updateGraphicMaterials} from '../src/lib/object-workshop/graphic-materials.ts';
import {organicProblem} from '../src/lib/object-workshop/organic.ts';
const asset={id:'logo',name:'Motif',dataUrl:'data:image/png;base64,YQ==',width:100,height:100};
test('courbes extrudées et tournées respectent les cotes sans coordonnées invalides',()=>{
  for(const shape of ['spline','lathe'] as const){
    const d=newObjectDesign('custom');d.parts[0]={...d.parts[0],shape,width:75,height:81,depth:12,points:shape==='spline'?[{x:.1,y:.1},{x:.8,y:.1},{x:.9,y:.8},{x:.2,y:.9}]:[{x:.3,y:0},{x:.8,y:.5},{x:.6,y:1}]};
    const model=buildObjectDesign(d),size=measureObjectDesign(model);assert.ok(Math.abs(size.width-.75)<1e-6);assert.ok(Math.abs(size.height-.81)<1e-6);assert.ok(Math.abs(size.depth-.12)<1e-6);
    const mesh=model.children[0] as Mesh;assert.ok([...mesh.geometry.attributes.position.array,...mesh.geometry.attributes.normal.array].every(Number.isFinite));disposeObjectDesign(model);
  }
  assert.ok(organicProblem([{x:.2,y:.8},{x:.4,y:.2}],true));
});
test('les motifs modifient les UV sans reconstruire la géométrie, les logos épousent la face touchée',()=>{
  const d=newObjectDesign('custom');d.graphics={logo:asset};const p=d.parts[0];p.shape='box';p.texture={assetId:'logo',repeat:[3,2],offset:[.2,-.4],rotation:.5};
  const model=buildObjectDesign(d),mesh=model.children[0] as Mesh,geometry=mesh.geometry;
  const canvases={logo:{width:100,height:100} as HTMLCanvasElement};updateGraphicMaterials(model,d,canvases);
  const map=(mesh.material as MeshStandardMaterial).map!;assert.deepEqual(map.repeat.toArray(),[3,2]);assert.deepEqual(map.offset.toArray(),[.2,-.4]);assert.equal(map.rotation,.5);
  p.color='#cc3366';updateGraphicMaterials(model,d,canvases);assert.equal(mesh.geometry,geometry);assert.equal((mesh.material as MeshStandardMaterial).map,map);
  const hit=mesh.localToWorld(new Vector3(0,0,p.depth/200));p.decals=[decalAtHit(p,mesh,hit,new Vector3(0,0,1),{assetId:'logo',widthCm:10,aspect:1,rotation:0})];
  assert.equal(validateObjectDesign(d).parts[0].decals?.length,1);const decals=createGraphicDecals(model,d,canvases);assert.equal(decals.children.length,1);const logo=decals.children[0] as Mesh;
  assert.ok(logo.geometry.attributes.position.count>0);const z=hit.z;for(let i=0;i<logo.geometry.attributes.position.count;i++)assert.ok(Math.abs(logo.geometry.attributes.position.getZ(i)-z)<1e-6);
  disposeObjectDesign(decals);disposeObjectDesign(model);
});
test('une recette refuse les références manquantes et les paramètres de projection invalides',()=>{
 const d=newObjectDesign('custom');d.parts[0].texture={assetId:'absent',repeat:[1,1],offset:[0,0],rotation:0};assert.throws(()=>validateObjectDesign(d));
 d.graphics={logo:asset};d.parts[0].texture.assetId='logo';assert.doesNotThrow(()=>validateObjectDesign(d));d.parts[0].texture.repeat[0]=Infinity;assert.throws(()=>validateObjectDesign(d));
});
