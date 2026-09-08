// Ticket « MULTI-PROVIDER PHOTO / IMAGINE / VIDÉO » — 8 tests ciblés, pas une passe de régression.
//
// Ce qui est vérifié ici : que chaque fournisseur AJOUTÉ à une capacité sait réellement l'exécuter
// (protocole, forme du corps, lecture de la réponse), qu'il REFUSE plutôt que de livrer autre chose
// que ce qui a été demandé, et que les catalogues affichés viennent du fournisseur lui-même. Deux
// tests sortent sur le réseau public — sans clé, sans rien de payant : une liste « vérifiée » qui ne
// serait jamais confrontée au vrai catalogue ne vaudrait rien.
import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createImageEditClient, resetFalSchemaCacheForTests } from "../src/lib/render/image-edit-core.ts";
import { createPhotoRedesignAdapter, describeConfiguredPhotoRedesignProvider } from "../src/lib/photo-redesign/photo-redesign-provider.ts";
import { OpenRouterDesignSuggestionProvider, describeConfiguredDesignSuggestionProvider } from "../src/lib/design/design-suggestion-provider.ts";
import { FalVideoGenerationProvider, buildFalVideoBody, matchDeclaredValue } from "../src/lib/video/fal-video-adapter.ts";
import { describeConfiguredVideoGenerationProvider, getVideoGenerationProvider } from "../src/lib/video/video-generation-provider.ts";
import { isProviderAllowedFor, listFalVideoModels, listOpenRouterVideoModels, listModelsForProvider, selectTextCapableModels, selectFalVideoModels } from "../src/lib/ai-guard/provider-catalog.ts";
import { resetProviderConfigStoreForTests, setPlatformProviderConfig, clearPlatformProviderConfig } from "../src/lib/ai-guard/provider-config-store.ts";
import { withMockedFetch, jsonResponse } from "./helpers/fetch-mock.ts";

const PIXEL = "data:image/png;base64,iVBORw0KGgo=";
const PRODUCT = "data:image/jpeg;base64,/9j/4AAQ";

// Les clés sont chiffrées au repos : le store exige un secret, comme en production. Aucune vraie
// clé n'entre ici — seulement des valeurs de test, dans un fichier temporaire supprimé ensuite.
async function withStore<T>(run: () => Promise<T>): Promise<T> {
  const dir = await mkdtemp(join(tmpdir(), "r3d-multi-provider-"));
  const previous = process.env.AUTH_SESSION_SECRET;
  process.env.AUTH_SESSION_SECRET = "secret-de-test-multi-provider-0123456789";
  resetProviderConfigStoreForTests(join(dir, "provider-config.json"));
  try { return await run(); } finally {
    if (previous === undefined) delete process.env.AUTH_SESSION_SECRET; else process.env.AUTH_SESSION_SECRET = previous;
    await rm(dir, { recursive: true, force: true });
  }
}

// --- Photo Studio ------------------------------------------------------------------------------

test("Photo Studio : Google reçoit la pièce PUIS les produits, en un seul appel multi-images", async () => {
  await withStore(async () => {
    setPlatformProviderConfig("photo-redesign", "google", "clé-google", "admin-test", { model: "gemini-3-pro-image-preview" });
    assert.deepEqual(describeConfiguredPhotoRedesignProvider(), { provider: "google", model: "gemini-3-pro-image-preview" });
    const calls: Array<{ url: string; init: RequestInit }> = [];
    const impl = (async (url: unknown, init: unknown) => {
      calls.push({ url: String(url), init: (init ?? {}) as RequestInit });
      return jsonResponse(200, { candidates: [{ content: { parts: [{ inlineData: { mimeType: "image/png", data: "QUJD" } }] } }] });
    }) as unknown as typeof fetch;
    const provider = createPhotoRedesignAdapter("google", impl);
    assert.ok(provider);
    const result = await provider.redesign({ photo: PIXEL, prompt: "un salon plus clair", products: [{ image: PRODUCT }] });
    assert.equal(result.image, "data:image/png;base64,QUJD");
    assert.equal(result.providerName, "google");
    assert.equal(calls.length, 1);
    assert.match(calls[0].url, /gemini-3-pro-image-preview:generateContent$/);
    // La clé ne passe JAMAIS par l'URL.
    assert.ok(!calls[0].url.includes("clé-google"));
    const parts = JSON.parse(String(calls[0].init.body)).contents[0].parts;
    // L'ordre porte la sémantique de l'instruction : le texte, la pièce, puis les produits.
    assert.equal(typeof parts[0].text, "string");
    assert.equal(parts[1].inlineData.mimeType, "image/png");
    assert.equal(parts[2].inlineData.mimeType, "image/jpeg");
    clearPlatformProviderConfig("photo-redesign", "admin-test");
  });
});

