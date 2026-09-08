import assert from "node:assert/strict";
import test from "node:test";
import { describeConfiguredDesignSuggestionProvider, describeOpenRouterDesignProvider, DEFAULT_OPENROUTER_DESIGN_MODEL, OpenRouterDesignSuggestionProvider, getDesignSuggestionProvider } from "../src/lib/design/design-suggestion-provider.ts";
import type { DesignSuggestionInput } from "../src/lib/design/types.ts";
import { withEnv, withMockedFetch, jsonResponse } from "./helpers/fetch-mock.ts";

// Aucun appel réseau réel : fetch est systématiquement remplacé, OPENROUTER_API_KEY ne contient
// jamais qu'une valeur factice locale à chaque test (même principe que image-render-provider.test.ts).
const FAKE_API_KEY = "sk-or-test-fake-key-never-sent-anywhere-real";

const INPUT: DesignSuggestionInput = {
  room: { roomId: "room-1", roomName: "Salon", roomType: "salon" },
  catalog: {
    wallMaterials: [{ id: "paint-warm-white", name: "Blanc chaud", category: "Peinture" }],
    roomMaterials: [{ id: "paint-sand", name: "Sable", category: "Peinture" }],
    furnitureAssets: [{ id: "asset-table-placeholder", name: "Table basse", category: "table", variants: [] }],
    lightingPresets: [{ id: "light-warm-sunset", name: "Chaud" }],
    environmentPresets: [{ id: "env-sunset", name: "Coucher de soleil" }],
    existingFurniture: [],
    wallIds: ["wall-1"],
  },
  prompt: "salon japandi chaleureux, bois clair, beige — secret-marker-xyz",
  count: 3,
};

function wireVariant(overrides: Record<string, unknown> = {}) {
  return { name: "A — Naturel", summary: "Un salon japandi chaleureux.", wallMaterials: [{ wallId: "wall-1", materialId: "paint-warm-white" }], roomMaterial: "paint-sand", furnitureSuggestions: [{ assetId: "asset-table-placeholder", variantId: null }], furnitureVariants: [], lightingPresetId: "light-warm-sunset", environmentId: null, ...overrides };
}

function validResponse(count = 3) { return jsonResponse(200, { choices: [{ message: { content: JSON.stringify({ variants: Array.from({ length: count }, () => wireVariant()) }) } }] }); }

// --- Sélection du provider : activation EXPLICITE obligatoire, même principe que image-render-provider.ts ---

test("describeConfiguredDesignSuggestionProvider renvoie null si DESIGN_SUGGESTION_PROVIDER n'est pas défini, MÊME si OPENROUTER_API_KEY est déjà configurée (jamais un repli implicite pour une capacité payante)", () => withEnv({ DESIGN_SUGGESTION_PROVIDER: undefined, OPENROUTER_API_KEY: FAKE_API_KEY }, async () => {
  assert.equal(describeConfiguredDesignSuggestionProvider(), null);
}));

test("describeConfiguredDesignSuggestionProvider renvoie null si DESIGN_SUGGESTION_PROVIDER=openrouter mais qu'aucune clé n'est configurée", () => withEnv({ DESIGN_SUGGESTION_PROVIDER: "openrouter", OPENROUTER_API_KEY: undefined }, async () => {
  assert.equal(describeConfiguredDesignSuggestionProvider(), null);
}));

test("describeConfiguredDesignSuggestionProvider est configuré uniquement avec l'activation explicite ET la clé, modèle par défaut (google/gemini-3.1-flash-lite) si non précisé", () => withEnv({ DESIGN_SUGGESTION_PROVIDER: "openrouter", OPENROUTER_API_KEY: FAKE_API_KEY, DESIGN_SUGGESTION_MODEL: undefined }, async () => {
  assert.deepEqual(describeConfiguredDesignSuggestionProvider(), { provider: "openrouter", model: DEFAULT_OPENROUTER_DESIGN_MODEL });
}));

test("un DESIGN_SUGGESTION_MODEL explicite remplace le modèle par défaut", () => withEnv({ DESIGN_SUGGESTION_PROVIDER: "openrouter", OPENROUTER_API_KEY: FAKE_API_KEY, DESIGN_SUGGESTION_MODEL: "autre/modele" }, async () => {
  assert.deepEqual(describeOpenRouterDesignProvider(), { provider: "openrouter", model: "autre/modele" });
}));

