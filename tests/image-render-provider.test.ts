import assert from "node:assert/strict";
import test from "node:test";
import { describeConfiguredImageRenderProvider, describeOpenRouterImageProvider, DEFAULT_OPENROUTER_IMAGE_MODEL, OpenRouterImageRenderProvider, getImageRenderProvider } from "../src/lib/render/image-render-provider.ts";
import type { ImageRenderInput } from "../src/lib/render/types.ts";
import type { RenderSnapshot } from "../src/lib/3d/types.ts";
import { withEnv, withMockedFetch, jsonResponse } from "./helpers/fetch-mock.ts";

// Aucun appel réseau réel : fetch est systématiquement remplacé, OPENROUTER_API_KEY ne contient
// jamais qu'une valeur factice locale à chaque test.
const FAKE_API_KEY = "sk-or-test-fake-key-never-sent-anywhere-real";
const GENERATED_IMAGE = "data:image/png;base64,iVBORtest";

const SNAPSHOT: RenderSnapshot = {
  roof: null,
  exterior: [], levels: [],
  projectId: "project-1",
  camera: { id: "current", name: "Vue actuelle", position: { x: 8, y: 7, z: 9 }, target: { x: 0, y: 0, z: 0 }, fov: 45 },
  environment: null, lighting: null, season: null, visibleWalls: [], materials: {}, roomMaterials: {}, furnitureAssets: [],
};
const INPUT: ImageRenderInput = { referenceImage: "data:image/jpeg;base64,/9j/aaaa", snapshot: SNAPSHOT, quality: "preview", width: 1024, height: 683 };

// --- Sélection du provider : activation EXPLICITE obligatoire ---------------------------------

test("describeConfiguredImageRenderProvider renvoie null si IMAGE_RENDER_PROVIDER n'est pas défini, MÊME si OPENROUTER_API_KEY est déjà configurée (jamais un repli implicite pour une capacité payante)", () => withEnv({ IMAGE_RENDER_PROVIDER: undefined, OPENROUTER_API_KEY: FAKE_API_KEY }, async () => {
  assert.equal(describeConfiguredImageRenderProvider(), null);
}));

test("describeConfiguredImageRenderProvider renvoie null si IMAGE_RENDER_PROVIDER=openrouter mais qu'aucune clé n'est configurée", () => withEnv({ IMAGE_RENDER_PROVIDER: "openrouter", OPENROUTER_API_KEY: undefined }, async () => {
  assert.equal(describeConfiguredImageRenderProvider(), null);
}));

test("describeConfiguredImageRenderProvider est configuré uniquement avec l'activation explicite ET la clé, modèle par défaut si non précisé", () => withEnv({ IMAGE_RENDER_PROVIDER: "openrouter", OPENROUTER_API_KEY: FAKE_API_KEY, IMAGE_RENDER_MODEL: undefined }, async () => {
  assert.deepEqual(describeConfiguredImageRenderProvider(), { provider: "openrouter", model: DEFAULT_OPENROUTER_IMAGE_MODEL });
}));

test("un IMAGE_RENDER_MODEL explicite remplace le modèle par défaut", () => withEnv({ IMAGE_RENDER_PROVIDER: "openrouter", OPENROUTER_API_KEY: FAKE_API_KEY, IMAGE_RENDER_MODEL: "autre/modele" }, async () => {
  assert.deepEqual(describeOpenRouterImageProvider(), { provider: "openrouter", model: "autre/modele" });
}));

test("getImageRenderProvider() renvoie null tant que la capacité n'est pas explicitement configurée", () => withEnv({ IMAGE_RENDER_PROVIDER: undefined, OPENROUTER_API_KEY: FAKE_API_KEY }, async () => {
  assert.equal(getImageRenderProvider(), null);
}));

// --- OpenRouterImageRenderProvider --------------------------------------------------------------

test("render() : image générée avec succès, extraite de choices[0].message.images[0].image_url.url", () => withEnv({ IMAGE_RENDER_PROVIDER: "openrouter", OPENROUTER_API_KEY: FAKE_API_KEY }, () => withMockedFetch(
  async () => jsonResponse(200, { choices: [{ message: { images: [{ image_url: { url: GENERATED_IMAGE } }] } }] }),
  async () => {
    const result = await new OpenRouterImageRenderProvider().render(INPUT);
    assert.equal(result.image, GENERATED_IMAGE);
    assert.equal(result.providerName, "openrouter");
  },
)));

test("render() : envoie modalities: [\"image\",\"text\"] et l'image de référence en content[].image_url.url", () => withEnv({ IMAGE_RENDER_PROVIDER: "openrouter", OPENROUTER_API_KEY: FAKE_API_KEY }, () => {
  let capturedBody: Record<string, unknown> | null = null;
  return withMockedFetch(
    async (_url, init) => { capturedBody = JSON.parse(String((init as RequestInit).body)); return jsonResponse(200, { choices: [{ message: { images: [{ image_url: { url: GENERATED_IMAGE } }] } }] }); },
    async () => {
      await new OpenRouterImageRenderProvider().render(INPUT);
      assert.deepEqual(capturedBody!.modalities, ["image", "text"]);
      // messages[0] est le message SYSTÈME (le verrou) ; l'image voyage dans le message UTILISATEUR.
      const messages = capturedBody!.messages as Array<{ role: string; content: unknown }>;
      assert.equal(messages[0].role, "system");
      const content = messages[1].content as Array<{ type: string; image_url?: { url: string } }>;
      assert.ok(content.some((item) => item.type === "image_url" && item.image_url?.url === INPUT.referenceImage));
    },
  );
}));

