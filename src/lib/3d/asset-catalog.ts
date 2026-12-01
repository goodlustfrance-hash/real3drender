import type { AssetCategory, AssetDefinition, FurnitureAssetRef } from "./types";
import { demoFurnitureCatalog } from "./furniture-catalog.ts";

// 13 catégories (étape "MASTER PRODUCT PASS", point 8 : bibliothèque de départ étendue) — chacune
// a AU MOINS une entrée réelle dans demoFurnitureCatalog (voir CATEGORY_BY_ASSET_ID ci-dessous et
// assetCountByCategory), jamais une catégorie affichée vide par anticipation.
// « Électroménager » et « Salle de bain » s'ajoutent avec les collections générique et Kenney.
export const ASSET_CATEGORIES: AssetCategory[] = ["Canapés", "Fauteuils", "Tables", "Chaises", "Lits", "Rangements", "Bureaux", "Luminaires", "Tapis", "Plantes", "Décoration", "Cuisine", "Électroménager", "Salle de bain", "Extérieur"];

// Catégorie du catalogue générique (AssetDefinition) déduite des assets placeholder du catalogue
// (voir furniture-catalog.ts) — jamais une nouvelle propriété ajoutée à FurnitureAssetRef, dont le
// champ `category` existant reste du texte libre non structuré.
const CATEGORY_BY_ASSET_ID: Partial<Record<string, AssetCategory>> = {
  // Collection contemporaine (étape "AUTHORING 3D + BIBLIOTHÈQUE PRO", point 3) — 15 modèles GLTF
  // réels, en tête de catalogue.
  "asset-sofa-leather-02": "Canapés",
  "asset-modular-bench-01": "Canapés",
  "asset-modern-armchair-01": "Fauteuils",
  "asset-lounge-chair-midcentury-01": "Fauteuils",
  "asset-modern-coffee-table-01": "Tables",
  "asset-coffee-table-round-01": "Tables",
  "asset-side-table-minimal-01": "Tables",
  "asset-dining-chair-modern-01": "Chaises",
  "asset-modern-cabinet-01": "Rangements",
  "asset-shelves-contemporary-01": "Rangements",
  "asset-drawer-cabinet-modern-01": "Rangements",
  "asset-pendant-lamp-modern-01": "Luminaires",
  "asset-plant-calathea-01": "Plantes",
  "asset-ceramic-vase-modern-01": "Décoration",
  "asset-outdoor-table-set-01": "Extérieur",
  "asset-sofa-placeholder": "Canapés",
  "asset-bed-placeholder": "Lits",
  "asset-table-placeholder": "Tables",
  "asset-armchair-placeholder": "Fauteuils",
  "asset-dining-table-placeholder": "Tables",
  "asset-chair-placeholder": "Chaises",
  "asset-bookshelf-placeholder": "Rangements",
  "asset-sideboard-placeholder": "Rangements",
  "asset-desk-placeholder": "Bureaux",
  "asset-pendant-light-placeholder": "Luminaires",
  "asset-floor-lamp-placeholder": "Luminaires",
  "asset-rug-placeholder": "Tapis",
  "asset-plant-placeholder": "Plantes",
  "asset-vase-placeholder": "Décoration",
  "asset-mirror-placeholder": "Décoration",
  "asset-kitchen-island-placeholder": "Cuisine",
  "asset-outdoor-lounger-placeholder": "Extérieur",
  // 12 modèles GLTF réels (étape "LAST FUNCTIONAL GAP", point 1 — voir furniture-catalog.ts et
  // public/models/MODEL-SOURCES.md).
  "asset-sofa-01": "Canapés",
  "asset-armchair-01": "Fauteuils",
  "asset-coffee-table-01": "Tables",
  "asset-school-chair-01": "Chaises",
  "asset-bed-frame-01": "Lits",
  "asset-school-desk-01": "Bureaux",
  "asset-shelf-01": "Rangements",
  "asset-desk-lamp-01": "Luminaires",
  "asset-potted-plant-04": "Plantes",
  "asset-ceramic-vase-01": "Décoration",
  "asset-electric-stove-01": "Cuisine",
  "asset-folding-stool-01": "Extérieur",
  // Compléments de l'étape "FINAL PRODUCT PASS" (point 9).
  "asset-sofa-classic-01": "Canapés",
  "asset-bar-stool-round-01": "Cuisine",
  "asset-stool-wood-01": "Chaises",
  "asset-nightstand-classic-01": "Lits",
  "asset-chandelier-02": "Luminaires",
  "asset-mirror-ornate-01": "Décoration",
  "asset-outdoor-bench-painted-01": "Extérieur",
  // Collection Real3DRender Premium (étape "CONSOLIDATION PRODUIT", points 19-20) — 27 modèles
  // glTF CC0 supplémentaires, dont toute la végétation et le paysagisme réels.
  "asset-ottoman-01": "Fauteuils",
  "asset-side-table-wood-01": "Tables",
  "asset-modern-coffee-table-02": "Tables",
  "asset-dining-chair-leather-01": "Chaises",
  "asset-ceiling-lamp-modern-01": "Luminaires",
  "asset-outdoor-bench-modular-01": "Extérieur",
  "asset-outdoor-fire-pit-01": "Extérieur",
  "asset-planter-pot-clay-01": "Extérieur",
  "asset-planter-box-01": "Extérieur",
  "asset-tree-quiver-01": "Plantes",
  "asset-tree-pine-small-01": "Plantes",
  "asset-shrub-01": "Plantes",
  "asset-shrub-02": "Plantes",
  "asset-shrub-03": "Plantes",
  "asset-shrub-04": "Plantes",
  "asset-shrub-rooibos-01": "Plantes",
  "asset-grass-tuft-01": "Plantes",
  "asset-grass-tuft-02": "Plantes",
  "asset-rock-boulder-01": "Extérieur",
  "asset-rock-07": "Extérieur",
  "asset-rock-stone-01": "Extérieur",
  "asset-potted-plant-01": "Plantes",
  "asset-potted-plant-02": "Plantes",
  "asset-plant-pachira-01": "Plantes",
  "asset-plant-anthurium-01": "Plantes",
  "asset-plant-fern-01": "Plantes",
  "asset-plant-celandine-01": "Plantes",
};

