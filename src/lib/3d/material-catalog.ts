import type { MaterialCategory, MaterialDefinition } from "./types";

export const MATERIAL_CATEGORIES: MaterialCategory[] = ["Peinture", "Bois", "Pierre", "Carrelage", "Premium", "Béton", "Métal", "Tissu", "Verre", "Extérieur"];

// Catalogue RÉELLEMENT disponible aujourd'hui. Chaque entrée texturée pointe vers des fichiers
// PRÉSENTS dans public/assets/textures/<slug>/ — jamais une référence à un fichier qui n'existe
// pas. Toutes les textures viennent d'ambientCG.com, publiées sous CC0 1.0 (domaine public, usage
// commercial libre, aucune attribution requise) ; voir MEDIA-SOURCES.md pour la liste complète.
//
// Étape "FINAL PRODUCT PASS" (points 13 et 14) : le catalogue passe de 20 à 44 matériaux et couvre
// enfin ce qui était demandé — parquets, marbres, zellige, terrazzo, onyx, travertin, brique,
// pavés, plusieurs formats de carrelage. Deux règles ont guidé la sélection :
//
//   1. CHAQUE MATÉRIAU EST NOMMÉ D'APRÈS CE QU'IL EST VRAIMENT. Les textures téléchargées ont été
//      inspectées une par une avant d'être nommées : un jeu vendu comme « travertin » qui s'avère
//      être un bois brut est nommé bois brut, pas travertin. Un catalogue qui ment sur ses matières
//      est pire qu'un catalogue plus court.
//   2. `baseColor` d'un matériau TEXTURÉ n'est plus qu'un repli (la couleur affichée si la texture
//      ne charge pas) : la couleur vient de la carte elle-même — voir customMaterial() dans
//      materials.ts, qui utilise un multiplicateur neutre dès qu'une carte de couleur existe.
//
// `tintable` marque les matériaux dont la COULEUR est un vrai paramètre utilisateur : les peintures
// (un aplat) et le zellige (une glaçure colorée sur un relief constant). Voir SurfaceMaterialOverride.
//
// Verre reste sans texture : un verre convaincant est une affaire de transparence et de réfraction,
// pas de carte couleur — une entrée texturée ici ne rendrait rien de crédible.

const t = (slug: string, repeat: { x: number; y: number }, extra: { ao?: boolean; metal?: boolean } = {}) => ({
  colorMapRef: `/assets/textures/${slug}/color.jpg`,
  normalMapRef: `/assets/textures/${slug}/normal.jpg`,
  roughnessMapRef: `/assets/textures/${slug}/roughness.jpg`,
  ...(extra.ao ? { aoMapRef: `/assets/textures/${slug}/ao.jpg` } : {}),
  ...(extra.metal ? { metalnessMapRef: `/assets/textures/${slug}/metalness.jpg` } : {}),
  repeat,
});