test("Photo Studio : un modèle fal.ai à image unique refuse un multi-références, il n'en ignore aucune", async () => {
  const schema = (fields: Record<string, unknown>) => jsonResponse(200, { components: { schemas: { XInput: { properties: fields, required: ["prompt"] } } } });
  const singleImage = (async (url: unknown) => (String(url).startsWith("https://fal.ai/api/openapi")
    ? schema({ prompt: { type: "string" }, image_url: { type: "string" } })
    : jsonResponse(200, { images: [{ url: PIXEL }] }))) as unknown as typeof fetch;
  const client = createImageEditClient("fal", "PHOTO_REDESIGN", singleImage);
  assert.ok(client);
  const request = { prompt: "p", images: [PIXEL, PRODUCT], model: "fal-ai/flux-pro/kontext", apiKey: "k", timeoutMs: 5000 };
  resetFalSchemaCacheForTests();
  await assert.rejects(client.edit(request), /PHOTO_REDESIGN_MODEL_SINGLE_REFERENCE/);
  // Une seule référence : ce même modèle est parfaitement utilisable.
  resetFalSchemaCacheForTests();
  const single = await client.edit({ ...request, images: [PIXEL] });
  assert.equal(single.image, PIXEL);
  // Un modèle qui n'accepte aucune image de référence n'est jamais appelé en texte-vers-image.
  const noImage = (async (url: unknown) => (String(url).startsWith("https://fal.ai/api/openapi") ? schema({ prompt: { type: "string" } }) : jsonResponse(200, { images: [{ url: PIXEL }] }))) as unknown as typeof fetch;
  resetFalSchemaCacheForTests();
  await assert.rejects(createImageEditClient("fal", "PHOTO_REDESIGN", noImage)!.edit({ ...request, images: [PIXEL] }), /PHOTO_REDESIGN_MODEL_NOT_IMAGE_TO_IMAGE/);
});

test("Photo Studio : une clé refusée est une erreur nommée, jamais un repli sur un autre fournisseur", async () => {
  await withStore(async () => {
    setPlatformProviderConfig("photo-redesign", "replicate", "clé-replicate", "admin-test", { model: "google/nano-banana" });
    const calls: string[] = [];
    const impl = (async (url: unknown) => { calls.push(String(url)); return jsonResponse(401, { detail: "unauthorized" }); }) as unknown as typeof fetch;
    await assert.rejects(createPhotoRedesignAdapter("replicate", impl)!.redesign({ photo: PIXEL, prompt: "test" }), /PHOTO_REDESIGN_PROVIDER_FAILED_401/);
    assert.deepEqual(calls, ["https://api.replicate.com/v1/models/google/nano-banana/predictions"]);
    clearPlatformProviderConfig("photo-redesign", "admin-test");
  });
});

// --- Imagine -----------------------------------------------------------------------------------

const ROOM = { roomId: "piece-1", roomName: "Salon", roomType: "salon" };
const CATALOG = { wallMaterials: [{ id: "mur-blanc", name: "Blanc", category: "peinture" }], roomMaterials: [{ id: "sol-chene", name: "Chêne", category: "parquet" }], furnitureAssets: [], lightingPresets: [], environmentPresets: [], existingFurniture: [], wallIds: ["mur-1"] };
const DESIGN_INPUT = { room: ROOM, catalog: CATALOG, prompt: "ambiance chaleureuse", count: 1 };
const VARIANT = { name: "Chaleureux", summary: "…", wallMaterials: [{ wallId: "mur-1", materialId: "mur-blanc" }], roomMaterial: "sol-chene", furnitureSuggestions: [], furnitureVariants: [], lightingPresetId: null, environmentId: null };

