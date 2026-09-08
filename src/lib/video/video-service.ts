import type { VideoDuration, VideoFormat, VideoGenerationErrorCode, VideoGenerationProvider, VideoGenerationRequest, VideoGenerationResult, VideoMode, VideoStyle } from "./types";
import { getVideoGenerationProvider } from "./video-generation-provider.ts";
import { findVideoMotionPreset } from "./motion-catalog.ts";

export class VideoGenerationError extends Error { readonly code: VideoGenerationErrorCode; constructor(code: VideoGenerationErrorCode, message: string) { super(message); this.name = "VideoGenerationError"; this.code = code; } }

// Bornes du TYPE (video/types.ts) — volontairement plus larges que ce que l'interface V1 propose
// réellement (voir V1_ALLOWED_MODES/V1_ALLOWED_DURATIONS, video-handler.ts) : ce service valide la
// forme structurelle générique, jamais les restrictions propres à CETTE version de l'interface.
const VALID_MODES = new Set<VideoMode>(["visite", "produit", "materiau", "avant-apres", "publicite"]);
const VALID_STYLES = new Set<VideoStyle>(["cinematique", "immobilier", "produit", "reseaux-sociaux"]);
const VALID_DURATIONS = new Set<VideoDuration>([5, 10, 15]);
const VALID_FORMATS = new Set<VideoFormat>(["16:9", "9:16", "1:1"]);
const VALID_SOURCE_KINDS = new Set(["scene", "photo", "render", "catalog-product"]);

const MAX_PROMPT_LENGTH = 400;

// L'image RÉSOLUE (voir video-handler.ts, resolveVideoSource) — jamais une capture Three.js
// (image/png|jpeg, comme une capture 3D interne) mais toujours une photo/un rendu déjà généré,
// donc jpeg/png/webp comme photo-redesign-service.ts.
const isDataImageUrl = (value: unknown): value is string => typeof value === "string" && /^data:image\/(png|jpeg|webp);base64,/.test(value);

/** Garde-fou d'entrée avant tout appel provider (voir VideoGenerationService) : la forme
 *  structurée minimale — `source` reconnu, mode/style/durée/format parmi les valeurs connues,
 *  l'instruction FACULTATIVE (voir l'étape : "Instruction facultative") mais jamais démesurée, et
 *  `referenceImage` (si déjà résolue) une image encodée reconnue. */
export function isValidVideoGenerationRequest(value: unknown): value is VideoGenerationRequest {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Record<string, unknown>;
  if (!candidate.source || typeof candidate.source !== "object") return false;
  const kind = (candidate.source as Record<string, unknown>).kind;
  if (typeof kind !== "string" || !VALID_SOURCE_KINDS.has(kind)) return false;
  if (!VALID_MODES.has(candidate.mode as VideoMode)) return false;
  if (!VALID_STYLES.has(candidate.style as VideoStyle)) return false;
  if (!VALID_DURATIONS.has(candidate.duration as VideoDuration)) return false;
  if (!VALID_FORMATS.has(candidate.format as VideoFormat)) return false;
  if (typeof candidate.prompt !== "string" || candidate.prompt.length > MAX_PROMPT_LENGTH) return false;
  if (candidate.referenceImage !== undefined && !isDataImageUrl(candidate.referenceImage)) return false;
  if (candidate.motionId !== undefined && (typeof candidate.motionId !== "string" || !findVideoMotionPreset(candidate.motionId))) return false;
  if (candidate.viewName !== undefined && (typeof candidate.viewName !== "string" || candidate.viewName.length > 80)) return false;
  return true;
}

// Mêmes principes que PhotoRedesignService/ImageRenderService : une seule autorité pour valider
// l'entrée, résoudre le fournisseur et traduire toute erreur de fournisseur (message/erreur brute)
// en un des 5 codes métier stables ci-dessus — jamais un message ou un détail de fournisseur ne
// remonte au-delà de ce point.
export class VideoGenerationService {
  private readonly providerFactory: () => VideoGenerationProvider | null;
  constructor(providerFactory: () => VideoGenerationProvider | null = getVideoGenerationProvider) { this.providerFactory = providerFactory; }

  async generate(input: VideoGenerationRequest): Promise<VideoGenerationResult> {
    if (!isValidVideoGenerationRequest(input)) throw new VideoGenerationError("VIDEO_INVALID_INPUT", "Les données transmises pour la génération vidéo sont invalides.");
    const provider = this.providerFactory();
    if (!provider) throw new VideoGenerationError("VIDEO_PROVIDER_NOT_CONFIGURED", "La génération vidéo n'est pas encore configurée.");
    try {
      return await provider.generate(input);
    } catch (error) {
      if (error instanceof VideoGenerationError) throw error;
      if (error instanceof Error && error.message === "VIDEO_PROVIDER_NOT_CONFIGURED") throw new VideoGenerationError("VIDEO_PROVIDER_NOT_CONFIGURED", "La génération vidéo n'est pas encore configurée.");
      if (error instanceof Error && (error.message === "VIDEO_INVALID_INPUT" || error.message === "VIDEO_INVALID_RESULT")) throw new VideoGenerationError(error.message, "Les données ou le résultat de la génération vidéo sont invalides.");
      if (error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError" || error.message === "VIDEO_PROVIDER_TIMEOUT")) throw new VideoGenerationError("VIDEO_PROVIDER_TIMEOUT", "Le fournisseur de génération vidéo a dépassé le délai autorisé.");
      throw new VideoGenerationError("VIDEO_PROVIDER_FAILED", "Le fournisseur de génération vidéo a échoué.");
    }
  }
}
