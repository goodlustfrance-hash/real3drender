import { renderSourceFixture } from "./fixtures/render-source.ts";
import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp } from "node:fs/promises";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { resetProviderConfigStoreForTests, setPersonalProviderConfig, setPlatformProviderConfig, clearPersonalProviderConfig } from "../src/lib/ai-guard/provider-config-store.ts";
import { resolveImageRenderCredentials, isRenderCredentialsFailure, DEFAULT_OPENROUTER_IMAGE_MODEL } from "../src/lib/render/image-render-provider.ts";
import { parseRenderKeySelection, isRenderSelectionError, isValidModelId } from "../src/lib/render/render-key-selection.ts";
import { buildRenderInstruction, ARCHITECTURE_LOCK } from "../src/lib/render/render-instruction.ts";
import { STAGING_PRESETS, findStagingPreset, STAGING_GROUPS } from "../src/lib/render/staging-catalog.ts";
import { ARCHITECTURE_LOCK_SYSTEM, DECOR_LOCK_SYSTEM, DECOR_STAGING_SYSTEM, lockSystemFor } from "../src/lib/render/geometry-lock.ts";
import { createRenderHandler, type RenderProviderResolution } from "../src/lib/render/render-handler.ts";
import type { RenderSnapshot } from "../src/lib/3d/types.ts";
import type { AuthenticatedUser } from "../src/lib/auth/users.ts";
import type { ProjectPlan } from "../src/types/index.ts";

// Étape "FINITION RENDU + CLÉS API UTILISATEURS", points 2, 3 et 4.
process.env.AUTH_SESSION_SECRET = process.env.AUTH_SESSION_SECRET || "test-secret-for-render-source-only";

async function freshStore(): Promise<void> {
  const dir = await mkdtemp(join(tmpdir(), "r3d-render-source-"));
  resetProviderConfigStoreForTests(join(dir, "provider-config.json"));
}

const EMPTY_ENV = {} as NodeJS.ProcessEnv;

// --- Point 2 : « ne jamais basculer silencieusement sur la clé plateforme » -----------------------

test("source « personal » : utilise RÉELLEMENT la clé de l'utilisateur", async () => {
  await freshStore();
  setPersonalProviderConfig("alice", "image-render", "openrouter", "sk-or-alice");
  setPlatformProviderConfig("image-render", "openrouter", "sk-or-plateforme", "admin");
  const resolved = resolveImageRenderCredentials({ source: "personal", provider: "openrouter" }, "alice", EMPTY_ENV);
  assert.equal(isRenderCredentialsFailure(resolved), false);
  assert.equal(!isRenderCredentialsFailure(resolved) && resolved.apiKey, "sk-or-alice");
  assert.equal(!isRenderCredentialsFailure(resolved) && resolved.source, "personal");
});

test("source « personal » SANS clé personnelle : échoue, ne retombe JAMAIS sur la clé plateforme", async () => {
  await freshStore();
  setPlatformProviderConfig("image-render", "openrouter", "sk-or-plateforme", "admin");
  const resolved = resolveImageRenderCredentials({ source: "personal", provider: "openrouter" }, "bob", EMPTY_ENV);
  assert.deepEqual(resolved, { error: "PERSONAL_KEY_MISSING" });
  assert.equal(JSON.stringify(resolved).includes("plateforme"), false);
});

test("source « personal » après SUPPRESSION de la clé : échoue au lieu d'emprunter celle de la plateforme", async () => {
  await freshStore();
  setPersonalProviderConfig("alice", "image-render", "openrouter", "sk-or-alice");
  setPlatformProviderConfig("image-render", "openrouter", "sk-or-plateforme", "admin");
  clearPersonalProviderConfig("alice", "image-render");
  assert.deepEqual(resolveImageRenderCredentials({ source: "personal", provider: "openrouter" }, "alice", EMPTY_ENV), { error: "PERSONAL_KEY_MISSING" });
});

test("source « personal » : la clé d'un AUTRE utilisateur n'est jamais empruntée", async () => {
  await freshStore();
  setPersonalProviderConfig("alice", "image-render", "openrouter", "sk-or-alice");
  assert.deepEqual(resolveImageRenderCredentials({ source: "personal", provider: "openrouter" }, "bob", EMPTY_ENV), { error: "PERSONAL_KEY_MISSING" });
});

