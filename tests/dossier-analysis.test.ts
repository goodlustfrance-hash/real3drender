import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, rm, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { selectDossierPages, validateDossierProposal, prepareDossierImages } from '../src/lib/projects/dossier-analysis.ts';
import { createDossierAnalysisHandler, type DossierDeps, type DossierJobPayload } from '../src/lib/projects/dossier-analysis-handler.ts';
import { dossierProposalSaver, recoverDossierJobs } from '../src/lib/projects/dossier-analysis-store.ts';
import { createFileJobStore } from '../src/lib/jobs/job-store.ts';
import { createFileProjectStore, type SavedProject } from '../src/lib/projects/project-store.ts';
import { createProjectDocumentFileStore } from '../src/lib/projects/project-document-store.ts';
import { createRateLimiter } from '../src/lib/ai-guard/rate-limiter.ts';
import { withAccountLock } from '../src/lib/credits/account-lock.ts';
import { countCutOpenings } from '../src/lib/3d/opening-cut-count.ts';
import { AuthError } from '../src/lib/auth/errors.ts';
import type { ProjectDocument } from '../src/lib/projects/project-document.ts';

const doc = (page: number, type: ProjectDocument['type'], extra: Partial<ProjectDocument> = {}): ProjectDocument => ({ id: `page-${page}`, projectId: 'project', sourceDocumentId: 'pdf', filename: 'building.pdf', mimeType: 'application/pdf', byteSize: 15, type, level: type === 'floor_plan' ? 0 : null, order: page, confirmedByUser: true, confidence: 1, source: 'user', analysisStatus: 'pending', createdAt: '2026-10-09', viewId: `p${page}`, ...extra });
const origin = doc(1, 'other', { id: 'pdf', isViewSource: true, sourceDocumentId: undefined, viewId: undefined });
const documents = [origin, doc(2, 'floor_plan'), doc(3, 'roof_plan', { level: 'roof' }), doc(4, 'elevation'), doc(5, 'section'), ...[19, 20, 22, 23, 25].map(n => doc(n, 'other', { pageType: 'menuiserie_schedule' }))];
const raw = () => ({ unit: 'm', confidence: .9, rooms: [], levels: [{ id: 'ground', name: 'RDC', index: 0, elevationZ: 0, height: 2.8, unit: 'm' }],
  walls: [[0,0,6,0],[6,0,6,4],[6,4,0,4],[0,4,0,0]].map(([x,y,ex,ey], index) => ({ id: `wall-${index}`, start: { x,y }, end: { x:ex,y:ey }, height: 2.8, thickness: .2, levelId: 'ground', confidence: 1 })),
  doors: [{ id: 'door', hostWallId: 'wall-0', levelId: 'ground', position: { x:1.5,y:0 }, positionOnWall: .25, width: .9, height: 2.1, elevationZ: 0, confidence: .9 }],
  windows: [{ id: 'window', hostWallId: 'wall-0', levelId: 'ground', position: { x:4.5,y:0 }, positionOnWall: .75, width: 1.2, height: 1.1, elevationZ: .9, confidence: .9 }], openings: [], stairs: [], detectedElements: [],
});

test('selection crosses ground plan, roof, section, facades and schedules, bounded to eight distinct pages', () => {
  const selected = selectDossierPages(documents);
  assert.deepEqual(selected.pages.map(page => page.page), [2,3,5,4,19,20,22,23]);
  assert.equal(selected.omitted, 1);
  assert.equal(selected.reason, undefined);
  assert.equal(new Set(selected.pages.map(page => page.fileId)).size, 1);
  assert.deepEqual(selectDossierPages([...documents, doc(2, 'floor_plan')]), selected);
  assert.ok(!selectDossierPages([{ ...origin, excludedViewIds: ['p19'] }, ...documents.slice(1)]).pages.some(page => page.page === 19));
});

