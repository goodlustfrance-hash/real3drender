// Types purs (aucune dépendance next/*/node:fs), réutilisables côté serveur ET côté client (cartes
// produit, formulaires admin) — étape "PASSE PRODUCT CREDIBILITY / PRO", point 2. `CatalogProduct`
// reste un type de CATALOGUE (fiche produit éditoriale : nom, prix, marque, description) distinct
// d'AssetDefinition/MaterialDefinition (src/lib/3d/types.ts, types de RENDU consommés par le
// moteur 3D) — voir catalog-product-bridge.ts pour la conversion explicite entre les deux quand un
// produit est réellement exploitable dans Plan Studio, jamais une fusion des deux concepts en un
// seul type.
export type CatalogProductCategory =
  | "canape" | "fauteuil" | "table" | "chaise" | "luminaire" | "rangement"
  | "decoration" | "plante" | "tapis" | "sol" | "peinture" | "pierre" | "carrelage" | "autre";

export const CATALOG_PRODUCT_CATEGORIES: CatalogProductCategory[] = ["canape", "fauteuil", "table", "chaise", "luminaire", "rangement", "decoration", "plante", "tapis", "sol", "peinture", "pierre", "carrelage", "autre"];

export const CATALOG_PRODUCT_CATEGORY_LABELS: Record<CatalogProductCategory, string> = {
  canape: "Canapé", fauteuil: "Fauteuil", table: "Table", chaise: "Chaise", luminaire: "Luminaire",
  rangement: "Rangement", decoration: "Décoration", plante: "Plante", tapis: "Tapis", sol: "Sol",
  peinture: "Peinture", pierre: "Pierre", carrelage: "Carrelage", autre: "Autre objet / matière",
};

// Catégories qui représentent un MATÉRIAU (surface) plutôt qu'un objet posé dans la pièce — décide
// quelle intégration produit proposer (sélecteur matériaux vs FurniturePlacement), voir
// catalog-product-bridge.ts.
export const CATALOG_MATERIAL_CATEGORIES: CatalogProductCategory[] = ["sol", "peinture", "pierre", "carrelage"];

export type CatalogProductStatus = "draft" | "published" | "hidden";

export interface CatalogProductDimensions { width?: number; depth?: number; height?: number; unit?: "cm" | "m"; }
export interface CatalogProductVariant { id: string; name: string; color?: string; priceDelta?: number; }
/** Sous-ensemble volontairement restreint de MaterialDefinition (src/lib/3d/types.ts) : seule une
 *  couleur unie + une rugosité sont réellement exploitables aujourd'hui (aucune texture n'existe
 *  dans le projet, voir material-catalog.ts) — jamais un champ `textureRef` inventé ici. */
export interface CatalogProductMaterialDefinition { baseColorHex?: string; roughness?: number; }

export interface CatalogProductFiles { thumbnail?: string; gallery: string[]; model?: { file: string; format: "glb" | "gltf" | "obj" } }

export interface CatalogProduct {
  id: string;
  ownerId: string;
  brandId?: string;
  name: string;
  slug: string;
  category: CatalogProductCategory;
  description?: string;
  sku?: string;
  manufacturer?: string;
  dimensions?: CatalogProductDimensions;
  price?: number;
  currency?: string;
  productUrl?: string;
  files: CatalogProductFiles;
  materialDefinition?: CatalogProductMaterialDefinition;
  variants?: CatalogProductVariant[];
  tags?: string[];
  status: CatalogProductStatus;
  createdAt: string;
  updatedAt: string;
}

/** Vue publique (catalogue /catalogue, bibliothèque Studio) : CatalogProduct SANS `ownerId` — un
 *  vendeur n'a pas à révéler son userId interne à un visiteur du catalogue public. Utilisée aussi
 *  bien par l'API HTTP (catalog-product-handler.ts) que par la page serveur /catalogue, qui lit le
 *  store directement (même process, sans aller-retour HTTP) : les deux chemins doivent produire
 *  EXACTEMENT la même forme, jamais l'un plus riche que l'autre. */
export type PublicCatalogProduct = Omit<CatalogProduct, "ownerId">;

export function toPublicCatalogProduct(product: CatalogProduct): PublicCatalogProduct {
  const { id, brandId, name, slug, category, description, sku, manufacturer, dimensions, price, currency, productUrl, files, materialDefinition, variants, tags, status, createdAt, updatedAt } = product;
  return { id, brandId, name, slug, category, description, sku, manufacturer, dimensions, price, currency, productUrl, files, materialDefinition, variants, tags, status, createdAt, updatedAt };
}