test("getDesignSuggestionProvider() renvoie null tant que la capacité n'est pas explicitement configurée (comportement de production réel tant que DESIGN_SUGGESTION_PROVIDER n'est pas ajouté au .env réel)", () => withEnv({ DESIGN_SUGGESTION_PROVIDER: undefined, OPENROUTER_API_KEY: FAKE_API_KEY }, async () => {
  assert.equal(getDesignSuggestionProvider(), null);
}));

// --- OpenRouterDesignSuggestionProvider ---------------------------------------------------------

test("generate() : succès, 3 variantes renvoyées avec id/roomId/sourcePrompt/createdAt fixés par le serveur (jamais lus depuis la réponse du modèle)", () => withEnv({ DESIGN_SUGGESTION_PROVIDER: "openrouter", OPENROUTER_API_KEY: FAKE_API_KEY }, () => withMockedFetch(
  async () => validResponse(3),
  async () => {
    const variants = await new OpenRouterDesignSuggestionProvider().generate(INPUT);
    assert.equal(variants.length, 3);
    for (const variant of variants) {
      assert.equal(variant.roomId, "room-1");
      assert.equal(variant.sourcePrompt, INPUT.prompt);
      assert.ok(variant.id.startsWith("design-variant-"));
      assert.ok(variant.createdAt.length > 0);
    }
    assert.equal(variants[0].wallMaterials["wall-1"], "paint-warm-white");
    assert.equal(variants[0].roomMaterial, "paint-sand");
  },
)));

test("generate() : envoie response_format json_schema strict, le bon modèle, et JAMAIS d'image/base64/clé dans le corps", () => withEnv({ DESIGN_SUGGESTION_PROVIDER: "openrouter", OPENROUTER_API_KEY: FAKE_API_KEY }, () => {
  let capturedBody: Record<string, unknown> | null = null;
  return withMockedFetch(
    async (_url, init) => { capturedBody = JSON.parse(String((init as RequestInit).body)); return validResponse(3); },
    async () => {
      await new OpenRouterDesignSuggestionProvider().generate(INPUT);
      assert.equal(capturedBody!.model, DEFAULT_OPENROUTER_DESIGN_MODEL);
      const responseFormat = capturedBody!.response_format as { type: string; json_schema: { strict: boolean; schema: { properties: { variants: { minItems: number; maxItems: number } } } } };
      assert.equal(responseFormat.type, "json_schema");
      assert.equal(responseFormat.json_schema.strict, true);
      assert.equal(responseFormat.json_schema.schema.properties.variants.minItems, 3);
      assert.equal(responseFormat.json_schema.schema.properties.variants.maxItems, 3);
      const serialized = JSON.stringify(capturedBody);
      assert.equal(serialized.includes("data:image"), false);
      assert.equal(serialized.includes("base64"), false);
      assert.equal(serialized.includes(FAKE_API_KEY), false);
      // Le prompt utilisateur, lui, DOIT apparaître : c'est la donnée que le fournisseur doit
      // interpréter (voir buildDesignSuggestionInstruction) — jamais envoyée ailleurs qu'ici.
      assert.equal(serialized.includes("secret-marker-xyz"), true);
    },
  );
}));

test("generate() : le prompt envoyé au fournisseur ne contient jamais le ProjectPlan complet ni de champ position/geometry/schemaVersion", () => withEnv({ DESIGN_SUGGESTION_PROVIDER: "openrouter", OPENROUTER_API_KEY: FAKE_API_KEY }, () => {
  let capturedBody: Record<string, unknown> | null = null;
  return withMockedFetch(
    async (_url, init) => { capturedBody = JSON.parse(String((init as RequestInit).body)); return validResponse(3); },
    async () => {
      await new OpenRouterDesignSuggestionProvider().generate(INPUT);
      const serialized = JSON.stringify(capturedBody);
      for (const forbidden of ["schemaVersion", "coordinateSystem", "walls\":[{", "\"start\":", "\"end\":"]) assert.equal(serialized.includes(forbidden), false, `le corps envoyé contient une donnée d'architecture interdite : ${forbidden}`);
    },
  );
}));

test("generate() : provider non configuré lève DESIGN_PROVIDER_NOT_CONFIGURED sans appeler fetch", () => withEnv({ DESIGN_SUGGESTION_PROVIDER: undefined, OPENROUTER_API_KEY: FAKE_API_KEY }, () => withMockedFetch(
  async () => { throw new Error("fetch ne doit jamais être appelé"); },
  async () => { await assert.rejects(() => new OpenRouterDesignSuggestionProvider().generate(INPUT), /DESIGN_PROVIDER_NOT_CONFIGURED/); },
)));

