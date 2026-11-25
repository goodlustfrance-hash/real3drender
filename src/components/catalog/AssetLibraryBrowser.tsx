"use client";
import { useTranslations } from "@/components/i18n/LanguageProvider";

import { useMemo, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { assetStyles } from "@/lib/3d/asset-catalog";
import type { AssetCategory } from "@/lib/3d/types";
import type { CommonCategory, ResolvedCommonAsset } from "@/lib/catalog/common-catalog-types";

const CATEGORY_ICON: Record<string, string> = {
  Canapés: "▤", Fauteuils: "◧", Tables: "▭", Chaises: "▯", Lits: "▬", Rangements: "▥",
  Bureaux: "▭", Luminaires: "✦", Tapis: "▦", Plantes: "❋", Décoration: "◈", Cuisine: "▧", Extérieur: "❁",
};

const STYLE_LABEL: Record<string, string> = { contemporain: "Contemporain" };

/** Bibliothèque commune Real3DRender. Depuis l'étape "CONSOLIDATION PRODUIT" (points 16/18/24),
 *  elle affiche la collection RÉSOLUE : nom, catégorie et statut viennent du catalogue de code
 *  ENRICHI des surcharges d'administration — un asset archivé n'y figure donc plus, un asset
 *  renommé ou reclassé apparaît sous sa nouvelle identité, et les catégories affichées sont celles
 *  réellement administrables (`categoryId`/`categoryLabel`), pas l'énumération figée du moteur.
 *
 *  Cartes compactes façon logiciel 3D pro : cadre neutre, object-fit:contain (jamais de photo
 *  produit coupée), badge "Premium" pour la sélection éditoriale et "Modèle 3D" pour les assets
 *  réellement livrés, "En préparation" pour un placeholder — jamais présenté comme un vrai modèle.
 *  Les miniatures sont toutes des PNG carrés 512×512 à fond transparent, objet centré et
 *  entièrement visible : c'est ce cadrage homogène, pas un recadrage CSS, qui rend la grille
 *  régulière. */
export function AssetLibraryBrowser({ assets, categories }: { assets: ResolvedCommonAsset[]; categories: CommonCategory[] }) {
  const ui = useTranslations();

  const [category, setCategory] = useState<string | null>(null);
  const [style, setStyle] = useState<string | null>(null);
  const [modelsOnly, setModelsOnly] = useState(false);
  const [premiumOnly, setPremiumOnly] = useState(false);
  const [query, setQuery] = useState("");

  // Seules les catégories qui contiennent RÉELLEMENT au moins un asset sont proposées : un filtre
  // qui ne peut donner aucun résultat n'a rien à faire dans une barre de filtres.
  const usedCategories = useMemo(() => {
    const counts = new Map<string, number>();
    for (const asset of assets) counts.set(asset.categoryId, (counts.get(asset.categoryId) ?? 0) + 1);
    return categories.filter((item) => counts.has(item.id)).map((item) => ({ ...item, count: counts.get(item.id) ?? 0 }));
  }, [assets, categories]);

  const styles = useMemo(() => assetStyles(assets), [assets]);
  const normalizedQuery = query.trim().toLowerCase();
  const shown = assets.filter((asset) => {
    if (category && asset.categoryId !== category) return false;
    if (style && asset.style !== style) return false;
    if (modelsOnly && !asset.thumbnailRef) return false;
    if (premiumOnly && !asset.premium) return false;
    if (!normalizedQuery) return true;
    return [asset.name, asset.categoryLabel, asset.manufacturer, asset.sku, ...(asset.tags ?? [])].some((field) => field?.toLowerCase().includes(normalizedQuery));
  });
  const realCount = assets.filter((asset) => asset.thumbnailRef).length;
  const premiumCount = assets.filter((asset) => asset.premium).length;

  return <>
    <div className="asset-toolbar">
      <div className="catalog-toolbar" style={{ margin: 0 }}><input aria-label={ui("Rechercher un meuble ou un objet")} placeholder={ui("Rechercher un canapé, une table, un arbre, un luminaire…")} value={query} onChange={(event) => setQuery(event.target.value)} /></div>
      <p className="asset-toolbar-count">{realCount} {ui(" modèle")}{ui(realCount > 1 ? "s" : "")} {ui(" 3D réel")}{ui(realCount > 1 ? "s" : "")}{ui(assets.length > realCount ? ui(" · {0} en préparation", assets.length - realCount) : "")}</p>
    </div>
    <div className="catalog-filters" style={{ marginBottom: 10 }}>
      <button className={`filter ${category === null ? "active" : ""}`} onClick={() => setCategory(null)}>{ui("Tous (")}{assets.length})</button>
      {usedCategories.map((item) => <button className={`filter ${category === item.id ? "active" : ""}`} key={item.id} onClick={() => setCategory(category === item.id ? null : item.id)}>{ui(item.label)} ({item.count})</button>)}
    </div>
    <div className="catalog-filters" style={{ marginBottom: 24 }}>
      {premiumCount > 0 && <button className={`filter ${premiumOnly ? "active" : ""}`} onClick={() => setPremiumOnly((value) => !value)}>{ui("Premium (")}{premiumCount})</button>}
      {styles.map((item) => <button className={`filter ${style === item ? "active" : ""}`} key={item} onClick={() => setStyle(style === item ? null : item)}>{ui(STYLE_LABEL[item] ?? item)}</button>)}
      <button className={`filter ${modelsOnly ? "active" : ""}`} onClick={() => setModelsOnly((value) => !value)}>{ui("Modèles 3D seulement")}</button>
    </div>
    {shown.length === 0 ? (
      <div className="empty-state" style={{ marginBottom: 40 }}><h3>{ui("Aucun élément ne correspond")}</h3><p>{ui("Essayez une autre recherche, une autre catégorie ou retirez les filtres.")}</p></div>
    ) : (
      <div className="asset-grid" style={{ marginBottom: 40 }}>
        {shown.map((asset) => (
          <div className="asset-card" key={asset.id}>
            {/* LA FICHE PRODUIT EXISTAIT, MAIS RIEN N'Y MENAIT.
                /catalogue/[id] rend la fiche complète — vue 360° du modèle, photos, encombrement,
                attribution — et elle était injoignable : les 55 cartes de la collection étaient des
                <div> sans lien, et le seul appel à l'action renvoyait à la création de projet. Un
                visiteur ne pouvait donc jamais REGARDER un produit avant de s'en servir.
                La vignette et le nom deviennent le lien vers la fiche ; « Utiliser dans un projet »
                reste ce qu'il était. Deux liens distincts, jamais imbriqués. */}
            <Link href={`/catalogue/${asset.id}`} className="asset-card-visual" aria-label={ui("Voir la fiche de {0}", asset.name)}>
              {asset.thumbnailRef
                ? <Image src={asset.thumbnailRef} alt={ui(asset.name)} fill sizes="220px" style={{ objectFit: "contain" }} unoptimized={asset.thumbnailRef.startsWith("/api/")} />
                : <span className="asset-card-icon" aria-hidden="true">{ui(CATEGORY_ICON[asset.category as AssetCategory] ?? "◇")}</span>}
              {asset.premium && <span className="asset-card-badge asset-card-badge-premium">{ui("Premium")}</span>}
              {asset.thumbnailRef
                ? <span className="asset-card-badge">{ui("Modèle 3D")}</span>
                : <span className="asset-card-badge asset-card-badge-soon">{ui("En préparation")}</span>}
            </Link>
            <div className="asset-card-body">
              <strong><Link href={`/catalogue/${asset.id}`} className="asset-card-title-link">{asset.name}</Link></strong>
              <span className="asset-card-meta">{ui(asset.categoryLabel)}{ui(asset.style ? ` · ${STYLE_LABEL[asset.style] ?? asset.style}` : "")}</span>
              {asset.defaultDimensions
                ? <span className="asset-card-dims">{ui(asset.defaultDimensions.width.toFixed(2))} × {ui(asset.defaultDimensions.depth.toFixed(2))} × {ui(asset.defaultDimensions.height.toFixed(2))} m</span>
                : <span className="asset-card-dims">{ui("Dimensions non fournies")}</span>}
              {asset.manufacturer && <span className="asset-card-meta">{ui(asset.manufacturer)}</span>}
              <Link href="/projets/nouveau" className="text-link asset-card-cta">{ui("Utiliser dans un projet ↗")}</Link>
            </div>
          </div>
        ))}
      </div>
    )}
  </>;
}
