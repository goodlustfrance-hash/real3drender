"use client";
import Image from "next/image";
import { useMemo, useState } from "react";
import type { CommonAssetStatus, CommonCategory, ResolvedCommonAsset } from "@/lib/catalog/common-catalog-types";
import { COMMON_ASSET_STATUS_LABELS } from "@/lib/catalog/common-catalog-types";
import { AdminCommonProductForm } from "@/components/admin/AdminCommonProductForm";
import { measurementFamilyFor, measurementFieldsFor, MEASUREMENT_UNIT } from "@/lib/catalog/product-measurements";
import { SUGGESTED_VIEW_LABELS } from "@/lib/catalog/product-sheet";

interface Draft {
  name: string; categoryId: string; description: string; tags: string; style: string; premium: boolean; order: string;
  width: string; depth: string; height: string;
  // Fiche commerciale (ticket « CATALOGUE COMMUN PRODUITS ») : les mêmes champs qu'à la création,
  // pour qu'éditer un produit ne soit jamais plus pauvre que le créer.
  brand: string; sku: string; price: string; productUrl: string; materials: string;
  measurements: Record<string, string>;
}

/** Nom de fichier porté par une URL de vue (/api/catalog/common/<id>/files/<nom>) : c'est la clé
 *  sous laquelle le serveur range le libellé de la vue. */
function fileNameOf(url: string): string {
  return decodeURIComponent(url.split("/").pop() ?? "");
}

/** Un asset commun tel que le renvoie la liste d'ADMINISTRATION : enrichi de ce qui décide de sa
 *  suppression (étape "REFONTE VISUELLE", point 12B) — `deletable` (asset ajouté depuis l'admin,
 *  ses fichiers vivent dans data/) et `usages` (nombre de projets qui l'utilisent). Ces deux
 *  informations viennent du serveur, jamais d'une supposition du navigateur. */
export type AdminCommonAsset = ResolvedCommonAsset & { deletable?: boolean; filesOnDisk?: boolean; usages?: number };

function toDraft(asset: ResolvedCommonAsset): Draft {
  return {
    name: asset.name, categoryId: asset.categoryId, description: asset.description ?? "", tags: (asset.tags ?? []).join(", "),
    style: asset.style ?? "", premium: asset.premium, order: String(asset.order),
    width: asset.defaultDimensions ? String(asset.defaultDimensions.width) : "",
    depth: asset.defaultDimensions ? String(asset.defaultDimensions.depth) : "",
    height: asset.defaultDimensions ? String(asset.defaultDimensions.height) : "",
    brand: asset.brand ?? "", sku: asset.productSku ?? "", price: typeof asset.price === "number" ? String(asset.price) : "",
    productUrl: asset.productUrl ?? "", materials: asset.materials ?? "",
    measurements: Object.fromEntries(Object.entries(asset.measurements ?? {}).map(([key, value]) => [key, String(value)])),
  };
}

/** Console d'administration du catalogue COMMUN (étape "CONSOLIDATION PRODUIT", points 16/17/24) :
 *  éditer nom, catégorie, description, dimensions, tags, style, ordre et Premium ; publier, masquer
 *  ou archiver ; remplacer la miniature ou le fichier GLB/GLTF ; créer et réordonner des catégories.
 *  La suppression PHYSIQUE n'est jamais proposée pour un asset livré dans le code : le serveur la
 *  refuse (COMMON_ASSET_NOT_DELETABLE) et l'interface l'explique — archiver est la bonne action,
 *  elle retire l'asset de la bibliothèque sans casser les projets qui l'utilisent déjà. */
