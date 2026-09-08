// Pont EXPLICITE entre CatalogProduct (fiche catalogue éditoriale) et les types consommés par le
// moteur 3D existant (AssetDefinition pour le panneau de sélection, FurnitureAssetRef pour le
// rendu réel via furnitureRenderPlan) — étape "PASSE PRODUCT CREDIBILITY / PRO", point 2 : "réutilise/
// étends l'architecture existante", jamais une fusion des deux concepts en un seul type, jamais un
// modèle 3D simulé pour un produit qui n'a qu'une photo (voir bridgeToFurnitureAssetRef : `null`
// sans fichier modèle réellement uploadé et validé, voir catalog-product-store.ts#saveModelFile).
import type { AssetCategory, AssetDefinition, FurnitureAssetRef, GltfAssetRef } from "../3d/types.ts";
import type { MaterialCategory, MaterialDefinition } from "../3d/types.ts";
import type { CatalogProduct, CatalogProductCategory } from "./catalog-product-types.ts";
import { CATALOG_MATERIAL_CATEGORIES } from "./catalog-product-types.ts";
import { catalogProductStore } from "./catalog-product-store.ts";
import { commonCatalogStore } from "./common-catalog-store.ts";
import { publicCommonCatalog, resolveCommonFurnitureRefs } from "./common-catalog-resolve.ts";
import type { ResolvedCommonAsset } from "./common-catalog-types.ts";
import { materialCatalog } from "../3d/material-catalog.ts";

const ASSET_CATEGORY_BY_PRODUCT_CATEGORY: Partial<Record<CatalogProductCategory, AssetCategory>> = {
  canape: "Canapés", fauteuil: "Fauteuils", table: "Tables", chaise: "Chaises",
  luminaire: "Luminaires", rangement: "Rangements", decoration: "Décoration",
  // Ticket « ASSETS IMPORTÉS → STUDIO » : sans ces deux entrées, un palmier (catégorie "plante") ou
  // un tapis importé produisait `null` — il était bien enregistré dans la bibliothèque, puis
  // introuvable dans le Studio. Le produit existait, il n'était simplement jamais plaçable.
  plante: "Plantes", tapis: "Tapis",
};
const MATERIAL_CATEGORY_BY_PRODUCT_CATEGORY: Partial<Record<CatalogProductCategory, MaterialCategory>> = {
  peinture: "Peinture", sol: "Bois", pierre: "Pierre", carrelage: "Carrelage",
};

function assetFileUrl(product: CatalogProduct, filename: string): string { return `/api/catalog/products/${product.id}/files/${encodeURIComponent(filename)}`; }

/** `null` si le produit ne représente pas un meuble plaçable (catégorie matériau/décor non
 *  reconnue) OU n'a pas de modèle 3D réellement uploadé et validé — jamais un placeholder inventé
 *  pour un produit qui n'a qu'une photo. */
export function bridgeToFurnitureAssetRef(product: CatalogProduct): GltfAssetRef | null {
  if (!product.files.model) return null;
  if (CATALOG_MATERIAL_CATEGORIES.includes(product.category)) return null;
  // OBJ (étape "PRO ARCHITECTURE IMPORTS ONLY") : accepté pour le viewer bâtiment autonome, mais
  // FurnitureMesh.tsx (placement en scène Plan Studio) ne charge que du glTF/GLB — jamais un
  // format annoncé plaçable qui échouerait silencieusement au rendu.
  if (product.files.model.format !== "glb" && product.files.model.format !== "gltf") return null;
  return {
    kind: "gltf", format: product.files.model.format, id: `catalog:${product.id}`, name: product.name,
    modelRef: assetFileUrl(product, product.files.model.file), category: ASSET_CATEGORY_BY_PRODUCT_CATEGORY[product.category],
    thumbnailRef: product.files.thumbnail ? assetFileUrl(product, product.files.thumbnail) : undefined,
    nominalDimensions: product.dimensions?.width && product.dimensions?.depth && product.dimensions?.height
      ? { width: product.dimensions.unit === "cm" ? product.dimensions.width / 100 : product.dimensions.width, depth: product.dimensions.unit === "cm" ? product.dimensions.depth / 100 : product.dimensions.depth, height: product.dimensions.unit === "cm" ? product.dimensions.height / 100 : product.dimensions.height }
      : undefined,
    brandId: product.brandId, manufacturer: product.manufacturer, sku: product.sku,
  };
}