test("Imagine : un fournisseur compatible est appelé sur SA base URL, avec repli json_object", async () => {
  await withStore(async () => {
    setPlatformProviderConfig("design-suggestion", "mistral", "clé-mistral", "admin-test", { model: "mistral-small-latest" });
    assert.deepEqual(describeConfiguredDesignSuggestionProvider(), { provider: "mistral", model: "mistral-small-latest", baseUrl: "https://api.mistral.ai/v1" });
    const bodies: Array<Record<string, unknown>> = [];
    const impl = (async (url: unknown, init: unknown) => {
      assert.equal(String(url), "https://api.mistral.ai/v1/chat/completions");
      const body = JSON.parse(String((init as RequestInit).body)) as Record<string, unknown>;
      bodies.push(body);
      // Premier essai en json_schema : refusé par cet endpoint, comme le font réellement certaines
      // passerelles. Le repli json_object doit suivre, et une seule fois.
      const format = (body.response_format as { type?: string }).type;
      if (format === "json_schema") return jsonResponse(422, { error: "unsupported response_format" });
      return jsonResponse(200, { choices: [{ message: { content: JSON.stringify({ variants: [VARIANT] }) } }] });
    }) as unknown as typeof fetch;
    await withMockedFetch(impl, async () => {
      const variants = await new OpenRouterDesignSuggestionProvider().generate(DESIGN_INPUT as never);
      assert.equal(variants.length, 1);
      // Le serveur fixe id/roomId/prompt : le modèle ne peut pas les inventer, même en json_object.
      assert.equal(variants[0].roomId, "piece-1");
      assert.equal(variants[0].sourcePrompt, "ambiance chaleureuse");
      assert.deepEqual(variants[0].wallMaterials, { "mur-1": "mur-blanc" });
    });
    assert.equal(bodies.length, 2);
    assert.equal((bodies[1].response_format as { type: string }).type, "json_object");
    // `provider: { require_parameters }` est propre à OpenRouter : un autre endpoint le refuserait.
    assert.equal(bodies[0].provider, undefined);
    clearPlatformProviderConfig("design-suggestion", "admin-test");
  });
});

test("Imagine : sans modèle choisi, un fournisseur compatible reste NON configuré (aucun modèle inventé)", async () => {
  await withStore(async () => {
    setPlatformProviderConfig("design-suggestion", "omniroute", "clé-omni", "admin-test", { baseUrl: "https://passerelle.exemple.test/v1" });
    assert.equal(describeConfiguredDesignSuggestionProvider(), null);
    clearPlatformProviderConfig("design-suggestion", "admin-test");
  });
  // Le même fournisseur, avec un modèle choisi dans la liste réelle de son API : configuré.
  await withStore(async () => {
    setPlatformProviderConfig("design-suggestion", "omniroute", "clé-omni", "admin-test", { baseUrl: "https://passerelle.exemple.test/v1", model: "un-modele-reel" });
    assert.deepEqual(describeConfiguredDesignSuggestionProvider(), { provider: "omniroute", model: "un-modele-reel", baseUrl: "https://passerelle.exemple.test/v1" });
    clearPlatformProviderConfig("design-suggestion", "admin-test");
  });
});

// --- Vidéo -------------------------------------------------------------------------------------

test("Vidéo fal.ai : le corps est construit sur le schéma RÉEL du modèle, sinon la génération est refusée", () => {
  const fields = { properties: { prompt: { type: "string" }, image_url: { type: "string" }, duration: { type: "string", enum: ["6", "10"] }, aspect_ratio: { type: "string", enum: ["16:9", "9:16"] } }, required: ["prompt", "image_url"] };
  const body = buildFalVideoBody(fields, { prompt: "p", image: PIXEL, duration: 10, format: "16:9" });
  assert.deepEqual(body, { prompt: "p", image_url: PIXEL, duration: "10", aspect_ratio: "16:9" });
  // Une durée que le modèle n'offre pas n'est jamais remplacée en silence par une autre.
  assert.throws(() => buildFalVideoBody(fields, { prompt: "p", image: PIXEL, duration: 15, format: "16:9" }), /VIDEO_MODEL_DURATION_UNSUPPORTED/);
  assert.throws(() => buildFalVideoBody(fields, { prompt: "p", image: PIXEL, duration: 6, format: "1:1" }), /VIDEO_MODEL_FORMAT_UNSUPPORTED/);
  // Un modèle texte-vers-vidéo (aucun champ image) et un schéma injoignable sont refusés, pas devinés.
  assert.throws(() => buildFalVideoBody({ properties: { prompt: { type: "string" } }, required: [] }, { prompt: "p", image: PIXEL, duration: 6, format: "16:9" }), /VIDEO_MODEL_NOT_IMAGE_TO_VIDEO/);
  assert.throws(() => buildFalVideoBody(null, { prompt: "p", image: PIXEL, duration: 6, format: "16:9" }), /VIDEO_MODEL_UNVERIFIED/);
  // Les schémas fal.ai déclarent ces valeurs tantôt en chaîne, tantôt en nombre.
  assert.equal(matchDeclaredValue({ type: "integer", enum: ["5", "10"] }, "5"), 5);
  assert.equal(matchDeclaredValue(undefined, "5"), undefined);
});

