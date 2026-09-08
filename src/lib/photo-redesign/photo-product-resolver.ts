// Résolution SERVEUR des produits sélectionnés dans le Photo Studio (étape "CONSOLIDATION
// PRODUIT", point 12 : "les images produits doivent être RÉELLEMENT envoyées au provider comme
// image de référence"). Le client n'envoie que des RÉFÉRENCES (source + id, voir
// photo-product-selection.ts) : c'est ici, et seulement ici, que l'image réelle du produit est lue
// sur disque et encodée. Conséquences voulues :
//  - un client ne peut pas faire passer une image arbitraire pour "le canapé du catalogue" ;
//  - la propriété est vérifiée pour un produit vendeur (jamais le produit d'un autre compte, sauf
//    s'il est publié — auquel cas il est déjà public dans /catalogue) ;
//  - le nom et la catégorie transmis au fournisseur sont ceux RÉELLEMENT enregistrés, jamais ceux
//    qu'un client prétendrait.
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { PhotoProductReference } from "./types.ts";
import type { PhotoProductSelection } from "./photo-product-selection.ts";
import { commonCatalogStore } from "../catalog/common-catalog-store.ts";
import { resolveCommonCatalog } from "../catalog/common-catalog-resolve.ts";
import { catalogProductStore } from "../catalog/catalog-product-store.ts";
import { CATALOG_PRODUCT_CATEGORY_LABELS } from "../catalog/catalog-product-types.ts";

const MIME_BY_EXTENSION: Record<string, string> = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp" };

function toDataUri(bytes: Buffer, mimeType: string): string { return `data:${mimeType};base64,${bytes.toString("base64")}`; }

/** Lecture d'une miniature d'asset commun, quelle que soit son origine : un fichier livré dans
 *  public/ (assets du code) ou un fichier téléversé depuis l'administration (voir
 *  common-catalog-store.ts). Aucun chemin arbitraire n'est accepté : seules ces deux formes
 *  connues, produites par le catalogue lui-même, sont reconnues. */
async function readCommonThumbnail(assetId: string, thumbnailRef: string): Promise<string | null> {
  const uploaded = /^\/api\/catalog\/common\/([^/]+)\/files\/([^/]+)$/.exec(thumbnailRef);
  if (uploaded) {
    const file = await commonCatalogStore.readFile(decodeURIComponent(uploaded[1]), decodeURIComponent(uploaded[2]));
    return file ? toDataUri(file.bytes, file.mimeType) : null;
  }
  if (!thumbnailRef.startsWith("/assets/thumbnails/") || thumbnailRef.includes("..")) return null;
  const extension = thumbnailRef.split(".").pop()?.toLowerCase() ?? "";
  const mimeType = MIME_BY_EXTENSION[extension];
  if (!mimeType) return null;
  try {
    return toDataUri(await readFile(join(process.cwd(), "public", thumbnailRef)), mimeType);
  } catch {
    void assetId;
    return null;
  }
}

/** Résout les sélections en références produit COMPLÈTES (image réelle + nom + catégorie). Une
 *  sélection qui ne peut pas être résolue (asset inconnu, produit d'un autre compte non publié,
 *  produit sans image) est simplement ABSENTE du résultat : la génération part alors des produits
 *  réellement disponibles, jamais d'un produit fantôme dont l'image manquerait. L'appelant
 *  (photo-redesign-handler.ts) compare les deux longueurs et le signale honnêtement. */
export async function resolvePhotoProducts(selections: PhotoProductSelection[], userId: string): Promise<PhotoProductReference[]> {
  if (selections.length === 0) return [];
  const commonNeeded = selections.some((selection) => selection.source === "common");
  const catalog = commonNeeded ? resolveCommonCatalog(await commonCatalogStore.read()) : [];
  const resolved: PhotoProductReference[] = [];

  for (const selection of selections) {
    if (selection.source === "common") {
      const asset = catalog.find((item) => item.id === selection.id);
      if (!asset?.thumbnailRef) continue;
      const image = await readCommonThumbnail(asset.id, asset.thumbnailRef);
      if (!image) continue;
      resolved.push({ image, name: asset.name, category: asset.categoryLabel, source: "common", productId: asset.id });
      continue;
    }
    const product = await catalogProductStore.getById(selection.id);
    // Un produit d'un AUTRE compte n'est utilisable que s'il est publié (il est alors déjà visible
    // de tous dans /catalogue) — jamais un brouillon ou un produit masqué appartenant à autrui.
    if (!product || !product.files.thumbnail) continue;
    if (product.ownerId !== userId && product.status !== "published") continue;
    const file = await catalogProductStore.readAssetFile(product.id, product.files.thumbnail);
    if (!file || !file.mimeType.startsWith("image/")) continue;
    resolved.push({
      image: toDataUri(file.bytes, file.mimeType), name: product.name,
      category: CATALOG_PRODUCT_CATEGORY_LABELS[product.category], source: "user", productId: product.id,
      ...(product.brandId ? { brandId: product.brandId } : {}), ...(product.sku ? { sku: product.sku } : {}),
    });
  }
  return resolved;
}