test('ambiguous or missing floor assignments block the paid call', () => {
  assert.equal(selectDossierPages(documents.filter(page => page.type !== 'floor_plan')).reason, 'NO_FLOOR_PLAN');
  assert.equal(selectDossierPages([origin, doc(2,'floor_plan',{level:null})]).reason, 'LEVEL_REQUIRED');
  assert.equal(selectDossierPages([...documents, doc(6, 'floor_plan')]).reason, 'DUPLICATE_LEVEL');
});

test('real scene segmentation keeps a door and a window, including their sill heights', () => {
  const result = validateDossierProposal(raw());
  assert.deepEqual(result.counts, { walls:4,doors:1,windows:1,cuts:2,unresolved:0 });
  assert.equal(countCutOpenings(result.plan), 2);
  assert.equal(result.plan.windows[0].elevationZ, .9);
  assert.equal(result.plan.doors[0].height, 2.1);
  assert.equal(result.plan.provenance?.source, 'ai');
  assert.ok(result.plan.confidence <= .65);
});

test('an empty shell, missing heights and openings extending above their hosts are refused', () => {
  assert.throws(() => validateDossierProposal({ ...raw(), doors: [], windows: [] }), /DOSSIER_NO_OPENINGS/);
  assert.throws(() => validateDossierProposal({ ...raw(), walls: [], doors: [], windows: [] }), /DOSSIER_NO_GEOMETRY/);
  const high = raw(); high.windows[0].height = 4;
  // Une ouverture sur deux se découpe : la maquette est gardée, l'autre est listée à confirmer.
  const partial = validateDossierProposal(high);
  assert.equal(partial.counts.unresolved, 1);
  assert.ok(partial.plan.detectedElements.some(item => item.id === 'dossier-openings-unplaced'));
  high.doors[0].height = 4;
  assert.throws(() => validateDossierProposal(high), /DOSSIER_OPENINGS_NOT_RENDERABLE/);
  const missing = raw();
  // Une hauteur ABSENTE (un plan ne la montre pas) n'est pas une incohérence : hauteur d'aperçu déclarée.
  const blank = validateDossierProposal({ ...missing, doors: missing.doors.map(door => ({ ...door, height: null })), windows: missing.windows.map(window => ({ ...window, height: null, elevationZ: null })) });
  assert.deepEqual([blank.counts.cuts, blank.counts.unresolved], [2, 0]);
  assert.ok(blank.plan.doors[0].heightStatus === 'preview-default' && blank.plan.windows[0].heightStatus === 'preview-default');
  assert.ok(blank.plan.windows[0].elevationZ! > 0 && blank.plan.doors[0].height! > 1.9);
  assert.ok(blank.plan.detectedElements.some(item => item.id === 'dossier-opening-heights-default'));
  const overlap = raw(); overlap.windows[0] = { ...overlap.windows[0], position: {x:1.5,y:0},positionOnWall:.25 };
  assert.equal(validateDossierProposal(overlap).counts.unresolved, 1);
});