test("Vidéo fal.ai : file d'attente complète — soumission, sondage, téléchargement du fichier", async () => {
  const urls: string[] = [];
  const impl = (async (url: unknown, init: unknown) => {
    const target = String(url);
    urls.push(target);
    if (target.startsWith("https://fal.ai/api/openapi")) return jsonResponse(200, { components: { schemas: { XInput: { properties: { prompt: { type: "string" }, image_url: { type: "string" }, duration: { type: "integer", enum: ["5", "10"] }, aspect_ratio: { type: "string", enum: ["16:9"] } }, required: ["prompt", "image_url"] } } } });
    if (target.startsWith("https://queue.fal.run/") && (init as RequestInit)?.method === "POST") {
      // L'authentification fal.ai est « Key <clé> », jamais « Bearer ».
      assert.equal(((init as RequestInit).headers as Record<string, string>).Authorization, "Key clé-fal");
      return jsonResponse(200, { request_id: "r-1", status_url: "https://queue.fal.run/m/requests/r-1/status", response_url: "https://queue.fal.run/m/requests/r-1" });
    }
    if (target.endsWith("/status")) return jsonResponse(200, { status: urls.filter((entry) => entry.endsWith("/status")).length > 1 ? "COMPLETED" : "IN_PROGRESS" });
    if (target === "https://queue.fal.run/m/requests/r-1") return jsonResponse(200, { video: { url: "https://v3.fal.media/sortie.mp4" } });
    return new Response(new Uint8Array([0, 1, 2]), { status: 200, headers: { "content-type": "video/mp4" } });
  }) as unknown as typeof fetch;
  resetFalSchemaCacheForTests();
  process.env.VIDEO_GENERATION_POLL_INTERVAL_MS = "1";
  const provider = new FalVideoGenerationProvider({ apiKey: "clé-fal", model: "minimax/h3-max/image-to-video" }, impl);
  const result = await provider.generate({ source: { kind: "render", projectId: "p", renderId: "r" }, referenceImage: PIXEL, mode: "produit", style: "produit", duration: 10, format: "16:9", prompt: "présentation" } as never);
  delete process.env.VIDEO_GENERATION_POLL_INTERVAL_MS;
  assert.equal(result.providerName, "fal");
  assert.equal(result.video, "data:video/mp4;base64,AAEC");
  // Deux sondages : le premier IN_PROGRESS n'est jamais pris pour un succès.
  assert.equal(urls.filter((entry) => entry.endsWith("/status")).length, 2);
});

test("catalogues RÉELS et filtrage par capacité : aucun faux choix", async () => {
  // Appels réseau réels, publics, gratuits : les listes vidéo viennent bien des fournisseurs.
  const [falVideo, openRouterVideo] = await Promise.all([listFalVideoModels(), listOpenRouterVideoModels()]);
  assert.ok(falVideo.length > 3, `catalogue vidéo fal.ai vide ou injoignable (${falVideo.length})`);
  assert.ok(falVideo.every((model) => model.id.includes("/")), "identifiant fal.ai inattendu");
  assert.ok(openRouterVideo.length > 0, "catalogue vidéo OpenRouter vide ou injoignable");
  // Un fournisseur sans adapter pour la capacité n'a aucun modèle à proposer.
  assert.deepEqual(await listModelsForProvider("google", "clé", fetch, "video-generation"), []);
  assert.deepEqual(await listModelsForProvider("fal", null, fetch, "design-suggestion"), []);
  assert.deepEqual(selectFalVideoModels({ items: [{ id: "a/b", category: "text-to-video" }, { id: "c/d", category: "image-to-video", title: "T" }] }), [{ id: "c/d", name: "T — c/d" }]);
  assert.deepEqual(selectTextCapableModels({ data: [
    { id: "openrouter/auto", architecture: { input_modalities: ["text"], output_modalities: ["text"] } },
    { id: "v/texte", architecture: { input_modalities: ["text"], output_modalities: ["text"] } },
    { id: "v/image-seule", architecture: { input_modalities: ["image"], output_modalities: ["image"] } },
  ] }).map((model) => model.id), ["v/texte"]);
  // La capacité vidéo ne s'active pas sur un fournisseur sans modèle choisi.
  await withStore(async () => {
    setPlatformProviderConfig("video-generation", "fal", "clé-fal", "admin-test", {});
    assert.equal(describeConfiguredVideoGenerationProvider(), null);
    setPlatformProviderConfig("video-generation", "fal", "clé-fal", "admin-test", { model: "minimax/h3-max/image-to-video" });
    assert.equal(getVideoGenerationProvider()?.providerName, "fal");
    clearPlatformProviderConfig("video-generation", "admin-test");
  });
  assert.equal(isProviderAllowedFor("video-generation", "replicate"), false);
});