test("generate() : une réponse HTTP en échec (429/5xx) lève une erreur portant le statut, jamais masquée avant le service", () => withEnv({ DESIGN_SUGGESTION_PROVIDER: "openrouter", OPENROUTER_API_KEY: FAKE_API_KEY }, () => withMockedFetch(
  async () => jsonResponse(429, { error: "rate limited upstream" }),
  async () => { await assert.rejects(() => new OpenRouterDesignSuggestionProvider().generate(INPUT), /DESIGN_PROVIDER_FAILED_429/); },
)));

test("generate() : une réponse 500 côté fournisseur lève une erreur portant le statut", () => withEnv({ DESIGN_SUGGESTION_PROVIDER: "openrouter", OPENROUTER_API_KEY: FAKE_API_KEY }, () => withMockedFetch(
  async () => jsonResponse(500, { error: "détail interne du fournisseur" }),
  async () => { await assert.rejects(() => new OpenRouterDesignSuggestionProvider().generate(INPUT), /DESIGN_PROVIDER_FAILED_500/); },
)));

test("generate() : un contenu JSON invalide (mal formé) lève DESIGN_INVALID_RESULT", () => withEnv({ DESIGN_SUGGESTION_PROVIDER: "openrouter", OPENROUTER_API_KEY: FAKE_API_KEY }, () => withMockedFetch(
  async () => jsonResponse(200, { choices: [{ message: { content: "{ceci n'est pas du JSON valide" } }] }),
  async () => { await assert.rejects(() => new OpenRouterDesignSuggestionProvider().generate(INPUT), /DESIGN_INVALID_RESULT/); },
)));

test("generate() : un contenu vide/absent lève DESIGN_INVALID_RESULT", () => withEnv({ DESIGN_SUGGESTION_PROVIDER: "openrouter", OPENROUTER_API_KEY: FAKE_API_KEY }, () => withMockedFetch(
  async () => jsonResponse(200, { choices: [{ message: {} }] }),
  async () => { await assert.rejects(() => new OpenRouterDesignSuggestionProvider().generate(INPUT), /DESIGN_INVALID_RESULT/); },
)));

test("generate() : un JSON valide mais dont 'variants' n'est pas un tableau lève DESIGN_INVALID_RESULT", () => withEnv({ DESIGN_SUGGESTION_PROVIDER: "openrouter", OPENROUTER_API_KEY: FAKE_API_KEY }, () => withMockedFetch(
  async () => jsonResponse(200, { choices: [{ message: { content: JSON.stringify({ variants: "pas-un-tableau" }) } }] }),
  async () => { await assert.rejects(() => new OpenRouterDesignSuggestionProvider().generate(INPUT), /DESIGN_INVALID_RESULT/); },
)));

test("generate() : des champs mal formés dans une variante (au lieu de faire planter l'appel) retombent sur des valeurs vides, rejetées ensuite par isDesignVariantShape côté service", () => withEnv({ DESIGN_SUGGESTION_PROVIDER: "openrouter", OPENROUTER_API_KEY: FAKE_API_KEY }, () => withMockedFetch(
  async () => jsonResponse(200, { choices: [{ message: { content: JSON.stringify({ variants: [{ name: 42, summary: null, wallMaterials: "pas-un-tableau", roomMaterial: null, furnitureSuggestions: null, furnitureVariants: null, lightingPresetId: null, environmentId: null }] }) } }] }),
  async () => {
    const variants = await new OpenRouterDesignSuggestionProvider().generate(INPUT);
    assert.equal(variants.length, 1);
    assert.equal(variants[0].name, "");
    assert.deepEqual(variants[0].wallMaterials, {});
  },
)));

test("generate() : un timeout réseau (AbortError) se propage tel quel, à charge du service de le traduire", () => withEnv({ DESIGN_SUGGESTION_PROVIDER: "openrouter", OPENROUTER_API_KEY: FAKE_API_KEY }, () => withMockedFetch(
  async () => { throw new DOMException("The operation was aborted", "AbortError"); },
  async () => {
    try { await new OpenRouterDesignSuggestionProvider().generate(INPUT); assert.fail("devait lever"); }
    catch (error) { assert.equal((error as Error).name, "AbortError"); }
  },
)));