test("source « credits » : utilise la clé plateforme et IGNORE totalement la clé personnelle", async () => {
  await freshStore();
  setPersonalProviderConfig("alice", "image-render", "openrouter", "sk-or-alice");
  setPlatformProviderConfig("image-render", "openrouter", "sk-or-plateforme", "admin");
  const resolved = resolveImageRenderCredentials({ source: "credits", provider: "openrouter" }, "alice", EMPTY_ENV);
  assert.equal(!isRenderCredentialsFailure(resolved) && resolved.apiKey, "sk-or-plateforme");
  assert.equal(!isRenderCredentialsFailure(resolved) && resolved.source, "platform");
});

test("source « credits » sans clé plateforme : repli historique sur les variables d'environnement", async () => {
  await freshStore();
  const env = { IMAGE_RENDER_PROVIDER: "openrouter", OPENROUTER_API_KEY: "sk-or-env" } as unknown as NodeJS.ProcessEnv;
  const resolved = resolveImageRenderCredentials({ source: "credits", provider: "openrouter" }, "alice", env);
  assert.equal(!isRenderCredentialsFailure(resolved) && resolved.apiKey, "sk-or-env");
  assert.equal(!isRenderCredentialsFailure(resolved) && resolved.source, "platform");
});

test("aucune configuration du tout : NOT_CONFIGURED, jamais une clé inventée", async () => {
  await freshStore();
  assert.deepEqual(resolveImageRenderCredentials({ source: "credits", provider: "openrouter" }, "alice", EMPTY_ENV), { error: "NOT_CONFIGURED" });
});

test("priorité du modèle : demandé pour ce rendu > enregistré avec la clé > défaut du code", async () => {
  await freshStore();
  setPersonalProviderConfig("alice", "image-render", "openrouter", "sk-or-alice", "google/gemini-3-pro-image");
  const withRequest = resolveImageRenderCredentials({ source: "personal", provider: "openrouter", model: "google/gemini-2.5-flash-image" }, "alice", EMPTY_ENV);
  assert.equal(!isRenderCredentialsFailure(withRequest) && withRequest.model, "google/gemini-2.5-flash-image");
  const stored = resolveImageRenderCredentials({ source: "personal", provider: "openrouter" }, "alice", EMPTY_ENV);
  assert.equal(!isRenderCredentialsFailure(stored) && stored.model, "google/gemini-3-pro-image");
  setPersonalProviderConfig("bob", "image-render", "openrouter", "sk-or-bob");
  const fallback = resolveImageRenderCredentials({ source: "personal", provider: "openrouter" }, "bob", EMPTY_ENV);
  assert.equal(!isRenderCredentialsFailure(fallback) && fallback.model, DEFAULT_OPENROUTER_IMAGE_MODEL);
});

// --- Analyse du choix côté requête ----------------------------------------------------------------

test("une requête sans champ de source garde le comportement historique (crédits plateforme)", () => {
  assert.deepEqual(parseRenderKeySelection({}), { source: "credits", provider: "openrouter" });
  assert.deepEqual(parseRenderKeySelection(null), { source: "credits", provider: "openrouter" });
});

test("un fournisseur non implémenté pour le rendu est refusé", () => {
  const parsed = parseRenderKeySelection({ source: "personal", provider: "openai" });
  assert.equal(isRenderSelectionError(parsed), true);
  assert.equal(isRenderSelectionError(parsed) && parsed.code, "RENDER_PROVIDER_NOT_ALLOWED");
});

