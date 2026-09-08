import type { DesignVariant } from "../3d/types";

// Abstraction d'Imagine (V1), indépendante du provider de rendu image (image-render-provider.ts)
// ET de l'analyse de plan (plan-analysis-provider.ts) — le reste de l'application ne dépend jamais
// directement d'un fournisseur LLM particulier, uniquement de cette interface (voir
// design-suggestion-provider.ts pour la résolution réelle, et tests/helpers pour le fournisseur de
// test, jamais utilisé en production).

/** Catalogue RÉELLEMENT disponible aujourd'hui, dans une forme minimale destinée au prompt — le
 *  fournisseur ne doit connaître QUE ce que l'utilisateur peut réellement obtenir (voir
 *  design-variant.ts, validateDesignVariantAgainstCatalog) : jamais un identifiant qu'il pourrait
 *  proposer sans qu'il existe vraiment. */
export interface DesignSuggestionMaterialOption { id: string; name: string; category: string; }
export interface DesignSuggestionFurnitureOption { id: string; name: string; category: string; variants: Array<{ id: string; name: string }>; }
export interface DesignSuggestionPresetOption { id: string; name: string; }
export interface DesignSuggestionExistingFurniture { entityId: string; assetId: string; variants: Array<{ id: string; name: string }>; }

export interface DesignSuggestionCatalog {
  wallMaterials: DesignSuggestionMaterialOption[];
  roomMaterials: DesignSuggestionMaterialOption[];
  furnitureAssets: DesignSuggestionFurnitureOption[];
  lightingPresets: DesignSuggestionPresetOption[];
  environmentPresets: DesignSuggestionPresetOption[];
  existingFurniture: DesignSuggestionExistingFurniture[];
  wallIds: string[];
}

/** Tout ce qu'un fournisseur reçoit pour UNE pièce : jamais le ProjectPlan complet, jamais murs/
 *  portes/fenêtres/dimensions/caméra (Imagine ne propose jamais l'architecture, voir le
 *  rapport d'étape) — uniquement l'identité de la pièce et le catalogue réellement disponible. */
export interface DesignSuggestionRoom { roomId: string; roomName: string; roomType: string; estimatedArea?: number; }
export interface DesignSuggestionInput { room: DesignSuggestionRoom; catalog: DesignSuggestionCatalog; prompt: string; count: number; }

export type DesignSuggestionErrorCode = "DESIGN_INVALID_INPUT" | "DESIGN_PROVIDER_NOT_CONFIGURED" | "DESIGN_PROVIDER_FAILED" | "DESIGN_PROVIDER_TIMEOUT" | "DESIGN_INVALID_RESULT";

export interface DesignSuggestionProvider { generate(input: DesignSuggestionInput): Promise<DesignVariant[]>; readonly providerName?: string; readonly model?: string; }
