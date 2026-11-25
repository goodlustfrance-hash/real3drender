"use client";
import { useTranslations } from "@/components/i18n/LanguageProvider";

import { NO_GLB_FIDELITY_WARNING } from "@/lib/photo-redesign/product-glb-reference";
import Image from "next/image";
import { ProductAvailability } from "@/components/catalog/ProductAvailability";
import { ImportFromDevice, type ImportedAsset } from "@/components/catalog/ImportFromDevice";
import { useEffect, useMemo, useState } from "react";
import type { ResolvedCommonAsset } from "@/lib/catalog/common-catalog-types";
import type { PublicCatalogProduct } from "@/lib/catalog/catalog-product-types";
import { CATALOG_PRODUCT_CATEGORY_LABELS } from "@/lib/catalog/catalog-product-types";
import { MAX_PHOTO_PRODUCTS, type PhotoProductSource } from "@/lib/photo-redesign/photo-product-selection";
import type { PhotoProductChoice } from "@/components/projects/use-photo-redesign";

interface PickerEntry { referenceImages: number; source: PhotoProductSource; id: string; name: string; category: string; thumbnail?: string; premium: boolean; hasModel: boolean; dimensions?: string }

function formatDimensions(width?: number, depth?: number, height?: number, unit?: "cm" | "m"): string | undefined {
  if (!width || !depth || !height) return undefined;
  const factor = unit === "cm" ? 0.01 : 1;
  return `${(width * factor).toFixed(2)} × ${(depth * factor).toFixed(2)} × ${(height * factor).toFixed(2)} m`;
}

/** Sélecteur CATALOGUE du Photo Studio (étape "CONSOLIDATION PRODUIT", points 10-11) : deux onglets
 *  — "Collection Real3DRender" (assets communs publiés, voir /api/catalog/common) et "Mes produits"
 *  (les CatalogProduct du compte connecté, voir /api/catalog/products/mine) — recherche, filtres
 *  catégorie, miniatures, badges Premium/Modèle 3D, et MULTI-SÉLECTION. Un produit sans miniature
 *  n'est jamais proposé : sans image réelle, il ne pourrait pas servir de référence visuelle au
 *  fournisseur (voir photo-product-resolver.ts) — mieux vaut ne pas le montrer que promettre une
 *  fidélité produit impossible à tenir. */
