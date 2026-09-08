import type { DesignVariant } from "../3d/types";
import type { DesignSuggestionErrorCode, DesignSuggestionInput, DesignSuggestionProvider } from "./types";
import { getDesignSuggestionProvider } from "./design-suggestion-provider.ts";
import { isDesignVariantShape, validateDesignVariantAgainstCatalog } from "./design-variant.ts";

export class DesignSuggestionError extends Error { readonly code: DesignSuggestionErrorCode; constructor(code: DesignSuggestionErrorCode, message: string) { super(message); this.name = "DesignSuggestionError"; this.code = code; } }

const MIN_COUNT = 1;
const MAX_COUNT = 5;

function isValidDesignSuggestionInput(input: DesignSuggestionInput): boolean {
  if (!input || typeof input !== "object") return false;
  if (typeof input.room?.roomId !== "string" || input.room.roomId.length === 0) return false;
  if (typeof input.prompt !== "string" || input.prompt.trim().length === 0) return false;
  if (!Number.isInteger(input.count) || input.count < MIN_COUNT || input.count > MAX_COUNT) return false;
  if (!input.catalog || typeof input.catalog !== "object") return false;
  return true;
}

// Mêmes principes que ImageRenderService (image-render-service.ts) et PlanAnalysisService : une
// seule autorité pour valider l'entrée, résoudre le fournisseur et traduire toute erreur
// (fournisseur brut OU variante mal formée/hors catalogue) en un des codes métier stables ci-dessus
// — jamais un message de fournisseur ou une DesignVariant non vérifiée ne remonte au-delà de ce
// point. La revalidation catalogue (validateDesignVariantAgainstCatalog) est OBLIGATOIRE ici, pas
// facultative : c'est elle qui garantit qu'aucun assetId/materialId inventé n'atteint jamais
// l'appelant, quel que soit ce que le fournisseur a réellement renvoyé.
export class DesignSuggestionService {
  private readonly providerFactory: () => DesignSuggestionProvider | null;
  constructor(providerFactory: () => DesignSuggestionProvider | null = getDesignSuggestionProvider) { this.providerFactory = providerFactory; }

  async generate(input: DesignSuggestionInput): Promise<DesignVariant[]> {
    if (!isValidDesignSuggestionInput(input)) throw new DesignSuggestionError("DESIGN_INVALID_INPUT", "Les données transmises pour Imagine sont invalides.");
    const provider = this.providerFactory();
    if (!provider) throw new DesignSuggestionError("DESIGN_PROVIDER_NOT_CONFIGURED", "Imagine n'est pas encore configuré.");
    let variants: DesignVariant[];
    try {
      variants = await provider.generate(input);
    } catch (error) {
      if (error instanceof DesignSuggestionError) throw error;
      if (error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError")) throw new DesignSuggestionError("DESIGN_PROVIDER_TIMEOUT", "Le fournisseur Imagine a dépassé le délai autorisé.");
      throw new DesignSuggestionError("DESIGN_PROVIDER_FAILED", "Le fournisseur Imagine a échoué.");
    }
    if (!Array.isArray(variants) || variants.length === 0) throw new DesignSuggestionError("DESIGN_INVALID_RESULT", "Le fournisseur Imagine n'a renvoyé aucune proposition exploitable.");
    for (const variant of variants) {
      if (!isDesignVariantShape(variant)) throw new DesignSuggestionError("DESIGN_INVALID_RESULT", "Le fournisseur Imagine a renvoyé une proposition mal formée.");
      const rejection = validateDesignVariantAgainstCatalog(variant, input);
      if (rejection) throw new DesignSuggestionError("DESIGN_INVALID_RESULT", `Le fournisseur Imagine a proposé une référence qui n'existe pas (${rejection}).`);
    }
    return variants;
  }
}
