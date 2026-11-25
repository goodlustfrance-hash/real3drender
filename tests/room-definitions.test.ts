import assert from 'node:assert/strict';
import test from 'node:test';
import { applyRoomDefinitions, isRoomDefinition } from '../src/lib/3d/room-definitions.ts';
import { workshopRefFor } from '../src/lib/3d/workshop-room.ts';
import { effectivePlan } from '../src/lib/3d/effective-plan.ts';
import { applyOpeningEdits, createSceneEdits, isSceneEdits } from '../src/lib/3d/scene-edits.ts';
import { commitSceneEdit, createEditHistory, undo, redo } from '../src/lib/3d/edit-history.ts';
import { createEditsDocument, loadEditsDocument, serializeEditsDocument } from '../src/lib/3d/edit-persistence.ts';
import { createSaveEditsHandler } from '../src/lib/projects/save-edits-handler.ts';
import type { ProjectPlan, Room, Wall } from '../src/types/index.ts';
import type { SceneEditContext, SceneEdits } from '../src/lib/3d/types.ts';

const room: Room = {id:'r1',name:'Pièce 1',type:'unknown',levelId:'rdc',position:{x:2,y:2},polygon:[{x:0,y:0},{x:4,y:0},{x:4,y:4},{x:0,y:4}],confidence:.8};
const wall: Wall = {id:'w1',start:{x:0,y:0},end:{x:4,y:0},height:2.7,thickness:.2,thicknessStatus:'known',baseElevationZ:0,levelId:'rdc',confidence:.8,architecturalRole:'unconfirmed'};
const source: ProjectPlan = {schemaVersion:'1.0',unit:'m',coordinateSystem:{unit:'m',origin:{x:0,y:0},axisX:{x:1,y:0},axisY:{x:0,y:1},positiveX:'right',positiveY:'down',documentOrientation:'square'},levels:[{id:'rdc',name:'RDC',index:0,elevationZ:0,height:2.7,unit:'m'}],rooms:[room],walls:[wall],doors:[{id:'d1',type:'door',hostWallId:'w1',positionOnWall:.5,position:{x:2,y:0},width:.9,height:2.1,elevationZ:0,confidence:1,levelId:'rdc'}],windows:[],openings:[],stairs:[],detectedElements:[],confidence:.8};
const context: SceneEditContext = {rooms:[room],walls:[wall],openings:source.doors,levels:source.levels,levelIds:['rdc'],unit:'m',catalog:[],placements:[]};
const define = () => commitSceneEdit(createEditHistory(),{kind:'room-define',entityId:'r1',name:'Cuisine familiale',roomType:'kitchen'},context);

