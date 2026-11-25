import sharp from "sharp";
import assert from "node:assert/strict";
import test from "node:test";
import { describeConfiguredPhotoRedesignProvider, describeOpenRouterPhotoRedesignProvider, OpenRouterPhotoRedesignProvider, getPhotoRedesignProvider } from "../src/lib/photo-redesign/photo-redesign-provider.ts";
import { DEFAULT_OPENROUTER_IMAGE_MODEL } from "../src/lib/render/image-render-provider.ts";
import type { PhotoRedesignInput } from "../src/lib/photo-redesign/types.ts";
import { withEnv, withMockedFetch, jsonResponse } from "./helpers/fetch-mock.ts";

// Aucun appel réseau réel : fetch est systématiquement remplacé, OPENROUTER_API_KEY ne contient
// jamais qu'une valeur factice locale à chaque test (même principe que image-render-provider.test.ts
// et design-suggestion-provider.test.ts).
const FAKE_API_KEY = "sk-or-test-fake-key-never-sent-anywhere-real";
const GENERATED_IMAGE = `data:image/png;base64,${(await sharp({ create: { width: 64, height: 48, channels: 3, background: "#dddddd" } }).png().toBuffer()).toString("base64")}`;
const PHOTO = "data:image/jpeg;base64,/9j/aaaa-vraie-photo-de-piece";

const INPUT: PhotoRedesignInput = { photo: PHOTO, prompt: "Transforme cette pièce en salon contemporain chaleureux, bois naturel, travertin, canapé beige et lumière indirecte — secret-marker-xyz" };

// --- Sélection du provider : activation EXPLICITE obligatoire, même principe que image-render-provider.ts/design-suggestion-provider.ts ---

test("describeConfiguredPhotoRedesignProvider renvoie null si PHOTO_REDESIGN_PROVIDER n'est pas défini, MÊME si OPENROUTER_API_KEY est déjà configurée pour une autre capacité", () => withEnv({ PHOTO_REDESIGN_PROVIDER: undefined, OPENROUTER_API_KEY: FAKE_API_KEY }, async () => {
  assert.equal(describeConfiguredPhotoRedesignProvider(), null);
}));

test("describeConfiguredPhotoRedesignProvider renvoie null si PHOTO_REDESIGN_PROVIDER=openrouter mais qu'aucune clé n'est configurée", () => withEnv({ PHOTO_REDESIGN_PROVIDER: "openrouter", OPENROUTER_API_KEY: undefined }, async () => {
  assert.equal(describeConfiguredPhotoRedesignProvider(), null);
}));

test("describeConfiguredPhotoRedesignProvider est configuré uniquement avec l'activation explicite ET la clé, modèle par défaut IDENTIQUE au rendu 3D (google/gemini-3.1-flash-image) si non précisé", () => withEnv({ PHOTO_REDESIGN_PROVIDER: "openrouter", OPENROUTER_API_KEY: FAKE_API_KEY, PHOTO_REDESIGN_MODEL: undefined }, async () => {
  assert.deepEqual(describeConfiguredPhotoRedesignProvider(), { provider: "openrouter", model: DEFAULT_OPENROUTER_IMAGE_MODEL });
}));

test("un PHOTO_REDESIGN_MODEL explicite remplace le modèle par défaut", () => withEnv({ PHOTO_REDESIGN_PROVIDER: "openrouter", OPENROUTER_API_KEY: FAKE_API_KEY, PHOTO_REDESIGN_MODEL: "autre/modele" }, async () => {
  assert.deepEqual(describeOpenRouterPhotoRedesignProvider(), { provider: "openrouter", model: "autre/modele" });
}));

test("getPhotoRedesignProvider() renvoie null tant que la capacité n'est pas explicitement configurée (comportement de production réel tant que PHOTO_REDESIGN_PROVIDER n'est pas ajouté au .env réel)", () => withEnv({ PHOTO_REDESIGN_PROVIDER: undefined, OPENROUTER_API_KEY: FAKE_API_KEY }, async () => {
  assert.equal(getPhotoRedesignProvider(), null);
}));

// --- OpenRouterPhotoRedesignProvider -------------------------------------------------------------

