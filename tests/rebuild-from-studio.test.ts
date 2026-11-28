// Ticket « STUDIO : RELANCER LA RECONSTRUCTION DU DOSSIER ».
//
// CE QUI A ÉTÉ MESURÉ AVANT CE TICKET, sur le dossier Villa Mimoun :
//   - un projet ayant déjà un plan n'offrait AUCUN moyen de relancer une reconstruction : le
//     panneau qui portait le bouton n'existe que tant que le projet est vide. Les six pages de
//     repérage menuiserie rattachées au dossier étaient prêtes, sans rien pour les consommer ;
//   - la dernière reconstruction a déclenché UN appel Gemini payant, sur la page « Plan Terrasse »,
//     que rien n'avait annoncé et que personne n'avait accepté.
//
// Ces quatre tests tiennent les quatre promesses du ticket : la dépense est ANNONCÉE avant le clic,
// elle est REFUSÉE si elle n'a pas été acceptée, le bâtiment actuel SURVIT à un échec, et un double
// clic ne lance jamais deux reconstructions.
import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { guessDocumentRole, type ProjectDocument } from "../src/lib/projects/project-document.ts";
import { inspectRebuildAiUsage } from "../src/lib/projects/rebuild-preflight.ts";
import { describeAiNeeds } from "../src/lib/projects/rebuild-messages.ts";
import { createRebuildProjectHandler } from "../src/lib/projects/project-rebuild-handler.ts";
import { createFileJobStore } from "../src/lib/jobs/job-store.ts";
import { startRebuildJob, type RebuildJobPayload, type RebuildJobStore } from "../src/lib/projects/rebuild-job.ts";
import type { ProjectPlan } from "../src/types/index.ts";
import type { PageEnrichmentRead } from "../src/lib/architecture/dossier-marks-reader.ts";

function planWith(walls: Array<[number, number, number, number]>): ProjectPlan {
  return {
    schemaVersion: "1.0", unit: "m", confidence: 0.9,
    coordinateSystem: { unit: "m", origin: { x: 0, y: 0 }, axisX: { x: 1, y: 0 }, axisY: { x: 0, y: 1 }, positiveX: "right", positiveY: "down", documentOrientation: "landscape" },
    levels: [{ id: "level-0", name: "Niveau 0", index: 0, elevationZ: 0, height: 2.6, heightStatus: "known", unit: "m" }],
    rooms: [{ id: "room-0", name: "Séjour", type: "living", position: { x: 1, y: 1 }, polygon: [{ x: 0, y: 0 }, { x: 2, y: 0 }], confidence: 1 }],
    walls: walls.map(([x1, y1, x2, y2], index) => ({ id: `wall-${index}`, start: { x: x1, y: y1 }, end: { x: x2, y: y2 }, thicknessStatus: "known", thickness: 0.2, height: 2.6, baseElevationZ: 0, confidence: 1 })),
    doors: [], windows: [], openings: [], stairs: [], detectedElements: [],
  } as unknown as ProjectPlan;
}

const SQUARE: Array<[number, number, number, number]> = [[0, 0, 8, 0], [8, 0, 8, 6], [8, 6, 0, 6], [0, 6, 0, 0]];

function doc(id: string, filename: string, over: Partial<ProjectDocument> = {}): ProjectDocument {
  const guess = guessDocumentRole(filename, "application/pdf");
  return { id, projectId: "p1", filename, mimeType: "application/pdf", byteSize: 10, type: guess.type, level: guess.level, confidence: guess.confidence, confirmedByUser: true, source: "filename", order: 0, analysisStatus: "pending", createdAt: "", ...over };
}

/** Le dossier réel, réduit à ce qui décide d'une dépense : deux plans mesurables, une page dont le
 *  lecteur vectoriel refuse l'échelle (le « Plan Terrasse »), et une façade qui porte ses cotes. */
const DOSSIER: ProjectDocument[] = [
  doc("d-rdc", "PLAN_RDC.pdf", { order: 0, viewId: "p2", pageType: "plan_maconnerie" }),
  doc("d-etage", "R+1 - etage.pdf", { order: 1, viewId: "p3", pageType: "plan_maconnerie" }),
  doc("d-terrasse", "Plan maconnerie.pdf", { order: 2, type: "roof_plan", level: "roof_terrace", viewId: "p6", pageType: "plan_maconnerie", viewName: "p.5 — Plan de maçonnerie — terrasse" }),
  doc("d-facade", "Facade Sud.pdf", { order: 3, type: "elevation", level: null, viewId: "p1", pageType: "facade_front" }),
];

