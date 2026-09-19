import type { ResolvedEntity } from "./types";
import type { PlanUnit } from "../../types";

// Décision produit (étape "UX d'édition 3D intuitive") : le Mode Simple est le défaut pour un
// particulier ou un vendeur ; le Mode Pro (identifiants internes, coordonnées, statuts/provenance)
// reste disponible pour un usage professionnel, jamais retiré.
export type SceneEditMode = "simple" | "pro";

export const TYPE_LABEL: Record<ResolvedEntity["entityType"], string> = { wall: "Mur", door: "Porte", window: "Fenêtre", opening: "Ouverture", room: "Pièce", furniture: "Mobilier", roof: "Toiture", exterior: "Extérieur", boundary: "Mur de clôture", "boundary-opening": "Ouverture de clôture", stair: "Escalier", surface: "Surface" };

// "À confirmer : 2,50 m — vous pouvez la corriger." (étape "FINITION DU WORKFLOW CORE", point 5 :
// libellé explicitement demandé) : formule volontairement identique pour la hauteur et l'épaisseur
// d'un mur, réutilisée aussi bien en Mode Simple qu'en Mode Pro — seule la présence des données
// techniques brutes (rows()) change entre les deux modes, jamais la mise en garde elle-même sur une
// valeur non lue sur le plan.
function formatEstimate(value: number | undefined, unit: PlanUnit): string | null {
  if (value === undefined) return null;
  const rounded = Math.round(value * 100) / 100;
  return `À confirmer : ${rounded} ${unit} — vous pouvez la corriger.`;
}

export interface EntityPanelView {
  title: string;
  // Mode Pro uniquement : liste technique complète (identifiant, coordonnées, statuts,
  // provenance...). Le compteur de nœuds recalculés (jargon moteur 3D) et les éditeurs eux-mêmes
  // sont gérés directement par mode dans EntityPropertiesPanel — showTechnicalDetails ne couvre
  // que la liste `rows()`, seul élément partagé entre plusieurs types d'entité.
  showTechnicalDetails: boolean;
  // null si la valeur est directement issue du plan (heightStatus/thicknessStatus "known") : pas
  // de mention "À confirmer" à afficher, dans aucun des deux modes.
  heightEstimateLabel: string | null;
  thicknessEstimateLabel: string | null;
}

export function buildEntityPanelView(entity: ResolvedEntity, mode: SceneEditMode): EntityPanelView {
  const isWall = entity.entityType === "wall";
  const heightEstimateLabel = isWall && entity.heightStatus !== undefined && entity.heightStatus !== "known" ? formatEstimate(entity.height, entity.unit) : null;
  const thicknessEstimateLabel = isWall && entity.thicknessStatus === "unknown" ? formatEstimate(entity.thickness, entity.unit) : null;
  return {
    title: entity.name ?? TYPE_LABEL[entity.entityType],
    showTechnicalDetails: mode === "pro",
    heightEstimateLabel,
    thicknessEstimateLabel,
  };
}