test('openings are re-hosted where the proposal itself places them', () => {
  // Murs rendus COUPÉS aux tableaux : la fenêtre tombe entre deux tronçons alignés, la porte est
  // rattachée à un tronçon plus court qu'elle, avec une position relative fausse.
  const cut = raw();
  cut.walls = [
    { ...cut.walls[0], id: 'south-a', start: { x:0,y:0 }, end: { x:1.05,y:0 } },
    { ...cut.walls[0], id: 'south-b', start: { x:1.95,y:0 }, end: { x:3.9,y:0 } },
    { ...cut.walls[0], id: 'south-c', start: { x:5.1,y:0 }, end: { x:6,y:0 } },
    ...cut.walls.slice(1),
  ];
  cut.doors[0] = { ...cut.doors[0], hostWallId: 'south-a', positionOnWall: .9 };
  cut.windows[0] = { ...cut.windows[0], hostWallId: 'south-b' };
  const result = validateDossierProposal(cut);
  assert.equal(result.counts.unresolved, 0);
  assert.equal(result.counts.cuts, 2);
  const host = result.plan.walls.find(wall => wall.id === result.plan.windows[0].hostWallId)!;
  assert.equal(result.plan.doors[0].hostWallId, host.id);
  assert.ok(Math.abs(Math.hypot(host.end.x - host.start.x, host.end.y - host.start.y) - 6) < 1e-6);
  assert.ok(Math.abs(result.plan.windows[0].positionOnWall! - .75) < 1e-6);
  // Allège donnée en altitude absolue à l'étage : ramenée à une hauteur dans le niveau.
  const upper = raw();
  upper.levels = [...upper.levels, { id: 'upper', name: 'Étage', index: 1, elevationZ: 2.8, height: 2.8, unit: 'm' }];
  upper.walls = [...upper.walls, ...upper.walls.map(wall => ({ ...wall, id: `up-${wall.id}`, levelId: 'upper' }))];
  upper.windows = [...upper.windows, { ...upper.windows[0], id: 'window-up', hostWallId: 'up-wall-0', levelId: 'upper', elevationZ: 3.7 }];
  const stacked = validateDossierProposal(upper);
  assert.equal(stacked.counts.unresolved, 0);
  assert.ok(Math.abs(stacked.plan.windows.find(window => window.id === 'window-up')!.elevationZ! - .9) < 1e-6);
});

async function fixture() {
  const root = await mkdtemp(join(tmpdir(),'dossier-test-'));
  const jobs = createFileJobStore<DossierJobPayload>(join(root,'jobs'));
  const queue: Array<() => Promise<void>> = [];
  const counters = { reserve:0,release:0,commit:0,prepare:0,analyze:0,consume:0,save:0 };
  const project = { id:'project',userId:'owner',name:'Building',documents,updatedAt:'2026-10-09',plan:null } as SavedProject;
  const deps: DossierDeps = {
    requireUser: async () => ({ userId:'owner',email:'test@example.invalid' }) as never,
    getProject: async (id, userId) => id === 'project' && userId === 'owner' ? structuredClone(project) : null,
    getFile: async ({userId}) => { assert.equal(userId,'owner'); return Buffer.from('%PDF-1.7 test'); },
    configuration: () => ({provider:'openai',model:'test-vision',personalKey:false,price:{kind:'exact',credits:10,reserve:10}}),
    remaining: async () => 10, consume: async () => { counters.consume++; return true; }, jobs,
    credits: { reserve: async () => { counters.reserve++; return {status:'reserved',reservationId:'hold',credits:10}; }, release: async () => { counters.release++; }, commit: async () => { counters.commit++; } },
    limiter: createRateLimiter(), lock: (userId,work) => withAccountLock(join(root,`${userId}.lock`),work),
    prepare: async () => { counters.prepare++; return [{bytes:new Uint8Array([1]),mimeType:'image/png',label:'ground'}]; },
    analyze: async () => { counters.analyze++; return validateDossierProposal(raw()); },
    save: async () => { counters.save++; return 'new-proposal'; }, schedule: work => { queue.push(work); },
  };
  const handler = createDossierAnalysisHandler(deps);
  const call = (body?: unknown, projectId = 'project', query = '') => handler(new Request(`https://test.invalid/api/projects/${projectId}/dossier-analysis${query}`, body ? {method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)} : undefined), {params:Promise.resolve({id:projectId})});
  const quote = await (await call()).json();
  const body = {confirmed:true,requestId:'stable-request-id-12345',revision:quote.revision};
  return {root,jobs,queue,counters,deps,project,call,body,quote,close:()=>rm(root,{recursive:true,force:true})};
}

test('preflight, missing consent, stale quote and insufficient funds never call the provider', async () => {
  const f = await fixture();
  try {
    assert.equal(f.quote.pages.length,8);
    assert.equal((await f.call({...f.body,confirmed:false})).status,400);
    assert.equal((await f.call({...f.body,revision:'stale'})).status,409);
    assert.equal((await f.call(f.body,'someone-elses-project')).status,404);
    f.deps.credits.reserve = async () => ({status:'insufficient',required:10,balance:0});
    assert.equal((await f.call(f.body)).status,402);
    assert.equal(f.queue.length,0); assert.equal(f.counters.consume,0); assert.equal(f.counters.analyze,0);
    f.deps.requireUser = async () => { throw new AuthError(); };
    assert.equal((await f.call()).status,401);
  } finally { await f.close(); }
});