const NO_SCALE = "Échelle non confirmée : les murs mesurés ne retombent sur aucune cote de la page.";

test('un site omis est conservé ; un repère inconnu refuse la sauvegarde avec un message explicite', async () => {
  let previous: ProjectPlan | undefined = undefined;
  let saved: ProjectPlan | undefined, writes = 0, moved = false;
  const handler = createRebuildProjectHandler({
    requireUser: async () => ({ userId: 'u1', email: 'local@example.invalid' }),
    getProject: async () => ({ id: 'p1', documents: [DOSSIER[0]], plan: previous }),
    getFile: async () => Buffer.from([1]), analyze: async () => { throw new Error('Appel payant interdit'); },
    readPdfVector: async () => planWith(moved ? SQUARE.map(([x1, y1, x2, y2]) => [x1 + 1, y1, x2 + 1, y2]) : SQUARE),
    saveDocuments: async () => {}, savePlan: async (_id, _user, result) => { saved = result; writes++; },
  });
  const run = () => handler(new Request('http://local', { method: 'POST' }), { params: Promise.resolve({ id: 'p1' }) }, { allowAi: false });
  assert.equal((await run()).status, 201);
  previous = { ...saved!, site: {
    documentId: 'd-rdc', documentName: 'Ground', page: 2, metresPerPoint: .02, scaleMatches: 0, nominalMetresPerPoint: null, nominalDeviation: null,
    registration: { offset: { x: 0, y: 0 }, matchRatio: 0, margin: 0, drawn: { width: 10, height: 8 }, built: { width: 8, height: 6 } }, datumOffset: 0,
    pools: [{ id: 'pool', polygon: [{ x: 1, y: -5 }, { x: 4, y: -5 }, { x: 4, y: -2 }, { x: 1, y: -2 }], length: 3, width: 3, depth: null, depthStatus: 'undocumented', depthMarks: [], waterElevationZ: 0, label: null, confidence: .8 }], surfaces: [], landscape: [], pergolas: [], refused: [],
  } };
  const response = await run();
  assert.equal(response.status, 201); assert.deepEqual(saved!.site, previous.site);
  assert.equal((await response.json()).site.pools, 1, 'response reports the site actually saved');
  moved = true;
  const refused = await run();
  assert.equal(refused.status, 409); assert.equal((await refused.json()).code, 'SITE_FRAME_CHANGED_RECONCILIATION_REQUIRED');
  assert.equal(writes, 2, 'the failed rebuild never saves its shifted model');
  assert.deepEqual(saved!.site, previous.site);
});

for (const evidence of ['scale-conflict', 'companion-masonry'] as const) test(`${evidence} : une égalité de largeur ne suffit pas à rattacher une fiche`, async () => {
  const plan = planWith(SQUARE);
  plan.provenance = { source: 'imported', provider: 'pdf-raster' };
  plan.openings = [{ id: 'measured-gap', type: 'opening', position: { x: 3, y: 0 }, width: 2, hostWallId: 'wall-0', levelId: 'level-0', confidence: .8 }];
  if (evidence === 'scale-conflict') plan.detectedElements.push({ id: 'scale', type: 'other', name: 'Échelle à résoudre', position: { x: 0, y: 0 }, confidence: 1, metadata: { kind: 'page-scale', status: 'requires_user_resolution' } });
  else plan.pdfEvidence = { page: 2, metresPerPoint: .04, segments: [], geometry: { walls: [], facadeSpans: [], openings: [], refusedOpenings: [], extent: { width: 8, height: 6 }, totalWallLength: 28, strokeWidth: null, layerLabel: 'companion', dropped: { nonOrthogonal: 0, unpaired: 0, thinStrokes: 0 } }, filledMasonry: { page: 19, faceSupport: .95, registration: { scale: 1, offset: { x: -11, y: -25 }, matches: 6, rms: .2 } } };
  let saved: ProjectPlan | undefined;
  const response = await createRebuildProjectHandler({
    requireUser: async () => ({ userId: 'u1', email: 'local@example.invalid' }),
    getProject: async () => ({ id: 'p1', documents: [DOSSIER[0], doc('schedule', 'Menuiseries.pdf', { pageType: 'menuiserie_schedule', viewId: 'p20', type: 'other', level: null })] }),
    getFile: async () => Buffer.from([1]),
    analyze: async () => { throw new Error('Appel payant interdit'); },
    readPdfVector: async () => plan,
    readPageMarks: async ({ documentId }) => ({ altitudes: [], ceilings: [], planMarks: [], voids: [], metresPerPoint: .02, wallBounds: null,
      schedule: documentId === 'schedule' ? { documentId, documentName: 'Menuiseries', page: 20, unreadable: [], items: [{ reference: 'A-9', kind: 'baie', width: 2, height: 3, sill: null, lintel: null, material: 'aluminium', operation: null, leaves: null, composed: false, stacked: false, parts: [], page: 20, confidence: .9, issues: [], level: null, structure: null }] } : null,
    }),
    saveDocuments: async () => {},
    savePlan: async (_id, _user, result) => { saved = result; },
  })(new Request('http://local', { method: 'POST' }), { params: Promise.resolve({ id: 'p1' }) }, { allowAi: false });
  assert.equal(response.status, 201);
  assert.ok(saved);
  assert.equal(saved.windows.length, 0);
  assert.equal(saved.openings[0].joinery, undefined);
  assert.equal(saved.openings[0].height, undefined, 'les 3 m de la fiche ne prouvent pas la hauteur de ce vide');
});