export const materialCatalog: MaterialDefinition[] = [
  { id: "roof-slate-003", name: "Ardoise de toiture", category: "Pierre", baseColor: "#41454b", roughness: 0.8, normalStrength: .6, textures: t("roof-slate-003", { x: .5, y: .5 }) },
  // Couvertures et bardages des façades choisis dans le tracé (voir plan-trace/facade-3d.ts) — textures CC0 ambientCG.
  { id: "roof-clay-tiles", name: "Tuiles terre cuite", category: "Pierre", baseColor: "#b0603f", roughness: 0.82, normalStrength: .7, textures: t("roof-clay-tiles", { x: .5, y: .5 }, { ao: true }) },
  { id: "wood-siding", name: "Bardage bois peint clair", category: "Bois", baseColor: "#e3d7a6", roughness: 0.78, tintable: true, textures: t("wood-siding", { x: 3, y: 2 }, { ao: true }) },
  // --- Peinture : aucune texture, la couleur EST le matériau. Toutes librement recolorables. ----
  { id: "paint-warm-white", name: "Blanc chaud", category: "Peinture", baseColor: "#f3ede2", roughness: 0.9, tintable: true },
  { id: "paint-pure-white", name: "Blanc pur", category: "Peinture", baseColor: "#fbfbf9", roughness: 0.92, tintable: true },
  { id: "paint-sage-green", name: "Vert sauge", category: "Peinture", baseColor: "#8ba888", roughness: 0.85, tintable: true },
  { id: "paint-terracotta", name: "Terracotta", category: "Peinture", baseColor: "#c07a52", roughness: 0.85, tintable: true },
  { id: "paint-slate-blue", name: "Bleu ardoise", category: "Peinture", baseColor: "#5c7188", roughness: 0.85, tintable: true },
  { id: "paint-charcoal", name: "Anthracite", category: "Peinture", baseColor: "#3c3f42", roughness: 0.8, tintable: true },
  { id: "paint-sand", name: "Sable", category: "Peinture", baseColor: "#d8c9a8", roughness: 0.88, tintable: true },
  { id: "paint-clay-pink", name: "Rose argile", category: "Peinture", baseColor: "#d3a898", roughness: 0.87, tintable: true },
  { id: "paint-deep-green", name: "Vert profond", category: "Peinture", baseColor: "#3f5a4a", roughness: 0.82, tintable: true },
  { id: "plaster-lime", name: "Enduit à la chaux", category: "Peinture", baseColor: "#e6e2dd", roughness: 0.95, normalStrength: .2, tintable: true, textures: t("enduit-001", { x: 3, y: 3 }) },

  // --- Bois : essences et parquets réels --------------------------------------------------------
  { id: "wood-oak-natural", name: "Chêne naturel", category: "Bois", baseColor: "#b3874f", roughness: 0.6, textures: t("wood-095", { x: 2, y: 2 }) },
  { id: "wood-oak-parquet", name: "Parquet chêne clair", category: "Bois", baseColor: "#c0a184", roughness: 0.55, textures: t("parquet-051", { x: 3, y: 3 }, { ao: true }) },
  { id: "wood-herringbone", name: "Parquet point de Hongrie", category: "Bois", baseColor: "#b08d6a", roughness: 0.5, textures: t("parquet-hongrie-057", { x: 3, y: 3 }, { ao: true }) },
  { id: "wood-rustic-plank", name: "Plancher ancien", category: "Bois", baseColor: "#7d5533", roughness: 0.72, textures: t("parquet-043", { x: 3, y: 3 }, { ao: true }) },
  { id: "wood-walnut", name: "Noyer", category: "Bois", baseColor: "#6b5544", roughness: 0.45, textures: t("wood-walnut-062", { x: 2, y: 2 }, { ao: true }) },
  { id: "wood-raw", name: "Bois brut", category: "Bois", baseColor: "#8a6a4f", roughness: 0.8, textures: t("bois-brut-005", { x: 2, y: 2 }, { ao: true }) },

  // --- Pierre -----------------------------------------------------------------------------------
  { id: "stone-travertine-light", name: "Travertin clair", category: "Pierre", baseColor: "#cbb391", roughness: 0.55, textures: t("travertin-008", { x: 2, y: 2 }, { ao: true }) },
  { id: "stone-natural-wall", name: "Pierre naturelle", category: "Pierre", baseColor: "#8e8b83", roughness: 0.85, textures: t("pierre-030", { x: 3, y: 3 }, { ao: true }) },
  { id: "stone-cladding-dark", name: "Parement pierre foncée", category: "Pierre", baseColor: "#5a5854", roughness: 0.8, textures: t("tile-large-093", { x: 3, y: 3 }, { ao: true }) },
  { id: "stone-brick", name: "Brique", category: "Pierre", baseColor: "#8f6a55", roughness: 0.88, textures: t("brique-094", { x: 3, y: 3 }, { ao: true }) },

  // --- Carrelage --------------------------------------------------------------------------------
  { id: "tile-ceramic-grey", name: "Carrelage gris", category: "Carrelage", baseColor: "#c7c9c8", roughness: 0.5, textures: t("tiles-141", { x: 4, y: 4 }) },
  { id: "tile-hex-decor", name: "Carreau de ciment", category: "Carrelage", baseColor: "#b39a6a", roughness: 0.42, textures: t("tile-hex-131", { x: 4, y: 4 }, { ao: true }) },
  { id: "tile-hex-black", name: "Mosaïque hexagonale noire", category: "Carrelage", baseColor: "#2e2e30", roughness: 0.38, textures: t("mosaique-hexa-072", { x: 5, y: 5 }, { ao: true }) },
  { id: "tile-large-stone", name: "Grand carreau pierre", category: "Carrelage", baseColor: "#b8b6b0", roughness: 0.52, textures: t("paves-131", { x: 3, y: 3 }, { ao: true }) },

  // --- Premium : les matières que le produit doit savoir montrer --------------------------------
  { id: "stone-marble-white", name: "Marbre blanc", category: "Premium", baseColor: "#e4e1d8", roughness: 0.32, textures: t("marble-012", { x: 2, y: 2 }) },
  { id: "marble-grey", name: "Marbre gris", category: "Premium", baseColor: "#9b9ea3", roughness: 0.3, textures: t("marble-016", { x: 2, y: 2 }) },
  { id: "marble-blue-vein", name: "Marbre veiné bleu", category: "Premium", baseColor: "#585f68", roughness: 0.28, textures: t("marble-023", { x: 2, y: 2 }) },
  { id: "marble-black-gold", name: "Marbre noir & or", category: "Premium", baseColor: "#241f1c", roughness: 0.25, textures: t("marbre-noir-006", { x: 2, y: 2 }) },
  { id: "onyx-honey", name: "Onyx", category: "Premium", baseColor: "#cbc3ab", roughness: 0.22, textures: t("onyx-004", { x: 1, y: 1 }) },
  { id: "terrazzo-classic", name: "Terrazzo", category: "Premium", baseColor: "#d5cec7", roughness: 0.4, textures: t("terrazzo-018", { x: 3, y: 3 }) },
  // Zellige : la glaçure colorée sur un relief de petits carreaux. `tintable` — c'est exactement le
  // cas d'usage du sélecteur de couleur du point 14 (blanc, sable, vert, bleu, terracotta…).
  { id: "zellige-glazed", name: "Zellige", category: "Premium", baseColor: "#ffffff", roughness: 0.2, tintable: true, textures: t("zellige-101", { x: 5, y: 5 }, { ao: true }) },

  // --- Béton / Métal / Tissu / Verre -------------------------------------------------------------
  { id: "concrete-raw", name: "Béton brut", category: "Béton", baseColor: "#a8a7a3", roughness: 0.92, textures: t("concrete-034", { x: 3, y: 3 }) },
  { id: "metal-brushed-steel", name: "Acier brossé", category: "Métal", baseColor: "#b7bcc0", roughness: 0.35, metallic: 0.85, textures: t("metal-063", { x: 3, y: 3 }, { metal: true }) },
  { id: "fabric-woven-natural", name: "Tissu tissé naturel", category: "Tissu", baseColor: "#c9bfae", roughness: 0.95, textures: t("fabric-061", { x: 4, y: 4 }, { ao: true }) },
  { id: "fabric-ribbed-dark", name: "Tissu côtelé foncé", category: "Tissu", baseColor: "#4c4c4e", roughness: 0.96, textures: t("tissu-079", { x: 4, y: 4 }) },
  { id: "glass-clear", name: "Verre clair", category: "Verre", baseColor: "#cfe0e6", roughness: 0.06, metallic: 0.02 },

  // --- Extérieur ---------------------------------------------------------------------------------
  // Gazons : `grass-001` remplace `grass-004` comme pelouse par défaut (étape "FINAL PRODUCT PASS").
  // Les deux jeux sont réels, mais Grass004 est une herbe rase très sombre et très jaune : appliquée
  // à un grand terrain elle donnait un jardin brun-noir. Grass001 est une pelouse dense et verte,
  // beaucoup plus proche de ce qu'un projet d'architecture veut montrer. Grass004 est conservé comme
  // « Gazon sec », ce qu'il est réellement.
  { id: "outdoor-grass-natural", name: "Gazon naturel", category: "Extérieur", baseColor: "#7c9a63", roughness: 0.97, textures: t("grass-001", { x: 8, y: 8 }, { ao: true }) },
  { id: "outdoor-grass-dense", name: "Gazon dense", category: "Extérieur", baseColor: "#6f9159", roughness: 0.97, textures: t("grass-001", { x: 14, y: 14 }, { ao: true }) },
  { id: "outdoor-grass-dry", name: "Gazon sec", category: "Extérieur", baseColor: "#9a9a63", roughness: 0.97, textures: t("grass-004", { x: 8, y: 8 }, { ao: true }) },
  { id: "outdoor-meadow", name: "Prairie", category: "Extérieur", baseColor: "#87996a", roughness: 0.97, textures: t("ground-037", { x: 6, y: 6 }, { ao: true }) },
  { id: "outdoor-gravel", name: "Gravier", category: "Extérieur", baseColor: "#b8b4ad", roughness: 0.95, textures: t("gravel-023", { x: 8, y: 8 }, { ao: true }) },
  { id: "outdoor-soil", name: "Terre", category: "Extérieur", baseColor: "#9d8465", roughness: 0.96, textures: t("terre-054", { x: 6, y: 6 }, { ao: true }) },
  { id: "outdoor-stone", name: "Pierre extérieure", category: "Extérieur", baseColor: "#8e8b83", roughness: 0.86, textures: t("pierre-030", { x: 4, y: 4 }, { ao: true }) },
  { id: "outdoor-deck-wood", name: "Bois de terrasse", category: "Extérieur", baseColor: "#a3855c", roughness: 0.8, textures: t("wood-095", { x: 5, y: 1 }) },
  { id: "outdoor-concrete", name: "Béton extérieur", category: "Extérieur", baseColor: "#9d9a94", roughness: 0.92, textures: t("concrete-034", { x: 4, y: 4 }) },
  { id: "outdoor-paving", name: "Dallage", category: "Extérieur", baseColor: "#b8b6b0", roughness: 0.68, textures: t("tiles-141", { x: 5, y: 5 }) },
  { id: "outdoor-cobblestone", name: "Pavés", category: "Extérieur", baseColor: "#9a9a8e", roughness: 0.88, textures: t("paves-131", { x: 5, y: 5 }, { ao: true }) },
  { id: "outdoor-travertine", name: "Travertin extérieur", category: "Extérieur", baseColor: "#cbb391", roughness: 0.62, textures: t("travertin-008", { x: 4, y: 4 }, { ao: true }) },
  // Route, parking, plage : textures CC0 ambientCG (Asphalt025C, Ground080).
  { id: "outdoor-asphalt", name: "Enrobé (route)", category: "Extérieur", baseColor: "#3b3c3e", roughness: 0.9, textures: t("asphalt-025", { x: 4, y: 4 }, { ao: true }) },
  { id: "outdoor-sand", name: "Sable (extérieur)", category: "Extérieur", baseColor: "#d9c290", roughness: 0.96, textures: t("sand-080", { x: 4, y: 4 }, { ao: true }) },
];

/** Revêtements de sol extérieur, dans l'ordre du catalogue — utilisés par le panneau Extérieur pour
 *  proposer directement un sol crédible sans passer par le sélecteur de matériaux complet. */
export function outdoorGroundMaterials(): MaterialDefinition[] { return materialCatalog.filter((material) => material.category === "Extérieur"); }

/** `true` pour un gazon ou une prairie : ce sont les SEULS revêtements que la saison teinte (voir
 *  season-catalog.ts, `groundTint`) — un dallage ou un gravier ne change pas de couleur entre l'été
 *  et l'hiver. */
export function isGrassMaterial(materialId: string | null | undefined): boolean {
  return typeof materialId === "string" && (materialId.startsWith("outdoor-grass") || materialId === "outdoor-meadow");
}

export function materialsByCategory(category: MaterialCategory): MaterialDefinition[] { return materialCatalog.filter((material) => material.category === category); }
export function findMaterialDefinition(id: string): MaterialDefinition | undefined { return materialCatalog.find((material) => material.id === id); }