/** Vue "catalogue" (panneau de sélection, AddFurniturePanel) — nécessite le MÊME modèle 3D réel
 *  qu'au rendu (bridgeToFurnitureAssetRef) : jamais une carte proposée dans le panneau qui,
 *  sélectionnée, ne pourrait pas réellement être rendue en scène. */
export function bridgeToAssetDefinition(product: CatalogProduct): AssetDefinition | null {
  const category = ASSET_CATEGORY_BY_PRODUCT_CATEGORY[product.category];
  if (!category || !product.files.model) return null;
  return { id: `catalog:${product.id}`, name: product.name, category, modelRef: assetFileUrl(product, product.files.model.file), thumbnailRef: product.files.thumbnail ? assetFileUrl(product, product.files.thumbnail) : undefined, brandId: product.brandId, manufacturer: product.manufacturer, sku: product.sku };
}

/** Un produit "matériau" (sol/peinture/pierre/carrelage) exploitable dans le sélecteur matériaux
 *  DÈS que sa définition couleur/rugosité est renseignée — aucun modèle 3D requis ici, une couleur
 *  unie suffit (même contrat que material-catalog.ts, aucune texture n'existe dans le projet). */
export function bridgeToMaterialDefinition(product: CatalogProduct): MaterialDefinition | null {
  const category = MATERIAL_CATEGORY_BY_PRODUCT_CATEGORY[product.category];
  if (!category || !product.materialDefinition?.baseColorHex) return null;
  return { id: `catalog:${product.id}`, name: product.name, category, baseColor: product.materialDefinition.baseColorHex, roughness: product.materialDefinition.roughness ?? 0.85 };
}

export interface DynamicCatalogSnapshot { definitions: AssetDefinition[]; refs: FurnitureAssetRef[]; materials: MaterialDefinition[]; common: ResolvedCommonAsset[]; }

/** Catalogue RÉELLEMENT fusionné (étape "CONSOLIDATION PRODUIT", points 16/17) :
 *  - `definitions` = la collection commune PUBLIÉE (surcharges d'administration appliquées, assets
 *    masqués/archivés exclus) + tout produit `published` d'un vendeur avec un modèle 3D réel — la
 *    liste que l'on PARCOURT ;
 *  - `refs` = TOUT le catalogue commun, statut compris, plus les produits vendeur — la liste que le
 *    moteur RÉSOUT. Un asset archivé disparaît donc des panneaux d'ajout sans jamais casser un
 *    projet qui l'utilise déjà.
 *  Jamais un produit en brouillon, jamais un produit sans fichier modèle réellement uploadé. */
/** `ownerId` (ticket « ASSETS IMPORTÉS → STUDIO ») : les produits PERSONNELS de cet utilisateur —
 *  quel que soit leur statut — sont ajoutés au catalogue qu'il reçoit. C'est la correction du défaut
 *  central de ce ticket : jusqu'ici seuls les produits `published` atteignaient le Studio, donc
 *  importer un objet dans « Mes produits » ne suffisait pas à pouvoir le poser dans sa propre
 *  scène — il fallait le PUBLIER, c'est-à-dire le rendre visible de tous dans /catalogue. Un objet
 *  personnel n'apparaît que dans la réponse de son propriétaire : il n'est jamais rendu public, et
 *  la déduplication empêche qu'un produit déjà publié y figure deux fois. */
export async function getDynamicCatalogSnapshot(ownerId?: string): Promise<DynamicCatalogSnapshot> {
  const [published, document, own] = await Promise.all([
    catalogProductStore.listPublished(),
    commonCatalogStore.read(),
    ownerId ? catalogProductStore.listByOwner(ownerId) : Promise.resolve([]),
  ]);
  const publishedIds = new Set(published.map((product) => product.id));
  const products = [...published, ...own.filter((product) => !publishedIds.has(product.id))];
  const refs = products.map(bridgeToFurnitureAssetRef).filter((ref): ref is GltfAssetRef => ref !== null);
  const definitions = products.map(bridgeToAssetDefinition).filter((def): def is AssetDefinition => def !== null);
  const materials = products.map(bridgeToMaterialDefinition).filter((mat): mat is MaterialDefinition => mat !== null);
  const common = publicCommonCatalog(document);
  return { definitions: [...common, ...definitions], refs: [...resolveCommonFurnitureRefs(document), ...refs], materials: [...materialCatalog, ...materials], common };
}
