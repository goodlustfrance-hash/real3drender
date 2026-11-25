// Ticket « PROVIDERS IA » — 10 tests ciblés, pas une passe de régression.
//
// Ce qui est vérifié ici : que chaque adapter parle réellement le protocole de son fournisseur
// (URL, méthode, en-tête d'authentification, forme du corps), qu'il lit correctement la réponse, et
// surtout qu'il ÉCHOUE plutôt que de se rabattre sur autre chose. Deux tests sortent sur le réseau
// public — sans clé, sans rien de payant — parce qu'une liste de modèles « validée » qui ne serait
// jamais confrontée au vrai catalogue ne vaudrait rien.
import assert from "node:assert/strict";
import test from "node:test";
import { GoogleImageRenderProvider, ReplicateImageRenderProvider, FalImageRenderProvider, createRenderAdapter, splitDataUri } from "../src/lib/render/image-render-adapters.ts";
import { resetFalSchemaCacheForTests, selectFalInputFields } from "../src/lib/render/image-edit-core.ts";
import { selectFalImageModels, selectGoogleImageModels, listFalImageModels, listModelsForProvider, isProviderAllowedFor, providersForCapability } from "../src/lib/ai-guard/provider-catalog.ts";
import { resolveImageRenderCredentials } from "../src/lib/render/image-render-provider.ts";
import { parseRenderKeySelection, isRenderSelectionError } from "../src/lib/render/render-key-selection.ts";

const PIXEL = "data:image/png;base64,iVBORw0KGgo=";
// Instantané minimal mais COMPLET : buildRenderInstruction parcourt réellement ces champs, un
// objet vide ferait échouer le test pour une raison sans rapport avec l'adapter testé.
const SNAPSHOT = { visibleWalls: [], furnitureAssets: [], exterior: [], materials: {}, roomMaterials: {}, roof: null, camera: { name: "Façade avant", fov: 45 }, lighting: null, environment: null, season: null } as never;
const INPUT = { referenceImage: PIXEL, snapshot: SNAPSHOT, quality: "preview" as const, width: 8, height: 8 };
const CREDENTIALS = { apiKey: "clé-de-test", model: "modèle-x", source: "personal" as const };

function recorder(response: { status?: number; body?: unknown; headers?: Record<string, string> }) {
  const calls: Array<{ url: string; init: RequestInit }> = [];
  const impl = (async (url: unknown, init: unknown) => {
    calls.push({ url: String(url), init: (init ?? {}) as RequestInit });
    return {
      ok: (response.status ?? 200) < 400,
      status: response.status ?? 200,
      headers: new Headers(response.headers ?? { "content-type": "application/json" }),
      json: async () => response.body,
      arrayBuffer: async () => new Uint8Array([1, 2, 3]).buffer,
    } as unknown as Response;
  }) as unknown as typeof fetch;
  return { impl, calls };
}

test("Google : appelle generateContent avec la clé en en-tête et rend l'image en data URI", async () => {
  const { impl, calls } = recorder({ body: { candidates: [{ content: { parts: [{ inlineData: { mimeType: "image/png", data: "QUJD" } }] } }] } });
  const result = await new GoogleImageRenderProvider({ ...CREDENTIALS, model: "gemini-3-pro-image-preview" }, impl).render(INPUT);
  assert.equal(result.image, "data:image/png;base64,QUJD");
  assert.equal(result.providerName, "google");
  assert.match(calls[0].url, /^https:\/\/generativelanguage\.googleapis\.com\/v1beta\/models\/gemini-3-pro-image-preview:generateContent$/);
  // La clé passe en en-tête, JAMAIS dans l'URL : une URL finit dans les journaux d'accès.
  assert.equal((calls[0].init.headers as Record<string, string>)["x-goog-api-key"], "clé-de-test");
  assert.ok(!calls[0].url.includes("clé-de-test"));
  const body = JSON.parse(String(calls[0].init.body));
  assert.equal(body.generationConfig.responseModalities[0], "IMAGE");
  assert.equal(body.contents[0].parts[1].inlineData.data, "iVBORw0KGgo=");
  assert.deepEqual(splitDataUri(PIXEL), { mimeType: "image/png", base64: "iVBORw0KGgo=" });
  assert.throws(() => splitDataUri("https://exemple.test/image.png"), /RENDER_REFERENCE_INVALID/);
});

test("Google : un blocage de sécurité est signalé comme un refus, pas comme un bug de lecture", async () => {
  const { impl } = recorder({ body: { promptFeedback: { blockReason: "SAFETY" }, candidates: [] } });
  await assert.rejects(new GoogleImageRenderProvider(CREDENTIALS, impl).render(INPUT), /RENDER_PROVIDER_REFUSED/);
});

