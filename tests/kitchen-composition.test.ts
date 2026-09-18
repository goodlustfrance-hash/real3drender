import test from 'node:test';
import assert from 'node:assert/strict';
import { kitchenComposition, moveFurnitureGroup } from '../src/lib/3d/kitchen-composition.ts';
import { kitchenCatalog } from '../src/lib/3d/kitchen-catalog.ts';
import { kitchenConflicts } from '../src/lib/3d/kitchen-conflicts.ts';
import { createSceneEdits, applySceneEditOperation, applyFurnitureEdits, isSceneEdits } from '../src/lib/3d/scene-edits.ts';
import { createEditHistory, commitSceneEdit, undo, redo } from '../src/lib/3d/edit-history.ts';
const context={rooms:[],walls:[],openings:[],placements:[],catalog:kitchenCatalog,unit:'m' as const,levelIds:['rdc']};
test('cuisines droite et L : modules ordinaires groupés, sauvegardables, sans collision entre caissons',()=>{
 for(const shape of ['straight','l'] as const){
  const result=applySceneEditOperation(createSceneEdits(),kitchenComposition({shape,origin:{x:.15,y:.15},levelId:'rdc',roomId:'r1',unit:'m',id:'group-test'}),context);assert.ok(result.ok);if(!result.ok)return;
  const edits=result.edits;assert.equal(edits.furnitureGroups?.length,1);assert.ok(isSceneEdits(JSON.parse(JSON.stringify(edits))));assert.ok(edits.addedFurniture.every(p=>p.levelId==='rdc'&&p.roomId==='r1'));
  assert.deepEqual(kitchenConflicts(edits.addedFurniture,kitchenCatalog,[],[],'m'),[]);
  const moved=applySceneEditOperation(edits,moveFurnitureGroup(edits.addedFurniture,edits.furnitureGroups![0],1,2,90),{...context,placements:edits.addedFurniture});assert.ok(moved.ok);if(!moved.ok)return;
  const after=applyFurnitureEdits([],moved.edits);const before=edits.addedFurniture;
  for(let i=1;i<after.length;i++){assert.ok(Math.abs(Math.hypot(after[i].transform.position.x-after[0].transform.position.x,after[i].transform.position.y-after[0].transform.position.y)-Math.hypot(before[i].transform.position.x-before[0].transform.position.x,before[i].transform.position.y-before[0].transform.position.y))<1e-8);assert.equal(after[i].transform.elevationZ,before[i].transform.elevationZ);}
 }
});
test('appareil à taille fixe refuse une déformation et un remplacement d’objet déformé',()=>{
 const op=kitchenComposition({shape:'straight',origin:{x:0,y:0},levelId:'rdc',unit:'m',id:'group-test'}),result=applySceneEditOperation(createSceneEdits(),op,context);assert.ok(result.ok);if(!result.ok)return;
 const c={...context,placements:result.edits.addedFurniture},oven=c.placements.find(p=>p.assetId==='asset-kitchen-oven-60')!,base=c.placements[0];
 assert.equal(applySceneEditOperation(result.edits,{kind:'furniture-transform',entityId:oven.entityId,patch:{scale:{x:1.1,y:1,z:1}}},c).ok,false);
 const stretched=applySceneEditOperation(result.edits,{kind:'furniture-transform',entityId:base.entityId,patch:{scale:{x:1.1,y:1,z:1}}},c);assert.ok(stretched.ok);if(stretched.ok)assert.equal(applySceneEditOperation(stretched.edits,{kind:'furniture-replace',entityId:base.entityId,assetId:oven.assetId},c).ok,false);
});
test('composition atomique entièrement annulable et rétablie',()=>{
 const h=createEditHistory(createSceneEdits()),committed=commitSceneEdit(h,kitchenComposition({shape:'l',origin:{x:0,y:0},levelId:'rdc',unit:'m',id:'group-test'}),context);assert.equal(committed.rejected,null);
 assert.equal(undo(committed.history).present.addedFurniture.length,0);assert.deepEqual(redo(undo(committed.history)).present,committed.history.present);
});
test('conflits avec mur et passage expliqués sans modifier les objets',()=>{
 const result=applySceneEditOperation(createSceneEdits(),kitchenComposition({shape:'straight',origin:{x:0,y:0},levelId:'rdc',unit:'m',id:'group-test'}),context);assert.ok(result.ok);if(!result.ok)return;
 const placements=result.edits.addedFurniture,before=structuredClone(placements);
 const wall={id:'host',start:{x:0,y:0},end:{x:4,y:0},height:2.7,thickness:.2,levelId:'rdc',confidence:1,thicknessStatus:'known' as const,baseElevationZ:0};
 const door={id:'door',type:'door' as const,hostWallId:'host',positionOnWall:.25,width:.9,height:2.1,elevationZ:0,position:{x:1,y:0},confidence:1};
 const warnings=kitchenConflicts(placements,kitchenCatalog,[wall],[door],'m');
 assert.ok(warnings.some(w=>w.message.includes('traverse le mur')));assert.ok(warnings.some(w=>w.message.includes('passage de la porte')));assert.deepEqual(placements,before);
});

test('les conflits utilisent Y pour la profondeur et Z pour la hauteur', () => {
 const cabinet = { entityId: 'base', entityType: 'furniture' as const, assetId: 'asset-kitchen-base-60', levelId: 'rdc', transform: { position: {x: 0, y: 0}, elevationZ: 0, rotationZ: 0, scale: {x: 1, y: 1, z: 1} } };
 const neighbor = {...cabinet, entityId: 'neighbor', transform: {...cabinet.transform, position: {x: 0, y: .8}}};
 assert.equal(kitchenConflicts([cabinet, neighbor], kitchenCatalog, [], [], 'm').length, 0);
 const deeper = {...cabinet, transform: {...cabinet.transform, scale: {x: 1, y: 2, z: 1}}};
 assert.ok(kitchenConflicts([deeper, neighbor], kitchenCatalog, [], [], 'm').length > 0);
 const taller = {...cabinet, transform: {...cabinet.transform, scale: {x: 1, y: 1, z: 2}}};
 assert.equal(kitchenConflicts([taller, neighbor], kitchenCatalog, [], [], 'm').length, 0);
 const above = {...neighbor, transform: {...cabinet.transform, elevationZ: 1.2}};
 assert.equal(kitchenConflicts([cabinet, above], kitchenCatalog, [], [], 'm').length, 0);
 assert.ok(kitchenConflicts([taller, above], kitchenCatalog, [], [], 'm').length > 0);
});
