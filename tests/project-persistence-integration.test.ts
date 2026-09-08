import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createAnalyzeHandler } from "../src/lib/plan-analyze-handler.ts";
import { createCreateProjectHandler } from "../src/lib/projects/create-project-handler.ts";
import { createSaveEditsHandler } from "../src/lib/projects/save-edits-handler.ts";
import { createFileProjectStore, toProjectSummary } from "../src/lib/projects/project-store.ts";
import type { AuthenticatedUser } from "../src/lib/auth/users.ts";
import { createRateLimiter } from "../src/lib/ai-guard/rate-limiter.ts";
import type { PlanAnalysisProvider } from "../src/lib/plan-analysis-provider.ts";
import { createSceneEdits } from "../src/lib/3d/scene-edits.ts";
import type { SceneEdits } from "../src/lib/3d/types.ts";

// Ces tests exercent le parcours complet demandé — création → analyse → sauvegarde → réouverture
// — avec le VRAI store fichier (un répertoire temporaire isolé), pas un double : c'est le même
// principe de test déjà utilisé ailleurs dans ce projet (voir plan-to-scene-integration.test.ts),
// préféré à un mock qui masquerait un vrai bug d'écriture/lecture disque.

const USER: AuthenticatedUser = { userId: "user-1", email: "user@example.com" };
const OTHER_USER: AuthenticatedUser = { userId: "user-2", email: "other@example.com" };
const NOOP_LOG = () => {};
const alwaysAllowQuota = async () => ({ allowed: true, used: 1, limit: 999, remaining: 998, period: "2026-01" });

const PNG_BYTES = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 1, 2, 3]);
function pngFile(): File { return new File([PNG_BYTES], "plan.png", { type: "image/png" }); }
function analyzeRequest(file: File | undefined, projectId?: string): Request {
  const form = new FormData();
  if (file) form.append("file", file);
  if (projectId) form.append("projectId", projectId);
  return new Request("http://localhost/api/plans/analyze", { method: "POST", body: form });
}

const VALID_RAW_PLAN = { unit: "m", rooms: [{ id: "r1", name: "Salon", type: "living", position: { x: 0, y: 0 }, confidence: 0.9 }], walls: [], doors: [], windows: [], openings: [], stairs: [], detectedElements: [], confidence: 0.9 };

function providerReturning(plan: unknown): () => PlanAnalysisProvider { return () => ({ providerName: "openai", model: "gpt-4.1-mini", analyze: async () => plan as never }); }
function providerThrowing(error: Error): () => PlanAnalysisProvider { return () => ({ providerName: "openai", model: "gpt-4.1-mini", analyze: async () => { throw error; } }); }

async function setup(user: AuthenticatedUser = USER) {
  const dir = await mkdtemp(join(tmpdir(), "r3d-persistence-"));
  const store = createFileProjectStore(dir);
  const createHandler = createCreateProjectHandler({ requireUser: async () => user, store });
  const editsHandler = createSaveEditsHandler({ requireUser: async () => user, store });
  return { store, createHandler, editsHandler, user };
}

function editsRequest(id: string, edits: unknown): Request { return new Request(`http://localhost/api/projects/${id}/edits`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ edits }) }); }
function context(id: string) { return { params: Promise.resolve({ id }) }; }
const WALL_EDITS: SceneEdits = { ...createSceneEdits(), walls: { "wall-1": { height: 2.7 } } };

test("parcours complet : créer un projet → l'analyser avec succès → le retrouver identique via getForUser (rouvrir /projets/[id])", async () => {
  const { store, createHandler, user } = await setup();
  const createResponse = await createHandler(new Request("http://localhost/api/projects", { method: "POST", body: JSON.stringify({ name: "Résidence Horizon" }) }));
  assert.equal(createResponse.status, 201);
  const { project } = await createResponse.json();
  assert.equal(project.plan, null);

  const analyzeHandler = createAnalyzeHandler({ requireUser: async () => user, rateLimit: createRateLimiter().rateLimit, consumeQuota: alwaysAllowQuota, providerFactory: providerReturning(VALID_RAW_PLAN), log: NOOP_LOG, projects: store });
  const analyzeResponse = await analyzeHandler(analyzeRequest(pngFile(), project.id));
  assert.equal(analyzeResponse.status, 200);
  const analyzed = await analyzeResponse.json();
  assert.equal(analyzed.saved, true);

  // "Rouvrir /projets/[id]" : c'est exactement l'appel que fait la page serveur.
  const reopened = await store.getForUser(project.id, user.userId);
  assert.ok(reopened);
  assert.deepEqual(reopened!.plan, analyzed.plan);
  assert.equal(reopened!.name, "Résidence Horizon");
  assert.equal(reopened!.id, project.id);
});

