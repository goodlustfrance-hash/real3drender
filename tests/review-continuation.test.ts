import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeProjectPlan } from '../src/lib/plan-analysis.ts';
import { createSceneEdits, applySceneEditOperation, isSceneEdits } from '../src/lib/3d/scene-edits.ts';
import { createEditHistory,commitSceneEdit,undo,redo } from '../src/lib/3d/edit-history.ts';
import { effectivePlan } from '../src/lib/3d/effective-plan.ts';
import { levelReviewOperation } from '../src/lib/3d/level-review.ts';
import { levelKind } from '../src/lib/3d/levels.ts';
import { outlineProblem } from '../src/lib/3d/roof-outline.ts';
import { roofOutlineGeometries } from '../src/components/3d/roof-outline-geometry.ts';
import { readDxfDocument } from '../src/lib/cad/adapters/dxf-native.ts';
import type { RoofDefinition, SceneEditContext } from '../src/lib/3d/types.ts';

const outline=[{x:0,y:0},{x:8,y:0},{x:8,y:6},{x:0,y:6}],hole=[{x:2,y:2},{x:3,y:2},{x:3,y:3},{x:2,y:3}];
const roof:RoofDefinition={kind:'flat',levelId:'roof',outline,holes:[hole],footprint:{minX:0,minY:0,maxX:8,maxY:6},baseElevationZ:6,ridgeHeight:2,ridgeAxis:'x',overhang:0,thickness:.2,materialId:null,userConfirmedAt:'2026-09-14T20:00:00Z'};
for(const kind of ['flat','gable'] as const)test(`explicit ${kind} roof preserves patio in actual mesh and does not create gables`,()=>{
 const [g]=roofOutlineGeometries({...roof,kind},'m');assert.ok(g);const p=g.getAttribute('position');let projected=0;
 for(let i=0;i<p.count;i+=3){const ax=p.getX(i),az=p.getZ(i),bx=p.getX(i+1),bz=p.getZ(i+1),cx=p.getX(i+2),cz=p.getZ(i+2),area=Math.abs((bx-ax)*(cz-az)-(bz-az)*(cx-ax))/2;
  if(area<1e-8)continue;
  const x=(ax+bx+cx)/3,z=(az+bz+cz)/3;assert.ok(!(x>2&&x<3&&z>2&&z<3));projected+=area;
 }
 assert.ok(Math.abs(projected-2*(48-1))<1e-4);g.dispose();
});
test('self-crossing roof, touching/outside holes and invented overhang rejected',()=>{
 assert.ok(outlineProblem({...roof,outline:[outline[0],outline[2],outline[1],outline[3]]}));
 assert.ok(outlineProblem({...roof,holes:[hole.map(p=>({x:p.x+20,y:p.y}))]}));assert.ok(outlineProblem({...roof,overhang:.2}));
});
test('roof role stays non-habitable independently of its translated title',()=>assert.equal(levelKind({id:'r',name:'屋面',role:'roof',index:3,elevationZ:9,height:1,unit:'m'}),'roof-terrace'));
test('level correction previews without source mutation, rejects invalid group atomically, survives undo and reload',()=>{
 const plan=normalizeProjectPlan({unit:'m',levels:[{id:'l',name:'RDC',index:0,elevationZ:0,height:2.5,heightStatus:'preview-default',unit:'m'},{id:'roof',name:'Toiture',role:'roof',index:1,elevationZ:2.75,height:1,unit:'m'}],walls:[{id:'wall',start:{x:0,y:0},end:{x:8,y:0},height:2.5,heightStatus:'preview-default',thickness:.2,baseElevationZ:0,levelId:'l',confidence:1}],rooms:[],doors:[],windows:[],openings:[],stairs:[],detectedElements:[],confidence:1})!;
 const context:SceneEditContext={walls:plan.walls,openings:[],levelIds:['l','roof'],levels:plan.levels,unit:'m',placements:[],catalog:[],rooms:[]};const before=JSON.stringify(plan),empty=createSceneEdits();
 const op=levelReviewOperation(plan,'l',3,0,true,'2026-09-14T20:00:00Z');const preview=applySceneEditOperation(empty,op,context);assert.ok(preview.ok);assert.equal(JSON.stringify(plan),before);assert.deepEqual(empty,createSceneEdits());
 const result=commitSceneEdit(createEditHistory(),op,context);assert.equal(result.rejected,null);const edited=effectivePlan(plan,result.history.present);assert.equal(edited.levels[1].elevationZ,3.25);assert.equal(edited.walls[0].height,3);assert.equal(edited.walls[0].userConfirmation?.source,'user');assert.equal(edited.levels[0].userConfirmedAt,'2026-09-14T20:00:00Z');
 const reopened=JSON.parse(JSON.stringify(result.history.present));assert.ok(isSceneEdits(reopened));assert.equal(effectivePlan(plan,reopened).walls[0].height,3);assert.equal(effectivePlan(plan,undo(result.history).present).walls[0].height,2.5);assert.equal(effectivePlan(plan,redo(undo(result.history)).present).walls[0].height,3);
 const invalid=commitSceneEdit(createEditHistory(),{kind:'review-batch',entityId:'l',operations:[{kind:'level-update',levelId:'l',patch:{height:3}},{kind:'level-update',levelId:'roof',patch:{height:-1}}]},context);assert.ok(invalid.rejected);assert.deepEqual(invalid.history.present,createSceneEdits());
});
test('DXF dimension with unset cached measurement retains its real linear distance; angular dimension not invented',()=>{
 const dxf=(type:number)=>['0','SECTION','2','ENTITIES','0','DIMENSION','8','0','70',String(type),'10','0','20','0','13','0','23','0','14','3000','24','4000','42','-1','50','0','0','ENDSEC','0','EOF'].join('\n');
 assert.equal(readDxfDocument(dxf(1),'dimensions.dxf').dimensions[0].measurement,5000);assert.equal(readDxfDocument(dxf(0),'dimensions.dxf').dimensions[0].measurement,3000);assert.equal(readDxfDocument(dxf(2),'dimensions.dxf').dimensions[0].measurement,undefined);
});