test('définir une pièce change ses données effectives sans toucher à sa géométrie ni au plan source',()=>{
 const before=structuredClone(source), result=define(); assert.equal(result.rejected,null);
 const plan=effectivePlan(source,result.history.present);
 assert.equal(plan.rooms[0].name,'Cuisine familiale'); assert.equal(plan.rooms[0].type,'kitchen'); assert.equal(plan.rooms[0].semanticSource,'user');
 assert.deepEqual(plan.rooms[0].polygon,source.rooms[0].polygon); assert.equal(plan.walls,source.walls); assert.equal(plan.doors,source.doors); assert.deepEqual(source,before);
 assert.equal(effectivePlan(source,result.history.present),plan,'cached');
 const revised=commitSceneEdit(result.history,{kind:'room-define',entityId:'r1',name:'Salle de bain',roomType:'bathroom'},context);
 assert.equal(effectivePlan(source,revised.history.present).rooms[0].type,'bathroom','cache invalidated');
});
test('annuler, refaire et recharger conservent la définition exacte',()=>{
 const result=define(); assert.equal(effectivePlan(source,undo(result.history).present).rooms[0].type,'unknown');
 const restored=redo(undo(result.history)); assert.deepEqual(restored.present,result.history.present);
 const loaded=loadEditsDocument(serializeEditsDocument(createEditsDocument(restored.present))); assert.ok(loaded.ok);
 assert.deepEqual(loaded.document.edits,result.history.present); assert.equal(effectivePlan(source,loaded.document.edits).rooms[0].name,'Cuisine familiale');
});
test('renumérotation : la fonction suit son espace et son niveau, jamais un ID réutilisé ailleurs',()=>{
 const definitions=define().history.present.roomDefinitions;
 const moved={...room,id:'r2'}; const unrelated={...room,position:{x:11,y:11},polygon:room.polygon!.map(p=>({x:p.x+10,y:p.y+10}))};
 const rooms=applyRoomDefinitions([unrelated,moved,{...room,levelId:'etage'}],definitions);
 assert.equal(rooms[0].type,'unknown');assert.equal(rooms[1].type,'kitchen');assert.equal(rooms[2].type,'unknown');
});
test('deux pièces fusionnées ne reçoivent pas arbitrairement une ancienne fonction',()=>{
 const definitions={a:{reference:{roomId:'old-a',levelId:'rdc',anchor:{x:1,y:1}},type:'kitchen' as const},b:{reference:{roomId:'old-b',levelId:'rdc',anchor:{x:3,y:3}},type:'bathroom' as const}};
 assert.equal(applyRoomDefinitions([room],definitions)[0].type,'unknown');
});
test('retirer une pièce préserve murs et ouvertures, reste restaurable après rechargement',()=>{
 const defined=define().history; const removed=commitSceneEdit(defined,{kind:'room-delete',entityId:'r1'},context); assert.equal(removed.rejected,null);
 const plan=effectivePlan(source,removed.history.present);assert.equal(plan.rooms.length,0);assert.equal(plan.walls,source.walls);assert.equal(plan.doors,source.doors);
 const loaded=loadEditsDocument(serializeEditsDocument(createEditsDocument(removed.history.present)));assert.ok(loaded.ok);
 const restored=commitSceneEdit(createEditHistory(loaded.document.edits),{kind:'room-restore',entityId:'r1'},{...context,rooms:[]});assert.equal(restored.rejected,null);
 assert.equal(effectivePlan(source,restored.history.present).rooms[0].type,'kitchen');
});
test('confirmation du rôle du mur et suppression avec ses ouvertures utilisent le moteur partagé',()=>{
 const confirmed=commitSceneEdit(createEditHistory(),{kind:'building-review',entityId:'w1',changes:[{id:'w1',decision:{kind:'wall',action:'confirm',fields:['role'],confirmedAt:'2026-10-07T00:00:00Z'}}]},context);assert.equal(confirmed.rejected,null);
 assert.equal(effectivePlan(source,confirmed.history.present).walls.find(w=>w.id==='w1')?.architecturalRole,'wall');
 const removed=commitSceneEdit(confirmed.history,{kind:'wall-delete',entityId:'w1'},context);assert.equal(removed.rejected,null);
 const plan=effectivePlan(source,removed.history.present);assert.equal(plan.walls.length,0);assert.equal(applyOpeningEdits(context.openings,removed.history.present).length,0);
 assert.deepEqual(undo(removed.history).present,confirmed.history.present);
});
test('noms invalides, fonctions inconnues et références malformées refusés avant sauvegarde',()=>{
 for(const name of ['', '   ', 'a'.repeat(101)]) assert.ok(commitSceneEdit(createEditHistory(),{kind:'room-define',entityId:'r1',name,roomType:'kitchen'},context).rejected);
 assert.ok(commitSceneEdit(createEditHistory(),{kind:'room-define',entityId:'absent',name:'Cuisine',roomType:'kitchen'},context).rejected);
 for(const value of [null,[],{}, {reference:workshopRefFor(room),type:'not-a-room'}, {reference:{roomId:'r1',anchor:{x:NaN,y:0}},type:'kitchen'}, {reference:workshopRefFor(room),deleted:'yes'}]) {
   assert.equal(isRoomDefinition(value),false);assert.equal(isSceneEdits({...createSceneEdits(),roomDefinitions:{r1:value}}),false);
 }
});
test('l’API sauvegarde la fonction avec les autres modifications et refuse une fonction invalide',async()=>{
 let saved: SceneEdits | undefined;
 const handler=createSaveEditsHandler({requireUser:async()=>({userId:'owner',email:'test@example.com'}),store:{saveEditsIfOwned:async(_id,_owner,edits)=>{saved=edits;return {} as never;}}});
 const send=(edits:unknown)=>handler(new Request('http://localhost/api/projects/test/edits',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({edits})}),{params:Promise.resolve({id:'test'})});
 assert.equal((await send(define().history.present)).status,200);assert.equal(saved?.roomDefinitions?.r1.type,'kitchen');
 assert.equal((await send({...createSceneEdits(),roomDefinitions:{r1:{reference:workshopRefFor(room),type:'invalid'}}})).status,400);
});