test("Replicate : POST synchrone (Prefer: wait) et conversion de l'URL de sortie en data URI", async () => {
  const calls: string[] = [];
  const impl = (async (url: unknown, init: unknown) => {
    calls.push(String(url));
    if (String(url).startsWith("https://api.replicate.com")) {
      assert.equal((( init as RequestInit).headers as Record<string, string>).Prefer, "wait");
      return { ok: true, status: 200, headers: new Headers(), json: async () => ({ status: "succeeded", output: ["https://replicate.delivery/out.png"] }) } as unknown as Response;
    }
    return { ok: true, status: 200, headers: new Headers({ "content-type": "image/png" }), arrayBuffer: async () => new Uint8Array([65, 66]).buffer } as unknown as Response;
  }) as unknown as typeof fetch;
  const result = await new ReplicateImageRenderProvider({ ...CREDENTIALS, model: "google/nano-banana" }, impl).render(INPUT);
  // L'URL de Replicate expire au bout de quelques heures : la stocker telle quelle donnerait des
  // rendus qui disparaissent tout seuls du compte.
  assert.equal(result.image, "data:image/png;base64,QUI=");
  assert.equal(calls[0], "https://api.replicate.com/v1/models/google/nano-banana/predictions");
});

test("Replicate : une prédiction encore en cours est une erreur nommée, pas une attente infinie", async () => {
  const { impl } = recorder({ body: { status: "processing" } });
  await assert.rejects(new ReplicateImageRenderProvider(CREDENTIALS, impl).render(INPUT), /RENDER_PROVIDER_TIMEOUT/);
});

// Ticket « MULTI-PROVIDER PHOTO / IMAGINE / VIDÉO » : l'adapter fal.ai lit d'abord le schéma
// OpenAPI PUBLIC du modèle (gratuit, sans clé) pour savoir si le champ d'entrée s'appelle
// `image_urls` (tableau) ou `image_url` (image unique) — le nom dépend réellement du modèle, et se
// tromper renvoie un 422. Ce test vérifie les DEUX appels : schéma, puis génération.
test("fal.ai : le champ image est lu sur le schéma du modèle, puis fal.run avec l'en-tête « Key »", async () => {
  const calls: Array<{ url: string; init: RequestInit }> = [];
  const impl = (async (url: unknown, init: unknown) => {
    calls.push({ url: String(url), init: (init ?? {}) as RequestInit });
    if (String(url).startsWith("https://fal.ai/api/openapi")) {
      return { ok: true, status: 200, headers: new Headers(), json: async () => ({ components: { schemas: { NanoBananaEditInput: { properties: { prompt: { type: "string" }, image_urls: { type: "array" } }, required: ["prompt", "image_urls"] } } } }) } as unknown as Response;
    }
    return { ok: true, status: 200, headers: new Headers(), json: async () => ({ images: [{ url: PIXEL }] }) } as unknown as Response;
  }) as unknown as typeof fetch;
  resetFalSchemaCacheForTests();
  const result = await new FalImageRenderProvider({ ...CREDENTIALS, model: "fal-ai/nano-banana/edit" }, impl).render(INPUT);
  assert.equal(result.image, PIXEL);
  assert.match(calls[0].url, /^https:\/\/fal\.ai\/api\/openapi\/queue\/openapi\.json\?endpoint_id=/);
  assert.equal(calls[1].url, "https://fal.run/fal-ai/nano-banana/edit");
  assert.equal((calls[1].init.headers as Record<string, string>).Authorization, "Key clé-de-test");
  assert.deepEqual(JSON.parse(String(calls[1].init.body)).image_urls, [PIXEL]);
  // Un modèle qui n'accepte AUCUNE image de référence est refusé, jamais appelé en texte-vers-image.
  assert.deepEqual(selectFalInputFields({ components: { schemas: { XInput: { properties: { prompt: { type: "string" }, image_url: { anyOf: [{ type: "string" }, { type: "null" }] } }, required: ["prompt"] } } } }), { properties: { prompt: { type: "string" }, image_url: { type: "string" } }, required: ["prompt"] });
});

test("aucun adapter ne se rabat sur autre chose quand le fournisseur refuse la clé", async () => {
  for (const Adapter of [GoogleImageRenderProvider, ReplicateImageRenderProvider, FalImageRenderProvider]) {
    const { impl, calls } = recorder({ status: 401, body: { error: "unauthorized" } });
    resetFalSchemaCacheForTests();
    await assert.rejects(new Adapter(CREDENTIALS, impl).render(INPUT), /RENDER_PROVIDER_FAILED_401/, Adapter.name);
    // Aucun second essai vers un autre fournisseur ou une autre clé : le seul appel supplémentaire
    // possible est la lecture du schéma public de fal.ai, qui ne porte ni clé ni génération.
    const providerCalls = calls.filter((call) => !call.url.startsWith("https://fal.ai/api/openapi"));
    assert.equal(providerCalls.length, 1, Adapter.name);
  }
});

