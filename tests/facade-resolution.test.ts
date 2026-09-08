import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { buildSceneModel } from '../src/lib/3d/scene-model.ts';
import { segmentWallWithOpenings } from '../src/lib/3d/geometry.ts';
import { countCutOpenings } from '../src/lib/3d/opening-cut-count.ts';
import { documentedOpeningRepresentation, validFacadeElement } from '../src/lib/architecture/documented-presentation.ts';
import { stairFromCorrespondingViews } from '../src/lib/architecture/documented-stair.ts';
import { buildArchitecturalCompleteness, reconcileSceneVisibility } from '../src/lib/architecture/completeness.ts';
import { joineryRepresentation } from '../src/lib/3d/joinery-representation.ts';
import type { ProjectPlan } from '../src/types/index.ts';
const patch=JSON.parse(await readFile('docs/evidence/villa-mimoun-facade-resolution.json','utf8'));
const project=JSON.parse(await readFile(`data/projects/${patch.projectId}.json`,'utf8'));
const roof=JSON.parse(await readFile('docs/evidence/villa-mimoun-2d3d.json','utf8'));
const base:ProjectPlan=project.plan;
const candidate:ProjectPlan={...base,openingRepresentations:patch.openingRepresentations,stairs:[...base.stairs,patch.externalStair],facadeElements:patch.facadeElements,surfaceFinishes:patch.surfaceFinishes,documentedSurfaces:[...roof.documentedSurfaces,...patch.additionalSurfaces]};
const hash=(v:unknown)=>createHash('sha256').update(JSON.stringify(v)).digest('hex');

test('B-4 documented lower component and B-5 have real holes and joinery; raw and canonical evidence unchanged', async()=>{
 assert.equal(hash(base),patch.parentPlanSha256);assert.equal(base.walls.length,186);assert.equal(base.architecturalSources!.registered!.walls.length,204);assert.equal(base.doors.length+base.windows.length+base.openings.length,39);
 assert.equal(countCutOpenings(base),30);assert.equal(countCutOpenings(candidate),31);
 for(const resolution of patch.openingRepresentations){const original=base.windows.find(o=>o.id===resolution.openingId)!;const effective=documentedOpeningRepresentation(original,candidate);assert.equal(effective.height,3);assert.equal(effective.width,original.width);assert.deepEqual(effective.position,original.position);assert.equal(joineryRepresentation(effective,effective.width!,3)?.leaves,resolution.component.leaves);
  const host=buildSceneModel(candidate)[0].walls.find(v=>v.wall.id===original.hostWallId)!;const geometry=segmentWallWithOpenings(host.wall,host.openings);assert.ok(geometry.validOpenings.some(o=>o.id===original.id));
  assert.ok(geometry.segments.every(s=>Math.max(s.start.x,s.end.x)<=geometry.validOpenings.find(o=>o.id===original.id)!.position.x-original.width!/2+1e-8||Math.min(s.start.x,s.end.x)>=geometry.validOpenings.find(o=>o.id===original.id)!.position.x+original.width!/2-1e-8));
  assert.equal(documentedOpeningRepresentation(original,{...candidate,openingRepresentations:[{...resolution,sources:[]}]}),original);
  for(const source of resolution.sources){const bytes=await readFile(`data/project-documents/${project.userId}/${project.id}/${source.documentId}`);assert.equal(createHash('sha256').update(bytes).digest('hex'),source.sha256);}
 }
 assert.equal(base.windows.find(o=>o.joinery?.reference==='B-4')!.height,7);
 for(const key of ['walls','windows','doors','openings','site','levels','facadeSpans','architecturalSources'] as const)assert.equal(hash(candidate[key]),hash(base[key]));
});

