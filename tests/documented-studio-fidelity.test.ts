import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { countCutOpenings } from '../src/lib/3d/opening-cut-count.ts';
import { buildSceneModel } from '../src/lib/3d/scene-model.ts';
import { segmentWallWithOpenings } from '../src/lib/3d/geometry.ts';
import { joineryRepresentation } from '../src/lib/3d/joinery-representation.ts';
import { validDocumentedSurface } from '../src/lib/3d/documented-surfaces.ts';
import type { DocumentedSurface } from '../src/lib/3d/documented-surfaces.ts';
import type { ProjectPlan } from '../src/types/index.ts';
if (!process.env.R3D_DOCUMENTED_PROJECT) {
 test('documented Studio fidelity: private project fixture supplied explicitly', {skip:'R3D_DOCUMENTED_PROJECT absent; private project is not bundled or read from production'},()=>{});
} else {
const manifest=JSON.parse(await readFile('docs/evidence/villa-mimoun-2d3d.json','utf8'));
const project=JSON.parse(await readFile(process.env.R3D_DOCUMENTED_PROJECT,'utf8'));
const base:ProjectPlan=project.plan;const candidate:ProjectPlan={...base,documentedSurfaces:manifest.documentedSurfaces};
const hash=(v:unknown)=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
const inside=(p:{x:number;y:number},poly:Array<{x:number;y:number}>)=>{let yes=false;for(let i=0,j=poly.length-1;i<poly.length;j=i++){const a=poly[i],b=poly[j];if((a.y>p.y)!==(b.y>p.y)&&p.x<(b.x-a.x)*(p.y-a.y)/(b.y-a.y)+a.x)yes=!yes;}return yes;};
test('source documents and all protected canonical/site/stair invariants remain unchanged',async()=>{
 for(const source of manifest.sources){const bytes=await readFile(`data/project-documents/${project.userId}/${project.id}/${source.documentId}`);assert.equal(createHash('sha256').update(bytes).digest('hex'),source.sha256);}
 const {documentedSurfaces:_,...without}=base;assert.equal(hash(without),manifest.parentPlanSha256);
 assert.equal(base.architecturalSources!.registered!.walls.length,204);assert.equal(candidate.walls.length,186);assert.equal(candidate.doors.length+candidate.windows.length+candidate.openings.length,39);assert.equal(countCutOpenings(candidate),30);
 for(const key of ['walls','doors','windows','openings','stairs','facadeSpans','levels','site','architecturalSources'] as const)assert.equal(hash(candidate[key]),hash(base[key]));assert.equal(base.stairs.length,1);assert.equal(base.facadeSpans!.length,3);
});
test('roof exact vector vertices, elevations and open terrace notches; malformed evidence rejected',()=>{
 const roof=candidate.documentedSurfaces!.find(s=>s.kind==='roof-slab')!,parapet=candidate.documentedSurfaces!.find(s=>s.kind==='parapet')!;
 assert.equal(roof.elevationZ,7.9);assert.equal(parapet.elevationZ,8.3);assert.equal(parapet.thickness,.4);
 for(const s of candidate.documentedSurfaces!){assert.ok(validDocumentedSurface(s));if(s.evidence.sourcePolygon){const t=s.evidence.registration!;s.evidence.sourcePolygon.forEach((p,i)=>{assert.ok(Math.abs(s.polygon[i].x-(p.x*t.metresPerPoint+t.offsetX))<=.00051);assert.ok(Math.abs(s.polygon[i].y-(p.y*t.metresPerPoint+t.offsetY))<=.00051);});}}
 for(const s of candidate.documentedSurfaces!.filter(s=>s.kind==='roof-terrace')){const center={x:s.polygon.reduce((a,p)=>a+p.x,0)/s.polygon.length,y:s.polygon.reduce((a,p)=>a+p.y,0)/s.polygon.length};assert.ok(!inside(center,roof.polygon),'no upper slab over documented open terraces');}
 assert.equal(validDocumentedSurface({...roof,evidence:{...roof.evidence,sourceSha256:''}}),false);assert.equal(validDocumentedSurface({...roof,polygon:[]}),false);
});
test('qualified cut openings receive one bounded joinery representation; unresolved and B-4 stay refused',()=>{
 const models=[];const seen=new Set();for(const level of buildSceneModel(candidate))for(const {wall,openings} of level.walls)for(const cut of segmentWallWithOpenings(wall,openings,candidate.unit).validOpenings){const source=openings.find(o=>o.id===cut.id)!;if(source.hostWallId!==wall.id)continue;const model=joineryRepresentation(source,cut.width,cut.height);if (!model) { assert.equal(source.joinery?.reference,"B-5"); assert.equal(source.joinery?.confidence,.6); continue; }assert.ok(model.profile*2<cut.width&&model.profile*2<cut.height);assert.equal(model.width,cut.width);assert.equal(model.height,cut.height);assert.ok(!seen.has(source.id));seen.add(source.id);models.push(model);}
 assert.equal(models.length,29);assert.ok(models.some(m=>m.glazing&&m.leaves===2));for(const o of candidate.openings)assert.equal(joineryRepresentation(o,o.width??1,o.height??1),null);
 const b4=candidate.windows.find(o=>o.joinery?.reference==='B-4')!;assert.equal(b4.height,7);assert.ok(!seen.has(b4.id));
});
test('vegetated zones are documentary categories, grass only presentation; no overlap with protected site surfaces',()=>{
 const exclusions=[candidate.site!.parcel!.platform!.polygon,...candidate.site!.pools.map(s=>s.polygon),...candidate.site!.surfaces.map(s=>s.polygon),...candidate.site!.landscape.filter(s=>s.kind==='planting').map(s=>s.polygon)];
 const zones=candidate.documentedSurfaces!.filter(s=>s.kind==='vegetated-zone');assert.ok(zones.length>0);
 for(const s of zones){assert.equal(s.presentationMaterialId,'outdoor-grass-natural');assert.ok(s.evidence.notes.some(n=>n.includes('gazon non prouvé')));const center={x:(s.polygon[0].x+s.polygon[2].x)/2,y:(s.polygon[0].y+s.polygon[2].y)/2};assert.ok(inside(center,candidate.site!.parcel!.polygon));for(const poly of exclusions)assert.ok(!inside(center,poly));}
});

}
