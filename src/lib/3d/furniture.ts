import type { PlanUnit } from "../../types";
import type { FurnitureAssetRef, FurnitureAssetVariant, FurniturePlacement, FurnitureRenderPlan, FurnitureScale, FurnitureTransform, FurnitureWorldTransform, GltfAssetRef, PlaceholderAssetRef, ResolvedFurnitureAsset } from "./types";
import { convertUnit, planToWorldCoordinate, toMeters } from "./coordinates.ts";

export const UNIFORM_SCALE: FurnitureScale = { x: 1, y: 1, z: 1 };

const positive = (value: number) => Number.isFinite(value) && value > 0;

export function furnitureScale(value: number | Partial<FurnitureScale> | undefined): FurnitureScale { if (value === undefined) return UNIFORM_SCALE; if (typeof value === "number") return { x: value, y: value, z: value }; return { x: value.x ?? 1, y: value.y ?? 1, z: value.z ?? 1 }; }

export function isFurnitureTransformValid(transform: FurnitureTransform | undefined | null): boolean { if (!transform) return false; const { position, elevationZ, rotationZ, scale } = transform; return Number.isFinite(position?.x) && Number.isFinite(position?.y) && Number.isFinite(elevationZ) && Number.isFinite(rotationZ) && positive(scale?.x) && positive(scale?.y) && positive(scale?.z); }

/** Repère métier (plan X, plan Y, élévation) vers repère Three.js (X, Y vertical, Z). */
export function furnitureWorldTransform(placement: FurniturePlacement, unit: PlanUnit = "m", levelElevationZ = 0): FurnitureWorldTransform {
  if (!isFurnitureTransformValid(placement.transform)) throw new RangeError("La transformation du meuble doit être finie et d'échelle strictement positive.");
  if (!Number.isFinite(levelElevationZ)) throw new RangeError("L'élévation du niveau doit être finie.");
  const { position, elevationZ, rotationZ, scale } = placement.transform;
  // `-0` normalisé en `0` : sans effet sur le rendu, mais la sortie d'une fonction pure
  // doit rester canonique (comparaisons, sérialisation, assertions).
  return { position: planToWorldCoordinate(position, unit, levelElevationZ + toMeters(elevationZ, unit)), rotationY: rotationZ === 0 ? 0 : -rotationZ, scale: { x: scale.x, y: scale.z, z: scale.y } };
}

/** Inverse exacte de furnitureWorldTransform : repère Three.js (manipulation directe au gizmo,
 *  voir FurnitureGizmo.tsx) vers repère métier (plan X, plan Y, élévation). `world.position` doit
 *  être la position LOCALE au groupe de niveau (celle que porte le `<group>` de FurnitureMesh),
 *  jamais une position monde absolue incluant l'élévation du niveau — exactement le même repère que
 *  celui produit par furnitureWorldTransform(placement, unit) sans troisième argument (0 par
 *  défaut), qui est la seule variante utilisée par le rendu (voir FurnitureMesh.tsx). */
export function furnitureTransformFromWorld(world: FurnitureWorldTransform, unit: PlanUnit = "m", levelElevationZ = 0): FurnitureTransform {
  if (!Number.isFinite(levelElevationZ)) throw new RangeError("L'élévation du niveau doit être finie.");
  const { position, rotationY, scale } = world;
  if (!Number.isFinite(position?.x) || !Number.isFinite(position?.y) || !Number.isFinite(position?.z)) throw new RangeError("La position monde doit être finie.");
  if (!Number.isFinite(rotationY)) throw new RangeError("La rotation monde doit être finie.");
  return {
    position: { x: convertUnit(position.x, "m", unit), y: convertUnit(position.z, "m", unit) },
    elevationZ: convertUnit(position.y - levelElevationZ, "m", unit),
    rotationZ: rotationY === 0 ? 0 : -rotationY,
    scale: { x: scale.x, y: scale.z, z: scale.y },
  };
}

export function findFurnitureAsset(catalog: FurnitureAssetRef[], assetId: string): FurnitureAssetRef | null { return catalog.find((asset) => asset.id === assetId) ?? null; }

export function isPlaceholderAsset(asset: FurnitureAssetRef): asset is PlaceholderAssetRef { return asset.kind === "placeholder"; }
export function isGltfAsset(asset: FurnitureAssetRef): asset is GltfAssetRef { return asset.kind === "gltf"; }

