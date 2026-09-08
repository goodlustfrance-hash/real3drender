import type { DesignVariant } from "../../src/lib/3d/types.ts";
import type { DesignSuggestionInput, DesignSuggestionProvider } from "../../src/lib/design/types.ts";

// Fournisseur Imagine ✨ DE TEST UNIQUEMENT — jamais importé par du code de production (voir
// design-suggestion-provider.ts, qui renvoie toujours `null` en V1). Construit exactement 3
// propositions (Naturel/Contemporain/Premium) EN N'UTILISANT QUE des identifiants réellement
// présents dans le catalogue transmis (input.catalog) : simule un fournisseur qui respecte la
// contrainte "jamais un assetId/materialId inventé", pour tester le reste du pipeline (service,
// handler, application) sans dépendre d'un vrai appel réseau payant.
const NAMES = ["Naturel", "Contemporain", "Premium"];

export function createFakeDesignSuggestionProvider(): DesignSuggestionProvider {
  return {
    providerName: "fake-test-provider",
    model: "fake-test-model",
    async generate(input: DesignSuggestionInput): Promise<DesignVariant[]> {
      const wallEntries = Object.fromEntries(input.catalog.wallIds.slice(0, 1).map((wallId) => [wallId, input.catalog.wallMaterials[0]?.id]).filter((entry): entry is [string, string] => typeof entry[1] === "string"));
      const roomMaterial = input.catalog.roomMaterials[0]?.id ?? null;
      const furnitureAsset = input.catalog.furnitureAssets[0];
      return NAMES.map((name, index): DesignVariant => ({
        id: `design-variant-fake-${index}`,
        name: `${String.fromCharCode(65 + index)} — ${name}`,
        summary: `Proposition ${name.toLowerCase()} générée à partir de : « ${input.prompt} ».`,
        roomId: input.room.roomId,
        sourcePrompt: input.prompt,
        wallMaterials: index === 0 ? wallEntries : {},
        roomMaterial: index === 1 ? roomMaterial : null,
        furnitureSuggestions: index === 2 && furnitureAsset ? [{ assetId: furnitureAsset.id, variantId: furnitureAsset.variants[0]?.id }] : [],
        furnitureVariants: {},
        lightingPresetId: input.catalog.lightingPresets[0]?.id ?? null,
        environmentId: null,
        createdAt: "2026-01-01T00:00:00.000Z",
      }));
    },
  };
}

/** Variante d'un fournisseur de test qui renvoie une DesignVariant référençant un identifiant
 *  INCONNU du catalogue transmis — pour tester que le service/handler la rejette bien
 *  (DESIGN_INVALID_RESULT), jamais qu'elle atteigne l'appelant. */
export function createFakeDesignSuggestionProviderReturningUnknownAsset(): DesignSuggestionProvider {
  return {
    async generate(input: DesignSuggestionInput): Promise<DesignVariant[]> {
      return [{ id: "design-variant-invalid", name: "A — Invalide", summary: "Invalide", roomId: input.room.roomId, sourcePrompt: input.prompt, wallMaterials: {}, roomMaterial: null, furnitureSuggestions: [{ assetId: "asset-qui-n-existe-pas" }], furnitureVariants: {}, lightingPresetId: null, environmentId: null, createdAt: "2026-01-01T00:00:00.000Z" }];
    },
  };
}
