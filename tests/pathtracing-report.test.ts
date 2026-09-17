import test from 'node:test';
import assert from 'node:assert/strict';
import {createStepJournal,classifyPathFailure,isEmptyPathResult,buildPathDiagnostic} from '../src/lib/3d/pathtracing/report.ts';

function pipelineSteps() {
 const journal=createStepJournal();
 for(const [id,label] of [['gpu','Vérification du GPU'],['context','Contexte de calcul'],['snapshot','Copie du bâtiment complet'],['scene-preparation','Préparation de la géométrie'],['shader-compile','Compilation des shaders'],['probe','Vérification initiale 32 × 32'],['reference-raster','Image de comparaison'],['calculation','Calcul progressif'],['encoding','Encodage PNG']]) journal.declare(id,label);
 return journal;
}
test('successful run leaves every step ok and builds a done diagnostic',()=>{
 const journal=pipelineSteps();
 for(const [id,detail] of [['gpu','ANGLE Intel Iris Xe'],['context','120 ms'],['snapshot','26 438 triangles · 33 maillages · 240 ms'],['scene-preparation','1 800 ms'],['shader-compile','3 100 ms · premier échantillon atteint'],['probe','45 ms par image test'],['reference-raster','900 ms'],['calculation','32 échantillons · 12 000 ms'],['encoding','410 000 octets']] as const) { journal.begin(id);journal.succeed(id,detail); }
 const steps=journal.snapshot();
 assert.ok(steps.every(s=>s.status==='ok'));
 const diagnostic=buildPathDiagnostic({outcome:'done',steps,result:{width:800,height:600,samples:32,preparationMs:4200,calculationMs:12000,encodingMs:900}});
 assert.equal(diagnostic.outcome,'done');
 assert.ok(diagnostic.steps.find(s=>s.id==='encoding')!.detail!.includes('octets'));
});
test('shader compilation failure surfaces the driver log excerpt, never a silent abort',()=>{
 const journal=pipelineSteps();
 journal.begin('gpu');journal.succeed('gpu','ANGLE Intel Iris Xe');
 journal.begin('shader-compile');
 // Exactly what renderer.debug.onShaderError produces in export.ts:
 const shaderError=new Error(`Le programme de rendu n’est pas compatible avec ce GPU. ERROR: 0:1: invalid directive #nonexistent Utilisez l’export actuel.`);
 const running=journal.runningStep();assert.equal(running?.id,'shader-compile');
 journal.fail(running!.id,shaderError.message);
 const failure=classifyPathFailure(shaderError);
 assert.equal(failure.kind,'failed');
 assert.match(failure.message,/nonexistent/);
 assert.equal(journal.snapshot().find(s=>s.id==='shader-compile')!.status,'failed');
});
test('WebGL context loss and timeouts are explicit failures with their exact message',()=>{
 for(const error of [new Error('Contexte graphique perdu.'),new Error('Budget de 180 secondes atteint. Aucun résultat final produit. Réduisez la résolution ou les échantillons.'),new Error('Préparation trop longue (30 s). Utilisez l’export actuel sur cet appareil.')]) {
  const failure=classifyPathFailure(error);
  assert.equal(failure.kind,'failed');
  assert.equal(failure.message,error.message);
 }
});
test('bare user aborts classify as cancellation, engine aborts as failure',()=>{
 const userAbort=new DOMException('Calcul annulé','AbortError');
 assert.equal(classifyPathFailure(userAbort).kind,'cancelled');
 const bareAbort=new DOMException('','AbortError');
 assert.equal(classifyPathFailure(bareAbort).kind,'cancelled');
 const engineAbort=new Error('Cible flottante non utilisable sur ce GPU.');
 assert.equal(classifyPathFailure(engineAbort).kind,'failed');
 assert.equal(classifyPathFailure(undefined).message.length>0,true);
});
test('empty results are rejected instead of hollow successes',()=>{
 assert.ok(isEmptyPathResult(''));
 assert.ok(isEmptyPathResult(null));
 assert.ok(isEmptyPathResult('data:'));
 assert.ok(isEmptyPathResult('data:image/png;base64,QUJD'));
 assert.ok(!isEmptyPathResult(`data:image/png;base64,${'A'.repeat(128)}`));
});
test('failure before the first sample keeps the failing step and message in the diagnostic',()=>{
 const journal=pipelineSteps();
 journal.begin('gpu');journal.succeed('gpu','ANGLE Intel Iris Xe');
 journal.begin('context');
 const failure=new Error('Cible flottante non utilisable sur ce GPU.');
 const running=journal.runningStep();journal.fail(running!.id,failure.message);
 const diagnostic=buildPathDiagnostic({outcome:'failed',message:failure.message,steps:journal.snapshot()});
 const failed=diagnostic.steps.find(s=>s.status==='failed');
 assert.equal(failed?.id,'context');
 assert.match(diagnostic.message!,/Cible flottante/);
});
test('journal tolerates unknown steps and marks cancellation of the running step',()=>{
 const journal=createStepJournal();
 journal.begin('unknown-step'); // never declared: ignored, no throw
 journal.declare('calculation','Calcul progressif');
 journal.begin('calculation');
 journal.cancelAfter('calculation');
 const steps=journal.snapshot();
 assert.equal(steps.length,1);
 assert.equal(steps[0].status,'cancelled');
 assert.ok(steps[0].durationMs!==undefined);
});