test('les plans compagnons proviennent du même PDF et du même niveau, sans déclencher le candidat local', async () => {
  const origin = doc('pdf', 'Dossier.pdf', { type: 'other', level: null });
  const floor = doc('rdc', 'Dossier — RDC', { sourceDocumentId: 'pdf', viewId: 'p2', type: 'floor_plan', level: 0 });
  const page = (id: string, source: string, number: number, level: ProjectDocument['level']) => doc(id, id, { type: 'other', pageType: 'menuiserie_aluminium', sourceDocumentId: source, viewId: `p${number}`, level });
  let calls = 0;
  const response = await createRebuildProjectHandler({
    requireUser: async () => ({ userId: 'u1', email: 'local@example.invalid' }),
    getProject: async () => ({ id: 'p1', documents: [origin, floor, page('placement', 'pdf', 19, 0), page('schedule', 'pdf', 20, null), page('other-level', 'pdf', 22, 1), page('other-file', 'another-pdf', 19, 0)] }),
    getFile: async () => Buffer.from([1]), analyze: async () => { throw new Error('Appel payant interdit'); },
    readPdfVector: async input => {
      calls++;
      assert.deepEqual(input.masonryPageNumbers, [19, 20]);
      assert.equal('recoverFilledMasonry' in input, false);
      return planWith(SQUARE);
    },
    saveDocuments: async () => {}, savePlan: async () => {},
  })(new Request('http://local', { method: 'POST' }), { params: Promise.resolve({ id: 'p1' }) }, { allowAi: false });
  assert.equal(response.status, 201);
  assert.equal(calls, 1);
});

/** La lecture vectorielle, telle qu'elle se comporte sur ce dossier : elle LÈVE sur la terrasse,
 *  exactement comme VectorPlanError — le CODE dans `message`, la phrase lisible dans `detail`. */
const readPdfVector = async (input: { pageNumber: number }) => {
  if (input.pageNumber === 6) throw Object.assign(new Error("SCALE_UNVERIFIED"), { detail: NO_SCALE });
  return planWith(SQUARE);
};

/** Les cotes écrites de la façade : « Niveau dalle +4.65 », lues dans le texte, gratuitement. */
const facadeMarks: PageEnrichmentRead = {
  altitudes: [
    { altitude: 0.2, x: 0, y: 0, element: "unknown", label: null },
    { altitude: 4.65, x: 0, y: 0, element: "slab", label: "Niveau dalle" },
  ],
  ceilings: [], planMarks: [], schedule: null, voids: [], metresPerPoint: null, wallBounds: null,
} as unknown as PageEnrichmentRead;

