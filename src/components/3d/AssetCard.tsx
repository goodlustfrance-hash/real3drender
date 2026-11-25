"use client";
import { useTranslations } from "@/components/i18n/LanguageProvider";

import Image from "next/image";
import type { AssetDefinition } from "@/lib/3d/types";
import type { PlanUnit } from "@/types";
import { ASSET_DRAG_FORMAT } from "@/lib/3d/asset-catalog";
import type { SceneEditMode } from "@/lib/3d/entity-panel-view";
import { convertUnit } from "@/lib/3d/coordinates";

// Même miniature honnête partout dans le catalogue (AddFurniturePanel comme ReplaceFurniturePanel,
// une seule implémentation désormais) : la vraie image si thumbnailRef existe (voir
// public/assets/thumbnails/README.md), sinon un carré coloré avec l'initiale du nom — jamais une
// fausse photo produit.
function AssetThumb({ asset }: { asset: AssetDefinition }) {
  if (asset.thumbnailRef) return <Image src={asset.thumbnailRef} alt="" width={56} height={56} className="catalog-thumb-image" />;
  return <span aria-hidden="true" className="catalog-thumb-fallback">{asset.name.charAt(0).toUpperCase()}</span>;
}

function formatDimensions(asset: AssetDefinition, unit: PlanUnit): string | null {
  const dimensions = asset.defaultDimensions;
  if (!dimensions) return null;
  const round = (value: number) => Number(convertUnit(value, "m", unit).toFixed(3));
  return `${round(dimensions.width)} × ${round(dimensions.depth)} × ${round(dimensions.height)} ${unit}`;
}

/** Carte catalogue partagée par "Ajouter" et "Remplacer" (catalogue visuel premium) : Mode Simple
 *  n'affiche que ce qu'un particulier/vendeur lit réellement sur un meuble (image, nom, catégorie,
 *  dimensions) ; Mode Pro ajoute fabricant/référence/identifiant technique — mais UNIQUEMENT quand
 *  le catalogue les fournit réellement (voir asset-catalog.ts : toujours absents pour les 3
 *  placeholders de démonstration actuels). Prête à recevoir un vrai catalogue vendeur plus tard
 *  sans changement de structure : brandId/productId/manufacturer/sku existent déjà sur
 *  AssetDefinition (voir types.ts), simplement jamais renseignés aujourd'hui. */
export function AssetCard({ asset, mode, unit, draggable = false, actionLabel, onPick }: { asset: AssetDefinition; mode: SceneEditMode; unit: PlanUnit; draggable?: boolean; actionLabel: string; onPick: () => void }) {
  const ui = useTranslations();

  const dimensions = formatDimensions(asset, unit);
  return <div
    className="catalog-card"
    draggable={draggable}
    onDragStart={draggable ? (event) => { event.dataTransfer.setData(ASSET_DRAG_FORMAT, asset.id); event.dataTransfer.effectAllowed = "copy"; } : undefined}
  >
    <AssetThumb asset={asset} />
    <div className="catalog-card-body">
      <span className="catalog-card-name">{asset.name}</span>
      <span className="catalog-card-category">{ui(asset.category)}</span>
      {dimensions && <span className="catalog-card-dims">{ui(dimensions)}</span>}
      {!dimensions && <span className="catalog-card-dims catalog-card-dims-unknown">{ui("Dimensions non fournies")}</span>}
      {mode === "pro" && <dl className="catalog-card-pro">
        {asset.manufacturer && <div><dt>{ui("Fabricant")}</dt><dd>{ui(asset.manufacturer)}</dd></div>}
        {asset.sku && <div><dt>{ui("SKU")}</dt><dd>{ui(asset.sku)}</dd></div>}
        <div><dt>{ui("assetId")}</dt><dd>{asset.id}</dd></div>
      </dl>}
    </div>
    <button type="button" className="catalog-card-action" onClick={onPick}>{ui(actionLabel)}</button>
  </div>;
}