test("refus de remplacer un plan valide déjà sauvegardé lorsqu'une nouvelle analyse échoue", async () => {
  const { store, createHandler, user } = await setup();
  const { project } = await (await createHandler(new Request("http://localhost/api/projects", { method: "POST", body: JSON.stringify({ name: "Villa Azur" }) }))).json();

  const succeedingHandler = createAnalyzeHandler({ requireUser: async () => user, rateLimit: createRateLimiter().rateLimit, consumeQuota: alwaysAllowQuota, providerFactory: providerReturning(VALID_RAW_PLAN), log: NOOP_LOG, projects: store });
  const firstAnalysis = await (await succeedingHandler(analyzeRequest(pngFile(), project.id))).json();
  assert.equal(firstAnalysis.saved, true);

  const failingHandler = createAnalyzeHandler({ requireUser: async () => user, rateLimit: createRateLimiter().rateLimit, consumeQuota: alwaysAllowQuota, providerFactory: providerThrowing(new Error("upstream indisponible")), log: NOOP_LOG, projects: store });
  const failingResponse = await failingHandler(analyzeRequest(pngFile(), project.id));
  assert.equal(failingResponse.status, 502);

  const stillSaved = await store.getForUser(project.id, user.userId);
  assert.deepEqual(stillSaved!.plan, firstAnalysis.plan);
});

test("mise à jour atomique après une nouvelle analyse valide : la seconde analyse remplace entièrement la première", async () => {
  const { store, createHandler, user } = await setup();
  const { project } = await (await createHandler(new Request("http://localhost/api/projects", { method: "POST", body: JSON.stringify({ name: "Appartement Signature" }) }))).json();

  const firstHandler = createAnalyzeHandler({ requireUser: async () => user, rateLimit: createRateLimiter().rateLimit, consumeQuota: alwaysAllowQuota, providerFactory: providerReturning(VALID_RAW_PLAN), log: NOOP_LOG, projects: store });
  await firstHandler(analyzeRequest(pngFile(), project.id));

  const differentPlan = { ...VALID_RAW_PLAN, rooms: [{ id: "r1", name: "Salon", type: "living", position: { x: 0, y: 0 }, confidence: 0.9 }, { id: "r2", name: "Chambre", type: "bedroom", position: { x: 5, y: 0 }, confidence: 0.8 }] };
  const secondHandler = createAnalyzeHandler({ requireUser: async () => user, rateLimit: createRateLimiter().rateLimit, consumeQuota: alwaysAllowQuota, providerFactory: providerReturning(differentPlan), log: NOOP_LOG, projects: store });
  const secondResponse = await (await secondHandler(analyzeRequest(pngFile(), project.id))).json();
  assert.equal(secondResponse.saved, true);

  const reloaded = await store.getForUser(project.id, user.userId);
  assert.equal(reloaded!.plan!.rooms.length, 2);
});

test("projet inexistant : getForUser renvoie null, comme le ferait /projets/[id] pour déclencher notFound()", async () => {
  const { store, user } = await setup();
  const reloaded = await store.getForUser("un-id-qui-n-existe-pas", user.userId);
  assert.equal(reloaded, null);
});

test("isolation entre utilisateurs : une analyse envoyée par un autre utilisateur ne peut pas écrire sur le projet du premier", async () => {
  const { store, createHandler, user } = await setup(USER);
  const { project } = await (await createHandler(new Request("http://localhost/api/projects", { method: "POST", body: JSON.stringify({ name: "Résidence Horizon" }) }))).json();

  const intruderHandler = createAnalyzeHandler({ requireUser: async () => OTHER_USER, rateLimit: createRateLimiter().rateLimit, consumeQuota: alwaysAllowQuota, providerFactory: providerReturning(VALID_RAW_PLAN), log: NOOP_LOG, projects: store });
  const intruderResponse = await (await intruderHandler(analyzeRequest(pngFile(), project.id))).json();
  // L'analyse réussit (rien à voir avec la propriété du projet), mais la sauvegarde échoue.
  assert.equal(intruderResponse.saved, false);

  const stillEmpty = await store.getForUser(project.id, user.userId);
  assert.equal(stillEmpty!.plan, null);
});