// manufacturer/sku/brandId/productId/thumbnailRef (Phase 4 — Asset & Material Foundation) :
// copiés depuis FurnitureAssetRef quand ils existent réellement (les 12 modèles GLTF portent
// `manufacturer: "Poly Haven (CC0)"` et un vrai `thumbnailRef`, voir furniture-catalog.ts) —
// toujours undefined pour les 17 placeholders, jamais une valeur inventée.
// LES COLLECTIONS AJOUTÉES PAR LOTS (générique, Poly Haven, Kenney) portent une catégorie en texte
// libre (« assise », « couchage », « salle de bain »…). Elles n'étaient rangées dans aucune catégorie
// du Studio, et donc absentes de « Ajouter du mobilier » : seul l'éditeur de tracé les montrait. La
// catégorie se déduit de ce texte, et du nom quand le texte ne suffit pas (une « assise » est un
// canapé, un fauteuil ou une chaise).
function categoryFromText(asset: FurnitureAssetRef): AssetCategory | undefined {
  const name = asset.name.toLowerCase(), family = (asset.category ?? "").toLowerCase();
  if (/lampadaire|lampe|lustre|suspension|applique/.test(name)) return "Luminaires";
  if (/^tapis/.test(name)) return "Tapis";
  switch (family) {
    case "assise": return /canapé|banquette|sofa/.test(name) ? "Canapés" : /fauteuil/.test(name) ? "Fauteuils" : "Chaises";
    case "table": return "Tables";
    case "couchage": return "Lits";
    case "rangement": return "Rangements";
    case "bureau": return "Bureaux";
    case "eclairage": return "Luminaires";
    case "plante": return "Plantes";
    case "decoration": return "Décoration";
    case "cuisine": return /réfrigérateur|lave-|four|cuisinière|micro-ondes/.test(name) ? "Électroménager" : "Cuisine";
    case "electromenager": return "Électroménager";
    case "salle de bain": return "Salle de bain";
    case "exterieur": return "Extérieur";
    default: return undefined;
  }
}

function toAssetDefinition(asset: FurnitureAssetRef): AssetDefinition | null {
  const category = CATEGORY_BY_ASSET_ID[asset.id] ?? (asset.metadata?.kitchenKind ? "Cuisine" : undefined) ?? (asset.kind === "gltf" ? categoryFromText(asset) : undefined);
  if (!category) return null;
  return { id: asset.id, name: asset.name, category, modelRef: asset.modelRef, thumbnailRef: asset.thumbnailRef, defaultDimensions: asset.nominalDimensions, brandId: asset.brandId, productId: asset.productId, manufacturer: asset.manufacturer, sku: asset.sku, ...(typeof asset.metadata?.style === "string" ? { style: asset.metadata.style } : {}), ...(asset.metadata?.premium === true ? { premium: true } : {}), ...(asset.metadata?.retired === true ? { retired: true } : {}) };
}