test("un identifiant de modèle fabriqué est refusé avant tout appel réseau", () => {
  // Ticket « PROVIDERS IA » : la forme dépend du fournisseur — Google n'utilise aucun séparateur
  // ("gemini-3-pro-image-preview"), fal.ai peut en utiliser plusieurs ("fal-ai/nano-banana/edit"). Un
  // identifiant sans slash n'est donc plus une erreur ; ce qui reste refusé, c'est ce qui ne
  // ressemble à aucun des quatre fournisseurs.
  for (const valid of ["google/gemini-3.1-flash-image", "gemini-3-pro-image-preview", "fal-ai/nano-banana/edit", "black-forest-labs/flux-kontext-pro", "fal-ai/kling-video/v3/pro/image-to-video"]) {
    assert.equal(isValidModelId(valid), true, `${valid} aurait dû être accepté`);
  }
  for (const invalid of ["", "https://example.com/model", "a/".repeat(90), "<script>/x", "  /  "]) assert.equal(isValidModelId(invalid), false, `${invalid} aurait dû être refusé`);
});

// --- Point 3 : ARCHITECTURE LOCKED ----------------------------------------------------------------

const SNAPSHOT: RenderSnapshot = {
  projectId: "p-1",
  camera: { id: "cam", name: "Vue jardin", position: { x: 0, y: 2, z: 8 }, target: { x: 0, y: 1, z: 0 }, fov: 50 },
  environment: null, lighting: null, season: null,
  visibleWalls: ["w-1"], materials: {}, roomMaterials: {}, furnitureAssets: [],
  roof: null, exterior: [], levels: [],
};

test("l'instruction contient EXACTEMENT la clause ARCHITECTURE LOCKED demandée", () => {
  const instruction = buildRenderInstruction(SNAPSHOT);
  assert.equal(ARCHITECTURE_LOCK, "PRESERVE EXACT ARCHITECTURAL GEOMETRY. DO NOT ALTER WALLS, OPENINGS, ROOF, POOL, TERRACE OR BUILDING PROPORTIONS.");
  assert.equal(instruction.includes(ARCHITECTURE_LOCK), true);
});

test("la clause ouvre l'instruction ET la referme (elle est présente deux fois)", () => {
  const instruction = buildRenderInstruction(SNAPSHOT);
  assert.equal(instruction.startsWith(ARCHITECTURE_LOCK), true);
  assert.equal(instruction.split(ARCHITECTURE_LOCK).length - 1, 2);
});

test("une nuance libre de l'utilisateur ne peut pas lever la contrainte d'architecture", () => {
  const instruction = buildRenderInstruction(SNAPSHOT, "ajoute une piscine et une grande baie vitrée");
  assert.equal(instruction.includes(ARCHITECTURE_LOCK), true);
  assert.equal(instruction.trimEnd().endsWith(ARCHITECTURE_LOCK), true);
  assert.equal(instruction.includes("ambiance/style uniquement"), true);
});

// --- Point 4 : mises en situation -----------------------------------------------------------------

test("les 14 mises en situation, dont le paysage continu, existent toutes", () => {
  // « Tropical / palmiers » ajouté à l'étape "FINAL PRODUCT PASS" (point 16).
  const expected = ["Jardin contemporain", "Jardin luxuriant", "Jardin méditerranéen", "Tropical / palmiers", "Villa premium", "Résidentiel", "Urbain contemporain", "Terrain naturel", "Minimal architectural", "Terrasse premium", "Piscine resort", "Campagne", "Studio neutre"];
  assert.deepEqual(STAGING_PRESETS.map((preset) => preset.name).sort(), [...expected, "Paysage continu"].sort());
  assert.equal(STAGING_PRESETS.length, 14);
  assert.equal(new Set(STAGING_PRESETS.map((preset) => preset.id)).size, 14);
});

test("chaque mise en situation a une vignette RÉELLEMENT présente sur le disque", () => {
  for (const preset of STAGING_PRESETS) {
    assert.match(preset.thumbnail, /^\/media\/paysages\/[a-z-]+\.(webp|svg)$/, `${preset.id} : chemin de vignette inattendu`);
    assert.ok(existsSync(join(process.env.R3D_REVIEW_PUBLIC ?? join(process.cwd(), "public"), preset.thumbnail)), `${preset.id} : vignette absente (${preset.thumbnail})`);
  }
  // Chaque ambiance a son indicateur distinct, sans le présenter comme un résultat IA.
  assert.equal(new Set(STAGING_PRESETS.map((preset) => preset.thumbnail)).size, STAGING_PRESETS.length, "une vignette distincte par preset");
});

