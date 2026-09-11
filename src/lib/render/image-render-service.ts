import { shadowValidation, type ArchitectureValidation } from "./shadow-validation.ts";
import { validateGeometrySource, compareRenderGeometry, type GeometryComparison } from "./geometry-validation.ts";
import type { ImageRenderInput, ImageRenderProvider, ImageRenderResult, RenderErrorCode } from "./types";
import { isValidImageRenderInput } from "./render-input.ts";
import { getImageRenderProvider } from "./image-render-provider.ts";

export class RenderError extends Error { readonly code: RenderErrorCode; readonly comparison?: GeometryComparison; constructor(code: RenderErrorCode, message: string, comparison?: GeometryComparison) { super(message); this.name = "RenderError"; this.code = code; this.comparison = comparison; } }

// Mêmes principes que PlanAnalysisService (plan-analysis-service.ts) : une seule autorité pour
// valider l'entrée, résoudre le provider et traduire toute erreur de fournisseur (message/erreur
// brute) en un des 3 codes métier stables demandés — jamais un message ou un statut HTTP de
// fournisseur ne remonte au-delà de ce point.
export class ImageRenderService {
  private readonly providerFactory: () => ImageRenderProvider | null;
  constructor(providerFactory: () => ImageRenderProvider | null = getImageRenderProvider) { this.providerFactory = providerFactory; }

  async render(input: ImageRenderInput, evidence?: { output: (result: ImageRenderResult) => Promise<void>; comparison: (result: ArchitectureValidation) => Promise<void> }): Promise<ImageRenderResult> {
    if (!isValidImageRenderInput(input)) throw new RenderError("RENDER_INVALID_INPUT", "Les données transmises pour le rendu sont invalides.");
    const provider = this.providerFactory();
    if (!provider) throw new RenderError("RENDER_PROVIDER_NOT_CONFIGURED", "Le rendu photoréaliste n'est pas encore configuré.");
    try {
      const source = structuredClone(input);
      if (source.stagingId) {
        try { await validateGeometrySource(source); }
        catch { throw new RenderError("RENDER_GEOMETRY_UNVERIFIED", "Guides Studio absents ou invalides — génération annulée avant appel IA."); }
      }
      const mode = source.stagingId ? "enforced" : "shadow";
      const result = await provider.render(structuredClone(source));
      const validationAt = Date.now();
      let validation = shadowValidation(undefined, mode);
      let outputArchiveFailed = false;
      if (evidence) {
        try { await evidence.output(result); } catch { outputArchiveFailed = true; }
      }
      try {
        await validateGeometrySource(source);
        validation = shadowValidation(await compareRenderGeometry(source, result.image), mode);
      } catch { /* A missing comparison stays unavailable; never certify the output. */ }
      if (outputArchiveFailed) validation.archiveErrors.push("output");
      if (evidence) {
        try { await evidence.comparison(validation); } catch { validation.archiveErrors.push("metrics"); }
      }
      return { ...result, timings: { ...result.timings, validation: Date.now() - validationAt }, architectureValidation: validation };
    } catch (error) {
      if (error instanceof RenderError) throw error;
      if (error instanceof Error && error.message === "RENDER_PROVIDER_NOT_CONFIGURED") throw new RenderError("RENDER_PROVIDER_NOT_CONFIGURED", "Le rendu photoréaliste n'est pas encore configuré.");
      if (error instanceof Error && error.message === "RENDER_INVALID_RESULT") throw new RenderError("RENDER_INVALID_RESULT", "Le résultat du fournisseur est invalide ou incomplet.");
      if (error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError")) throw new RenderError("RENDER_PROVIDER_TIMEOUT", "Le fournisseur de rendu a dépassé le délai autorisé.");
      throw new RenderError("RENDER_PROVIDER_FAILED", "Le fournisseur de rendu a échoué.");
    }
  }
}
