"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import type { CatalogProduct, CatalogProductStatus } from "@/lib/catalog/catalog-product-types";
import { CATALOG_PRODUCT_CATEGORY_LABELS } from "@/lib/catalog/catalog-product-types";

const STATUS_LABEL: Record<CatalogProductStatus, string> = { draft: "Brouillon", published: "Publié", hidden: "Masqué" };
const NEXT_STATUS: Record<CatalogProductStatus, CatalogProductStatus> = { draft: "published", published: "hidden", hidden: "published" };
const NEXT_LABEL: Record<CatalogProductStatus, string> = { draft: "Publier", published: "Masquer", hidden: "Publier" };

export function AdminCatalogTable({ products }: { products: CatalogProduct[] }) {
  const router = useRouter();
  const [busyId, setBusyId] = useState<string | null>(null);

  async function setStatus(id: string, status: CatalogProductStatus) {
    setBusyId(id);
    await fetch(`/api/catalog/products/${id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ status }) });
    router.refresh();
    setBusyId(null);
  }
  async function remove(id: string, name: string) {
    if (!window.confirm(`Supprimer définitivement « ${name} » ?`)) return;
    setBusyId(id);
    await fetch(`/api/catalog/products/${id}`, { method: "DELETE" });
    router.refresh();
    setBusyId(null);
  }

  return <div className="settings-list">
    {products.map((product) => (
      <div className="card setting-row" key={product.id}>
        <div>
          <h3>{product.name}</h3>
          <p>{CATALOG_PRODUCT_CATEGORY_LABELS[product.category]} · {STATUS_LABEL[product.status]}{product.files.model ? " · modèle 3D" : ""} · propriétaire {product.ownerId === "bootstrap-user" ? "(bootstrap)" : product.ownerId}</p>
        </div>
        <div style={{ display: "flex", gap: 8, flexShrink: 0 }}>
          <Link href={`/bibliotheque/${product.id}`} className="button button-quiet">Voir ↗</Link>
          <button type="button" className="button button-secondary" disabled={busyId === product.id} onClick={() => setStatus(product.id, NEXT_STATUS[product.status])}>{NEXT_LABEL[product.status]}</button>
          <button type="button" className="button button-quiet" style={{ color: "var(--danger)" }} disabled={busyId === product.id} onClick={() => remove(product.id, product.name)}>Supprimer</button>
        </div>
      </div>
    ))}
    {products.length === 0 && <div className="empty-state"><h3>Aucun produit</h3><p>Les produits créés depuis /bibliotheque apparaîtront ici.</p></div>}
  </div>;
}