test("render() : provider non configuré lève RENDER_PROVIDER_NOT_CONFIGURED sans appeler fetch", () => withEnv({ IMAGE_RENDER_PROVIDER: undefined, OPENROUTER_API_KEY: FAKE_API_KEY }, () => withMockedFetch(
  async () => { throw new Error("fetch ne doit jamais être appelé"); },
  async () => { await assert.rejects(() => new OpenRouterImageRenderProvider().render(INPUT), /RENDER_PROVIDER_NOT_CONFIGURED/); },
)));

test("render() : une réponse HTTP en échec lève une erreur portant le statut, jamais masquée avant le service", () => withEnv({ IMAGE_RENDER_PROVIDER: "openrouter", OPENROUTER_API_KEY: FAKE_API_KEY }, () => withMockedFetch(
  async () => jsonResponse(500, { error: "détail interne du fournisseur" }),
  async () => { await assert.rejects(() => new OpenRouterImageRenderProvider().render(INPUT), /RENDER_PROVIDER_FAILED_500/); },
)));

test("render() : une réponse sans image valide lève RENDER_INVALID_RESULT", () => withEnv({ IMAGE_RENDER_PROVIDER: "openrouter", OPENROUTER_API_KEY: FAKE_API_KEY }, () => withMockedFetch(
  async () => jsonResponse(200, { choices: [{ message: { content: "je ne peux pas générer d'image ici" } }] }),
  async () => { await assert.rejects(() => new OpenRouterImageRenderProvider().render(INPUT), /RENDER_INVALID_RESULT/); },
)));

test("render() : le coût exact (usage.cost) est reporté dans le résultat quand OpenRouter le renvoie", () => withEnv({ IMAGE_RENDER_PROVIDER: "openrouter", OPENROUTER_API_KEY: FAKE_API_KEY }, () => withMockedFetch(
  async () => jsonResponse(200, { choices: [{ message: { images: [{ image_url: { url: GENERATED_IMAGE } }] } }], usage: { cost: 0.000123 } }),
  async () => {
    const result = await new OpenRouterImageRenderProvider().render(INPUT);
    assert.equal(result.costUsd, 0.000123);
  },
)));

test("render() : aucun costUsd n'est inventé si le fournisseur ne renvoie pas usage.cost", () => withEnv({ IMAGE_RENDER_PROVIDER: "openrouter", OPENROUTER_API_KEY: FAKE_API_KEY }, () => withMockedFetch(
  async () => jsonResponse(200, { choices: [{ message: { images: [{ image_url: { url: GENERATED_IMAGE } }] } }] }),
  async () => {
    const result = await new OpenRouterImageRenderProvider().render(INPUT);
    assert.equal("costUsd" in result, false);
  },
)));

test("render() : un timeout réseau (AbortError) se propage tel quel, à charge du service de le traduire", () => withEnv({ IMAGE_RENDER_PROVIDER: "openrouter", OPENROUTER_API_KEY: FAKE_API_KEY }, () => withMockedFetch(
  async () => { throw new DOMException("The operation was aborted", "AbortError"); },
  async () => {
    try { await new OpenRouterImageRenderProvider().render(INPUT); assert.fail("devait lever"); }
    catch (error) { assert.equal((error as Error).name, "AbortError"); }
  },
)));

test('retouche ciblée : deux images séparées, aucun paramètre mask natif inventé',()=>withEnv({IMAGE_RENDER_PROVIDER:'openrouter',OPENROUTER_API_KEY:FAKE_API_KEY},()=>withMockedFetch(
 async (_url,init)=>{const body=JSON.parse(String((init as RequestInit).body));const content=body.messages[1].content as Array<{type:string;image_url?:{url:string};text?:string}>;assert.equal(content.filter(c=>c.type==='image_url').length,2);assert.ok(content.some(c=>c.text?.includes('WHITE')));assert.equal(body.mask,undefined);assert.ok(content.filter(c=>c.type==='text').every(c=>!c.text?.includes('base64')));return jsonResponse(200,{choices:[{message:{images:[{image_url:{url:GENERATED_IMAGE}}]}}]});},
 async()=>{const result=await new OpenRouterImageRenderProvider().render({...INPUT,selectionMask:{entityId:'sofa',width:1024,height:683,image:'data:image/png;base64,TEST'}});assert.deepEqual(result.guideUsage?.sentToProvider,['rgb','selection-mask']);assert.deepEqual(result.guideUsage?.nativeConditioning,[]);}
)));
