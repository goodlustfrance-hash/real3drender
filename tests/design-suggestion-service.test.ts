import assert from "node:assert/strict";
import test from "node:test";
import { DesignSuggestionError, DesignSuggestionService } from "../src/lib/design/design-suggestion-service.ts";
import { createFakeDesignSuggestionProvider, createFakeDesignSuggestionProviderReturningUnknownAsset } from "./helpers/fake-design-suggestion-provider.ts";
import { getDesignSuggestionProvider } from "../src/lib/design/design-suggestion-provider.ts";
import type { DesignSuggestionInput } from "../src/lib/design/types.ts";
import { withEnv } from "./helpers/fetch-mock.ts";

// Couvre DesignSuggestionService : le fournisseur de test (jamais utilisé en production, voir
// design-suggestion-provider.ts) simule un appel réussi pour vérifier que le service génère bien 3
// variantes structurées et rejette toute référence hors catalogue — sans jamais faire de vrai appel
// réseau payant. Le fournisseur RÉEL (OpenRouterDesignSuggestionProvider) est couvert séparément
// dans design-suggestion-provider.test.ts.

function suggestionInput(overrides: Partial<DesignSuggestionInput> = {}): DesignSuggestionInput {
  return {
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
    prompt: "salon japandi chaleureux, bois clair, beige",
    count: 3,
    ...overrides,
  };
}

test("getDesignSuggestionProvider() renvoie null tant que DESIGN_SUGGESTION_PROVIDER n'est pas explicitement ajouté au .env réel : aucun appel IA payant sans autorisation explicite", () => withEnv({ DESIGN_SUGGESTION_PROVIDER: undefined }, async () => {
  assert.equal(getDesignSuggestionProvider(), null);
}));

test("getDesignSuggestionProvider() renvoie un provider réel une fois DESIGN_SUGGESTION_PROVIDER=openrouter ET OPENROUTER_API_KEY configurés (activation explicite, voir design-suggestion-provider.test.ts pour le détail)", () => withEnv({ DESIGN_SUGGESTION_PROVIDER: "openrouter", OPENROUTER_API_KEY: "sk-or-test-fake-key-never-sent-anywhere-real" }, async () => {
  assert.notEqual(getDesignSuggestionProvider(), null);
}));

test("provider non configuré (comportement de production réel) : DESIGN_PROVIDER_NOT_CONFIGURED, jamais une génération simulée", async () => {
  const service = new DesignSuggestionService(getDesignSuggestionProvider);
  await assert.rejects(() => service.generate(suggestionInput()), (error: unknown) => error instanceof DesignSuggestionError && error.code === "DESIGN_PROVIDER_NOT_CONFIGURED");
});

test("génère exactement 3 variantes structurées (A/B/C) via le fournisseur de test", async () => {
  const service = new DesignSuggestionService(createFakeDesignSuggestionProvider);
  const variants = await service.generate(suggestionInput());
  assert.equal(variants.length, 3);
  assert.deepEqual(variants.map((variant) => variant.roomId), ["room-1", "room-1", "room-1"]);
  assert.ok(variants.every((variant) => variant.summary.length > 0));
  assert.ok(new Set(variants.map((variant) => variant.id)).size === 3);
});

test("aucune variante générée ne référence un assetId/materialId hors du catalogue transmis", async () => {
  const input = suggestionInput();
  const service = new DesignSuggestionService(createFakeDesignSuggestionProvider);
  const variants = await service.generate(input);
  const knownMaterialIds = new Set([...input.catalog.wallMaterials, ...input.catalog.roomMaterials].map((material) => material.id));
  const knownAssetIds = new Set(input.catalog.furnitureAssets.map((asset) => asset.id));
  for (const variant of variants) {
    for (const materialId of Object.values(variant.wallMaterials)) assert.ok(knownMaterialIds.has(materialId));
    if (variant.roomMaterial) assert.ok(knownMaterialIds.has(variant.roomMaterial));
    for (const suggestion of variant.furnitureSuggestions) assert.ok(knownAssetIds.has(suggestion.assetId));
  }
});

test("une variante référençant un assetId inconnu (fournisseur défaillant/malveillant) est rejetée : DESIGN_INVALID_RESULT, jamais transmise à l'appelant", async () => {
  const service = new DesignSuggestionService(createFakeDesignSuggestionProviderReturningUnknownAsset);
  await assert.rejects(() => service.generate(suggestionInput()), (error: unknown) => error instanceof DesignSuggestionError && error.code === "DESIGN_INVALID_RESULT");
});

test("entrée invalide (prompt vide) : DESIGN_INVALID_INPUT, aucun appel au fournisseur", async () => {
  let providerCalled = false;
  const service = new DesignSuggestionService(() => { providerCalled = true; return createFakeDesignSuggestionProvider(); });
  await assert.rejects(() => service.generate(suggestionInput({ prompt: "" })), (error: unknown) => error instanceof DesignSuggestionError && error.code === "DESIGN_INVALID_INPUT");
  assert.equal(providerCalled, false);
});

test("le fournisseur échoue (erreur réseau) : DESIGN_PROVIDER_FAILED, jamais de détail interne exposé", async () => {
  const service = new DesignSuggestionService(() => ({ async generate() { throw new Error("upstream host 10.0.0.5 refused connection"); } }));
  await assert.rejects(() => service.generate(suggestionInput()), (error: unknown) => error instanceof DesignSuggestionError && error.code === "DESIGN_PROVIDER_FAILED" && !error.message.includes("10.0.0.5"));
});

test("timeout du fournisseur : DESIGN_PROVIDER_TIMEOUT", async () => {
  const service = new DesignSuggestionService(() => ({ async generate() { const error = new Error("timed out"); error.name = "TimeoutError"; throw error; } }));
  await assert.rejects(() => service.generate(suggestionInput()), (error: unknown) => error instanceof DesignSuggestionError && error.code === "DESIGN_PROVIDER_TIMEOUT");
});
