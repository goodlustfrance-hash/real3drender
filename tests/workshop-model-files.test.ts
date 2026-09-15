import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {validateCatalogModel} from '../src/lib/catalog/catalog-model-validation.ts';
import {validateProjectAsset,isProjectAssetRejection} from '../src/lib/projects/project-asset-validation.ts';
import {kitchenCatalog} from '../src/lib/3d/kitchen-catalog.ts';
test('sept modules avec vrais GLB autonomes et vignettes correspondant aux pièces générées',()=>{
 for(const asset of kitchenCatalog){const file=readFileSync(new URL('../public'+asset.modelRef,import.meta.url));assert.deepEqual(validateCatalogModel(asset.modelRef,file),{format:'glb'});assert.ok(readFileSync(new URL('../public'+asset.thumbnailRef,import.meta.url),'utf8').includes('Module générique'));const doc=JSON.parse(file.subarray(20,20+file.readUInt32LE(12)).toString().trim());assert.ok(doc.nodes.length>1||asset.id==='asset-kitchen-worktop-60');assert.ok(doc.buffers.every((b:{uri?:string})=>!b.uri));}
});
test('objet personnel autorisé : GLB mesurable, UV et texture PNG embarqués',()=>{
 const file=readFileSync(new URL('./fixtures/workshop/table-damier.glb',import.meta.url)),validation=validateProjectAsset('table-damier.glb',file);assert.equal(isProjectAssetRejection(validation),false);
 const doc=JSON.parse(file.subarray(20,20+file.readUInt32LE(12)).toString().trim());assert.equal(doc.images[0].mimeType,'image/png');assert.ok(Number.isInteger(doc.images[0].bufferView));assert.ok(doc.meshes.every((m:{primitives:Array<{attributes:{TEXCOORD_0:number}}>})=>m.primitives[0].attributes.TEXCOORD_0===2));assert.equal(doc.nodes.length,5);
});