test('progress and complete response survive a geometry rejection without exposing provider metadata', async () => {
  const f = await fixture();
  let savedResponse: unknown;
  try {
    f.deps.checkpoint = async (_key, response) => { savedResponse = response; };
    f.deps.analyze = async input => {
      f.counters.analyze++;
      await input.onProgress?.({ phase: 'complete', receivedCharacters: 1234, generationId: 'gen-private', updatedAt: new Date().toISOString(), usage: { costUsd: .12 } });
      await input.onResponse?.({ document: 'private geometry' });
      throw new Error('DOSSIER_OPENINGS_NOT_RENDERABLE');
    };
    const started = await (await f.call(f.body)).json();
    await f.queue[0]();
    const { job } = await (await f.call(undefined, 'project', `?job=${started.job.id}`)).json();
    assert.equal(job.status, 'failed');
    assert.equal(job.errorCode, 'DOSSIER_OPENINGS_NOT_RENDERABLE');
    assert.equal(job.progress.receivedCharacters, 1234);
    assert.equal(job.progress.generationId, undefined);
    assert.equal(job.progress.usage, undefined);
    assert.deepEqual(savedResponse, { document: 'private geometry' });
    const stored = await f.jobs.get({ userId: 'owner', projectId: 'project', jobId: job.id });
    assert.equal(stored?.payload.responseSaved, true);
    assert.equal(stored?.payload.progress?.generationId, 'gen-private');
    assert.equal(f.counters.analyze, 1); assert.equal(f.counters.release, 1); assert.equal(f.counters.save, 0);
  } finally { await f.close(); }
});

test('concurrent repeated clicks create one durable job, one charge and one editable proposal', async () => {
  const f = await fixture();
  try {
    const responses = await Promise.all([f.call(f.body),f.call(f.body),f.call({...f.body,requestId:'different-request-id'})]);
    const data = await Promise.all(responses.map(async response => { assert.equal(response.status,202); return response.json(); }));
    assert.equal(new Set(data.map(item=>item.job.id)).size,1);
    assert.equal(f.queue.length,1); assert.equal(f.counters.reserve,1);
    await f.queue[0]();
    const completed = await (await f.call(undefined,'project',`?job=${data[0].job.id}`)).json();
    assert.equal(completed.job.status,'completed'); assert.equal(completed.job.result.projectId,'new-proposal');
    assert.equal(completed.job.result.counts.cuts,2);
    assert.deepEqual(f.counters,{reserve:1,release:0,commit:1,prepare:1,analyze:1,consume:1,save:1});
    await f.call(f.body); assert.equal(f.queue.length,1);
    assert.equal(f.project.plan,null);
  } finally { await f.close(); }
});

test('geometric failure releases reserved credits and saves nothing; errors never disclose provider output', async () => {
  const f = await fixture();
  try {
    f.deps.analyze = async () => { throw new Error('secret raw response'); };
    await f.call(f.body); await f.queue[0]();
    const job = (await f.jobs.list({userId:'owner',projectId:'project'}))[0];
    assert.equal(job.status,'failed'); assert.equal(job.errorCode,'DOSSIER_ANALYSIS_FAILED');
    assert.equal(f.counters.release,1); assert.equal(f.counters.save,0); assert.equal(f.counters.commit,0);
    assert.ok(!JSON.stringify(job).includes('secret raw response'));
  } finally { await f.close(); }
});

test('configuration change during preparation cancels before any paid call', async () => {
  const f = await fixture();
  try {
    await f.call(f.body); f.deps.configuration = () => null; await f.queue[0]();
    assert.equal(f.counters.analyze,0); assert.equal(f.counters.consume,0); assert.equal(f.counters.release,1);
    assert.equal((await f.jobs.list({userId:'owner',projectId:'project'}))[0].errorCode,'DOSSIER_CHANGED');
  } finally { await f.close(); }
});

