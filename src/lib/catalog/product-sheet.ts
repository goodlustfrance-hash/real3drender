// FICHE PRODUIT du catalogue commun (ticket « CATALOGUE COMMUN PRODUITS ») — vue PURE, sans React
// ni E/S : c'est ce module qui décide de ce qui est montré, et les composants ne font que le rendre.
//
// Règle qui gouverne tout le fichier : on n'affiche QUE ce qui a été réellement renseigné. Un
// produit sans marque n'a pas de ligne « Marque », un produit sans prix n'affiche pas « — € », et
// un produit sans modèle 3D ne prétend jamais avoir une vue 360°.
import type { CommonAssetView, ResolvedCommonAsset } from "./common-catalog-types.ts";
import { COMMON_ASSET_STATUS_LABELS } from "./common-catalog-types.ts";
import { measurementLines, type MeasurementLine } from "./product-measurements.ts";

/** Noms de vues SUGGÉRÉS dans le formulaire — le ticket les nomme explicitement. Ce ne sont que des
 *  suggestions : rien n'est jamais étiqueté « Profil » sans qu'un administrateur l'ait écrit. */
export const SUGGESTED_VIEW_LABELS = ["Face", "Trois quarts", "Profil", "Arrière", "Détail", "En situation"] as const;

/** Comment la fiche montre le produit :
 *  - "360"     : un modèle 3D existe → visualisation interactive, réellement tournable ;
 *  - "gallery" : plusieurs images → navigation entre les vues ;
 *  - "single"  : une seule image, et on n'en invente pas d'autres. */
export type ProductViewerMode = "360" | "gallery" | "single";

export interface ProductSheetFact { label: string; value: string; href?: string }

export interface ProductSheetView {
  id: string;
  name: string;
  categoryLabel: string;
  status: ResolvedCommonAsset["status"];
  statusLabel: string;
  published: boolean;
  premium: boolean;
  description?: string;
  /** Vues du produit, numérotées à défaut d'être nommées. Jamais vide quand une image existe. */
  views: Array<CommonAssetView & { label: string }>;
  viewerMode: ProductViewerMode;
  /** URL du modèle 3D, seulement s'il en existe un RÉEL (jamais un `placeholder:`). */
  modelUrl: string | null;
  /** Les faits commerciaux, dans l'ordre de lecture d'une fiche : marque, référence, prix, matières. */
  facts: ProductSheetFact[];
  measurements: MeasurementLine[];
  /** Dimensions du modèle dans la scène, en mètres — affichées à part, et seulement si elles
   *  existent : elles ne remplacent pas les dimensions commerciales, elles disent autre chose. */
  sceneDimensions?: { width: number; depth: number; height: number };
}

const PRICE_FORMATTERS = new Map<string, Intl.NumberFormat>();

export function formatPrice(price: number, currency = "EUR"): string {
  const key = currency.toUpperCase();
  if (!PRICE_FORMATTERS.has(key)) {
    PRICE_FORMATTERS.set(key, new Intl.NumberFormat("fr-FR", { style: "currency", currency: key, maximumFractionDigits: 2 }));
  }
  return PRICE_FORMATTERS.get(key)!.format(price);
}

/** Un modèle réellement chargeable : les entrées historiques du catalogue de démonstration portent
 *  un `modelRef` de la forme `placeholder:sofa`, derrière lequel il n'y a aucun fichier. */
export function hasRealModel(modelRef: string | undefined): boolean {
  return typeof modelRef === "string" && modelRef.length > 0 && !modelRef.startsWith("placeholder:");
}

export function buildProductSheet(asset: ResolvedCommonAsset): ProductSheetView {
  const views = asset.gallery.map((view, index) => ({
    ...view,
    label: view.label ?? (index === 0 ? "Vue principale" : `Vue ${index + 1}`),
  }));
  const modelUrl = hasRealModel(asset.modelRef) ? asset.modelRef : null;

  const facts: ProductSheetFact[] = [];
  if (asset.brand) facts.push({ label: "Marque", value: asset.brand });
  if (asset.productSku) facts.push({ label: "Référence", value: asset.productSku });
  if (typeof asset.price === "number") facts.push({ label: "Prix", value: formatPrice(asset.price, asset.currency) });
  if (asset.materials) facts.push({ label: "Matériaux", value: asset.materials });
  if (asset.productUrl) facts.push({ label: "Page produit", value: asset.productUrl, href: asset.productUrl });

  return {
    id: asset.id,
    name: asset.name,
    categoryLabel: asset.categoryLabel,
    status: asset.status,
    statusLabel: COMMON_ASSET_STATUS_LABELS[asset.status],
    published: asset.status === "published",
    premium: asset.premium,
    ...(asset.description ? { description: asset.description } : {}),
    views,
    // Un modèle 3D donne la vue 360°. Sans lui, on ne simule rien : on montre les vues qui existent.
    viewerMode: modelUrl ? "360" : views.length > 1 ? "gallery" : "single",
    modelUrl,
    facts,
    measurements: measurementLines(asset.measurements),
    ...(asset.defaultDimensions ? { sceneDimensions: asset.defaultDimensions } : {}),
  };
}