// --- SceneEdits : parcours complet créer → analyser → modifier en 3D → quitter → revenir ---

test("parcours complet : créer → analyser → modifier en 3D (SceneEdits) → rouvrir — le ProjectPlan ET les modifications sont restitués après refresh", async () => {
  const { store, createHandler, editsHandler, user } = await setup();
  const { project } = await (await createHandler(new Request("http://localhost/api/projects", { method: "POST", body: JSON.stringify({ name: "Résidence Horizon" }) }))).json();

  const analyzeHandler = createAnalyzeHandler({ requireUser: async () => user, rateLimit: createRateLimiter().rateLimit, consumeQuota: alwaysAllowQuota, providerFactory: providerReturning(VALID_RAW_PLAN), log: NOOP_LOG, projects: store });
  await analyzeHandler(analyzeRequest(pngFile(), project.id));

  const editsResponse = await editsHandler(editsRequest(project.id, WALL_EDITS), context(project.id));
  assert.equal(editsResponse.status, 200);
  assert.equal((await editsResponse.json()).saved, true);

  // "Rouvrir /projets/[id]" après un refresh navigateur : c'est exactement l'appel que fait la
  // page serveur — ProjectPlan ET SceneEdits doivent tous les deux être là.
  const reopened = await store.getForUser(project.id, user.userId);
  assert.ok(reopened!.plan);
  assert.equal(reopened!.plan!.rooms.length, 1);
  assert.deepEqual(reopened!.edits?.edits, WALL_EDITS);
});

test("le ProjectPlan reste strictement inchangé après une édition de scène", async () => {
  const { store, createHandler, editsHandler, user } = await setup();
  const { project } = await (await createHandler(new Request("http://localhost/api/projects", { method: "POST", body: JSON.stringify({ name: "Villa Azur" }) }))).json();
  const analyzeHandler = createAnalyzeHandler({ requireUser: async () => user, rateLimit: createRateLimiter().rateLimit, consumeQuota: alwaysAllowQuota, providerFactory: providerReturning(VALID_RAW_PLAN), log: NOOP_LOG, projects: store });
  const analyzed = await (await analyzeHandler(analyzeRequest(pngFile(), project.id))).json();

  await editsHandler(editsRequest(project.id, WALL_EDITS), context(project.id));

  const reloaded = await store.getForUser(project.id, user.userId);
  assert.deepEqual(reloaded!.plan, analyzed.plan);
});

test("une erreur de sauvegarde des modifications (projet d'un autre utilisateur) n'efface pas les modifications déjà sauvegardées", async () => {
  const { store, createHandler, user } = await setup(USER);
  const { project } = await (await createHandler(new Request("http://localhost/api/projects", { method: "POST", body: JSON.stringify({ name: "Appartement Signature" }) }))).json();
  const ownerEditsHandler = createSaveEditsHandler({ requireUser: async () => USER, store });
  await ownerEditsHandler(editsRequest(project.id, WALL_EDITS), context(project.id));

  const intruderEditsHandler = createSaveEditsHandler({ requireUser: async () => OTHER_USER, store });
  const intruderResponse = await intruderEditsHandler(editsRequest(project.id, { ...createSceneEdits(), walls: { "wall-1": { height: 99 } } }), context(project.id));
  assert.equal(intruderResponse.status, 404);

  const reloaded = await store.getForUser(project.id, user.userId);
  assert.deepEqual(reloaded!.edits?.edits, WALL_EDITS);
});

// --- list() : /projets n'affiche que les projets de l'utilisateur connecté ---

test("list()/toProjectSummary : /projets n'affiche que les projets de l'utilisateur connecté, avec les champs minimaux attendus par une carte", async () => {
  const { store, createHandler } = await setup(USER);
  await createHandler(new Request("http://localhost/api/projects", { method: "POST", body: JSON.stringify({ name: "Résidence Horizon" }) }));
  const otherCreateHandler = createCreateProjectHandler({ requireUser: async () => OTHER_USER, store });
  await otherCreateHandler(new Request("http://localhost/api/projects", { method: "POST", body: JSON.stringify({ name: "Projet d'un autre utilisateur" }) }));

  const summaries = (await store.list(USER.userId)).map(toProjectSummary);
  assert.equal(summaries.length, 1);
  assert.equal(summaries[0].name, "Résidence Horizon");
  assert.equal(summaries[0].hasScene, false);
  assert.equal("userId" in summaries[0], false);
  assert.equal("plan" in summaries[0], false);
});
