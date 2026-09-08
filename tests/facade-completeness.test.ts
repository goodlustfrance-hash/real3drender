import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { ARCHITECTURAL_CATEGORIES, buildArchitecturalCompleteness, detectArchitecturalMentions } from '../src/lib/architecture/completeness.ts';
import { compareFacadeOpenings } from '../src/lib/architecture/facade-opening-check.ts';
import { countCutOpenings } from '../src/lib/3d/opening-cut-count.ts';
const project = JSON.parse(await readFile('data/projects/df4cf40c-5d1a-49fb-81b2-f545bd06fd7c.json', 'utf8'));
const plan = project.plan;

test('text evidence across documents never silently resolves a drawing or certifies empty coverage', () => {
  const a = detectArchitecturalMentions([{text:'Habillage en Bois', x:2, y:4}, {text:'Garde corps en verre', x:6, y:8}], 'elevation', 4);
  const b = detectArchitecturalMentions([{text:'Escalier extérieur', x:9, y:10}], 'floor', 2);
  const report = buildArchitecturalCompleteness(plan, [...a, ...b]);
  assert.deepEqual(report.entries.map(e=>e.category), ['wood', 'guardrail', 'exterior_stair']);
  assert.equal(report.entries[2].source.page, 2);
  assert.equal(report.ready, false);
  assert.equal(report.coverage.length, Object.keys(ARCHITECTURAL_CATEGORIES).length);
  assert.equal(buildArchitecturalCompleteness(plan, []).ready, false);
});

test('stale reconstructed entity is unresolved and deliberate omission cannot certify fidelity', () => {
  const [entry] = detectArchitecturalMentions([{text:'Habillage bois', x:0,y:0}], 'facade', 1);
  const report = buildArchitecturalCompleteness(plan, [{...entry, state:'reconstructed', entityIds:['missing']}]);
  assert.equal(report.entries[0].state, 'missing');
  const blocked=plan.windows.find((o:any)=>o.joinery?.reference==='B-4');
  assert.equal(buildArchitecturalCompleteness(plan,[{...entry,category:'window',classification:'geometry',state:'reconstructed',entityIds:[blocked.id]}]).entries[0].state,'missing');
  const reviews = Object.keys(ARCHITECTURAL_CATEGORIES).map(category => ({category, status:'reviewed', reason:'Reviewed drawings', sources:[entry.source]})) as Parameters<typeof buildArchitecturalCompleteness>[2];
  assert.equal(buildArchitecturalCompleteness(plan, [{...entry,state:'intentionally_not_modeled'}],reviews).ready, false);
});

test('real rear facade B-4 remains a documented blocked bay; B-1/B-6 cuts exist across wall bands', () => {
  const findings = compareFacadeOpenings(plan, ['B-4','B-1','B-6'].map(reference => {
    const opening=plan.windows.find((o:any)=>o.levelId==='level-0'&&o.joinery?.reference===reference);
    return {id:reference, source:{documentId:'b065a1a156674b449f3524b57d00bae2',page:4},openingId:opening.id,widthMetres:opening.width,heightMetres:3};
  }));
  assert.equal(findings[0].status,'documented_opening_not_cut');
  for(const finding of findings.slice(1)){assert.equal(finding.status,'cut_present');assert.equal(finding.heightErrorMetres,0);}
  assert.equal(countCutOpenings(plan),30);
  assert.equal(plan.walls.length,186);
  assert.equal(plan.stairs.length,1);
});

test('Villa review exposes exterior stair and unplaced finishes without altering canonical geometry', async () => {
  const review=JSON.parse(await readFile('docs/evidence/villa-mimoun-facade-review.json','utf8'));
  assert.equal(review.entries.find((e:any)=>e.id==='external-stair').state,'unresolved');
  for(const category of ['wood','stone','colour','guardrail'])assert.ok(review.entries.some((e:any)=>e.category===category&&e.state==='unresolved'));
  assert.equal(review.ready,false);
});

test('a decorative facade span cannot certify a wall opening without an actual cut',()=>{
 const span={...plan.facadeSpans[0],id:'decorative-span-without-cut',height:3};
 const candidate={...plan,facadeSpans:[...plan.facadeSpans,span]};
 const report=buildArchitecturalCompleteness(candidate,[{id:'documented-bay',category:'opening',label:'Documented bay',source:{documentId:'elevation',page:1},state:'reconstructed',reason:'Prior claim',entityIds:[span.id],classification:'geometry',evidenceKind:'element'}]);
 assert.equal(report.entries.find(e=>e.id==='documented-bay')!.state,'missing');
});
