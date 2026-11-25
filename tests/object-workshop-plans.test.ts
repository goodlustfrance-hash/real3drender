import test from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import {newObjectDesign,validateObjectDesign} from '../src/lib/object-workshop/design.ts';
import {buildObjectDesign,measureObjectDesign,disposeObjectDesign} from '../src/lib/object-workshop/geometry.ts';
import {importObjectPlans} from '../src/lib/object-workshop/plan-import.ts';
import {validatePlanReferences} from '../src/lib/object-workshop/plan-references.ts';
import {objectBlueprint} from '../src/lib/object-workshop/blueprint.ts';

test('multiple image plans retain dimensions, role and reference inside recipe',async()=>{
  const png=await sharp({create:{width:160,height:80,channels:3,background:'#ffffff'}}).png().toBuffer();
  const refs=await importObjectPlans([new File([new Uint8Array(png)],'face.png'),new File([new Uint8Array(png)],'dessus.png')]);
  assert.equal(refs.length,2);refs[1].view='top';assert.equal(refs[0].width,160);
  const design=validateObjectDesign({...newObjectDesign('custom'),references:refs});assert.deepEqual(design.references,refs);
  assert.throws(()=>validatePlanReferences([...refs,...refs]),/invalide/);
});
test('PDF complete dossier is rasterized into separate usable views',async()=>{
  const pdf=objectBlueprint(newObjectDesign('table'));
  const refs=await importObjectPlans([new File([new Uint8Array(pdf)],'table-cotee.pdf',{type:'application/pdf'})]);
  assert.ok(refs.length>=2);assert.ok(refs.every(r=>r.dataUrl.startsWith('data:image/jpeg;base64,')));assert.ok(refs[0].name.includes('page 1'));
});
test('front, top and side profiles all produce explicit physical dimensions',()=>{
  for(const profileView of ['front','top','side'] as const){const d=newObjectDesign('custom');d.parts[0]={...d.parts[0],shape:'contour',profileView,width:120,height:8,depth:70,points:[{x:.1,y:.1},{x:.9,y:.1},{x:.6,y:.9},{x:.1,y:.9}]};
    const g=buildObjectDesign(d),size=measureObjectDesign(g);assert.ok(Math.abs(size.width-1.2)<1e-6);assert.ok(Math.abs(size.height-.08)<1e-6);assert.ok(Math.abs(size.depth-.7)<1e-6);disposeObjectDesign(g);
  }
});
test('invalid formats and too many pages are rejected',async()=>{
  await assert.rejects(()=>importObjectPlans([new File(['fake'],'drawing.svg')]),/Formats/);
  await assert.rejects(()=>importObjectPlans([new File(['fake'],'drawing.pdf')]),/PDF valide/);
  await assert.rejects(()=>importObjectPlans(Array.from({length:13},()=>new File(['x'],'a.png'))),/12 fichiers/);
});
