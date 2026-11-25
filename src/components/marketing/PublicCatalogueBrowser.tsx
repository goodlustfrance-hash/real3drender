"use client";
import { useTranslations } from "@/components/i18n/LanguageProvider";

import { useState } from "react";
import Image from "next/image";
import { CATALOG_PRODUCT_CATEGORY_LABELS, type CatalogProductCategory, type PublicCatalogProduct } from "@/lib/catalog/catalog-product-types";

const CATEGORY_ACCENT: Partial<Record<CatalogProductCategory, string>> = {
  canape: "cream", fauteuil: "tan", table: "wood", chaise: "sand", luminaire: "amber",
  rangement: "stone", decoration: "cream", plante: "sand", tapis: "tan", sol: "wood",
  peinture: "amber", pierre: "stone", carrelage: "sand", autre: "stone",
};

function thumbnailUrl(product: PublicCatalogProduct): string | null { return product.files.thumbnail ? `/api/catalog/products/${product.id}/files/${encodeURIComponent(product.files.thumbnail)}` : null; }

/** Catalogue public RÉEL (étape "PASSE PRODUCT CREDIBILITY / PRO", point 1 & 2) : remplace
 *  l'ancien mock (src/lib/data.ts) — chaque produit vient d'une vraie fiche CatalogProduct
 *  `published`, jamais une donnée inventée. Une fiche sans photo affiche un fond décoratif neutre,
 *  jamais une image simulée. */
export function PublicCatalogueBrowser({ products }: { products: PublicCatalogProduct[] }) {
  const ui = useTranslations();

  const [category, setCategory] = useState<CatalogProductCategory | "tous">("tous");
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<PublicCatalogProduct | null>(null);
  const categories = Array.from(new Set(products.map((product) => product.category)));
  const shown = products.filter((product) => (category === "tous" || product.category === category) && `${product.name} ${product.manufacturer ?? ""} ${product.tags?.join(" ") ?? ""}`.toLowerCase().includes(query.toLowerCase()));

  return <>
    <div className="catalog-toolbar"><input aria-label={ui("Rechercher une pièce")} placeholder={ui("Rechercher une pièce, une marque…")} value={query} onChange={(event) => setQuery(event.target.value)} /></div>
    <div className="catalog-filters">
      <button className={`filter ${category === "tous" ? "active" : ""}`} onClick={() => setCategory("tous")}>{ui("Tous")}</button>
      {categories.map((item) => <button className={`filter ${category === item ? "active" : ""}`} key={item} onClick={() => setCategory(item)}>{ui(CATALOG_PRODUCT_CATEGORY_LABELS[item])}</button>)}
    </div>
    {shown.length === 0 ? (
      <div className="empty-state">
        <h3>{ui(products.length === 0 ? "Le catalogue se prépare" : "Aucune pièce ne correspond")}</h3>
        <p>{ui(products.length === 0 ? "Aucun produit publié pour le moment — revenez bientôt." : "Essayez une autre recherche ou une autre catégorie.")}</p>
      </div>
    ) : (
      <div className="catalog-grid">
        {shown.map((product) => {
          const url = thumbnailUrl(product);
          return <div className="card catalog-item" key={product.id}>
            <button className="catalog-visual-button" onClick={() => setSelected(product)} aria-label={ui("Aperçu de {0}", product.name)}>
              {url ? <div className="catalog-visual" style={{ position: "relative" }}><Image src={url} alt="" fill style={{ objectFit: "cover" }} sizes="320px" /></div> : <div className={`catalog-visual accent-${CATEGORY_ACCENT[product.category] ?? "stone"}`} />}
            </button>
            <div className="catalog-info">
              <h3>{product.name}</h3>
              <p>{ui(CATALOG_PRODUCT_CATEGORY_LABELS[product.category])}{ui(product.manufacturer ? ` · ${product.manufacturer}` : "")}</p>
              <button className="text-link product-link" onClick={() => setSelected(product)}>{ui("Voir l'aperçu ↗")}</button>
            </div>
          </div>;
        })}
      </div>
    )}
    {selected && (
      <div className="modal-backdrop" role="presentation" onClick={() => setSelected(null)}>
        <div className="product-modal" role="dialog" aria-modal="true" onClick={(event) => event.stopPropagation()}>
          <button className="modal-close" onClick={() => setSelected(null)} aria-label={ui("Fermer")}>×</button>
          {thumbnailUrl(selected) ? <div className="catalog-visual" style={{ position: "relative" }}><Image src={thumbnailUrl(selected)!} alt="" fill style={{ objectFit: "cover" }} sizes="440px" /></div> : <div className={`catalog-visual accent-${CATEGORY_ACCENT[selected.category] ?? "stone"}`} />}
          <p className="eyebrow">{ui(CATALOG_PRODUCT_CATEGORY_LABELS[selected.category])}</p>
          <h2>{selected.name}</h2>
          {selected.description && <p>{ui(selected.description)}</p>}
          <small>
            {ui(selected.manufacturer ? `${selected.manufacturer} · ` : "")}
            {ui(selected.price ? `${selected.price} ${selected.currency ?? "EUR"}` : "Prix sur demande")}
            {selected.productUrl ? <> · <a href={selected.productUrl} target="_blank" rel="noopener noreferrer">{ui("Voir la fiche ↗")}</a></> : ""}
          </small>
        </div>
      </div>
    )}
  </>;
}
