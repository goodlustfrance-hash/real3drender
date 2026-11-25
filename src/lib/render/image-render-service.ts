import { compositeSelection, validateSelectionMask } from "./selection-inpainting.ts";
import { shadowValidation, type ArchitectureValidation } from "./shadow-validation.ts";
import { validateGeometrySource, compareRenderGeometry, matchSourceFraming, type GeometryComparison } from "./geometry-validation.ts";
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
      {
        try { await validateGeometrySource(source); }
        catch { throw new RenderError("RENDER_GEOMETRY_UNVERIFIED", "Guides Studio absents ou invalides — génération annulée avant appel IA."); }
      }
      await validateSelectionMask(source);
      const mode = "enforced";
      const provided = await provider.render(structuredClone(source));
      const validationAt = Date.now();
      let validation = shadowValidation(undefined, mode);
      let outputArchiveFailed = false;
      // Le dossier de preuves conserve la proposition BRUTE du fournisseur, avant toute correction
      // de cadrage : c'est elle qu'il faut pouvoir réexaminer, pas notre version retouchée.
      if (evidence) {
        try { await evidence.output(provided); } catch { outputArchiveFailed = true; }
      }
      // Remise au ratio EXACT du cadrage Studio (voir matchSourceFraming). Le fournisseur rend dans
      // ses formats à lui ; l'utilisateur, lui, a demandé un rendu de CE cadrage-là.
      let result = provided;
      let framingError: number | undefined;
      try {
        const framed = await matchSourceFraming(source, provided.image);
        result = { ...provided, image: framed.image };
        framingError = framed.aspectRatioError;
      } catch { /* Image illisible : la comparaison ci-dessous le constatera et ne certifiera rien. */ }
      if (source.selectionMask) result = { ...result, image: await compositeSelection(source, result.image) };
      try {
        await validateGeometrySource(source);
        validation = shadowValidation(await compareRenderGeometry(source, result.image, framingError), mode);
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