export function AdminCommonCatalogManager({ initialAssets, initialCategories }: { initialAssets: AdminCommonAsset[]; initialCategories: CommonCategory[] }) {
  const [assets, setAssets] = useState<AdminCommonAsset[]>(initialAssets);
  const [confirmDelete, setConfirmDelete] = useState<AdminCommonAsset | null>(null);
  const [creating, setCreating] = useState(false);
  const [categories, setCategories] = useState(initialCategories);
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const [filter, setFilter] = useState<CommonAssetStatus | "tous">("tous");
  const [query, setQuery] = useState("");
  const [newCategory, setNewCategory] = useState("");

  const shown = useMemo(() => assets.filter((asset) => {
    if (filter !== "tous" && asset.status !== filter) return false;
    if (!query.trim()) return true;
    return `${asset.name} ${asset.categoryLabel} ${asset.id}`.toLowerCase().includes(query.trim().toLowerCase());
  }), [assets, filter, query]);

  function applyAsset(updated: ResolvedCommonAsset) {
    // Le PATCH renvoie l'asset résolu, sans les annotations d'administration (deletable/usages) :
    // on les conserve depuis la ligne existante plutôt que de les perdre à chaque modification.
    setAssets((current) => current.map((asset) => (asset.id === updated.id ? { ...updated, deletable: asset.deletable, filesOnDisk: asset.filesOnDisk, usages: asset.usages } : asset)));
  }

  /** Suppression PHYSIQUE réelle (point 12B). Le serveur reste l'autorité : il refuse un asset
   *  livré dans le code (COMMON_ASSET_NOT_DELETABLE) et un asset utilisé par un projet
   *  (COMMON_ASSET_IN_USE), et son message est affiché tel quel — l'interface n'invente jamais un
   *  succès que le backend n'a pas accordé. */
  async function destroy(asset: AdminCommonAsset) {
    setBusy(asset.id);
    setMessage("");
    try {
      const response = await fetch(`/api/admin/common-catalog/${encodeURIComponent(asset.id)}`, { method: "DELETE" });
      const payload = await response.json().catch(() => ({})) as { deleted?: boolean; error?: string };
      if (!response.ok || !payload.deleted) throw new Error(payload.error ?? "La suppression a échoué.");
      setAssets((current) => current.filter((item) => item.id !== asset.id));
      setConfirmDelete(null);
      setMessage(`« ${asset.name} » supprimé définitivement : métadonnées, miniature et modèle 3D effacés.`);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "La suppression a échoué.");
    } finally {
      setBusy(null);
    }
  }

  async function archiveFromDialog(asset: AdminCommonAsset) {
    await patch(asset.id, { status: "archived" });
    setConfirmDelete(null);
  }

  async function patch(id: string, body: Record<string, unknown>) {
    setBusy(id);
    setMessage("");
    try {
      const response = await fetch(`/api/admin/common-catalog/${encodeURIComponent(id)}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const payload = await response.json().catch(() => ({})) as { asset?: ResolvedCommonAsset; error?: string };
      if (!response.ok || !payload.asset) throw new Error(payload.error ?? "La modification a échoué.");
      applyAsset(payload.asset);
      setMessage(`« ${payload.asset.name} » mis à jour.`);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "La modification a échoué.");
    } finally {
      setBusy(null);
    }
  }

  async function upload(id: string, kind: "thumbnail" | "gallery" | "model", file: File) {
    setBusy(id);
    setMessage("");
    const form = new FormData();
    form.set("file", file);
    form.set("kind", kind);
    try {
      const response = await fetch(`/api/admin/common-catalog/${encodeURIComponent(id)}/files`, { method: "POST", body: form });
      const payload = await response.json().catch(() => ({})) as { asset?: ResolvedCommonAsset; error?: string };
      if (!response.ok || !payload.asset) throw new Error(payload.error ?? "Le téléversement a échoué.");
      applyAsset(payload.asset);
      setMessage(kind === "thumbnail" ? "Miniature remplacée." : kind === "gallery" ? "Vue ajoutée au produit." : "Modèle 3D remplacé.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Le téléversement a échoué.");
    } finally {
      setBusy(null);
    }
  }

  async function save(id: string) {
    if (!draft) return;
    const dimensions = draft.width && draft.depth && draft.height ? { width: Number(draft.width), depth: Number(draft.depth), height: Number(draft.height) } : undefined;
    const measurements = Object.fromEntries(Object.entries(draft.measurements).filter(([, value]) => value.trim().length > 0));
    await patch(id, {
      name: draft.name, categoryId: draft.categoryId, description: draft.description, style: draft.style,
      tags: draft.tags.split(",").map((tag) => tag.trim()).filter((tag) => tag.length > 0),
      premium: draft.premium, order: Number(draft.order) || 0, ...(dimensions ? { dimensions } : {}),
      // Champs commerciaux : une chaîne vide EFFACE le champ, elle ne le laisse pas tel quel — c'est
      // ainsi qu'on retire une marque ou un prix sans supprimer le produit.
      brand: draft.brand.trim(), sku: draft.sku.trim(), materials: draft.materials.trim(), productUrl: draft.productUrl.trim(),
      price: draft.price.trim().length > 0 ? Number(draft.price) : null,
      measurements,
    });
    setEditing(null);
    setDraft(null);
  }

  async function createCategory() {
    const label = newCategory.trim();
    if (label.length === 0) return;
    setBusy("category");
    try {
      const response = await fetch("/api/admin/common-catalog/categories", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ label, order: categories.length + 1 }) });
      const payload = await response.json().catch(() => ({})) as { categories?: CommonCategory[]; error?: string };
      if (!response.ok || !payload.categories) throw new Error(payload.error ?? "Création impossible.");
      setCategories(payload.categories);
      setNewCategory("");
      setMessage(`Catégorie « ${label} » créée.`);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Création impossible.");
    } finally {
      setBusy(null);
    }
  }

  /** Ajout d'un asset à la collection commune (point 12B). Le store savait déjà le faire, mais
   *  aucune route ni aucun écran ne l'exposaient : un administrateur pouvait éditer et archiver,
   *  jamais ajouter — et donc jamais rien supprimer physiquement, puisque seuls les assets ajoutés
   *  depuis l'administration le sont. Le modèle 3D reste facultatif. */
  /** Après une création, la liste est RELUE depuis le serveur plutôt que complétée à la main :
   *  c'est la seule façon d'afficher exactement ce qui a été enregistré (galerie, champs
   *  commerciaux, statut), sans reconstituer une fiche côté navigateur. */
  async function refreshAssets() {
    const response = await fetch("/api/admin/common-catalog");
    if (!response.ok) return;
    const payload = await response.json() as { assets?: AdminCommonAsset[] };
    if (payload.assets) setAssets(payload.assets);
  }

  const counts = { published: assets.filter((a) => a.status === "published").length, hidden: assets.filter((a) => a.status === "hidden").length, archived: assets.filter((a) => a.status === "archived").length };

  return <>
    <div className="card" style={{ marginBottom: 20, padding: 16 }}>
      <p className="photo-block-title">Catégories du catalogue</p>
      <div className="catalog-filters" style={{ marginBottom: 10 }}>
        {categories.map((category) => <span key={category.id} className="filter" style={{ cursor: "default" }}>{category.label}{category.builtin ? "" : " ·"}{category.builtin ? "" : " personnalisée"}</span>)}
      </div>
      <div style={{ display: "flex", gap: 8 }}>
        <input className="picker-search" style={{ marginBottom: 0 }} aria-label="Nom de la nouvelle catégorie" placeholder="Nouvelle catégorie (ex. Salle de bain)" value={newCategory} onChange={(event) => setNewCategory(event.target.value)} />
        <button type="button" className="button button-secondary" disabled={busy === "category" || newCategory.trim().length === 0} onClick={createCategory}>Créer</button>
      </div>
      <p className="page-description" style={{ marginTop: 8, fontSize: 11 }}>Les catégories créées ici s&apos;ajoutent aux 13 catégories historiques, dont les identifiants restent stables. Un asset déplacé vers une catégorie personnalisée est reclassé partout où le catalogue est parcouru.</p>
    </div>

    {/* Ajouter un produit à la collection commune (point 12B). */}
    <div className="card" style={{ marginBottom: 20, padding: 16 }}>
      <div className="subhead" style={{ marginBottom: creating ? 14 : 0 }}>
        <h2 style={{ fontSize: 17 }}>Ajouter un produit à la collection</h2>
        <button type="button" className="button button-secondary" data-action="toggle-create" onClick={() => setCreating((open) => !open)}>{creating ? "Fermer" : "Nouveau produit commun ↗"}</button>
      </div>
      {creating && <AdminCommonProductForm
        categories={categories}
        onCancel={() => setCreating(false)}
        onCreated={(name) => { setCreating(false); setMessage(`« ${name} » ajouté au catalogue commun.`); void refreshAssets(); }}
      />}
    </div>

    <div className="catalog-filters" style={{ marginBottom: 10 }}>
      <button type="button" className={`filter ${filter === "tous" ? "active" : ""}`} onClick={() => setFilter("tous")}>Tous ({assets.length})</button>
      <button type="button" className={`filter ${filter === "published" ? "active" : ""}`} onClick={() => setFilter("published")}>Publiés ({counts.published})</button>
      <button type="button" className={`filter ${filter === "hidden" ? "active" : ""}`} onClick={() => setFilter("hidden")}>Masqués ({counts.hidden})</button>
      <button type="button" className={`filter ${filter === "archived" ? "active" : ""}`} onClick={() => setFilter("archived")}>Archivés ({counts.archived})</button>
    </div>
    <input className="picker-search" aria-label="Rechercher un asset commun" placeholder="Rechercher par nom, catégorie ou identifiant…" value={query} onChange={(event) => setQuery(event.target.value)} />
    {message && <p className="page-description" style={{ color: "var(--accent-bright)" }}>{message}</p>}

    <div className="settings-list admin-asset-list">
      {shown.map((asset) => (
        <div className="card setting-row admin-asset-row" key={asset.id} data-asset-id={asset.id} data-status={asset.status}>
          <div className="admin-asset-main">
            <span className="admin-asset-thumb">
              {asset.thumbnailRef && <Image src={asset.thumbnailRef} alt="" fill sizes="72px" style={{ objectFit: "contain" }} unoptimized />}
            </span>
            <div>
              <h3>{asset.name}{asset.premium && <span className="badge badge-warm" style={{ marginLeft: 8 }}>Premium</span>}</h3>
              <p>{asset.categoryLabel} · {COMMON_ASSET_STATUS_LABELS[asset.status]} · {asset.origin === "admin" ? "ajouté depuis l'admin" : "livré avec l'application"} · <code style={{ fontSize: 10 }}>{asset.id}</code></p>
              {editing === asset.id && draft && (
                <div className="admin-asset-form">
                  <label>Nom<input value={draft.name} onChange={(event) => setDraft({ ...draft, name: event.target.value })} /></label>
                  <label>Catégorie<select value={draft.categoryId} onChange={(event) => setDraft({ ...draft, categoryId: event.target.value })}>{categories.map((category) => <option key={category.id} value={category.id}>{category.label}</option>)}</select></label>
                  <label>Style<input value={draft.style} onChange={(event) => setDraft({ ...draft, style: event.target.value })} placeholder="contemporain" /></label>
                  <label>Ordre<input type="number" value={draft.order} onChange={(event) => setDraft({ ...draft, order: event.target.value })} /></label>
                  <label style={{ gridColumn: "1 / -1" }}>Description<input value={draft.description} onChange={(event) => setDraft({ ...draft, description: event.target.value })} /></label>
                  <label style={{ gridColumn: "1 / -1" }}>Tags (séparés par des virgules)<input value={draft.tags} onChange={(event) => setDraft({ ...draft, tags: event.target.value })} /></label>
                  <label>Largeur (m)<input type="number" step="0.01" value={draft.width} onChange={(event) => setDraft({ ...draft, width: event.target.value })} /></label>
                  <label>Profondeur (m)<input type="number" step="0.01" value={draft.depth} onChange={(event) => setDraft({ ...draft, depth: event.target.value })} /></label>
                  <label>Hauteur (m)<input type="number" step="0.01" value={draft.height} onChange={(event) => setDraft({ ...draft, height: event.target.value })} /></label>
                  <label>Marque<input value={draft.brand} onChange={(event) => setDraft({ ...draft, brand: event.target.value })} placeholder="Ex. Atelier Nord" /></label>
                  <label>Référence / SKU<input value={draft.sku} onChange={(event) => setDraft({ ...draft, sku: event.target.value })} /></label>
                  <label>Prix (€)<input type="number" min="0" step="0.01" value={draft.price} onChange={(event) => setDraft({ ...draft, price: event.target.value })} /></label>
                  <label>URL produit<input type="url" value={draft.productUrl} onChange={(event) => setDraft({ ...draft, productUrl: event.target.value })} placeholder="https://…" /></label>
                  <label style={{ gridColumn: "1 / -1" }}>Matériaux<input value={draft.materials} onChange={(event) => setDraft({ ...draft, materials: event.target.value })} placeholder="Chêne massif, tissu bouclé" /></label>
                  {/* Dimensions DÉTAILLÉES, dans l'unité commerciale : ce que lit un client sur la
                     fiche. Les trois champs en mètres ci-dessus, eux, dimensionnent le modèle dans
                     la scène — deux informations différentes, jamais confondues. */}
                  <div style={{ gridColumn: "1 / -1" }}>
                    <p className="photo-block-title">Dimensions du produit ({MEASUREMENT_UNIT})</p>
                    <div className="admin-asset-form" style={{ padding: 0 }}>
                      {measurementFieldsFor(measurementFamilyFor(asset.categoryLabel)).slice(0, 6).map((field) => (
                        <label key={field.id}>{field.label}
                          <input type="number" min="0" step="0.1" data-measurement={field.id} value={draft.measurements[field.id] ?? ""} onChange={(event) => setDraft({ ...draft, measurements: { ...draft.measurements, [field.id]: event.target.value } })} />
                        </label>
                      ))}
                    </div>
                  </div>
                  {/* Vues du produit : ajouter une image, choisir la miniature principale, nommer
                     chaque vue. La miniature principale est toujours la première de la galerie. */}
                  <div style={{ gridColumn: "1 / -1" }}>
                    <p className="photo-block-title">Vues du produit ({asset.gallery.length})</p>
                    <div className="admin-asset-views">
                      {asset.gallery.map((view, index) => (
                        <div key={view.url} className={`admin-asset-view${index === 0 ? " is-main" : ""}`} data-view-index={index}>
                          <span className="admin-asset-view-visual"><Image src={view.url} alt="" fill sizes="96px" style={{ objectFit: "cover" }} unoptimized /></span>
                          <input
                            list="admin-view-labels" placeholder={index === 0 ? "Vue principale" : `Vue ${index + 1}`} maxLength={40} defaultValue={view.label ?? ""}
                            onBlur={(event) => { const value = event.target.value.trim(); if (value !== (view.label ?? "")) void patch(asset.id, { viewLabels: { ...Object.fromEntries(asset.gallery.map((item) => [fileNameOf(item.url), item.label ?? ""])), [fileNameOf(view.url)]: value } }); }}
                          />
                          {index > 0 && <button type="button" className="button button-quiet" data-action="set-main" onClick={() => void patch(asset.id, { thumbnailFile: fileNameOf(view.url), galleryFiles: [fileNameOf(asset.gallery[0].url), ...asset.gallery.slice(1).filter((item) => item.url !== view.url).map((item) => fileNameOf(item.url))] })}>Miniature principale</button>}
                          {index > 0 && <button type="button" className="button button-quiet" data-action="remove-view" onClick={() => void patch(asset.id, { galleryFiles: asset.gallery.slice(1).filter((item) => item.url !== view.url).map((item) => fileNameOf(item.url)) })}>Retirer</button>}
                        </div>
                      ))}
                      <datalist id="admin-view-labels">{SUGGESTED_VIEW_LABELS.map((label) => <option key={label} value={label} />)}</datalist>
                    </div>
                  </div>
                  <label className="admin-asset-check"><input type="checkbox" checked={draft.premium} onChange={(event) => setDraft({ ...draft, premium: event.target.checked })} /> Collection Premium</label>
                  <div style={{ gridColumn: "1 / -1", display: "flex", gap: 8, flexWrap: "wrap" }}>
                    <button type="button" className="button button-primary" disabled={busy === asset.id} onClick={() => save(asset.id)}>Enregistrer</button>
                    <button type="button" className="button button-quiet" onClick={() => { setEditing(null); setDraft(null); }}>Annuler</button>
                    <label className="button button-secondary" style={{ cursor: "pointer" }}>Remplacer la miniature<input type="file" accept=".png,.jpg,.jpeg,.webp" hidden onChange={(event) => { const file = event.target.files?.[0]; if (file) void upload(asset.id, "thumbnail", file); event.target.value = ""; }} /></label>
                    <label className="button button-secondary" style={{ cursor: "pointer" }}>Ajouter une vue<input type="file" accept=".jpg,.jpeg,.png,.webp" hidden onChange={(event) => { const file = event.target.files?.[0]; if (file) void upload(asset.id, "gallery", file); event.target.value = ""; }} /></label>
                    <label className="button button-secondary" style={{ cursor: "pointer" }}>Remplacer le modèle 3D<input type="file" accept=".glb,.gltf" hidden onChange={(event) => { const file = event.target.files?.[0]; if (file) void upload(asset.id, "model", file); event.target.value = ""; }} /></label>
                  </div>
                </div>
              )}
            </div>
          </div>
          <div className="admin-asset-actions">
            <a className="button button-quiet" href={`/catalogue/${encodeURIComponent(asset.id)}`} target="_blank" rel="noreferrer noopener" data-action="open-sheet">Fiche produit ↗</a>
            <button type="button" className="button button-quiet" onClick={() => { setEditing(editing === asset.id ? null : asset.id); setDraft(editing === asset.id ? null : toDraft(asset)); }}>{editing === asset.id ? "Fermer" : "Modifier"}</button>
            {asset.status !== "published" && <button type="button" className="button button-secondary" data-action="publish" disabled={busy === asset.id} onClick={() => patch(asset.id, { status: "published" })}>Publier</button>}
            {asset.status === "published" && <button type="button" className="button button-secondary" data-action="hide" disabled={busy === asset.id} onClick={() => patch(asset.id, { status: "hidden" })}>Masquer</button>}
            {asset.status !== "archived" && <button type="button" className="button button-quiet" data-action="archive" style={{ color: "var(--warning)" }} disabled={busy === asset.id} onClick={() => patch(asset.id, { status: "archived" })}>Archiver</button>}
            {/* Toujours proposé (point 12B) : la boîte de confirmation explique ensuite si la
               suppression est possible et ce qu'elle effacerait — plutôt qu'un bouton absent que
               l'administrateur ne saurait pas interpréter. Jamais destructeur au premier clic. */}
            <button type="button" className="button button-quiet admin-asset-delete" data-action="delete" disabled={busy === asset.id} onClick={() => setConfirmDelete(asset)}>Supprimer définitivement</button>
          </div>
        </div>
      ))}
      {shown.length === 0 && <div className="empty-state"><h3>Aucun asset</h3><p>Aucun asset commun ne correspond à ce filtre.</p></div>}
    </div>

    {/* Confirmation EXPLICITE : nom du produit, dépendances réelles, ce qui sera supprimé, et
       avertissement d'irréversibilité (point 12B). Quand une dépendance existe, la suppression
       n'est même pas proposée : l'archivage l'est, à sa place. */}
    {confirmDelete && <div className="admin-delete-backdrop" role="dialog" aria-modal="true" aria-labelledby="admin-delete-title">
      <div className="admin-delete-dialog card">
        <h3 id="admin-delete-title">Supprimer « {confirmDelete.name} » ?</h3>
        <dl className="admin-delete-facts">
          <div><dt>Identifiant</dt><dd><code>{confirmDelete.id}</code></dd></div>
          <div><dt>Origine</dt><dd>{confirmDelete.origin === "admin" ? "Ajouté depuis l'administration" : "Livré avec l'application"}</dd></div>
          <div><dt>Dépendances</dt><dd>{(confirmDelete.usages ?? 0) === 0 ? "Aucun projet n'utilise ce produit." : `${confirmDelete.usages} projet${(confirmDelete.usages ?? 0) > 1 ? "s" : ""} utilise${(confirmDelete.usages ?? 0) > 1 ? "nt" : ""} ce produit.`}</dd></div>
        </dl>

        {confirmDelete.deletable && (confirmDelete.usages ?? 0) === 0
          ? <>
              {/* Ce qui est réellement effacé dépend de l'origine — et c'est dit honnêtement
                 (point 11). Dans les deux cas le produit ne revient jamais. */}
              <p className="admin-delete-scope">{confirmDelete.filesOnDisk
                ? <>Seront <strong>définitivement effacés</strong> : la fiche et ses métadonnées, sa miniature, son fichier GLB/GLTF et tous les fichiers associés sur le disque.</>
                : <>Ce produit est livré avec l&apos;application : ses fichiers appartiennent au code et restent sur le serveur, mais il sera <strong>définitivement retiré</strong> de la bibliothèque, du catalogue public et de cette console. Il ne réapparaîtra ni après un redémarrage, ni après un déploiement.</>}</p>
              <p className="admin-delete-warning">⚠ Cette action est irréversible. Aucune sauvegarde n&apos;est conservée.</p>
              <div className="admin-delete-actions">
                <button type="button" className="button button-quiet" onClick={() => setConfirmDelete(null)}>Annuler</button>
                <button type="button" className="button button-danger" data-action="confirm-delete" disabled={busy === confirmDelete.id} onClick={() => destroy(confirmDelete)}>{busy === confirmDelete.id ? "Suppression…" : "Supprimer définitivement"}</button>
              </div>
            </>
          : <>
              <p className="admin-delete-scope">La suppression est bloquée : retirer ce produit casserait les projets qui l&apos;utilisent déjà.</p>
              <p className="admin-delete-scope">L&apos;archivage le retire de la bibliothèque active et du catalogue public, tout en continuant de le résoudre pour les projets existants — qui restent ouvrables intacts.</p>
              <div className="admin-delete-actions">
                <button type="button" className="button button-quiet" onClick={() => setConfirmDelete(null)}>Annuler</button>
                {confirmDelete.status !== "archived" && <button type="button" className="button button-primary" data-action="confirm-archive" disabled={busy === confirmDelete.id} onClick={() => archiveFromDialog(confirmDelete)}>Archiver à la place</button>}
              </div>
            </>}
      </div>
    </div>}
  </>;
}
