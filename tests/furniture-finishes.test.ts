import test from 'node:test';
import assert from 'node:assert/strict';
import {BoxGeometry,Group,Mesh,MeshStandardMaterial,Texture} from 'three';
import {cloneFurnitureWithFinish} from '../src/lib/3d/furniture-finish-model.ts';
import {commitSceneEdit,createEditHistory,undo,redo} from '../src/lib/3d/edit-history.ts';
import {createSceneEdits,hasSceneEdits,isSceneEdits} from '../src/lib/3d/scene-edits.ts';
import {createEditsDocument,serializeEditsDocument,restoreSceneEdits} from '../src/lib/3d/edit-persistence.ts';
import {buildRenderSnapshot} from '../src/lib/3d/render-snapshot.ts';
import {buildRenderInstruction} from '../src/lib/render/render-instruction.ts';
import {buildImageRenderInput,isValidImageRenderInput} from '../src/lib/render/render-input.ts';
import {demoFurnitureCatalog} from '../src/lib/3d/furniture-catalog.ts';
import type {FurnitureFinish,FurniturePlacement,SceneEditContext} from '../src/lib/3d/types.ts';
import type {ProjectPlan} from '../src/types/index.ts';
const placement:FurniturePlacement={entityId:'sofa-1',entityType:'furniture',assetId:'asset-sofa-placeholder',levelId:'rdc',transform:{position:{x:1,y:1},elevationZ:0,rotationZ:0,scale:{x:1,y:1,z:1}}};
const context:SceneEditContext={placements:[placement],levelIds:['rdc'],catalog:demoFurnitureCatalog,walls:[],rooms:[],openings:[],unit:'m'};
const finish:FurnitureFinish={materialId:'fabric-woven-natural',color:'#b54638',roughness:.9,scale:2,rotationDegrees:45};
const plan:ProjectPlan={schemaVersion:'1.0',unit:'m',coordinateSystem:{unit:'m',origin:{x:0,y:0},axisX:{x:1,y:0},axisY:{x:0,y:1},positiveX:'right',positiveY:'up',documentOrientation:'landscape'},levels:[{id:'rdc',name:'RDC',index:0,elevationZ:0,height:2.5,unit:'m'}],walls:[],rooms:[],doors:[],windows:[],openings:[],stairs:[],detectedElements:[],confidence:1};

test('finition de mobilier enregistrée, réouverte, annulée et rétablie sans déplacement',()=>{
 const initial=createEditHistory(),result=commitSceneEdit(initial,{kind:'furniture-finish',entityId:'sofa-1',patch:finish},context);
 assert.equal(result.rejected,null);const e=result.history.present;assert.ok(hasSceneEdits(e));assert.deepEqual(e.furnitureFinishes?.['sofa-1'],finish);assert.deepEqual(e.furniture,{});assert.deepEqual(e.walls,{});
 const restored=restoreSceneEdits(serializeEditsDocument(createEditsDocument(e)));assert.deepEqual(restored,e);assert.equal(undo(result.history).present,initial.present);assert.deepEqual(redo(undo(result.history)).present,e);
 const reset=commitSceneEdit(result.history,{kind:'furniture-finish',entityId:'sofa-1',patch:null},context);assert.deepEqual(reset.history.present.furnitureFinishes,{});
 const replaced=commitSceneEdit(result.history,{kind:'furniture-replace',entityId:'sofa-1',assetId:'asset-table-placeholder'},context);assert.equal(replaced.history.present.furnitureFinishes?.['sofa-1'],undefined);
});
test('finition invalide ou objet inconnu rejeté avant sauvegarde',()=>{
 for(const patch of [{color:'red'},{color:null},{roughness:NaN},{roughness:2},{scale:0},{rotationDegrees:181},{materialId:'unknown'},{unexpected:'value'}]){
  const e={...createSceneEdits(),furnitureFinishes:{'sofa-1':patch}};assert.equal(isSceneEdits(e),false);
  assert.ok(commitSceneEdit(createEditHistory(),{kind:'furniture-finish',entityId:'sofa-1',patch:patch as FurnitureFinish},context).rejected);
 }
 assert.ok(commitSceneEdit(createEditHistory(),{kind:'furniture-finish',entityId:'missing',patch:finish},context).rejected);
});
test('matières GLB propres à chaque instance, réinitialisables, géométrie et originaux intacts',()=>{
 const source=new Group(),original=new MeshStandardMaterial({color:'#d0c0a0',map:new Texture(),normalMap:new Texture(),roughness:.4});const geometry=new BoxGeometry();source.add(new Mesh(geometry,original));let disposed=0;original.addEventListener('dispose',()=>disposed++);
 const a=cloneFurnitureWithFinish(source,{color:'#ff0000',roughness:.8}),b=cloneFurnitureWithFinish(source);const material=(g:Group|typeof a.model)=>(g.children[0] as Mesh).material as MeshStandardMaterial;
 assert.equal(material(a.model).color.getHexString(),'ff0000');assert.equal(material(a.model).roughness,.8);assert.equal(material(a.model).map,null);assert.equal(material(a.model).normalMap,original.normalMap);assert.equal(material(b.model),original);assert.equal(original.color.getHexString(),'d0c0a0');assert.equal((a.model.children[0] as Mesh).geometry,geometry);
 const replacement=new MeshStandardMaterial({color:'#123456'}),c=cloneFurnitureWithFinish(source,finish,replacement);assert.equal(material(c.model).color.getHexString(),'123456');assert.notEqual(material(c.model),replacement);a.dispose();b.dispose();c.dispose();assert.equal(disposed,0);geometry.dispose();original.dispose();replacement.dispose();
});
test('capture de rendu transmet teinte, matière, brillant et motif, même avec un prompt personnalisé',()=>{
 const edits={...createSceneEdits(),furnitureFinishes:{'sofa-1':finish,'hidden-object':finish},materialOverrides:{'wall-1':{color:'#abcdef'}},surfaceMaterials:{'terrace-1':'wood-oak-natural'}};
 const snapshot=buildRenderSnapshot({projectId:'test',plan,edits,furniture:[placement],framing:null,activeLevelId:null,defaultFov:45});assert.deepEqual(snapshot.furnitureFinishes,{'sofa-1':finish});assert.deepEqual(snapshot.materialOverrides,edits.materialOverrides);
 for(const custom of [undefined,'Rendu lumineux']){const instruction=buildRenderInstruction(snapshot,undefined,undefined,custom);for(const required of ['Tissu tissé naturel','#b54638','rugosité 0.9','motif ×2','45°','#abcdef','Chêne naturel'])assert.ok(instruction.includes(required),required);}
 const input=buildImageRenderInput({referenceImage:'data:image/png;base64,abc',captureWidth:100,captureHeight:100,snapshot,quality:'preview'});assert.ok(isValidImageRenderInput(input));assert.equal(isValidImageRenderInput({...input,snapshot:{...snapshot,furnitureFinishes:{a:{color:'broken'}}}}),false);
});
test('dupliquer conserve la finition dans la même entrée d’historique',()=>{
 const clone={...placement,entityId:'sofa-2'};
 const result=commitSceneEdit(createEditHistory(),{kind:'review-batch',entityId:clone.entityId,operations:[{kind:'furniture-add',placement:clone},{kind:'furniture-finish',entityId:clone.entityId,patch:finish}]},context);
 assert.equal(result.rejected,null);assert.equal(result.history.past.length,1);assert.deepEqual(result.history.present.furnitureFinishes?.['sofa-2'],finish);assert.equal(undo(result.history).present.addedFurniture.length,0);
});