test("redesign() : image générée avec succès, extraite de choices[0].message.images[0].image_url.url", () => withEnv({ PHOTO_REDESIGN_PROVIDER: "openrouter", OPENROUTER_API_KEY: FAKE_API_KEY }, () => withMockedFetch(
  async () => jsonResponse(200, { choices: [{ message: { images: [{ image_url: { url: GENERATED_IMAGE } }] } }] }),
  async () => {
    const result = await new OpenRouterPhotoRedesignProvider().redesign(INPUT);
    assert.equal(result.image, GENERATED_IMAGE);
    assert.equal(result.validationFailure, undefined);
    assert.equal(result.resolution, "64x48");
    assert.equal(result.providerName, "openrouter");
  },
)));

test("redesign() : envoie modalities: [\"image\",\"text\"], la PHOTO (pas une capture 3D) en content[].image_url.url, et le prompt utilisateur dans le texte", () => withEnv({ PHOTO_REDESIGN_PROVIDER: "openrouter", OPENROUTER_API_KEY: FAKE_API_KEY }, () => {
  let capturedBody: Record<string, unknown> | null = null;
  return withMockedFetch(
    async (_url, init) => { capturedBody = JSON.parse(String((init as RequestInit).body)); return jsonResponse(200, { choices: [{ message: { images: [{ image_url: { url: GENERATED_IMAGE } }] } }] }); },
    async () => {
      await new OpenRouterPhotoRedesignProvider().redesign(INPUT);
      assert.deepEqual(capturedBody!.modalities, ["image", "text"]);
      const content = (capturedBody!.messages as Array<{ content: Array<{ type: string; text?: string; image_url?: { url: string } }> }>)[0].content;
      assert.ok(content.some((item) => item.type === "image_url" && item.image_url?.url === PHOTO));
      const textItem = content.find((item) => item.type === "text");
      assert.ok(textItem?.text?.includes("secret-marker-xyz"));
      // Le prompt système doit demander de préserver la structure visible ET permettre les
      // transformations demandées par l'étape (voir photo-redesign-instruction.ts).
      for (const preserved of ["géométrie", "perspective", "ouvertures", "cadrage", "structure architecturale"]) assert.ok(textItem?.text?.toLowerCase().includes(preserved.toLowerCase()), `l'instruction doit mentionner : ${preserved}`);
      for (const editable of ["mobilier", "décoration", "couleurs", "matériaux", "éclairage", "ambiance"]) assert.ok(textItem?.text?.toLowerCase().includes(editable.toLowerCase()), `l'instruction doit autoriser : ${editable}`);
    },
  );
}));

test("redesign() : une zone sélectionnée produit un vrai guide pixel envoyé en seconde image", () => withEnv({ PHOTO_REDESIGN_PROVIDER: "openrouter", OPENROUTER_API_KEY: FAKE_API_KEY }, () => {
  let capturedBody: Record<string, unknown> | null = null;
  return withMockedFetch(
    async (_url, init) => { capturedBody = JSON.parse(String((init as RequestInit).body)); return jsonResponse(200, { choices: [{ message: { images: [{ image_url: { url: GENERATED_IMAGE } }] } }] }); },
    async () => {
      const zone = { x: 0.1, y: 0.1, width: 0.2, height: 0.2 };
      const photo = `data:image/png;base64,${(await sharp({ create: { width: 64, height: 64, channels: 3, background: "#bbbbbb" } }).png().toBuffer()).toString("base64")}`;
      await new OpenRouterPhotoRedesignProvider().redesign({ ...INPUT, photo, zone, zoneAction: "remove" });
      const content = (capturedBody!.messages as Array<{ content: Array<{ type: string; text?: string; image_url?: { url: string } }> }>)[0].content;
      const textItem = content.find((item) => item.type === "text");
      assert.ok(textItem?.text?.includes("ZONE PRÉCISE"));
      assert.ok(textItem?.text?.includes("Supprime ce qui se trouve dans cette zone"));
      const images = content.filter(item => item.type === "image_url");
      assert.equal(images.length, 2);
      const pixels = await sharp(Buffer.from(images[1].image_url!.url.split(",")[1], "base64")).removeAlpha().raw().toBuffer();
      assert.deepEqual([...pixels.subarray((12 * 64 + 12) * 3, (12 * 64 + 12) * 3 + 3)], [255, 0, 255]);
    },
  );
}));