test("avant le clic, la page qui coûterait un appel IA est nommée — et elle seule", async () => {
  const preflight = await inspectRebuildAiUsage({
    documents: DOSSIER,
    getFile: async () => new ArrayBuffer(8),
    readPdfVector,
    readPageMarks: async ({ documentId }) => (documentId === "d-facade" ? facadeMarks : ({ ...facadeMarks, altitudes: [] } as PageEnrichmentRead)),
    documentReadingConfigured: true,
  });

  assert.equal(preflight.ready, true);
  // Une seule page, celle que le lecteur vectoriel refuse — pas les deux plans mesurables, pas la
  // façade dont les cotes sont écrites.
  assert.equal(preflight.needsAi.length, 1);
  // Le nom montré est celui de la PAGE, pas celui de la liasse de neuf pages qui la contient :
  // « Plan maconnerie.pdf » ne dirait pas laquelle de ses pages coûte un appel.
  assert.equal(preflight.needsAi[0].label, "p.5 — Plan de maçonnerie — terrasse");
  assert.equal(preflight.needsAi[0].filename, "Plan maconnerie.pdf");
  assert.equal(preflight.needsAi[0].role, "plan");
  // La RAISON vient du lecteur, jamais d'une phrase générique : c'est elle qui rend le refus
  // compréhensible et vérifiable sur le PDF.
  assert.equal(preflight.needsAi[0].reason, NO_SCALE);
  assert.equal(preflight.local, 3, "RDC, étage et façade sont lus localement");
  // La phrase affichée est celle du ticket, au mot près.
  assert.equal(describeAiNeeds(preflight.needsAi), "1 page nécessite une analyse IA : p.5 — Plan de maçonnerie — terrasse");
  assert.equal(describeAiNeeds([]), "Aucune analyse IA : toutes les pages du dossier sont lues localement.");
});

test("sans accord explicite, aucun appel payant ne part — et la page non lue est nommée", async () => {
  const calls = { analyze: 0, elevation: 0 };
  const deps = {
    requireUser: async () => ({ userId: "u1", email: "u@test" }),
    getProject: async () => ({ id: "p1", documents: DOSSIER }),
    getFile: async () => Buffer.from([1, 2, 3]),
    analyze: async () => { calls.analyze += 1; return planWith(SQUARE); },
    readPdfVector: readPdfVector as never,
    readPageMarks: (async ({ documentId }: { documentId: string }) => (documentId === "d-facade" ? { ...facadeMarks, altitudes: [] } : { ...facadeMarks, altitudes: [] })) as never,
    readElevation: async () => { calls.elevation += 1; throw new Error("jamais appelé"); },
    savePlan: async () => {},
    saveDocuments: async () => {},
  };

  // allowAi: false — l'utilisateur n'a rien accepté.
  const refused = await createRebuildProjectHandler(deps)(new Request("http://x", { method: "POST" }), { params: Promise.resolve({ id: "p1" }) }, { allowAi: false });
  assert.equal(refused.status, 201, "le bâtiment est construit avec ce qui est lisible localement");
  const body = await refused.json();
  assert.equal(calls.analyze, 0, "aucune analyse d'image ne part sans accord");
  assert.equal(calls.elevation, 0, "aucune lecture de façade payante ne part sans accord");
  // La terrasse n'est pas silencieusement absente : elle est NOMMÉE comme non lue.
  assert.deepEqual(body.failedDocuments.map((entry: { name: string }) => entry.name).sort(), ["Facade Sud.pdf", "Plan maconnerie.pdf"]);
  assert.equal(body.levels.length, 2, "RDC et étage restent construits");

  // Le même dossier, avec l'accord : l'appel a lieu, exactement celui qui avait été annoncé.
  const accepted = await createRebuildProjectHandler(deps)(new Request("http://x", { method: "POST" }), { params: Promise.resolve({ id: "p1" }) }, { allowAi: true });
  assert.equal(accepted.status, 201);
  assert.equal(calls.analyze, 1, "une seule page part vers l'analyse d'image : celle qui avait été annoncée");
});

test("une reconstruction qui échoue ne détruit pas le bâtiment actuel", async () => {
  const saved: ProjectPlan[] = [];
  // Aucun plan lisible : ni CAD, ni page vectorielle, et l'analyse d'image refusée.
  const response = await createRebuildProjectHandler({
    requireUser: async () => ({ userId: "u1", email: "u@test" }),
    getProject: async () => ({ id: "p1", documents: [DOSSIER[2]] }),
    getFile: async () => Buffer.from([1]),
    analyze: async () => { throw new Error("ne doit pas être appelé"); },
    readPdfVector: readPdfVector as never,
    savePlan: async (_id, _userId, plan) => { saved.push(plan); },
    saveDocuments: async () => {},
  })(new Request("http://x", { method: "POST" }), { params: Promise.resolve({ id: "p1" }) }, { allowAi: false });

  assert.equal(response.status, 502);
  assert.equal((await response.json()).code, "REBUILD_LEVELS_UNREADABLE");
  // LE POINT 3 DU TICKET. Aucune écriture de plan : le ProjectPlan précédent reste exactement ce
  // qu'il était, sur le disque comme à l'écran. Le nouveau ne le remplace qu'en cas de succès, en
  // une seule écriture atomique (voir project-store.ts).
  assert.equal(saved.length, 0, "un échec ne doit JAMAIS écrire par-dessus le plan existant");
});