test('proposal persistence copies the PDF once, retains page links and real cuts, and never changes source data', async () => {
  const f = await fixture();
  try {
    const projects = createFileProjectStore(join(f.root,'projects')), files = createProjectDocumentFileStore(join(f.root,'files'));
    const original = await projects.create({userId:'owner',name:'Villa',sourceType:'plan-analysis',plan:validateDossierProposal(raw()).plan});
    await projects.saveDocumentsIfOwned(original.id,'owner',documents.map(doc=>({...doc,projectId:original.id})));
    const source = (await projects.getForUser(original.id,'owner'))!;
    const path = join(f.root,'projects',`${source.id}.json`), before = await readFile(path);
    const pdf = Buffer.from('%PDF-1.7 test');
    const id = await dossierProposalSaver(projects,files)(source,{userId:'owner',pages:selectDossierPages(source.documents).pages,files:new Map([['pdf',pdf]])},validateDossierProposal(raw()));
    const saved = (await projects.getForUser(id,'owner'))!;
    assert.notEqual(id,source.id); assert.equal(countCutOpenings(saved.plan!),2);
    assert.equal(saved.documents.length,source.documents.length);
    const savedOrigin = saved.documents.find(doc=>doc.isViewSource)!;
    assert.ok(saved.documents.filter(doc=>!doc.isViewSource).every(doc=>doc.sourceDocumentId===savedOrigin.id));
    assert.equal(await files.count({userId:'owner',projectId:id}),1);
    assert.deepEqual(await files.get({userId:'owner',projectId:id,documentId:savedOrigin.id}),pdf);
    assert.deepEqual(await readFile(path),before);
  } finally { await f.close(); }
});

test('startup recovery refunds interrupted calls and preserves already delivered proposals without another model call', async () => {
  const f = await fixture();
  try {
    const key={userId:'owner',projectId:'project'};
    await f.jobs.create({...key,payload:{step:'reading',reservationId:'pending'}});
    await f.jobs.create({...key,payload:{step:'saving',reservationId:'delivered',result:{projectId:'new-proposal',counts:validateDossierProposal(raw()).counts}}});
    await recoverDossierJobs(f.jobs,f.deps.credits);
    const jobs=await f.jobs.list(key);
    assert.equal(jobs.filter(job=>job.status==='completed').length,1);
    assert.equal(jobs.filter(job=>job.status==='failed').length,1);
    assert.equal(f.counters.release,1); assert.equal(f.counters.commit,1); assert.equal(f.counters.analyze,0);
  } finally { await f.close(); }
});