test("chaque preset décrit réellement environnement, végétation, ciel/lumière et ambiance", () => {
  for (const preset of STAGING_PRESETS) {
    assert.equal(preset.summary.length > 10, true, `${preset.id} : résumé trop court`);
    assert.equal(preset.instruction.length > 180, true, `${preset.id} : instruction trop courte pour influencer le rendu`);
    // "Studio neutre" décrit l'ABSENCE de ciel et de végétation — c'est bien une consigne
    // d'environnement, énoncée en négatif.
    assert.match(preset.instruction, /lumi[èe]re|éclairage/i, `${preset.id} : ne parle pas de lumière`);
    assert.match(preset.instruction, /ambiance/i, `${preset.id} : ne parle pas d'ambiance`);
    assert.match(preset.instruction, /ciel|v[ée]g[ée]tation/i, `${preset.id} : ne parle ni de ciel ni de végétation`);
    assert.equal(STAGING_GROUPS.includes(preset.group), true);
  }
});

test("aucun preset n'autorise une modification de l'architecture", () => {
  for (const preset of STAGING_PRESETS) {
    assert.match(preset.instruction, /n'ajoute, ne déplace et ne redimensionne aucun mur/, `${preset.id} : clause de protection absente`);
  }
});

test("« Piscine resort » n'autorise jamais l'invention d'une piscine absente", () => {
  assert.match(findStagingPreset("pool-resort")!.instruction, /Si aucune piscine n'est visible sur l'image de référence, n'en invente jamais une/);
});

test("une mise en situation est réellement injectée dans l'instruction envoyée au fournisseur", () => {
  const withStaging = buildRenderInstruction(SNAPSHOT, undefined, "garden-mediterranean");
  assert.match(withStaging, /Mise en situation demandée — Jardin méditerranéen/);
  assert.match(withStaging, /oliviers/i);
  // Et elle reste encadrée par la contrainte d'architecture.
  assert.equal(withStaging.startsWith(ARCHITECTURE_LOCK), true);
  assert.equal(withStaging.trimEnd().endsWith(ARCHITECTURE_LOCK), true);
});

test("un identifiant de mise en situation inconnu n'ajoute rien et ne casse rien", () => {
  assert.equal(findStagingPreset("inexistant"), null);
  assert.equal(buildRenderInstruction(SNAPSHOT, undefined, "inexistant"), buildRenderInstruction(SNAPSHOT));
});

// --- Bout en bout côté handler ---------------------------------------------------------------------

const PLAN = { id: "plan", unit: "m", walls: [], rooms: [], levels: [] } as unknown as ProjectPlan;
const authenticated = async (): Promise<AuthenticatedUser> => ({ userId: "alice", email: "alice@example.test", role: "user" } as AuthenticatedUser);
const alwaysAllow = () => ({ allowed: true as const, remaining: 9, limit: 10, resetAt: Date.now() + 60_000, release: () => {} });
const projects = { getForUser: async () => ({ plan: PLAN }) };
const fakeRenders = { save: async () => ({ id: "r-1", createdAt: new Date().toISOString(), quality: "preview" as const, mimeType: "image/png", bytes: 10, providerName: "openrouter", model: "m" }) };
const renderFixture = await renderSourceFixture();
const VALID_BODY = {...renderFixture, snapshot:{...renderFixture.snapshot, projectId:SNAPSHOT.projectId}};
const request = (body: unknown) => new Request("http://localhost/api/projects/p-1/renders", { method: "POST", body: JSON.stringify(body) });
const context = { params: Promise.resolve({ id: "p-1" }) };

function handlerWith(resolution: RenderProviderResolution, options: { onQuota?: () => void; models?: Array<{ id: string }> } = {}) {
  return createRenderHandler({
    requireUser: authenticated,
    rateLimit: alwaysAllow,
    consumeQuota: async () => { options.onQuota?.(); return { allowed: true, used: 1, limit: 40, remaining: 39, period: "2026-08" }; },
    getStorageBytes: async () => 0,
    providerFactory: () => resolution,
    ...(options.models ? { listCompatibleModels: async () => options.models! } : {}),
    log: () => {},
    projects,
    renders: fakeRenders as never,
  });
}

const okResolution = (source: "personal" | "platform"): RenderProviderResolution => ({ provider: { providerName: "openrouter", model: "google/gemini-3.1-flash-image", async render() { return { image: renderFixture.referenceImage, providerName: "openrouter", model: "google/gemini-3.1-flash-image" }; } }, source });

test("« Ma clé API » sans clé enregistrée : 400 explicite, aucun crédit plateforme consommé", async () => {
  let quotaConsumed = false;
  const handler = handlerWith({ error: "PERSONAL_KEY_MISSING" }, { onQuota: () => { quotaConsumed = true; } });
  const response = await handler(request({ ...VALID_BODY, source: "personal" }), context);
  assert.equal(response.status, 400);
  const payload = await response.json();
  assert.equal(payload.code, "RENDER_PERSONAL_KEY_MISSING");
  assert.match(payload.error, /Paramètres → IA/);
  assert.equal(quotaConsumed, false);
});

test("« Ma clé API » qui fonctionne : le quota du compte reste applicable", async () => {
  let quotaConsumed = false;
  const handler = handlerWith(okResolution("personal"), { onQuota: () => { quotaConsumed = true; } });
  const response = await handler(request({ ...VALID_BODY, source: "personal" }), context);
  assert.equal(response.status, 200);
  assert.equal((await response.json()).render.source, "personal");
  assert.equal(quotaConsumed, true);
});

test("« Crédits Real3DRender » : le quota mensuel existant est bien consommé", async () => {
  let quotaConsumed = false;
  const handler = handlerWith(okResolution("platform"), { onQuota: () => { quotaConsumed = true; } });
  const response = await handler(request({ ...VALID_BODY, source: "credits" }), context);
  assert.equal(response.status, 200);
  assert.equal((await response.json()).render.source, "platform");
  assert.equal(quotaConsumed, true);
});

test("un modèle absent du catalogue réel est refusé par le SERVEUR, pas seulement par l'interface", async () => {
  const handler = handlerWith(okResolution("platform"), { models: [{ id: "google/gemini-3.1-flash-image" }] });
  const refused = await handler(request({ ...VALID_BODY, model: "acme/modele-inexistant" }), context);
  assert.equal(refused.status, 400);
  assert.equal((await refused.json()).code, "RENDER_MODEL_NOT_COMPATIBLE");
  const accepted = await handler(request({ ...VALID_BODY, model: "google/gemini-3.1-flash-image" }), context);
  assert.equal(accepted.status, 200);
});

test("un fournisseur non implémenté est refusé avant tout appel", async () => {
  let rendered = false;
  const handler = handlerWith({ provider: { async render() { rendered = true; return { image: "x" }; } }, source: "platform" });
  const response = await handler(request({ ...VALID_BODY, provider: "openai" }), context);
  assert.equal(response.status, 400);
  assert.equal((await response.json()).code, "RENDER_PROVIDER_NOT_ALLOWED");
  assert.equal(rendered, false);
});

test("une mise en situation sans guides est refusée avant le provider", async () => {
  let received: { stagingId?: string } | null = null;
  const handler = handlerWith({ provider: { async render(input) { received = input; return { image: renderFixture.referenceImage }; } }, source: "platform" });
  const response = await handler(request({ ...VALID_BODY, geometryGuides:undefined, stagingId: "pool-resort" }), context);
  assert.equal(response.status, 422);
  assert.equal((await response.json()).code, "RENDER_GEOMETRY_UNVERIFIED");
  assert.equal(received, null);
});

// --- DEUX VERROUS : l'architecture toujours, le décor seulement quand personne ne l'a demandé ----
//
// Le défaut corrigé : un seul verrou interdisait « add or remove landscape elements » dans la même
// requête qui demandait un jardin méditerranéen. Les deux phrases se contredisaient, et le rendu
// revenait sur fond neutre.

test("sans mise en situation, le décor reste verrouillé — comportement historique inchangé", () => {
  const lock = lockSystemFor();
  assert.ok(lock.startsWith(ARCHITECTURE_LOCK_SYSTEM));
  assert.ok(lock.includes(DECOR_LOCK_SYSTEM));
  assert.equal(lock.includes(DECOR_STAGING_SYSTEM), false);
  assert.match(lock, /Never add or remove landscape elements/);
});

test("avec une mise en situation, le décor s'ouvre et l'architecture reste verrouillée", () => {
  const lock = lockSystemFor("garden-mediterranean");
  assert.ok(lock.startsWith(ARCHITECTURE_LOCK_SYSTEM), "l'architecture ouvre toujours le verrou");
  assert.ok(lock.includes(DECOR_STAGING_SYSTEM));
  assert.equal(lock.includes(DECOR_LOCK_SYSTEM), false, "les deux volets ne coexistent jamais");
  // Ce que le décor n'autorise JAMAIS, même ouvert.
  for (const locked of ["ARCHITECTURE LOCKED", "opening count/size/positions", "pool shape", "camera framing"]) {
    assert.ok(lock.includes(locked), `doit rester verrouillé : ${locked}`);
  }
  assert.match(lock, /no added element may cover, cross, shorten or reshape the building/);
});

test("un identifiant inconnu ne déverrouille PAS le décor", () => {
  assert.equal(lockSystemFor("inexistant"), lockSystemFor());
});

test("la mise en situation remplace le préambule de fidélité par sa variante, sans se contredire", () => {
  const staged = buildRenderInstruction(SNAPSHOT, undefined, "garden-mediterranean");
  assert.match(staged, /Tu DOIS en revanche composer l'ENVIRONNEMENT autour du bâtiment/);
  // La phrase qui interdisait tout aménagement extérieur ne doit plus être là : c'est elle qui
  // annulait la demande de décor.
  assert.equal(staged.includes("AUCUN élément de toiture ni d'aménagement extérieur"), false);
  // ... et le rappel final parle bien de décor AUTOUR du bâtiment.
  assert.match(staged, /le décor demandé s'installe AUTOUR du bâtiment, jamais à sa place/);
});

test("chaque preset du catalogue est réellement injectable et porte sa garde d'architecture", () => {
  for (const preset of STAGING_PRESETS) {
    const instruction = buildRenderInstruction(SNAPSHOT, undefined, preset.id);
    assert.ok(instruction.includes(preset.instruction), `${preset.id} : instruction absente du prompt`);
    assert.match(preset.instruction, /n'ajoute, ne déplace et ne redimensionne aucun mur/i);
  }
});

test('continuous landscape and entire-property framing survive a custom professional prompt',()=>{
  const snapshot={...SNAPSHOT,camera:{...SNAPSHOT.camera,name:'Projet entier avec marge'}};
  const prompt=buildRenderInstruction(snapshot,undefined,'landscape-natural','Lumière chaude');
  assert.match(prompt,/sol AU-DELÀ des limites/);
  assert.match(prompt,/horizon lointain/);
  assert.match(prompt,/pas de socle de maquette flottant/);
  assert.match(prompt,/Never zoom in, crop the foreground/);
  assert.match(prompt,/n'ajoute, ne déplace et ne redimensionne aucun mur/);
});

for (const source of ["platform", "personal"] as const) test(`Rendu réserve le modèle résolu et la source ${source}`, async () => {
  const reservations: Array<{ model?: string; personalKey?: boolean }> = [];
  const handler = createRenderHandler({ requireUser: authenticated, rateLimit: alwaysAllow,
    consumeQuota: async () => ({ allowed: true, used: 1, limit: 40, remaining: 39, period: "2026-09" }),
    getStorageBytes: async () => 0, providerFactory: () => okResolution(source), log: () => {}, projects, renders: fakeRenders as never,
    credits: { reserve: async params => { reservations.push(params); return { status: "skipped", reason: "no-price", credits: 0 }; }, commit: async () => {}, release: async () => {} },
  });
  const response = await handler(request({ ...VALID_BODY, source: source === "personal" ? "personal" : "credits", model: "google/gemini-3.1-flash-image" }), context);
  assert.equal(response.status, 200);
  assert.equal(reservations[0].model, "google/gemini-3.1-flash-image");
  assert.equal(reservations[0].personalKey, source === "personal");
});