test("un double clic sur « Continuer » ne lance qu'une reconstruction, et garde son accord", async () => {
  const jobs: RebuildJobStore = createFileJobStore<RebuildJobPayload>(await mkdtemp(join(tmpdir(), "r3d-studio-")));
  const user = { userId: "u1", email: "u@test" };
  const seen: boolean[] = [];
  let runs = 0;
  const runner = {
    run: async ({ allowAi }: { allowAi: boolean }) => {
      runs += 1; seen.push(allowAi);
      return Response.json({ levels: [{ id: "level-0" }], walls: 164, openings: 38, failed: [] });
    },
  };

  // Le Studio produit sa clé d'idempotence à la VÉRIFICATION : les deux clics portent la même.
  const requestId = "req-studio-1";
  const first = await startRebuildJob({ store: jobs, user, projectId: "p1", runner, requestId, allowAi: false });
  const second = await startRebuildJob({ store: jobs, user, projectId: "p1", runner, requestId, allowAi: true });

  assert.equal(first.started, true);
  assert.equal(second.started, false, "le second clic ne lance rien");
  assert.equal(second.job.id, first.job.id, "les deux clics désignent le MÊME travail");
  for (let attempt = 0; attempt < 200 && runs === 0; attempt += 1) await new Promise((resolve) => setTimeout(resolve, 25));
  assert.equal(runs, 1, "une seule reconstruction");
  // Et le travail garde l'accord sous lequel il a été lancé : un second clic ne peut pas autoriser
  // après coup une dépense que le premier avait refusée.
  assert.deepEqual(seen, [false]);
});

// --- LA VÉRIFICATION DU DOSSIER SE VOIT, ET NE DÉPEND PLUS D'UNE SEULE REQUÊTE --------------------
// (ticket « LE CHARGEMENT NE MONTRE RIEN, ET ÉCHOUE » : sur ce dossier, la vérification relit chaque
// plan — plus de deux minutes — dans UNE requête que le serveur en amont coupait.)

import { createPreflightChecks } from "../src/lib/projects/rebuild-preflight-checks.ts";
import { createRebuildPreflightHandler, createRebuildPreflightStartHandler, type RebuildPreflightAnswer } from "../src/lib/projects/rebuild-preflight-handler.ts";

test("la vérification dit quel document elle lit, avant chaque lecture, dans l'ordre du dossier", async () => {
  const seen: Array<{ done: number; total: number; label: string }> = [];
  const reads: string[] = [];
  await inspectRebuildAiUsage({
    documents: DOSSIER,
    getFile: async () => new ArrayBuffer(8),
    readPdfVector: async (input: { pageNumber: number }) => { reads.push(`plan p${input.pageNumber} après ${seen.length} annonce(s)`); return readPdfVector(input); },
    readPageMarks: async () => facadeMarks,
    documentReadingConfigured: true,
    onProgress: (progress) => seen.push(progress),
  });
  assert.deepEqual(seen, [
    { done: 0, total: 4, label: "PLAN_RDC.pdf" },
    { done: 1, total: 4, label: "R+1 - etage.pdf" },
    { done: 2, total: 4, label: "p.5 — Plan de maçonnerie — terrasse" },
    { done: 3, total: 4, label: "Facade Sud.pdf" },
  ], "les trois plans, puis le texte de la façade — le nom de la PAGE quand elle vient d'une liasse");
  assert.deepEqual(reads, ["plan p2 après 1 annonce(s)", "plan p3 après 2 annonce(s)", "plan p6 après 3 annonce(s)"], "chaque lecture est annoncée AVANT de commencer");
});