test('exterior Stair pairs every plan nosing with elevation, keeps widened surface and original interior stair',()=>{
 const stair=patch.externalStair;assert.equal(candidate.stairs.length,2);assert.equal(hash(candidate.stairs[0]),hash(base.stairs[0]));assert.equal(stair.steps.length,25);assert.equal(stair.riserCount,26);assert.equal(stair.totalRise,4.45);assert.ok(Math.abs(stair.width-1.27)<.002);assert.equal(stair.landings.length,0);
 const c=patch.stairCorrespondence;assert.equal(c.planNosings.length,26);assert.equal(c.elevationLines.length,27);
 stair.steps.forEach((step:any,i:number)=>{assert.ok(Math.abs(step.polygon[0].y-(c.planNosings[i].ay*c.registration.metresPerPoint+c.registration.offsetY))<1e-8);assert.ok(step.treadElevationZ>0&&step.treadElevationZ<4.45);assert.ok(step.riserHeight>0);});
 assert.ok(stair.steps.some((s:any)=>Math.abs(s.polygon[2].y-s.polygon[0].y)>.95));
 assert.equal(stairFromCorrespondingViews({id:'invalid',levelId:'a',arrivalLevelId:'b',edges:[],elevations:[1],departure:0,arrival:1,sources:stair.documentarySources}),null);
});

test('glass rails follow only documented terrace edges; finish targets exist and colours stay presentation swatches',()=>{
 const elements=candidate.facadeElements!;assert.ok(elements.every(validFacadeElement));
 for(const rail of elements.filter(e=>e.kind==='guardrail')){assert.equal(rail.bottomZ,4.45);assert.equal(rail.topZ,5.45);const middle={x:(rail.start.x+rail.end.x)/2,y:(rail.start.y+rail.end.y)/2};assert.ok(candidate.documentedSurfaces!.some(s=>s.kind==='roof-terrace'&&s.polygon.some((a,i)=>{const b=s.polygon[(i+1)%s.polygon.length];return Math.abs(a.y-middle.y)<.001&&Math.abs(b.y-middle.y)<.001&&middle.x>=Math.min(a.x,b.x)&&middle.x<=Math.max(a.x,b.x);})));}
 for(const finish of candidate.surfaceFinishes!){assert.ok(finish.sources.length>=2);assert.ok(finish.sourceLabel);assert.match(finish.presentationColour,/^#[0-9a-f]{6}$/);assert.ok(finish.targetSurface.kind==='wall'?candidate.walls.some(w=>w.id===finish.targetSurface.id):elements.some(e=>e.id===finish.targetSurface.id));}
 assert.deepEqual([...new Set(candidate.surfaceFinishes!.map(f=>f.type))].sort(),['documented-colour','stone','wood']);
});

test('completeness separates actual missing geometry, documentary finish bindings and observed visibility',()=>{
 const opening=base.windows.find(o=>o.joinery?.reference==='B-4')!;
 const evidence:any={id:'bay',category:'window',label:'Bay',source:{documentId:'source',page:1},state:'reconstructed',reason:'Documented bay',entityIds:[opening.id],classification:'geometry'};
 assert.equal(buildArchitecturalCompleteness(base,[evidence]).entries[0].state,'missing');
 const report=buildArchitecturalCompleteness(candidate,[evidence]);assert.equal(report.entries[0].state,'reconstructed');assert.equal(reconcileSceneVisibility(report,[]).entries[0].state,'partially_reconstructed');assert.equal(reconcileSceneVisibility(report,[opening.id]).entries[0].state,'reconstructed');
 const finish=candidate.surfaceFinishes![0];assert.equal(buildArchitecturalCompleteness(candidate,[{...evidence,category:'wood',classification:'documented_finish',entityIds:[finish.id]}]).entries[0].state,'reconstructed');assert.equal(buildArchitecturalCompleteness(candidate,[{...evidence,category:'wood',classification:'documented_finish',entityIds:[opening.id]}]).entries[0].state,'missing');
 assert.equal(report.ready,false);
 assert.equal(buildArchitecturalCompleteness(base,[{...evidence,evidenceKind:'element',category:'exterior_stair',state:'unresolved',entityIds:[]}]).entries[0].state,'missing');
});