export function CatalogPickerPanel({ selected, onToggle, onClose, projectId, onImported, initialTab }: {
  selected: PhotoProductChoice[];
  onToggle: (choice: PhotoProductChoice) => void;
  onClose: () => void;
  /** Projet auquel rattacher un import. Absent (création de projet non encore enregistrée) :
   *  l'onglet « Importer depuis mon appareil » n'est pas proposé, plutôt que proposé et cassé. */
  projectId?: string;
  onImported?: (asset: ImportedAsset) => void;
  /** Source ouverte d'emblée (ticket « LIVRAISON PRODUIT », point 5 : « Mon appareil » doit être une
   *  VRAIE entrée principale, pas une sous-rubrique à retrouver). L'étape « produit » du Photo
   *  Studio propose les trois sources comme trois boutons ; celui sur lequel on clique ouvre CE
   *  sélecteur déjà positionné dessus, au lieu de l'ouvrir sur la collection puis de laisser
   *  chercher l'onglet. Les onglets restent tous présents : c'est un point d'entrée, jamais un
   *  mode verrouillé. Absent = collection, le comportement historique. */
  initialTab?: PhotoProductSource | "device";
}) {
  const ui = useTranslations();

  // « device » demandé sans projet enregistré : l'onglet n'existe pas (voir ci-dessous), on retombe
  // sur la collection plutôt que d'ouvrir un panneau vide.
  const [tab, setTab] = useState<PhotoProductSource | "device">(initialTab === "device" && !(projectId && onImported) ? "common" : initialTab ?? "common");
  const [common, setCommon] = useState<ResolvedCommonAsset[] | null>(null);
  const [mine, setMine] = useState<PublicCatalogProduct[] | null>(null);
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<string | null>(null);
  // L'onglet « appareil » n'a pas de catalogue à charger : il ne peut donc pas porter d'erreur de
  // chargement, mais le type doit l'accepter pour que l'indexation reste totale.
  const [loadError, setLoadError] = useState<Partial<Record<PhotoProductSource | "device", string>>>({});
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/catalog/common", { signal: AbortSignal.timeout(30_000) }).then((response) => { if (!response.ok) throw new Error(); return response.json(); })
      .then((data: { assets?: ResolvedCommonAsset[] } | null) => { if (!cancelled) setCommon(data?.assets ?? []); })
      .catch(() => { if (!cancelled) { setCommon([]); setLoadError(current => ({ ...current, common: "La collection commune n'a pas pu être chargée. Vérifiez votre connexion puis réessayez." })); } });
    fetch("/api/catalog/products/mine", { signal: AbortSignal.timeout(30_000) }).then((response) => { if (!response.ok) throw new Error(); return response.json(); })
      .then((data: { products?: PublicCatalogProduct[] } | null) => { if (!cancelled) setMine(data?.products ?? []); })
      .catch(() => { if (!cancelled) { setMine([]); setLoadError(current => ({ ...current, user: "Vos produits n'ont pas pu être chargés. Vérifiez votre connexion puis réessayez." })); } });
    return () => { cancelled = true; };
  }, [attempt]);

  const entries = useMemo<PickerEntry[]>(() => {
    if (tab === "common") {
      return (common ?? []).filter((asset) => asset.thumbnailRef).map((asset) => ({
        source: "common" as const, id: asset.id, name: asset.name, category: asset.categoryLabel,
        thumbnail: asset.thumbnailRef, premium: asset.premium, hasModel: Boolean(asset.modelRef && !asset.modelRef.startsWith("placeholder:")),
        referenceImages: asset.modelRef && !asset.modelRef.startsWith("placeholder:") ? 2 : 1 + ((asset.gallery?.length ?? 0) > 1 ? 1 : 0),
        dimensions: formatDimensions(asset.defaultDimensions?.width, asset.defaultDimensions?.depth, asset.defaultDimensions?.height, "m"),
      }));
    }
    return (mine ?? []).filter((product) => product.files.thumbnail).map((product) => ({
      source: "user" as const, id: product.id, name: product.name, category: CATALOG_PRODUCT_CATEGORY_LABELS[product.category],
      thumbnail: `/api/catalog/products/${product.id}/files/${encodeURIComponent(product.files.thumbnail as string)}`,
      premium: false, hasModel: Boolean(product.files.model && product.files.model.format !== "obj"),
      referenceImages: product.files.model && product.files.model.format !== "obj" ? 2 : 1 + (product.files.gallery.length > 0 ? 1 : 0),
      dimensions: formatDimensions(product.dimensions?.width, product.dimensions?.depth, product.dimensions?.height, product.dimensions?.unit ?? "cm"),
    }));
  }, [tab, common, mine]);

  const categories = useMemo(() => Array.from(new Set(entries.map((entry) => entry.category))).sort((a, b) => a.localeCompare(b, "fr")), [entries]);
  const normalizedQuery = query.trim().toLowerCase();
  const shown = entries.filter((entry) => {
    if (category && entry.category !== category) return false;
    if (!normalizedQuery) return true;
    return `${entry.name} ${entry.category}`.toLowerCase().includes(normalizedQuery);
  });
  const isSelected = (entry: PickerEntry) => selected.some((item) => item.source === entry.source && item.id === entry.id);
  const full = selected.length >= MAX_PHOTO_PRODUCTS;
  const loading = tab === "device" ? false : tab === "common" ? common === null : mine === null;

  return <div className="picker-panel">
    <div className="picker-head">
      <div className="picker-tabs" role="tablist">
        <button type="button" role="tab" aria-selected={tab === "common"} className={`picker-tab${tab === "common" ? " is-active" : ""}`} onClick={() => { setTab("common"); setCategory(null); }}>{ui("Collection Real3DRender")}</button>
        <button type="button" role="tab" aria-selected={tab === "user"} className={`picker-tab${tab === "user" ? " is-active" : ""}`} onClick={() => { setTab("user"); setCategory(null); }}>{ui("Mes produits")}</button>
        {/* TROISIÈME SOURCE (ticket « IMPORT LOCAL ») : l'utilisateur n'est plus limité à ce qui est
           déjà catalogué. Elle n'apparaît que dans un projet enregistré — un import est stocké
           côté serveur, il lui faut donc un projet auquel se rattacher. */}
        {projectId && onImported && <button type="button" role="tab" data-tab="device" aria-selected={tab === "device"} className={`picker-tab${tab === "device" ? " is-active" : ""}`} onClick={() => { setTab("device"); setCategory(null); }}>{ui("Importer depuis mon appareil")}</button>}
      </div>
      <button type="button" className="button button-secondary button-quiet" onClick={onClose}>{ui("✕ Fermer")}</button>
    </div>

    <div className="picker-filters">
      <input className="picker-search" aria-label={ui("Rechercher un produit")} placeholder={ui("Rechercher un canapé, une table, un luminaire…")} value={query} onChange={(event) => setQuery(event.target.value)} />
      <div className="catalog-filters">
        <button type="button" className={`filter ${category === null ? "active" : ""}`} onClick={() => setCategory(null)}>{ui("Toutes (")}{entries.length})</button>
        {categories.map((item) => <button key={item} type="button" className={`filter ${category === item ? "active" : ""}`} onClick={() => setCategory(category === item ? null : item)}>{ui(item)}</button>)}
      </div>
    </div>

    {tab === "device" && projectId && onImported
      ? <ImportFromDevice projectId={projectId} target="photo" onUse={onImported} />
      : loadError[tab] ? <div role="alert"><p>{ui(loadError[tab])}</p><button type="button" className="button button-secondary" onClick={() => { setLoadError({}); setCommon(null); setMine(null); setAttempt(current => current + 1); }}>{ui("Réessayer")}</button></div>
      : loading ? <p className="page-description">{ui("Chargement du catalogue…")}</p>
      : shown.length === 0 ? (
        <div className="empty-state">
          <h3>{ui(tab === "user" ? "Aucun produit avec une photo" : "Aucun élément ne correspond")}</h3>
          <p>{ui(tab === "user" ? "Ajoutez un produit et sa photo dans la Bibliothèque : il apparaîtra ici, utilisable dans n'importe quelle pièce." : "Essayez une autre recherche ou une autre catégorie.")}</p>
        </div>
      ) : (
        <div className="picker-grid">
          {shown.map((entry) => {
            const active = isSelected(entry);
            return <button key={`${entry.source}:${entry.id}`} type="button" className={`picker-card${active ? " is-selected" : ""}`} disabled={!active && full}
              onClick={() => onToggle({ source: entry.source, id: entry.id, name: entry.name, category: entry.category, thumbnail: entry.thumbnail, referenceImages: entry.referenceImages, hasModel: entry.hasModel })}>
              <span className="picker-card-visual">
                {entry.thumbnail && <Image src={entry.thumbnail} alt="" fill sizes="160px" style={{ objectFit: "contain" }} unoptimized />}
                {entry.premium && <span className="picker-badge picker-badge-premium">{ui("Premium")}</span>}

                {active && <span className="picker-check" aria-hidden="true">✓</span>}
              </span>
              <strong>{entry.name}</strong>
              <small>{ui(entry.category)}{ui(entry.dimensions ? ` · ${entry.dimensions}` : "")}</small>
              {/* Point 19 : où ce produit est RÉELLEMENT utilisable. Un produit sans modèle 3D est
                 parfaitement valable ici (son image part au fournisseur) mais n'existe pas dans la
                 scène 3D — l'absence d'un badge « Modèle 3D » ne le disait pas. */}
              <ProductAvailability hasModel={entry.hasModel} compact />
              {!entry.hasModel && <small style={{ whiteSpace: "pre-line" }}>{ui(NO_GLB_FIDELITY_WARNING)}</small>}
            </button>;
          })}
        </div>
      )}
    {full && <p className="picker-limit">{ui("Sélection complète : ")}{MAX_PHOTO_PRODUCTS} {ui(" produits maximum par génération. Retirez-en un pour en ajouter un autre.")}</p>}
  </div>;
}