test("la vérification démarre en tâche de fond : le clic rend la main, le suivi montre le document en cours, puis le bilan", async () => {
  const checks = createPreflightChecks<RebuildPreflightAnswer>();
  // La lecture du premier plan est retenue : c'est l'instant où l'utilisateur regarde l'écran.
  let release: () => void = () => {};
  const held = new Promise<void>((resolve) => { release = resolve; });
  let reads = 0;
  const deps = {
    requireUser: async () => ({ userId: "owner", email: "owner@local" }) as never,
    getProject: async (id: string) => (id === "p1" ? { id: "p1", documents: DOSSIER } : null),
    getFile: async () => Buffer.alloc(8),
    readPdfVector: async (input: { pageNumber: number }) => { reads += 1; if (reads === 1) await held; return readPdfVector(input); },
    readPageMarks: async () => facadeMarks,
    documentReadingConfigured: () => true,
    checks,
  };
  const start = createRebuildPreflightStartHandler(deps), follow = createRebuildPreflightHandler(deps);
  const context = { params: Promise.resolve({ id: "p1" }) };

  const started = await start(new Request("http://local", { method: "POST" }), context);
  assert.equal(started.status, 202, "le clic ne porte plus la lecture du dossier");
  const first = (await started.json()) as { check: { id: string; status: string }; started: boolean };
  assert.equal(first.started, true);
  assert.equal(first.check.status, "processing");

  // Un double clic désigne la MÊME vérification : le dossier n'est pas lu deux fois.
  const again = (await (await start(new Request("http://local", { method: "POST" }), context)).json()) as { check: { id: string }; started: boolean };
  assert.deepEqual([again.check.id, again.started], [first.check.id, false]);

  await new Promise((resolve) => setTimeout(resolve, 20));
  const during = (await (await follow(new Request(`http://local?check=${first.check.id}`), context)).json()) as { check: { status: string; done: number; total: number; label: string | null; result?: unknown } };
  assert.deepEqual([during.check.status, during.check.done, during.check.total, during.check.label], ["processing", 0, 4, "PLAN_RDC.pdf"], "le suivi répond tout de suite, avec le document en cours");
  assert.equal(during.check.result, undefined);

  release();
  let done = during;
  for (let turn = 0; turn < 50 && done.check.status === "processing"; turn += 1) { await new Promise((resolve) => setTimeout(resolve, 10)); done = (await (await follow(new Request(`http://local?check=${first.check.id}`), context)).json()) as typeof during; }
  assert.equal(done.check.status, "completed");
  assert.deepEqual([done.check.done, done.check.total], [4, 4]);
  const result = done.check.result as RebuildPreflightAnswer;
  assert.equal(result.ready, true);
  assert.deepEqual(result.needsAi.map((need) => need.label), ["p.5 — Plan de maçonnerie — terrasse"], "le même bilan que la vérification directe");
  assert.equal(reads, 3, "une seule lecture de chaque plan");

  // Une vérification inconnue (serveur redémarré) ou d'un autre projet n'est pas attendue indéfiniment.
  assert.equal((await follow(new Request("http://local?check=inconnue"), context)).status, 404);
  assert.equal((await follow(new Request(`http://local?check=${first.check.id}`), { params: Promise.resolve({ id: "autre" }) })).status, 404);
  assert.equal((await start(new Request("http://local", { method: "POST" }), { params: Promise.resolve({ id: "absent" }) })).status, 404);
});

test("une vérification qui échoue le dit, sans rester « en cours » ; terminée, elle est oubliée après son délai", async () => {
  let clock = 1_000_000;
  const checks = createPreflightChecks<{ ok: true }>({ now: () => clock, ttlMs: 60_000 });
  const failing = checks.start({ userId: "u", projectId: "p", run: async () => { throw new Error("lecture impossible"); } });
  await new Promise((resolve) => setTimeout(resolve, 5));
  const failed = checks.get({ userId: "u", projectId: "p", id: failing.check.id });
  assert.deepEqual([failed?.status, failed?.error], ["failed", "Vérification du dossier impossible."]);
  // Après un échec, un nouveau clic relance une VRAIE vérification.
  const retry = checks.start({ userId: "u", projectId: "p", run: async (onProgress) => { onProgress({ done: 0, total: 1, label: "Plan" }); return { ok: true }; } });
  assert.equal(retry.started, true);
  assert.notEqual(retry.check.id, failing.check.id);
  await new Promise((resolve) => setTimeout(resolve, 5));
  assert.deepEqual([retry.check.status, retry.check.done, retry.check.total, retry.check.label], ["completed", 1, 1, null]);
  assert.equal(checks.get({ userId: "autre", projectId: "p", id: retry.check.id }), null, "jamais lisible par un autre compte");
  clock += 61_000;
  checks.start({ userId: "u", projectId: "q", run: async () => ({ ok: true }) });
  assert.equal(checks.get({ userId: "u", projectId: "p", id: retry.check.id }), null, "oubliée après son délai");
});