test('explicit 0.5 percent slope retains the hole and exact altitude gradient',()=>{
 const [g]=roofOutlineGeometries({...roof,slopePercent:.5,slopeAxis:'x'},'m');const p=g.getAttribute('position');let atZero=-Infinity,atEight=-Infinity;
 for(let i=0;i<p.count;i++){if(Math.abs(p.getX(i))<1e-6)atZero=Math.max(atZero,p.getY(i));if(Math.abs(p.getX(i)-8)<1e-6)atEight=Math.max(atEight,p.getY(i));}
 assert.ok(Math.abs(atEight-atZero-.04)<1e-5);g.dispose();
});
test('separate roof volumes persist on a roof level; reset and undo restore the complete set',()=>{
 const second={...roof,baseElevationZ:8,outline:roof.outline!.map(p=>({x:p.x+10,y:p.y})),holes:[],footprint:{minX:10,minY:0,maxX:18,maxY:6}};
 const op={kind:'roof-set' as const,roof:{...roof,sections:[second]}};const context:SceneEditContext={walls:[],openings:[],levelIds:['roof'],unit:'m',placements:[],catalog:[],rooms:[]};
 const applied=commitSceneEdit(createEditHistory(),op,context);assert.equal(applied.rejected,null);const parsed=JSON.parse(JSON.stringify(applied.history.present));assert.ok(isSceneEdits(parsed));assert.equal(parsed.roof?.sections?.[0].baseElevationZ,8);assert.equal(parsed.addedLevels.length,0);assert.equal(parsed.addedWalls.length,0);
 const reset=commitSceneEdit(applied.history,{kind:'roof-reset',entityId:'roof'},context);assert.equal(reset.history.present.roof,null);assert.equal(reset.history.present.roofDismissed,false);assert.deepEqual(undo(reset.history).present.roof,op.roof);
});
