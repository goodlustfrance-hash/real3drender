import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { ARCHITECTURAL_CATEGORIES, buildArchitecturalCompleteness, detectArchitecturalMentions } from '../src/lib/architecture/completeness.ts';
import { compareFacadeOpenings } from '../src/lib/architecture/facade-opening-check.ts';
import { countCutOpenings } from '../src/lib/3d/opening-cut-count.ts';
import { validateAndNormalizePlan } from '../src/lib/plan-analysis.ts';
const plan=validateAndNormalizePlan({unit:'m',rooms:[],walls:[{id:'wall',start:{x:0,y:0},end:{x:15,y:0},height:4.2,thickness:.2,confidence:1}],windows:[{id:'oversized',hostWallId:'wall',position:{x:2,y:0},width:2,height:7,confidence:1},{id:'simple-a',hostWallId:'wall',position:{x:6,y:0},width:2,height:3,confidence:1},{id:'simple-b',hostWallId:'wall',position:{x:10,y:0},width:2,height:3,confidence:1}],doors:[],openings:[],stairs:[],detectedElements:[],confidence:1});

plan.windows.forEach((o,i)=>{o.height=i===0?7:3;o.heightStatus='known';o.elevationZ=0;o.positionOnWall=[2,6,10][i]/15;});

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
  const blocked=plan.windows.find(o=>o.id==='oversized')!;
  assert.equal(buildArchitecturalCompleteness(plan,[{...entry,category:'window',classification:'geometry',state:'reconstructed',entityIds:[blocked.id]}]).entries[0].state,'missing');
  const reviews = Object.keys(ARCHITECTURAL_CATEGORIES).map(category => ({category, status:'reviewed', reason:'Reviewed drawings', sources:[entry.source]})) as Parameters<typeof buildArchitecturalCompleteness>[2];
  assert.equal(buildArchitecturalCompleteness(plan, [{...entry,state:'intentionally_not_modeled'}],reviews).ready, false);
});

test('facade validation distinguishes a documented blocked bay from actual wall cuts', () => {
 const findings=compareFacadeOpenings(plan,['oversized','simple-a','simple-b'].map(id=>({id,source:{documentId:'facade',page:2},openingId:id,widthMetres:2,heightMetres:3})));
 assert.equal(findings[0].status,'documented_opening_not_cut');
 for(const finding of findings.slice(1))assert.equal(finding.status,'cut_present');
 assert.equal(countCutOpenings(plan),2);
});

test('a decorative facade span cannot certify a wall opening without an actual cut',()=>{
 const span={id:'decorative-span-without-cut',height:3} as NonNullable<typeof plan.facadeSpans>[number];
 const candidate={...plan,facadeSpans:[...(plan.facadeSpans??[]),span]};
 const report=buildArchitecturalCompleteness(candidate,[{id:'documented-bay',category:'opening',label:'Documented bay',source:{documentId:'elevation',page:1},state:'reconstructed',reason:'Prior claim',entityIds:[span.id],classification:'geometry',evidenceKind:'element'}]);
 assert.equal(report.entries.find(e=>e.id==='documented-bay')!.state,'missing');
});
