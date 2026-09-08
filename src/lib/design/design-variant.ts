import type { DesignVariant } from "../3d/types";
import type { DesignSuggestionInput } from "./types";

const isNonEmptyString = (value: unknown): value is string => typeof value === "string" && value.length > 0;
const isStringRecord = (value: unknown): value is Record<string, string> => !!value && typeof value === "object" && !Array.isArray(value) && Object.values(value).every((entry) => isNonEmptyString(entry));

/** Validation STRUCTURELLE d'une DesignVariant (forme des champs uniquement, jamais son sens
 *  métier) — même rôle que isSceneEdits/isCameraPreset (scene-edits.ts) : un fournisseur IA peut
 *  renvoyer n'importe quoi, jamais fait confiance sans vérification avant de toucher au reste de
 *  l'application. Ne vérifie PAS que les identifiants existent réellement dans le catalogue : voir
 *  validateDesignVariantAgainstCatalog ci-dessous pour cette seconde étape, obligatoire elle aussi. */
export function isDesignVariantShape(value: unknown): value is DesignVariant {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Record<string, unknown>;
  if (!isNonEmptyString(candidate.id) || !isNonEmptyString(candidate.name) || !isNonEmptyString(candidate.summary)) return false;
  if (!isNonEmptyString(candidate.roomId) || typeof candidate.sourcePrompt !== "string") return false;
  if (!isStringRecord(candidate.wallMaterials)) return false;
  if (candidate.roomMaterial !== null && !isNonEmptyString(candidate.roomMaterial)) return false;
  if (!Array.isArray(candidate.furnitureSuggestions)) return false;
  const validSuggestions = candidate.furnitureSuggestions.every((item) => {
    if (!item || typeof item !== "object") return false;
    const suggestion = item as Record<string, unknown>;
    if (!isNonEmptyString(suggestion.assetId)) return false;
    if (suggestion.variantId !== undefined && !isNonEmptyString(suggestion.variantId)) return false;
    return true;
  });
  if (!validSuggestions) return false;
  if (!isStringRecord(candidate.furnitureVariants)) return false;
  if (candidate.lightingPresetId !== null && !isNonEmptyString(candidate.lightingPresetId)) return false;
  if (candidate.environmentId !== null && !isNonEmptyString(candidate.environmentId)) return false;
  if (!isNonEmptyString(candidate.createdAt)) return false;
  return true;
}

/** Validation MÉTIER, la seule qui empêche vraiment un assetId/materialId inventé de circuler
 *  (voir l'étape : "il ne doit jamais proposer un assetId ou materialId qui n'existe pas") : chaque
 *  référence de la variante est comparée au SNAPSHOT de catalogue transmis au fournisseur pour CET
 *  appel précis (DesignSuggestionInput.catalog) — jamais un catalogue global recalculé après coup,
 *  qui pourrait diverger de ce que le fournisseur a réellement vu. `roomId` doit correspondre à la
 *  pièce demandée : une variante qui déciderait seule de cibler une autre pièce n'est jamais
 *  acceptée. Renvoie la raison du rejet, ou `null` si la variante est exploitable. */
export function validateDesignVariantAgainstCatalog(variant: DesignVariant, input: DesignSuggestionInput): string | null {
  if (variant.roomId !== input.room.roomId) return "la variante ne cible pas la pièce demandée";
  for (const [wallId, materialId] of Object.entries(variant.wallMaterials)) {
    if (!input.catalog.wallIds.includes(wallId)) return `mur inconnu proposé : ${wallId}`;
    if (!input.catalog.wallMaterials.some((material) => material.id === materialId)) return `matériau de mur inconnu proposé : ${materialId}`;
  }
  if (variant.roomMaterial !== null && !input.catalog.roomMaterials.some((material) => material.id === variant.roomMaterial)) return `matériau de sol inconnu proposé : ${variant.roomMaterial}`;
  for (const suggestion of variant.furnitureSuggestions) {
    const asset = input.catalog.furnitureAssets.find((candidate) => candidate.id === suggestion.assetId);
    if (!asset) return `meuble inconnu proposé : ${suggestion.assetId}`;
    if (suggestion.variantId !== undefined && !asset.variants.some((candidate) => candidate.id === suggestion.variantId)) return `variante de meuble inconnue proposée : ${suggestion.variantId}`;
  }
  for (const [entityId, variantId] of Object.entries(variant.furnitureVariants)) {
    const existing = input.catalog.existingFurniture.find((candidate) => candidate.entityId === entityId);
    if (!existing) return `meuble existant inconnu proposé : ${entityId}`;
    if (!existing.variants.some((candidate) => candidate.id === variantId)) return `variante inconnue proposée pour ${entityId} : ${variantId}`;
  }
  if (variant.lightingPresetId !== null && !input.catalog.lightingPresets.some((preset) => preset.id === variant.lightingPresetId)) return `preset de lumière inconnu proposé : ${variant.lightingPresetId}`;
  if (variant.environmentId !== null && !input.catalog.environmentPresets.some((preset) => preset.id === variant.environmentId)) return `preset d'environnement inconnu proposé : ${variant.environmentId}`;
  return null;
}
