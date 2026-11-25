import test from 'node:test';
import assert from 'node:assert/strict';
import {Box3,Mesh,MeshStandardMaterial,Vector3} from 'three';
import {contourProblem,designBounds,newObjectDesign,resizeObject,TEMPLATES,validateObjectDesign,readObjectDesignGlb} from '../src/lib/object-workshop/design.ts';
import {buildObjectDesign,disposeObjectDesign,measureObjectDesign} from '../src/lib/object-workshop/geometry.ts';

test('les modèles cotés mesurent leurs cotes réelles, en mètres, avec leur base au sol',()=>{
  for(const template of Object.keys(TEMPLATES) as Array<keyof typeof TEMPLATES>){
    const design=resizeObject(newObjectDesign(template),{width:243.5,depth:91.7,height:87.2});
    const model=buildObjectDesign(design),size=measureObjectDesign(model),box=new Box3().setFromObject(model);
    assert.ok(Math.abs(size.width-2.435)<.00001);assert.ok(Math.abs(size.depth-.917)<.00001);assert.ok(Math.abs(size.height-.872)<.00001);
    assert.ok(Math.abs(box.min.y)<.00001);assert.ok(Math.abs(box.getCenter(new Vector3()).x)<.00001);
    assert.deepEqual(model.userData.real3dObjectDesign,validateObjectDesign(design));disposeObjectDesign(model);
  }
});
test('un contour concave devient une géométrie extrudée aux trois cotes, les tracés croisés sont refusés',()=>{
  const points=[{x:.1,y:.1},{x:.9,y:.1},{x:.9,y:.4},{x:.5,y:.4},{x:.5,y:.9},{x:.1,y:.9}];
  assert.equal(contourProblem(points),null);
  const design=newObjectDesign('custom');design.parts[0]={...design.parts[0],shape:'contour',points,width:70,height:45,depth:4};
  const model=buildObjectDesign(design),size=measureObjectDesign(model);assert.ok(Math.abs(size.width-.7)<.00001);assert.ok(Math.abs(size.height-.45)<.00001);assert.ok(Math.abs(size.depth-.04)<.00001);disposeObjectDesign(model);
  assert.match(contourProblem([{x:0,y:0},{x:1,y:1},{x:0,y:1},{x:1,y:0}])!,/croise/);
  assert.ok(contourProblem([{x:0,y:0},{x:.5,y:0},{x:1,y:0}]));assert.ok(contourProblem([]));
});
test('chaque élément conserve ses propres mesures et sa couleur, sans modifier les autres',()=>{
  const original=newObjectDesign('table'),changed=structuredClone(original);changed.parts[0].color='#ff0000';changed.parts[0].width=180;
  const a=buildObjectDesign(original),b=buildObjectDesign(changed);
  assert.equal(designBounds(changed).width,180);assert.equal(designBounds(original).width,160);
  const material=(group:typeof a,index:number)=>(group.children[index] as Mesh).material as MeshStandardMaterial;
  assert.notEqual(material(a,0),material(b,0));assert.equal(material(b,0).color.getHexString(),'ff0000');
  assert.equal(material(b,1).color.getHexString(),'303637');disposeObjectDesign(a);disposeObjectDesign(b);
});
test('les paramètres invalides et les fausses recettes GLB sont refusés avant sauvegarde',()=>{
  const d=newObjectDesign('custom');
  for(const patch of [{width:0},{height:NaN},{depth:3000},{x:Infinity},{color:'url(evil)'},{finish:'unknown'},{shape:'unknown'},{shape:'contour',points:[]}])assert.throws(()=>validateObjectDesign({...d,parts:[{...d.parts[0],...patch}]}));
  assert.throws(()=>validateObjectDesign({...d,parts:[d.parts[0],d.parts[0]]}));
  assert.throws(()=>validateObjectDesign({...d,parts:Array.from({length:33},(_,i)=>({...d.parts[0],id:String(i)}))}));
  assert.throws(()=>readObjectDesignGlb(new Uint8Array(20)));
});
