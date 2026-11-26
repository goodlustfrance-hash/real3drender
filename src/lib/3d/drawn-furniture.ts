// DU MOBILIER DESSINÉ AU MOBILIER POSÉ.
//
// cad-furniture.ts mesure sur le plan une table ronde, une chaise, une banquette : une position, une
// orientation, des dimensions. Ce module choisit le MODÈLE du catalogue qui les représente et le met
// aux dimensions mesurées. Rien n'est inventé sur l'emplacement ; le modèle, lui, est une
// proposition — c'est pourquoi chaque meuble est un placement ordinaire, que l'utilisateur déplace,
// remplace ou supprime comme ceux qu'il ajoute lui-même.
import type { ProjectPlan } from "../../types";
import type { FurnitureAssetRef, FurniturePlacement } from "./types";
import type { DrawnFurnitureKind } from "../cad/cad-furniture.ts";

/** Le modèle du catalogue retenu pour chaque nature de meuble, et sa hauteur d'usage. Une table de
 *  repas fait 75 cm : le seul modèle rond du catalogue est une table basse, mise à cette hauteur. */
const MODELS: Record<DrawnFurnitureKind, { assetId: string; fallbackId: string; height?: number; keepProportions?: boolean }> = {
  "round-table": { assetId: "asset-coffee-table-round-01", fallbackId: "asset-dining-table-placeholder", height: 0.75 },
  table: { assetId: "asset-dining-table-placeholder", fallbackId: "asset-dining-table-placeholder" },
  chair: { assetId: "asset-dining-chair-modern-01", fallbackId: "asset-chair-placeholder", keepProportions: true },
  armchair: { assetId: "asset-modern-armchair-01", fallbackId: "asset-armchair-placeholder", keepProportions: true },
  sofa: { assetId: "asset-sofa-leather-02", fallbackId: "asset-sofa-placeholder" },
  bed: { assetId: "asset-bed-placeholder", fallbackId: "asset-bed-placeholder" },
};

export const DRAWN_FURNITURE_PROVIDER = "cad-furniture";

/** Les placements proposés pour le mobilier dessiné d'un plan. Un meuble dont aucun modèle n'est au
 *  catalogue n'est pas posé. */
export function drawnFurniturePlacements(plan: Pick<ProjectPlan, "drawnFurniture"> | undefined, catalog: FurnitureAssetRef[]): FurniturePlacement[] {
  const drawn = plan?.drawnFurniture ?? [];
  if (drawn.length === 0) return [];
  const byId = new Map(catalog.map((asset) => [asset.id, asset] as const));
  return drawn.flatMap((item) => {
    const model = MODELS[item.kind];
    const asset = byId.get(model.assetId) ?? byId.get(model.fallbackId);
    const nominal = asset?.nominalDimensions;
    if (!asset || !nominal || !(nominal.width > 0) || !(nominal.depth > 0) || !(nominal.height > 0)) return [];
    // Un siège garde les proportions de son modèle, mis à l'échelle de sa largeur mesurée (dans la
    // limite du raisonnable) ; une table, une banquette ou un lit prend les dimensions mesurées.
    const uniform = Math.min(1.4, Math.max(0.7, item.width / Math.max(nominal.width, nominal.depth)));
    const scale = model.keepProportions
      ? { x: uniform, y: uniform, z: uniform }
      : { x: item.width / nominal.width, y: item.depth / nominal.depth, z: model.height ? model.height / nominal.height : 1 };
    if (![scale.x, scale.y, scale.z].every((value) => Number.isFinite(value) && value > 0.2 && value < 5)) return [];
    return [{
      entityId: `furniture-${item.id}`, entityType: "furniture" as const, assetId: asset.id,
      ...(item.levelId ? { levelId: item.levelId } : {}),
      transform: { position: { x: item.position.x, y: item.position.y, space: "plan" as const }, elevationZ: 0, rotationZ: item.rotationZ, scale },
      confidence: 0.6, provenance: { source: "imported" as const, provider: DRAWN_FURNITURE_PROVIDER },
    }];
  });
}