test("redesign() : sans zone, l'instruction ne mentionne aucune restriction de zone (comportement historique inchangé)", () => withEnv({ PHOTO_REDESIGN_PROVIDER: "openrouter", OPENROUTER_API_KEY: FAKE_API_KEY }, () => {
  let capturedBody: Record<string, unknown> | null = null;
  return withMockedFetch(
    async (_url, init) => { capturedBody = JSON.parse(String((init as RequestInit).body)); return jsonResponse(200, { choices: [{ message: { images: [{ image_url: { url: GENERATED_IMAGE } }] } }] }); },
    async () => {
      await new OpenRouterPhotoRedesignProvider().redesign(INPUT);
      const content = (capturedBody!.messages as Array<{ content: Array<{ type: string; text?: string; image_url?: { url: string } }> }>)[0].content;
      const textItem = content.find((item) => item.type === "text");
      assert.equal(textItem?.text?.includes("ZONE PRÉCISE"), false);
    },
  );
}));

// --- Produit → Pièce (étape "Produit → Pièce") : audit — cette API accepte plusieurs image_url ---

const PRODUCT_IMAGE = "data:image/jpeg;base64,/9j/aaaa-vraie-photo-du-canape";

test("redesign() : un produit fourni est transmis comme SECONDE image de référence (image 1 = pièce, image 2 = produit), dans cet ordre — deux images réellement transmises, pas une seule", () => withEnv({ PHOTO_REDESIGN_PROVIDER: "openrouter", OPENROUTER_API_KEY: FAKE_API_KEY }, () => {
  let capturedBody: Record<string, unknown> | null = null;
  return withMockedFetch(
    async (_url, init) => { capturedBody = JSON.parse(String((init as RequestInit).body)); return jsonResponse(200, { choices: [{ message: { images: [{ image_url: { url: GENERATED_IMAGE } }] } }] }); },
    async () => {
      await new OpenRouterPhotoRedesignProvider().redesign({ ...INPUT, product: { image: PRODUCT_IMAGE } });
      const content = (capturedBody!.messages as Array<{ content: Array<{ type: string; text?: string; image_url?: { url: string } }> }>)[0].content;
      const images = content.filter((item) => item.type === "image_url");
      assert.equal(images.length, 2);
      assert.equal(images[0].image_url?.url, PHOTO);
      assert.equal(images[1].image_url?.url, PRODUCT_IMAGE);
    },
  );
}));

test("redesign() : avec un produit, l'instruction impose de le préserver (forme/proportions/couleur/matière/détails/logo) et n'autorise que perspective/échelle/orientation/ombres/lumière", () => withEnv({ PHOTO_REDESIGN_PROVIDER: "openrouter", OPENROUTER_API_KEY: FAKE_API_KEY }, () => {
  let capturedBody: Record<string, unknown> | null = null;
  return withMockedFetch(
    async (_url, init) => { capturedBody = JSON.parse(String((init as RequestInit).body)); return jsonResponse(200, { choices: [{ message: { images: [{ image_url: { url: GENERATED_IMAGE } }] } }] }); },
    async () => {
      await new OpenRouterPhotoRedesignProvider().redesign({ ...INPUT, product: { image: PRODUCT_IMAGE } });
      const content = (capturedBody!.messages as Array<{ content: Array<{ type: string; text?: string; image_url?: { url: string } }> }>)[0].content;
      const text = content.find((item) => item.type === "text")?.text?.toLowerCase() ?? "";
      assert.ok(text.includes("référence visuelle prioritaire"));
      for (const preserved of ["forme", "proportions", "couleur", "matière", "détails", "logo"]) assert.ok(text.includes(preserved), `doit préserver : ${preserved}`);
      for (const editable of ["perspective", "échelle", "orientation", "ombres", "lumière"]) assert.ok(text.includes(editable), `doit autoriser : ${editable}`);
      // La géométrie/l'architecture de la PIÈCE reste protégée, exactement comme sans produit.
      for (const preserved of ["géométrie", "ouvertures", "cadrage"]) assert.ok(text.includes(preserved), `doit toujours préserver : ${preserved}`);
    },
  );
}));

test("redesign() : produit + zone de destination sélectionnée — la zone décrit où placer le produit", () => withEnv({ PHOTO_REDESIGN_PROVIDER: "openrouter", OPENROUTER_API_KEY: FAKE_API_KEY }, () => {
  let capturedBody: Record<string, unknown> | null = null;
  return withMockedFetch(
    async (_url, init) => { capturedBody = JSON.parse(String((init as RequestInit).body)); return jsonResponse(200, { choices: [{ message: { images: [{ image_url: { url: GENERATED_IMAGE } }] } }] }); },
    async () => {
      const zone = { x: 0.1, y: 0.1, width: 0.3, height: 0.3 };
      await new OpenRouterPhotoRedesignProvider().redesign({ ...INPUT, photo: GENERATED_IMAGE, zone, zoneAction: "add", product: { image: PRODUCT_IMAGE } });
      const content = (capturedBody!.messages as Array<{ content: Array<{ type: string; text?: string; image_url?: { url: string } }> }>)[0].content;
      const text = content.find((item) => item.type === "text")?.text ?? "";
      assert.ok(text.includes("Place ce produit précisément dans la zone"));
    },
  );
}));