test('a DWG sheet and an image plan are dossier pages too: each CAD view is drawn, an image is sent as is', async () => {
  const dwg = { ...origin, id: 'dwg', filename: 'villa.dwg', mimeType: 'application/acad' };
  const view = (viewId: string, type: ProjectDocument['type'], level: ProjectDocument['level']) => ({ ...doc(1, type, { level }), id: `view-${viewId}`, sourceDocumentId: 'dwg', filename: 'villa.dwg', mimeType: 'application/acad', viewId, viewName: viewId });
  const image = { ...doc(1, 'floor_plan', { level: 2 }), id: 'png', sourceDocumentId: undefined, filename: 'attique.png', mimeType: 'image/png', viewId: undefined };
  const selection = selectDossierPages([dwg, view('rdc', 'floor_plan', 0), view('etage', 'floor_plan', 1), view('coupe', 'section', null), image]);
  assert.equal(selection.reason, undefined);
  assert.deepEqual(selection.pages.map(page => [page.kind, page.viewId ?? null, page.level]), [['cad', 'rdc', 0], ['cad', 'etage', 1], ['image', null, 2], ['cad', 'coupe', null]]);
  assert.equal(selectDossierPages([{ ...dwg, excludedViewIds: ['rdc'] }, view('rdc', 'floor_plan', 0)]).reason, 'NO_FLOOR_PLAN');
  const drawn: string[] = [];
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
  const images = await prepareDossierImages({ pages: selection.pages.filter(page => page.kind === 'cad').slice(0, 1), files: new Map([['dwg', Buffer.from('AC1027')]]), userId: 'owner',
    rasterizeCad: async (input, options) => { drawn.push(`${input.filename}:${input.viewId}:${options?.annotate}`); options?.onExtent?.({ widthM: 54.2, heightM: 39.14 }); return { bytes: new Uint8Array(png).buffer as ArrayBuffer, mimeType: 'image/png' }; } });
  assert.deepEqual(drawn, ['villa.dwg:rdc:true']);
  assert.equal(images.length, 1);
  // The real size of the image is written out: the model must not have to guess the metric scale.
  assert.match(images[0]!.label, /IMAGE CAO À L'ÉCHELLE.*54\.20 m de large sur 39\.14 m de haut/);
  await assert.rejects(prepareDossierImages({ pages: selection.pages.slice(0, 1), files: new Map([['dwg', Buffer.from('AC1027')]]), userId: 'owner', rasterizeCad: async () => null }), /DOSSIER_FILE_MISSING/);
});

test('the dossier output budget is doubled by default and tunable without a redeploy', async () => {
  const { dossierOutputBudget } = await import('../src/lib/projects/dossier-analysis.ts');
  assert.equal(dossierOutputBudget({}), 64000);
  assert.equal(dossierOutputBudget({ DOSSIER_MAX_OUTPUT_TOKENS: '96000' }), 96000);
  assert.equal(dossierOutputBudget({ DOSSIER_MAX_OUTPUT_TOKENS: 'abc' }), 64000);
  assert.equal(dossierOutputBudget({ DOSSIER_MAX_OUTPUT_TOKENS: '100' }), 64000, 'a budget too small to hold a building is ignored');
});

test('a proposal whose walls cite their levels but whose level list is missing is completed, not refused', async () => {
  const { withDossierLevels } = await import('../src/lib/projects/dossier-analysis.ts');
  const wall = (id: string, levelId: string, height: number) => ({ id, levelId, height, start: { x: 0, y: 0 }, end: { x: 5, y: 0 }, thickness: .2 });
  const proposal = { unit: 'm', levels: null, walls: [wall('a', 'rdc', 4.2), wall('b', 'etage-1', 3.1), wall('c', 'sous-sol', 2.9)], doors: [{ id: 'd', levelId: 'rdc' }], windows: [] };
  const completed = withDossierLevels(proposal);
  assert.equal(completed.inferred, true);
  const levels = (completed.raw as { levels: Array<{ id: string; index: number; elevationZ: number; height: number }> }).levels;
  // Ordered by what their ids say, stacked from the ground floor at zero.
  assert.deepEqual(levels.map(level => [level.id, level.index, level.elevationZ, level.height]), [['sous-sol', -1, -2.9, 2.9], ['rdc', 0, 0, 4.2], ['etage-1', 1, 4.2, 3.1]]);
  assert.equal(withDossierLevels({ ...proposal, levels: [{ id: 'rdc' }] }).inferred, false, 'a provided list is never replaced');
  assert.equal(withDossierLevels({ unit: 'm', levels: null, walls: [] }).inferred, false, 'nothing to infer from');
  // The whole proposal now passes, and says its levels were deduced.
  const accepted = validateDossierProposal({ ...raw(), levels: null });
  assert.ok(accepted.plan.detectedElements.some(element => element.id === 'dossier-levels-inferred'));
});

test('a stair described by its line of ascent becomes real steps; a bare point stays unbuilt and flagged', () => {
  const source = raw() as Omit<ReturnType<typeof raw>, "stairs" | "levels"> & { stairs: unknown[]; levels: unknown[] };
  source.levels = [...source.levels, { id: 'upper', name: 'Étage', index: 1, elevationZ: 2.8, height: 2.8, unit: 'm' }];
  source.stairs = [
    { id: 'stair-l', position: { x:4,y:2 }, levelId: 'ground', connectsToLevelId: 'upper', path: [{ x:3,y:3.4 }, { x:5.4,y:3.4 }, { x:5.4,y:1.4 }], width: .9, stepCount: null, confidence: .8 },
    { id: 'stair-point', position: { x:1,y:3 }, levelId: 'ground', connectsToLevelId: null, path: null, width: null, stepCount: null, confidence: .5 },
  ];
  const { plan } = validateDossierProposal(source);
  const built = plan.stairs.find(stair => stair.id === 'stair-l')!;
  assert.equal(built.steps!.length, 15);
  assert.equal(built.riserCount, 16);
  assert.ok(Math.abs(built.riserHeight! * 16 - 2.8) < .01 && Math.abs(built.tread! - 4.4 / 15) < .001);
  assert.ok(Math.abs(built.steps![14].treadElevationZ - 15 * 2.8 / 16) < 1e-6);
  // La dernière marche est sur le second tronçon : elle monte vers y décroissant, large de 0,90 m en x.
  const xs = built.steps![14].polygon.map(p => p.x);
  assert.ok(Math.abs(Math.max(...xs) - Math.min(...xs) - .9) < 1e-6);
  assert.ok(built.incomplete && built.totalRiseStatus === 'derived' && !('path' in built));
  assert.equal(plan.stairs.find(stair => stair.id === 'stair-point')!.steps, undefined);
  assert.ok(plan.detectedElements.some(item => item.id === 'dossier-stairs-unbuilt'));
});

test('furniture drawn on the plans is placed from the catalogue at its drawn size, apart from the building', async () => {
  const drawn = { ...raw(), furniture: [
    { id: 'f1', kind: 'dining_table', levelId: 'ground', position: { x:3,y:2 }, width: 2.4, depth: .9, rotationDegrees: 90, confidence: .9 },
    { id: 'f2', kind: 'chair', levelId: 'ground', position: { x:2,y:2 }, width: null, depth: null, rotationDegrees: null, confidence: .8 },
    { id: 'f3', kind: 'chair', levelId: 'ground', position: { x:2,y:2 }, width: 4, depth: .5, rotationDegrees: 0, confidence: .8 },
    { id: 'f4', kind: 'sofa', levelId: 'ground', position: { x:40,y:2 }, width: 2, depth: .9, rotationDegrees: 0, confidence: .8 },
    { id: 'f5', kind: 'piano', levelId: 'ground', position: { x:1,y:1 }, width: 1, depth: 1, rotationDegrees: 0, confidence: .8 },
  ] };
  const result = validateDossierProposal(drawn);
  assert.deepEqual(result.furniture!.map(item => item.assetId), ['asset-dining-table-placeholder', 'asset-chair-placeholder']);
  const table = result.furniture![0].transform;
  assert.ok(Math.abs(table.scale.x - 1.5) < 1e-9 && Math.abs(table.scale.y - 1) < 1e-9 && Math.abs(table.rotationZ - Math.PI / 2) < 1e-9);
  assert.deepEqual(result.furniture![1].transform.scale, { x: 1, y: 1, z: 1 });
  assert.equal(validateDossierProposal(raw()).furniture, undefined);
  const f = await fixture();
  try {
    const projects = createFileProjectStore(join(f.root,'projects')), files = createProjectDocumentFileStore(join(f.root,'files'));
    const original = await projects.create({userId:'owner',name:'Villa',sourceType:'plan-analysis',plan:result.plan});
    const id = await dossierProposalSaver(projects,files)(original,{userId:'owner',pages:[],files:new Map()},result);
    const saved = (await projects.getForUser(id,'owner'))!;
    assert.equal(saved.edits?.edits.addedFurniture.length, 2);
    assert.equal(saved.plan!.walls.length, 4);
  } finally { await rm(f.root,{recursive:true,force:true}); }
});