/** Aucun modèle externe n'est chargé : seules les références locales sont acceptées. */
export function isLocalModelRef(modelRef: string): boolean { return typeof modelRef === "string" && modelRef.length > 0 && !/^[a-z][a-z0-9+.-]*:\/\//i.test(modelRef) && !modelRef.startsWith("//"); }

/** Contrôle du point d'intégration : valide une entrée de catalogue avant qu'elle ne
 *  parte au rendu. Renvoie `null` si l'asset est exploitable, sinon la raison du refus. */
export function describeAssetRefProblem(asset: FurnitureAssetRef): string | null {
  if (!asset || typeof asset !== "object") return "asset absent";
  if (typeof asset.id !== "string" || asset.id.length === 0) return "identifiant manquant";
  if (typeof asset.name !== "string" || asset.name.length === 0) return "nom manquant";
  if (typeof asset.modelRef !== "string" || asset.modelRef.length === 0) return "référence de modèle manquante";
  if (!isLocalModelRef(asset.modelRef)) return "référence de modèle externe refusée";
  if (asset.kind === "gltf") { if (asset.format !== "glb" && asset.format !== "gltf") return "format GLTF inconnu"; if (!/\.(glb|gltf)$/i.test(asset.modelRef)) return "extension de fichier inattendue"; }
  if (asset.kind === "placeholder" && !asset.modelRef.startsWith("placeholder:")) return "référence placeholder inattendue";
  if (asset.thumbnailRef !== undefined && (typeof asset.thumbnailRef !== "string" || asset.thumbnailRef.length === 0 || !isLocalModelRef(asset.thumbnailRef))) return "référence de miniature invalide ou externe";
  if (asset.nominalDimensions && ![asset.nominalDimensions.width, asset.nominalDimensions.depth, asset.nominalDimensions.height].every((value) => Number.isFinite(value) && value > 0)) return "gabarit nominal invalide";
  if (asset.variants && asset.variants.some((variant) => typeof variant.id !== "string" || variant.id.length === 0 || typeof variant.name !== "string" || variant.name.length === 0)) return "variante invalide";
  if (!isSerializableAssetRef(asset)) return "asset non sérialisable";
  return null;
}

export function findAssetVariant(asset: FurnitureAssetRef, variantId: string | undefined): FurnitureAssetVariant | null { if (!variantId) return null; return asset.variants?.find((variant) => variant.id === variantId) ?? null; }

export function resolveFurnitureAsset(catalog: FurnitureAssetRef[], placement: FurniturePlacement): ResolvedFurnitureAsset { const asset = findFurnitureAsset(catalog, placement.assetId); if (!asset) return { placement, asset: null, reason: "asset introuvable dans le catalogue" }; if (!asset.modelRef) return { placement, asset: null, reason: "référence de modèle manquante" }; if (asset.kind === "gltf" && !isLocalModelRef(asset.modelRef)) return { placement, asset: null, reason: "référence de modèle externe refusée" }; return { placement, asset }; }

/** Décide, sans aucune dépendance Three.js, ce que le renderer doit produire.
 *  C'est le cœur testable du chemin GLTF, même sans fichier GLTF réel. */
export function furnitureRenderPlan(catalog: FurnitureAssetRef[], placement: FurniturePlacement): FurnitureRenderPlan {
  const { asset, reason } = resolveFurnitureAsset(catalog, placement);
  if (!asset) return { mode: "missing", reason: reason ?? "asset indisponible" };
  if (isGltfAsset(asset)) return { mode: "gltf", asset, url: asset.modelRef, fallbackDimensions: asset.nominalDimensions };
  return { mode: "placeholder", asset, dimensions: asset.nominalDimensions, anchor: asset.nominalDimensions === undefined };
}

export function furnitureForLevel(furniture: FurniturePlacement[], levelId: string): FurniturePlacement[] { return furniture.filter((item) => !item.levelId || item.levelId === levelId); }

/** Vrai contrôle de sérialisabilité : un aller-retour JSON ne suffit pas, il supprime
 *  symétriquement les valeurs non sérialisables imbriquées et les rend indétectables. */
function isJsonValue(value: unknown): boolean {
  if (value === null) return true;
  const kind = typeof value;
  if (kind === "string" || kind === "boolean") return true;
  if (kind === "number") return Number.isFinite(value);
  if (Array.isArray(value)) return value.every(isJsonValue);
  if (kind === "object") { const prototype = Object.getPrototypeOf(value); if (prototype !== Object.prototype && prototype !== null) return false; return Object.values(value as Record<string, unknown>).every(isJsonValue); }
  return false;
}

export function isSerializableAssetRef(asset: FurnitureAssetRef): boolean { if (!asset || typeof asset !== "object") return false; if (typeof asset.id !== "string" || asset.id.length === 0) return false; if (typeof asset.modelRef !== "string" || asset.modelRef.length === 0) return false; return isJsonValue(asset); }