test("une capacité ne propose un fournisseur que si un adapter existe pour elle", () => {
  for (const provider of ["google", "replicate", "fal"]) {
    assert.ok(createRenderAdapter(provider, CREDENTIALS), `${provider} : adapter manquant`);
    assert.ok(isProviderAllowedFor("image-render", provider), `${provider} : absent du catalogue`);
    // Ticket « MULTI-PROVIDER PHOTO / IMAGINE / VIDÉO » : le MÊME client image-à-image sert Photo
    // Studio, donc ces trois fournisseurs y sont réellement exécutables.
    assert.ok(isProviderAllowedFor("photo-redesign", provider), `${provider} devrait servir Photo Studio`);
    // Aucun adapter n'existe pour ces capacités : les proposer serait une fausse fonctionnalité.
    for (const capability of ["design-suggestion", "plan-analysis"] as const) {
      assert.ok(!isProviderAllowedFor(capability, provider), `${provider} ne devrait pas être proposé pour ${capability}`);
    }
    // Vidéo : seul fal.ai a un adapter (contrat d'entrée vérifiable sans clé).
    assert.equal(isProviderAllowedFor("video-generation", provider), provider === "fal", provider);
  }
  assert.equal(createRenderAdapter("fournisseur-inventé", CREDENTIALS), null);
  assert.equal(providersForCapability("image-render").length, 4);
});

test("le modèle par défaut suit le fournisseur, et une clé enregistrée ailleurs ne sert jamais", () => {
  // Un identifiant OpenRouter n'a aucun sens pour fal.run : chaque fournisseur a son défaut.
  const forFal = resolveImageRenderCredentials({ source: "credits", provider: "fal" }, undefined, { IMAGE_RENDER_PROVIDER: "openrouter", OPENROUTER_API_KEY: "clé-openrouter" } as unknown as NodeJS.ProcessEnv);
  // La clé OpenRouter de la plateforme ne doit PAS servir à appeler fal.ai.
  assert.deepEqual(forFal, { error: "NOT_CONFIGURED" });
  const forOpenRouter = resolveImageRenderCredentials({ source: "credits", provider: "openrouter" }, undefined, { IMAGE_RENDER_PROVIDER: "openrouter", OPENROUTER_API_KEY: "clé-openrouter" } as unknown as NodeJS.ProcessEnv);
  assert.equal("apiKey" in forOpenRouter && forOpenRouter.apiKey, "clé-openrouter");
});

test("les formats d’identifiant des quatre fournisseurs sont acceptés, les chemins invalides refusés", () => {
  for (const [provider, model] of [["google", "gemini-3-pro-image-preview"], ["replicate", "google/nano-banana"], ["fal", "fal-ai/nano-banana/edit"], ["openrouter", "google/gemini-3.1-flash-image"]]) {
    const parsed = parseRenderKeySelection({ source: "personal", provider, model });
    assert.ok(!isRenderSelectionError(parsed), `${provider}/${model} refusé à tort`);
  }
  // La syntaxe autorise déjà jusqu’à sept segments ; l’existence est vérifiée par le catalogue.
  assert.ok(isRenderSelectionError(parseRenderKeySelection({ provider: "fal", model: "fal-ai/../nano-banana/edit" })));
  assert.ok(isRenderSelectionError(parseRenderKeySelection({ provider: "fal", model: "a/b/c/d/e/f/g/h" })));
  assert.ok(isRenderSelectionError(parseRenderKeySelection({ provider: "fournisseur-inventé" })));
});

test("catalogues RÉELS : fal.ai répond, et le filtre Google ne garde que les modèles image", async () => {
  // Appel réseau réel, public, gratuit : la liste fal.ai vient bien du fournisseur.
  const live = await listFalImageModels();
  assert.ok(live.length > 5, `catalogue fal.ai vide ou injoignable (${live.length})`);
  assert.ok(live.every((model) => model.id.includes("/")), "identifiant fal.ai inattendu");
  assert.ok(live.some((model) => model.id === "fal-ai/nano-banana/edit"), "le modèle par défaut n'existe pas chez fal.ai");
  // Sans clé, Google et Replicate renvoient une liste VIDE — jamais celle d'un autre fournisseur.
  assert.deepEqual(await listModelsForProvider("google", null), []);
  assert.deepEqual(await listModelsForProvider("replicate", null), []);
  assert.deepEqual(selectGoogleImageModels({ models: [
    { name: "models/gemini-3-pro-image-preview", supportedGenerationMethods: ["generateContent"] },
    { name: "models/gemini-2.5-flash", supportedGenerationMethods: ["generateContent"] },
    { name: "models/imagen-4", supportedGenerationMethods: ["predict"] },
  ] }).map((m) => m.id), ["gemini-3-pro-image-preview"]);
  assert.deepEqual(selectFalImageModels({ items: [{ id: "a/b", category: "text-to-image" }, { id: "c/d", category: "image-to-image", title: "T" }] }), [{ id: "c/d", name: "T — c/d" }]);
});
