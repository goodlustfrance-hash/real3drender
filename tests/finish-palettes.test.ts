import test from 'node:test';
import assert from 'node:assert/strict';
import { createEditHistory, commitSceneEdit, undo, redo } from '../src/lib/3d/edit-history.ts';
import { createSceneEdits, applyWallEdits, applyOpeningEdits } from '../src/lib/3d/scene-edits.ts';
import { createEditsDocument, loadEditsDocument, serializeEditsDocument } from '../src/lib/3d/edit-persistence.ts';
import type { RoofDefinition, SceneEditContext } from '../src/lib/3d/types.ts';
const context: SceneEditContext = { placements: [], catalog: [], levelIds: ['rdc','upper'], unit: 'm',
 walls: Array.from({length:186},(_,i)=>({id:`w${i}`,start:{x:i,y:0},end:{x:i+1,y:0},height:3,thickness:.2,thicknessStatus:"known",baseElevationZ:0,confidence:1,levelId:i<160?'rdc':'upper'})),
 openings:[{id:'door',type:'door',position:{x:.5,y:0},hostWallId:'w0',width:.9,height:2.1,positionOnWall:.5,confidence:1}],
 rooms:[{id:'r',name:'Salon',type:'living_room',position:{x:2,y:2},levelId:'rdc',confidence:1},{id:'s',name:'Chambre',type:'bedroom',position:{x:2,y:2},levelId:'upper',confidence:1}] };

test('a 186-wall palette is one undoable, persisted edit; architecture and individual editing are preserved',()=>{
 const before=createSceneEdits(); const history=createEditHistory(before);
 const applied=commitSceneEdit(history,{kind:'finish-palette',paletteId:'mineral',levelId:null,replace:false},context);
 assert.equal(applied.rejected,null);assert.equal(Object.keys(applied.history.present.wallMaterials).length,186);
 assert.equal(applied.history.past.length,1); assert.equal(undo(applied.history).present,before);
 assert.deepEqual(redo(undo(applied.history)).present,applied.history.present);
 assert.equal(applyWallEdits(context.walls,applied.history.present),context.walls);
 assert.equal(applyOpeningEdits(context.openings,applied.history.present),context.openings);
 const saved=loadEditsDocument(serializeEditsDocument(createEditsDocument(applied.history.present)));
 assert.equal(saved.ok,true);if(saved.ok)assert.deepEqual(saved.document.edits.wallMaterials,applied.history.present.wallMaterials);
 const changed=commitSceneEdit(applied.history,{kind:'wall-material',entityId:'w0',materialId:'paint-charcoal'},context);
 assert.equal(changed.history.present.wallMaterials.w0,'paint-charcoal');assert.equal(changed.history.present.wallMaterials.w1,'plaster-lime');
});

test('existing face materials and overrides are preserved unless replacement is requested; level scope is respected',()=>{
 const before={...createSceneEdits(),wallMaterials:{'w0:face:front':'wood-oak-natural',w161:'paint-charcoal'},materialOverrides:{'w0:face:front':{color:'#abcdef'}},roomMaterials:{r:'wood-oak-natural'}};
 const kept=commitSceneEdit(createEditHistory(before),{kind:'finish-palette',paletteId:'gallery',levelId:'rdc',replace:false},context).history.present;
 assert.equal(kept.wallMaterials['w0:face:front'],'wood-oak-natural');assert.equal(kept.wallMaterials.w0,undefined);assert.equal(kept.roomMaterials.r,'wood-oak-natural');assert.equal(kept.wallMaterials.w161,'paint-charcoal');assert.equal(kept.wallMaterials.w162,undefined);
 const replaced=commitSceneEdit(createEditHistory(before),{kind:'finish-palette',paletteId:'gallery',levelId:'rdc',replace:true},context).history.present;
 assert.equal(replaced.wallMaterials.w0,'plaster-lime');assert.equal(replaced.wallMaterials['w0:face:front'],undefined);assert.equal(replaced.materialOverrides?.['w0:face:front'],undefined);assert.equal(replaced.wallMaterials.w161,'paint-charcoal');
 assert.notEqual(commitSceneEdit(createEditHistory(),{kind:'finish-palette',paletteId:'missing',levelId:null,replace:false},context).rejected,null);
 assert.notEqual(commitSceneEdit(createEditHistory(),{kind:'finish-palette',paletteId:'mineral',levelId:'missing',replace:false},context).rejected,null);
});

test('roof finishes preserve roof shape, existing choices and all unselected levels',()=>{
 const roof:RoofDefinition={kind:'gable',levelId:'rdc',footprint:{minX:0,minY:0,maxX:10,maxY:8},baseElevationZ:3,ridgeHeight:2,ridgeAxis:'x',overhang:.3,thickness:.15,materialId:'stone-natural-wall'};
 const before={...createSceneEdits(),roof,surfaceMaterials:{'source-roof':'paint-charcoal'},materialOverrides:{'source-roof':{scale:2}}};
 const ctx={...context,finishableRoofs:[{id:'source-roof',kind:'pitched' as const,levelId:'rdc'},{id:'upper-roof',kind:'flat' as const,levelId:'upper'}]};
 const preserved=commitSceneEdit(createEditHistory(before),{kind:'finish-palette',paletteId:'mineral',levelId:'rdc',replace:false},ctx).history.present;
 assert.deepEqual(preserved.roof,roof);assert.equal(preserved.surfaceMaterials?.['source-roof'],'paint-charcoal');assert.equal(preserved.surfaceMaterials?.['upper-roof'],undefined);
 const replaced=commitSceneEdit(createEditHistory(before),{kind:'finish-palette',paletteId:'mineral',levelId:'rdc',replace:true},ctx).history.present;
 assert.deepEqual({...replaced.roof,materialId:roof.materialId},roof);
 assert.equal(replaced.roof?.materialId,'roof-slate-003');assert.equal(replaced.surfaceMaterials?.['source-roof'],'roof-slate-003');assert.equal(replaced.surfaceMaterials?.['source-roof:wall-closures'],'plaster-lime');assert.equal(replaced.materialOverrides?.['source-roof'],undefined);
 assert.equal(commitSceneEdit(createEditHistory(),{kind:'finish-palette',paletteId:'mineral',levelId:null,replace:true},ctx).history.present.roof,null,'a finish does not create a roof');
});
