import { isSelectionMask } from "./selection-mask-types.ts";
import { isFurnitureFinish, isFurnitureFinishMap } from "../3d/furniture-finish.ts";
import type { GeometryGuides } from "./geometry-lock";
import type { ImageRenderInput, RenderQuality } from "./types";
import type { RenderSnapshot } from "../3d/types";

// Résolution cible par palier de qualité (Mode Simple, étape 8) : exprimée en longueur du plus
// grand côté, pour préserver le ratio RÉEL de la capture (voir SceneCapture.tsx) plutôt que
// d'imposer un cadre fixe qui déformerait l'image de référence. "Aperçu" reste volontairement
// modeste (latence/coût), "Haute qualité" vise une image directement exploitable.
const LONG_EDGE_BY_QUALITY: Record<RenderQuality, number> = { preview: 1024, high: 1536 };

function targetDimensions(captureWidth: number, captureHeight: number, quality: RenderQuality): { width: number; height: number } {
  const longEdge = LONG_EDGE_BY_QUALITY[quality];
  const ratio = captureWidth >= captureHeight ? { width: longEdge, height: Math.round((longEdge * captureHeight) / captureWidth) } : { width: Math.round((longEdge * captureWidth) / captureHeight), height: longEdge };
  return ratio;
}

/** Assemble l'entrée du rendu à partir de la capture réelle de la caméra active et du
 *  RenderSnapshot déjà construit pour cette même vue (voir render-snapshot.ts, étape précédente) —
 *  fonction pure, ne fait aucun appel réseau. `captureWidth`/`captureHeight` sont les dimensions
 *  RÉELLES du canvas capturé (voir SceneCapture.tsx), jamais une valeur arbitraire : la résolution
 *  demandée au provider respecte toujours le ratio de ce qui a été effectivement vu par
 *  l'utilisateur. */
export function buildImageRenderInput(params: { selectionMask?: ImageRenderInput["selectionMask"]; geometryGuides?: GeometryGuides; referenceImage: string; captureWidth: number; captureHeight: number; snapshot: RenderSnapshot; quality: RenderQuality; finalPrompt?: string; instruction?: string; stagingId?: string }): ImageRenderInput {
  const { width, height } = targetDimensions(params.captureWidth, params.captureHeight, params.quality);
  return { ...(params.selectionMask ? { selectionMask: params.selectionMask } : {}), ...(params.finalPrompt !== undefined ? { finalPrompt: params.finalPrompt } : {}), ...(params.geometryGuides ? { geometryGuides: params.geometryGuides } : {}), referenceImage: params.referenceImage, snapshot: params.snapshot, quality: params.quality, width, height, ...(params.instruction ? { instruction: params.instruction } : {}), ...(params.stagingId ? { stagingId: params.stagingId } : {}) };
}

const isDataImageUrl = (value: unknown): value is string => typeof value === "string" && /^data:image\/(png|jpeg);base64,/.test(value);

/** Garde-fou d'entrée avant tout appel provider (voir ImageRenderService) : une forme structurée
 *  minimale, pas une revalidation complète du RenderSnapshot (déjà une donnée interne construite
 *  par l'application, jamais saisie librement par un formulaire). */
export function isValidImageRenderInput(value: unknown): value is ImageRenderInput {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Record<string, unknown>;
  if (candidate.selectionMask !== undefined && !isSelectionMask(candidate.selectionMask)) return false;
  if (!isDataImageUrl(candidate.referenceImage)) return false;
  if (candidate.quality !== "preview" && candidate.quality !== "high") return false;
  if (!Number.isInteger(candidate.width) || (candidate.width as number) <= 0) return false;
  if (!Number.isInteger(candidate.height) || (candidate.height as number) <= 0) return false;
  if (!candidate.snapshot || typeof candidate.snapshot !== "object") return false;
  const snapshot = candidate.snapshot as Record<string, unknown>;
  if (typeof snapshot.projectId !== "string" || !snapshot.camera || !Array.isArray(snapshot.visibleWalls) || !Array.isArray(snapshot.furnitureAssets) || typeof snapshot.materials !== "object" || typeof snapshot.roomMaterials !== "object") return false;
  if(snapshot.furnitureFinishes!==undefined&&!isFurnitureFinishMap(snapshot.furnitureFinishes))return false;
  if(snapshot.materialOverrides!==undefined&&(!snapshot.materialOverrides||typeof snapshot.materialOverrides!=="object"||Array.isArray(snapshot.materialOverrides)||!Object.values(snapshot.materialOverrides).every(isFurnitureFinish)))return false;
  if(snapshot.surfaceMaterials!==undefined&&(!snapshot.surfaceMaterials||typeof snapshot.surfaceMaterials!=="object"||Array.isArray(snapshot.surfaceMaterials)||!Object.values(snapshot.surfaceMaterials).every(v=>typeof v==='string'&&v.length<200)))return false;
  if (candidate.finalPrompt !== undefined && (typeof candidate.finalPrompt !== "string" || candidate.finalPrompt.length > 30000)) return false;
  if (candidate.instruction !== undefined && typeof candidate.instruction !== "string") return false;
  if (candidate.stagingId !== undefined && typeof candidate.stagingId !== "string") return false;
  return true;
}