test("redesign() : produit sans zone — un emplacement cohérent est laissé au choix du fournisseur, zone facultative", () => withEnv({ PHOTO_REDESIGN_PROVIDER: "openrouter", OPENROUTER_API_KEY: FAKE_API_KEY }, () => {
  let capturedBody: Record<string, unknown> | null = null;
  return withMockedFetch(
    async (_url, init) => { capturedBody = JSON.parse(String((init as RequestInit).body)); return jsonResponse(200, { choices: [{ message: { images: [{ image_url: { url: GENERATED_IMAGE } }] } }] }); },
    async () => {
      await new OpenRouterPhotoRedesignProvider().redesign({ ...INPUT, product: { image: PRODUCT_IMAGE } });
      const content = (capturedBody!.messages as Array<{ content: Array<{ type: string; text?: string; image_url?: { url: string } }> }>)[0].content;
      const text = content.find((item) => item.type === "text")?.text ?? "";
      assert.ok(text.includes("emplacement cohérent et réaliste"));
    },
  );
}));

test("redesign() : sans produit, l'instruction ne mentionne aucune référence produit (comportement historique inchangé)", () => withEnv({ PHOTO_REDESIGN_PROVIDER: "openrouter", OPENROUTER_API_KEY: FAKE_API_KEY }, () => {
  let capturedBody: Record<string, unknown> | null = null;
  return withMockedFetch(
    async (_url, init) => { capturedBody = JSON.parse(String((init as RequestInit).body)); return jsonResponse(200, { choices: [{ message: { images: [{ image_url: { url: GENERATED_IMAGE } }] } }] }); },
    async () => {
      await new OpenRouterPhotoRedesignProvider().redesign(INPUT);
      const content = (capturedBody!.messages as Array<{ content: Array<{ type: string; text?: string; image_url?: { url: string } }> }>)[0].content;
      assert.equal(content.filter((item) => item.type === "image_url").length, 1);
      const text = content.find((item) => item.type === "text")?.text ?? "";
      assert.equal(text.includes("RÉFÉRENCE VISUELLE PRIORITAIRE"), false);
    },
  );
}));

test("redesign() : un résultat provider invalide est géré proprement même avec un produit fourni (aucune fuite de comportement)", () => withEnv({ PHOTO_REDESIGN_PROVIDER: "openrouter", OPENROUTER_API_KEY: FAKE_API_KEY }, () => withMockedFetch(
  async () => jsonResponse(200, { choices: [{ message: { content: "je ne peux pas générer d'image ici" } }] }),
  async () => { await assert.rejects(() => new OpenRouterPhotoRedesignProvider().redesign({ ...INPUT, product: { image: PRODUCT_IMAGE } }), /PHOTO_REDESIGN_INVALID_RESULT/); },
)));

test("redesign() : n'envoie jamais la clé API dans le corps de la requête", () => withEnv({ PHOTO_REDESIGN_PROVIDER: "openrouter", OPENROUTER_API_KEY: FAKE_API_KEY }, () => {
  let capturedBody: Record<string, unknown> | null = null;
  return withMockedFetch(
    async (_url, init) => { capturedBody = JSON.parse(String((init as RequestInit).body)); return jsonResponse(200, { choices: [{ message: { images: [{ image_url: { url: GENERATED_IMAGE } }] } }] }); },
    async () => {
      await new OpenRouterPhotoRedesignProvider().redesign(INPUT);
      assert.equal(JSON.stringify(capturedBody).includes(FAKE_API_KEY), false);
    },
  );
}));

test("redesign() : provider non configuré lève PHOTO_REDESIGN_PROVIDER_NOT_CONFIGURED sans appeler fetch", () => withEnv({ PHOTO_REDESIGN_PROVIDER: undefined, OPENROUTER_API_KEY: FAKE_API_KEY }, () => withMockedFetch(
  async () => { throw new Error("fetch ne doit jamais être appelé"); },
  async () => { await assert.rejects(() => new OpenRouterPhotoRedesignProvider().redesign(INPUT), /PHOTO_REDESIGN_PROVIDER_NOT_CONFIGURED/); },
)));

