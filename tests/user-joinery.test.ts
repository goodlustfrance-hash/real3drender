import test from 'node:test';
import assert from 'node:assert/strict';
import {joineryRepresentation} from '../src/lib/3d/joinery-representation.ts';
import type {Opening} from '../src/types/index.ts';
const door:Opening={id:'user-door',type:'door',position:{x:1,y:0},width:.9,height:2.05,confidence:1,provenance:{source:'user'}};
test('menuiseries génériques seulement pour les percements explicitement créés par l’utilisateur',()=>{
 const model=joineryRepresentation(door,.9,2.05);assert.ok(model?.generic);assert.equal(model?.leaves,1);assert.equal(model?.glazing,false);assert.equal(model?.width,.9);assert.equal(model?.height,2.05);
 const window=joineryRepresentation({...door,type:'window'},1.2,1.1);assert.equal(window?.leaves,2);assert.equal(window?.glazing,true);
 assert.equal(joineryRepresentation({...door,provenance:undefined},.9,2.05),null);
 assert.equal(joineryRepresentation({...door,heightStatus:'preview-default'},.9,2.05),null);
 assert.equal(joineryRepresentation({...door,type:'opening'},.9,2.05),null);
 assert.equal(joineryRepresentation(door,.9,NaN),null);
});
test('la menuiserie documentaire conserve son contrat et les faibles confiances restent refusées',()=>{
 const joinery={reference:'F-1',kind:'fenetre' as const,material:'Aluminium',leaves:3,method:'reference-mark' as const,confidence:.9,documentId:'authorized-fixture',page:1};
 const source:Opening={...door,type:'window',provenance:undefined,joinery};
 assert.deepEqual(joineryRepresentation(source,1.2,1.1),{width:1.2,height:1.1,profile:.04,panelDepth:.02,leaves:3,glazing:true,material:'Aluminium',reference:'F-1'});
 assert.equal(joineryRepresentation({...source,joinery:{...joinery,confidence:.4}},1.2,1.1),null);
});

test('an imported typed door has an opaque presentation panel without inventing documentary joinery', async () => {
 const {openingDisplayFrame}=await import('../src/lib/3d/joinery-representation.ts');
 const imported:Opening={...door,provenance:{source:'imported',provider:'pdf-vector'}};
 const before=structuredClone(imported);
 const display=openingDisplayFrame(imported,.9,2.05);
 assert.ok(display);assert.equal(display.glazing,false);assert.equal(display.panelDepth,.035);
 assert.equal(display.generic,undefined,'no fabricated hardware or user-design status');
 assert.match(display.reference,/non documenté/);
 assert.equal(joineryRepresentation(imported,.9,2.05),null,'presentation never certifies a schedule');
 assert.deepEqual(imported,before);
 for(const source of [{...imported,type:'opening' as const},{...imported,heightStatus:'preview-default' as const},{...imported,canonical:{physicalStatus:'ambiguous'} as Opening['canonical']}])assert.equal(openingDisplayFrame(source,.9,2.05),null);
 assert.equal(openingDisplayFrame(imported,.9,NaN),null);
});