// Catalogue RÉELLEMENT disponible aujourd'hui : dérivé de demoFurnitureCatalog (source unique,
// jamais dupliquée) plutôt que d'une nouvelle liste maintenue en parallèle. 29 entrées au total : 17
// placeholders (boîte colorée + étiquette) + 12 modèles GLTF réels (CC0 Poly Haven, voir
// public/models/MODEL-SOURCES.md) — chacune des 13 catégories a au moins un asset réel.
// Ordre d'affichage (étape "AUTHORING 3D + BIBLIOTHÈQUE PRO", point 3) : la collection
// contemporaine d'abord, puis les autres modèles 3D réels, puis les placeholders. Le critère est la
// donnée RÉELLE de l'asset (`metadata.style`, renseigné uniquement sur les modèles effectivement
// contemporains — voir furniture-catalog.ts) et la présence d'un vrai modèle GLTF, jamais une liste
// d'identifiants privilégiés maintenue à la main. Le tri est appliqué ici, sur le catalogue DÉRIVÉ
// que consomme l'interface : `demoFurnitureCatalog` garde son ordre d'origine pour le moteur.
function displayRank(asset: FurnitureAssetRef): number {
  // La collection Premium (étape "CONSOLIDATION PRODUIT", point 19) passe devant tout le reste :
  // ce sont les modèles réellement sélectionnés, vérifiés et mesurés. Un asset `retired` (point
  // 18 : daté, scolaire, victorien) descend en dernier — il reste dans le catalogue de code parce
  // que des projets l'utilisent peut-être, mais son statut par défaut est "archivé" (voir
  // common-catalog-resolve.ts) : il ne s'affiche plus dans la bibliothèque.
  if (asset.metadata?.retired === true) return 3;
  if (asset.metadata?.premium === true) return 0;
  if (asset.metadata?.style === "contemporain") return 1;
  return asset.kind === "gltf" ? 2 : 2.5;
}

export const assetCatalog: AssetDefinition[] = demoFurnitureCatalog
  .map((asset) => ({ asset, definition: toAssetDefinition(asset) }))
  .filter((entry): entry is { asset: FurnitureAssetRef; definition: AssetDefinition } => entry.definition !== null)
  .sort((a, b) => displayRank(a.asset) - displayRank(b.asset))
  .map((entry) => entry.definition);

export function assetsByCategory(category: AssetCategory): AssetDefinition[] { return assetCatalog.filter((asset) => asset.category === category); }
export function findAssetDefinition(id: string): AssetDefinition | undefined { return assetCatalog.find((asset) => asset.id === id); }

// Format personnalisé du glisser-déposer catalogue -> scène (Smart Placement + Duplication +
// Replace, catalogue visuel) : un simple identifiant de texte, jamais une charge sérialisée
// complexe — le drop ne fait que retrouver l'AssetDefinition via findAssetDefinition, exactement
// comme un clic sur "Ajouter" (voir Real3DScene.tsx, handleAssetDrop).
export const ASSET_DRAG_FORMAT = "application/x-real3drender-asset-id";

/** Recherche + filtre catégorie du catalogue visuel, en une seule fonction pure et testable sans
 *  React (voir AddFurniturePanel.tsx). `category: null` signifie "Toutes les catégories" — pas
 *  "aucun résultat". La recherche porte sur les seuls champs RÉELLEMENT renseignés par le
 *  catalogue (nom, catégorie, fabricant, référence) : jamais un champ vide comparé à la légère. */
export function filterAssets(assets: AssetDefinition[], options: { category?: AssetCategory | null; query?: string; style?: string | null; modelsOnly?: boolean }): AssetDefinition[] {
  const category = options.category ?? null;
  const style = options.style ?? null;
  const query = (options.query ?? "").trim().toLowerCase();
  return assets.filter((asset) => {
    if (category && asset.category !== category) return false;
    // `style` et `modelsOnly` (étape "PASSE CIBLÉE STUDIO 3D", point 8) filtrent sur des données
    // RÉELLES de l'asset — son style déclaré, et la présence d'un vrai modèle 3D (thumbnailRef
    // n'existe que pour les modèles réellement livrés, jamais pour un placeholder).
    if (style && asset.style !== style) return false;
    if (options.modelsOnly && !asset.thumbnailRef) return false;
    if (!query) return true;
    return [asset.name, asset.category, asset.manufacturer, asset.sku].some((field) => field?.toLowerCase().includes(query));
  });
}

/** Styles RÉELLEMENT présents dans le catalogue, sans doublon — jamais une liste codée en dur qui
 *  proposerait un style dont aucun modèle ne relève. */
export function assetStyles(assets: AssetDefinition[]): string[] {
  return Array.from(new Set(assets.map((asset) => asset.style).filter((value): value is string => typeof value === "string" && value.length > 0))).sort();
}

/** Nombre d'entrées par catégorie, pour afficher les 8 catégories du catalogue (voir
 *  ASSET_CATEGORIES) même celles encore vides — le catalogue doit rester visiblement prêt à
 *  accueillir de futurs vendeurs/collections sans qu'une catégorie vide ne disparaisse de l'UI. */
export function assetCountByCategory(): Record<AssetCategory, number> {
  const counts = Object.fromEntries(ASSET_CATEGORIES.map((category) => [category, 0])) as Record<AssetCategory, number>;
  for (const asset of assetCatalog) counts[asset.category] += 1;
  return counts;
}
