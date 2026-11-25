import type { ArchitectureValidation } from "./shadow-validation.ts";
import type { GeometryGuides } from "./geometry-lock";
import type { RenderSnapshot } from "../3d/types";

// Abstraction du rendu photoréaliste (étape "ImageRenderProvider + premier rendu photoréaliste
// réel") : le reste de l'application ne dépend jamais directement de Gemini, FLUX, OpenRouter ou
// d'un autre fournisseur — uniquement de cette interface (voir image-render-provider.ts pour les
// implémentations réelles, injectées via getImageRenderProvider()).
export type RenderQuality = "preview" | "high";

/** Combine tout ce qu'un provider a besoin de connaître pour produire un rendu fidèle :
 *  `referenceImage` (capture exacte de la caméra active, voir SceneCapture.tsx) ancre la
 *  perspective/l'architecture/le mobilier réels ; `snapshot` reste la source structurée
 *  (caméra, environnement, lumière, matériaux, mobilier) décrite par des identifiants stables —
 *  jamais un objet Three.js. `instruction` est une note courte et FACULTATIVE de l'utilisateur
 *  (ex. « ambiance plus chaleureuse ») : elle ne remplace jamais la contrainte de fidélité
 *  architecturale (voir buildRenderInstruction dans render-instruction.ts). */
// `stagingId` (facultatif) : identifiant d'une mise en situation du catalogue (voir
// staging-catalog.ts, étape "FINITION RENDU + CLÉS API UTILISATEURS", point 4). Il décrit le
// CONTEXTE — environnement, végétation, ciel, lumière, ambiance — jamais le bâtiment lui-même.
export interface ImageRenderInput { selectionMask?: import("./selection-mask-types.ts").SelectionMask; timeoutMs?: number; geometryGuides?: GeometryGuides; referenceImage: string; snapshot: RenderSnapshot; quality: RenderQuality; width: number; height: number; finalPrompt?: string; instruction?: string; stagingId?: string; }

// costUsd (facultatif) : coût réel en dollars renvoyé par le fournisseur pour CET appel précis
// (voir OpenRouterImageRenderProvider, response.usage.cost) — jamais un tarif catalogue estimé.
// Absent si le fournisseur ne le communique pas ; jamais inventé.
export interface RenderGuideUsage { sentToProvider: Array<"rgb" | "depth" | "selection-mask">; nativeConditioning: Array<"depth">; validationOnly: Array<"depth" | "normals" | "segmentation">; }
export interface ImageRenderResult { timings?: Record<string, number>; guideUsage?: RenderGuideUsage; architectureValidation?: ArchitectureValidation; image: string; providerName?: string; model?: string; costUsd?: number; }

export interface ImageRenderProvider { render(input: ImageRenderInput): Promise<ImageRenderResult>; readonly providerName?: string; readonly model?: string; }

// RENDER_PERSONAL_KEY_MISSING : la source « Ma clé API » a été demandée alors qu'aucune clé
// personnelle utilisable n'existe pour cette capacité. Code distinct et volontairement explicite —
// c'est exactement le cas où il ne faut PAS retomber sur la clé plateforme (point 2).
export type RenderErrorCode = "RENDER_GEOMETRY_REJECTED" | "RENDER_GEOMETRY_UNVERIFIED" | "RENDER_INVALID_INPUT" | "RENDER_PROVIDER_NOT_CONFIGURED" | "RENDER_PROVIDER_FAILED" | "RENDER_PROVIDER_TIMEOUT" | "RENDER_INVALID_RESULT" | "RENDER_PERSONAL_KEY_MISSING";
