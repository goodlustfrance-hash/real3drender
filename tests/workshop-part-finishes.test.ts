import test from 'node:test';
import assert from 'node:assert/strict';
import { Box3, DataTexture, Mesh, MeshPhysicalMaterial, Vector3 } from 'three';
import { newObjectDesign, TEMPLATES, validateObjectDesign, type ObjectPart } from '../src/lib/object-workshop/design.ts';
import { buildObjectDesign, disposeObjectDesign } from '../src/lib/object-workshop/geometry.ts';
import { removeObjectPart, restoreObjectPart, crystalPendant } from '../src/lib/object-workshop/part-editing.ts';
import { MATERIAL_PRESETS } from '../src/lib/object-workshop/material-library.ts';
import { applyFinish } from '../src/lib/object-workshop/guided-workflow.ts';
import { updateGraphicMaterials } from '../src/lib/object-workshop/graphic-materials.ts';

test('all templates permit removal/restoration without changing other parts; one-part creations remain valid',()=>{
  for(const template of Object.keys(TEMPLATES) as (keyof typeof TEMPLATES)[]){
    const design=newObjectDesign(template),original=structuredClone(design);
    if(design.parts.length===1){assert.throws(()=>removeObjectPart(design,design.parts[0].id),/Gardez/);continue;}
    const target=design.parts.at(-1)!,result=removeObjectPart(design,target.id);
    assert.equal(result.design.parts.length,design.parts.length-1);assert.deepEqual(result.design.parts,design.parts.slice(0,-1));
    assert.deepEqual(restoreObjectPart(result.design,result.removed),design);assert.deepEqual(design,original);
    assert.equal(restoreObjectPart(design,result.removed),design);validateObjectDesign(result.design);
  }
});
test('quilting follows a rolled arm and the top of cushions while preserving measured size',()=>{
  const design=newObjectDesign('chesterfield'),arm=design.parts.find(p=>p.name==='Accoudoir roulé droit')!;
  for(const surface of ['front','top','all'] as const){
    const part={...arm,upholstery:'tufted' as const,upholsterySurface:surface,upholsterySize:12};
    const model=buildObjectDesign({...design,parts:[part]}),mesh=model.children[0] as Mesh;
    assert.equal(mesh.geometry.type,'SphereGeometry');assert.ok(mesh.geometry.getAttribute('position').count>10000);
    const size=new Box3().setFromObject(model).getSize(new Vector3());assert.ok(Math.abs(size.x-part.width/100)<1e-6);assert.ok(Math.abs(size.y-part.height/100)<1e-6);assert.ok(Math.abs(size.z-part.depth/100)<1e-6);
    disposeObjectDesign(model);
  }
  const cushion={...design.parts.find(p=>p.name==='Coussin 1')!,upholstery:'tufted' as const,upholsterySurface:'top' as const};
  const model=buildObjectDesign({...design,parts:[cushion]}),positions=(model.children[0] as Mesh).geometry.getAttribute('position'),tops=[];
  for(let i=0;i<positions.count;i++)if(Math.abs(positions.getX(i))<.15&&Math.abs(positions.getZ(i))<.2&&positions.getY(i)>0)tops.push(positions.getY(i));
  assert.ok(Math.max(...tops)-Math.min(...tops)>.004);disposeObjectDesign(model);
});
test('every finish is a validated exportable recipe; texture and optical parameters update without geometry rebuild',()=>{
  const design=newObjectDesign('table'),part=design.parts[0];const model=buildObjectDesign(design),mesh=model.children[0] as Mesh,geometry=mesh.geometry;
  const patterns=new Set<string>();let disposed=0;
  for(const preset of MATERIAL_PRESETS){
    const next=applyFinish(design,part.id,'element',{finish:preset.finish,color:preset.color,materialPreset:preset.id});
    const valid=validateObjectDesign(JSON.parse(JSON.stringify(next)));assert.equal(valid.parts[0].materialPreset,preset.id);assert.deepEqual(valid.parts.slice(1),design.parts.slice(1));
    updateGraphicMaterials(model,valid,{});const material=mesh.material as MeshPhysicalMaterial;
    assert.ok(material.isMeshPhysicalMaterial);assert.equal(mesh.geometry,geometry);assert.equal(material.color.getHexString(),preset.color.slice(1));
    if(material.map instanceof DataTexture){material.map.addEventListener('dispose',()=>disposed++);patterns.add(Buffer.from(material.map.image.data as Uint8Array).toString('base64'));}
    if(['crystal','diamond'].includes(preset.finish)){assert.equal(material.transmission,1);assert.ok(material.ior>1.5);}
    else assert.equal(material.transmission,0);
  }
  assert.ok(patterns.size>=9);assert.ok(disposed>=9);
  const plain=applyFinish(design,part.id,'element',{finish:'fabric'});updateGraphicMaterials(model,plain,{});const m=mesh.material as MeshPhysicalMaterial;assert.equal(m.transmission,0);assert.equal(m.dispersion,0);assert.equal(m.map,null);
  disposeObjectDesign(model);
});
test('faceted crystal pendants append under the selected lamp part with exact dimensions',()=>{
  const design=newObjectDesign('chandelier'),anchor=design.parts.at(-1)!;
  const pendant=crystalPendant(anchor,'new-crystal');assert.equal(pendant.y+pendant.height,anchor.y);
  const clean=validateObjectDesign({...design,parts:[...design.parts,pendant]}),model=buildObjectDesign(clean),mesh=model.children.at(-1) as Mesh;
  assert.equal(mesh.geometry.type,'OctahedronGeometry');assert.equal((mesh.material as MeshPhysicalMaterial).transmission,1);assert.equal(mesh.geometry.index,null);
  assert.deepEqual(clean.parts.slice(0,-1),design.parts);disposeObjectDesign(model);
});
test('preset/finish mismatches are rejected and changing category clears only the former preset',()=>{
  const design=newObjectDesign('table'),id=design.parts[0].id;
  const marble=applyFinish(design,id,'element',{finish:'marble',materialPreset:'nero',color:'#242727'});
  const wood=applyFinish(marble,id,'element',{finish:'wood'});assert.equal(wood.parts[0].materialPreset,undefined);validateObjectDesign(wood);
  assert.throws(()=>validateObjectDesign({...marble,parts:[{...marble.parts[0],materialPreset:'cognac'}]}),/finition/);
  assert.throws(()=>validateObjectDesign({...design,parts:[{...design.parts[0],upholsterySize:NaN}]}),/motif/);
  const large={...design,parts:Array.from({length:32},(_,i)=>({...design.parts[0],id:`p${i}`}))};assert.throws(()=>restoreObjectPart(large,{index:0,part:{...design.parts[0],id:'extra'} as ObjectPart}),/32/);
});

test('custom contours and turned profiles receive detailed quilting without changing their declared dimensions',()=>{
  for(const shape of ['contour','spline','lathe','cylinder','gem'] as const){
    const design=newObjectDesign('custom'),part=design.parts[0];part.shape=shape;part.upholstery='tufted';part.upholsterySurface='all';
    if(shape==='lathe')part.points=[{x:.4,y:0},{x:.8,y:.5},{x:.5,y:1}];
    else if(['contour','spline'].includes(shape))part.points=[{x:.1,y:.1},{x:.9,y:.1},{x:.9,y:.9},{x:.1,y:.9}];
    const model=buildObjectDesign(design),mesh=model.children[0] as Mesh,size=new Box3().setFromObject(model).getSize(new Vector3());
    assert.ok(mesh.geometry.attributes.position.count>500);assert.ok(Array.from(mesh.geometry.attributes.position.array).every(Number.isFinite));
    for(const value of size.toArray())assert.ok(Math.abs(value-.6)<1e-6);disposeObjectDesign(model);
  }
});