test("redesign() : une réponse HTTP 429 lève une erreur portant le statut", () => withEnv({ PHOTO_REDESIGN_PROVIDER: "openrouter", OPENROUTER_API_KEY: FAKE_API_KEY }, () => withMockedFetch(
  async () => jsonResponse(429, { error: "rate limited upstream" }),
  async () => { await assert.rejects(() => new OpenRouterPhotoRedesignProvider().redesign(INPUT), /PHOTO_REDESIGN_PROVIDER_FAILED_429/); },
)));

test("redesign() : une réponse HTTP 500 lève une erreur portant le statut, jamais masquée avant le service", () => withEnv({ PHOTO_REDESIGN_PROVIDER: "openrouter", OPENROUTER_API_KEY: FAKE_API_KEY }, () => withMockedFetch(
  async () => jsonResponse(500, { error: "détail interne du fournisseur" }),
  async () => { await assert.rejects(() => new OpenRouterPhotoRedesignProvider().redesign(INPUT), /PHOTO_REDESIGN_PROVIDER_FAILED_500/); },
)));

test("redesign() : une réponse sans image valide lève PHOTO_REDESIGN_INVALID_RESULT", () => withEnv({ PHOTO_REDESIGN_PROVIDER: "openrouter", OPENROUTER_API_KEY: FAKE_API_KEY }, () => withMockedFetch(
  async () => jsonResponse(200, { choices: [{ message: { content: "je ne peux pas générer d'image ici" } }] }),
  async () => { await assert.rejects(() => new OpenRouterPhotoRedesignProvider().redesign(INPUT), /PHOTO_REDESIGN_INVALID_RESULT/); },
)));

test("redesign() : le coût exact (usage.cost) est reporté dans le résultat quand OpenRouter le renvoie, jamais inventé sinon", () => withEnv({ PHOTO_REDESIGN_PROVIDER: "openrouter", OPENROUTER_API_KEY: FAKE_API_KEY }, () => withMockedFetch(
  async () => jsonResponse(200, { choices: [{ message: { images: [{ image_url: { url: GENERATED_IMAGE } }] } }], usage: { cost: 0.000456 } }),
  async () => {
    const result = await new OpenRouterPhotoRedesignProvider().redesign(INPUT);
    assert.equal(result.costUsd, 0.000456);
  },
)));

test("redesign() : un timeout réseau (AbortError) se propage tel quel, à charge du service de le traduire", () => withEnv({ PHOTO_REDESIGN_PROVIDER: "openrouter", OPENROUTER_API_KEY: FAKE_API_KEY }, () => withMockedFetch(
  async () => { throw new DOMException("The operation was aborted", "AbortError"); },
  async () => {
    try { await new OpenRouterPhotoRedesignProvider().redesign(INPUT); assert.fail("devait lever"); }
    catch (error) { assert.equal((error as Error).name, "AbortError"); }
  },
)));

test("une image de zone illisible ne déclenche aucun appel ni repli vers du texte seul", () => withEnv({ PHOTO_REDESIGN_PROVIDER: "openrouter", OPENROUTER_API_KEY: FAKE_API_KEY }, async () => {
  let calls = 0;
  const provider = new OpenRouterPhotoRedesignProvider("openrouter", (async () => { calls++; return jsonResponse(200, {}); }) as typeof fetch);
  await assert.rejects(provider.redesign({ ...INPUT, zone: { x: .1, y: .1, width: .2, height: .2 }, zoneAction: "remove" }), { code: "PHOTO_REDESIGN_INVALID_INPUT" });
  assert.equal(calls, 0);
}));

test("une sortie payée au contenu illisible est rejetée et conserve son coût réel", () => withEnv({ PHOTO_REDESIGN_PROVIDER: "openrouter", OPENROUTER_API_KEY: FAKE_API_KEY }, () => withMockedFetch(
  async () => jsonResponse(200, { choices: [{ message: { images: [{ image_url: { url: "data:image/png;base64,bm90LWltYWdl" } }] } }], usage: { cost: .04 } }),
  async () => {
    const result = await new OpenRouterPhotoRedesignProvider().redesign(INPUT);
    assert.match(result.validationFailure!, /Résultat rejeté/);
    assert.equal(result.costUsd, .04);
    assert.equal(result.resolution, undefined);
  },
)));
