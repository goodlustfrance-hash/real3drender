import test from 'node:test';
import assert from 'node:assert/strict';
import {importPalette,readColorReference} from '../src/lib/color/palettes.ts';
import {colorHarmonies,lab,nearestColors} from '../src/lib/color/harmonies.ts';
import {objectBlueprint,objectOutlines} from '../src/lib/object-workshop/blueprint.ts';
import {newObjectDesign,validateObjectDesign} from '../src/lib/object-workshop/design.ts';
test('nuanciers importés : CSV cité, JSON, références distinctes et erreurs explicites',()=>{
 const p=importPalette('code;hex;name\nREF-01;#1256ab;"Bleu; marque"\nREF-02;#ffffff;Blanc','palette.csv','RAL');assert.equal(p.colors[0].name,'Bleu; marque');assert.equal(p.colors[0].system,'RAL');
 assert.equal(importPalette(JSON.stringify([{code:'P-01',hex:'#AA1122'}]),'palette.json','Pantone').colors[0].hex,'#aa1122');
 assert.throws(()=>importPalette('code,hex\na,#ff0000\na,#ff0000','a.csv','NCS'));assert.throws(()=>readColorReference({system:'FAKE',code:'x',name:'x',hex:'#ffffff'}));assert.throws(()=>importPalette('code,hex\nx,bad','a.csv','RAL'));
});
test('harmonies usuelles et distance CIELAB n’inventent pas une référence officielle',()=>{
 assert.deepEqual(colorHarmonies('#ff0000').complementary,['#ff0000','#00ffff']);assert.deepEqual(colorHarmonies('#ff0000').triadic,['#ff0000','#00ff00','#0000ff']);assert.ok(Math.abs(lab('#ffffff')[0]-100)<.001);
 assert.equal(nearestColors('#fefefe',[{hex:'#000000'},{hex:'#ffffff'}],1)[0].hex,'#ffffff');
 const d=newObjectDesign('custom');d.parts[0].colorReference={system:'NCS',code:'Imported-01',name:'Test',hex:d.parts[0].color};assert.ok(validateObjectDesign(d).parts[0].colorReference);d.parts[0].color='#ff0000';assert.equal(validateObjectDesign(d).parts[0].colorReference,undefined);
});
test('PDF multipage natif : vecteurs, couleurs, trois vues et nomenclature',async()=>{
 const d=newObjectDesign('custom');d.name='Création cotée';d.parts[0].width=83;const outlines=objectOutlines(d);for(const v of Object.values(outlines)){assert.ok(v.length>=4);assert.ok(v.every(e=>[...e.a,...e.b].every(Number.isFinite)));}
 const sphere=newObjectDesign('custom');sphere.parts[0].shape='sphere';for(const edges of Object.values(objectOutlines(sphere)))assert.ok(edges.length>8,'smooth object silhouette');
 const bytes=objectBlueprint(d);
 const {getDocument,OPS}=await import('pdfjs-dist/legacy/build/pdf.mjs');const loading=getDocument({data:new Uint8Array(bytes),useSystemFonts:true});const pdf=await loading.promise;
 try{assert.ok(pdf.numPages>=3);let text='';let vectorPaths=0;for(let i=1;i<=pdf.numPages;i++){const page=await pdf.getPage(i),content=await page.getTextContent();text+=content.items.map(item=>'str' in item?item.str:'').join(' ');const operators=await page.getOperatorList();vectorPaths+=operators.fnArray.filter(n=>n===OPS.constructPath).length;assert.ok(!operators.fnArray.includes(OPS.paintImageXObject));}assert.ok(vectorPaths>20);assert.match(text,/Dessus/);assert.match(text,/Côté droit/);assert.match(text,/83/);assert.match(text,/Création cotée/);}finally{await loading.destroy();}
});
