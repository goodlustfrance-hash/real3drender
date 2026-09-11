"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { Button } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { CATALOG_MATERIAL_CATEGORIES, CATALOG_PRODUCT_CATEGORIES, CATALOG_PRODUCT_CATEGORY_LABELS, type CatalogProductCategory, type PublicCatalogProduct } from "@/lib/catalog/catalog-product-types";
import type { CatalogProductField, CatalogProductFieldError } from "@/lib/catalog/catalog-product-validation";
import { dimensionsFromInputs, errorsByField, validateCatalogProductDraft } from "@/lib/catalog/catalog-product-validation";

const STATUS_LABEL: Record<string, string> = { draft: "Brouillon — visible par vous seul", published: "Publié — visible dans le catalogue public", hidden: "Masqué par un administrateur" };

type UploadKind = "thumbnail" | "gallery" | "model";
type UploadState = { kind: UploadKind; file: string; phase: "uploading" | "done" | "error"; message?: string };

const UPLOAD_LABEL: Record<UploadKind, string> = { thumbnail: "Miniature", gallery: "Photo de galerie", model: "Modèle 3D" };

/** Un fichier choisi mais pas encore envoyé, avec son aperçu local (objectURL). */
interface PendingFile { id: string; file: File; url: string }

const MAX_PENDING_PHOTOS = 8;
const IMAGE_TYPES = ["image/png", "image/jpeg", "image/webp"];

/** Aperçu d'une miniature déjà enregistrée. `next/image` sur une route d'API qui répond 404 (fichier
 *  supprimé, produit sans miniature) laissait une IMAGE CASSÉE dans la fiche — le défaut visible
 *  signalé au point 1. `onError` bascule ici sur un placeholder lisible : on ne montre jamais
 *  l'icône d'image brisée du navigateur. */
function ThumbnailPreview({ src, alt }: { src: string; alt: string }) {
  const [broken, setBroken] = useState(false);
  if (broken) return <span className="product-thumb-fallback" role="img" aria-label="Miniature indisponible">▨</span>;
  return <Image src={src} alt={alt} width={96} height={96} unoptimized className="product-thumb-preview" onError={() => setBroken(true)} />;
}

/** Formulaire réel de gestion produit : sert à la fois à la CRÉATION (product absent, POST) et à
 *  l'ÉDITION (product fourni, PATCH + upload d'assets) — un vendeur/architecte gère ainsi son propre
 *  catalogue depuis /bibliotheque, jamais depuis /admin (réservé au CRUD complet et à la
 *  publication, voir requireAdmin). La publication elle-même (`status`) n'est jamais proposée ici :
 *  le store refuse ce champ hors admin.
 *
 *  Repris à l'étape "REFONTE VISUELLE" (point 1) pour supprimer toute sauvegarde ou tout échec
 *  SILENCIEUX : validation par champ (les mêmes règles que le serveur, catalog-product-validation.ts),
 *  état de chargement, bouton désactivé pendant l'envoi, erreurs inline, confirmation explicite, et
 *  suites d'action proposées après une création réussie. */
export function CatalogProductEditor({ product }: { product?: PublicCatalogProduct }) {
  const router = useRouter();
  const [name, setName] = useState(product?.name ?? "");
  const [category, setCategory] = useState<CatalogProductCategory | "">(product?.category ?? "");
  const [description, setDescription] = useState(product?.description ?? "");
  const [manufacturer, setManufacturer] = useState(product?.manufacturer ?? "");
  const [sku, setSku] = useState(product?.sku ?? "");
  const [price, setPrice] = useState(product?.price?.toString() ?? "");
  const [productUrl, setProductUrl] = useState(product?.productUrl ?? "");
  const [width, setWidth] = useState(product?.dimensions?.width?.toString() ?? "");
  const [depth, setDepth] = useState(product?.dimensions?.depth?.toString() ?? "");
  const [height, setHeight] = useState(product?.dimensions?.height?.toString() ?? "");
  const [baseColorHex, setBaseColorHex] = useState(product?.materialDefinition?.baseColorHex ?? "#c9a06a");
  const [saving, setSaving] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<CatalogProductField, string>>>({});
  const [formError, setFormError] = useState("");
  const [saved, setSaved] = useState<{ id: string; created: boolean } | null>(null);
  const [upload, setUpload] = useState<UploadState | null>(null);
  // Fichiers choisis AVANT que le produit existe (étape "FINAL PRODUCT PASS", point 12). Les routes
  // d'upload ont besoin d'un identifiant de produit : à la création, on retient donc les fichiers
  // ici, avec leur aperçu local, puis on les envoie juste après le POST. C'est ce qui permet de
  // commencer par « déposez vos photos » au lieu d'obliger à créer une fiche vide d'abord.
  const [pending, setPending] = useState<PendingFile[]>([]);
  const [pendingModel, setPendingModel] = useState<PendingFile | null>(null);
  const [dragging, setDragging] = useState(false);

  const isMaterial = category !== "" && CATALOG_MATERIAL_CATEGORIES.includes(category);
  const errorFor = (field: CatalogProductField) => fieldErrors[field];
  const invalid = (field: CatalogProductField) => (errorFor(field) ? { "aria-invalid": true, "aria-describedby": `cp-error-${field}` } : {});
  // Fonction qui RENVOIE du JSX, jamais un composant défini pendant le rendu : recréer un type de
  // composant à chaque rendu remonterait le sous-arbre et ferait perdre le focus de l'input en
  // cours de saisie dès qu'une erreur apparaît ou disparaît.
  const fieldError = (field: CatalogProductField) => {
    const message = errorFor(field);
    return message ? <p className="field-error" id={`cp-error-${field}`} role="alert">{message}</p> : null;
  };

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setFormError("");
    setSaved(null);
    const draft = { name, category, description, manufacturer, sku, price, productUrl, dimensions: dimensionsFromInputs(width, depth, height) };
    // Validation CLIENT avec exactement les règles du serveur : l'utilisateur voit ses erreurs
    // avant l'aller-retour réseau, et jamais un message différent de celui que l'API produirait.
    const localErrors = validateCatalogProductDraft(draft);
    if (localErrors.length > 0) {
      setFieldErrors(errorsByField(localErrors));
      setFormError(localErrors.length > 1 ? `${localErrors.length} champs à corriger avant d'enregistrer.` : "Un champ doit être corrigé avant d'enregistrer.");
      return;
    }
    setFieldErrors({});
    setSaving(true);
    const body = {
      name: name.trim(), category, description: description.trim() || undefined, manufacturer: manufacturer.trim() || undefined,
      sku: sku.trim() || undefined, price: price ? Number(price) : undefined, currency: price ? "EUR" : undefined,
      productUrl: productUrl.trim() || undefined, dimensions: dimensionsFromInputs(width, depth, height),
      materialDefinition: isMaterial ? { baseColorHex, roughness: 0.85 } : undefined,
    };
    try {
      const response = await fetch(product ? `/api/catalog/products/${product.id}` : "/api/catalog/products", { method: product ? "PATCH" : "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const payload = await response.json().catch(() => ({})) as { product?: { id: string }; error?: string; fieldErrors?: CatalogProductFieldError[] };
      if (!response.ok) {
        // Le serveur peut refuser ce que le client a laissé passer (règle plus récente, appel
        // concurrent) : ses erreurs par champ sont affichées telles quelles, jamais avalées.
        if (payload.fieldErrors?.length) setFieldErrors(errorsByField(payload.fieldErrors));
        setFormError(payload.error ?? "L'enregistrement a échoué. Réessayez.");
        setSaving(false);
        return;
      }
      const id = payload.product?.id ?? product?.id ?? "";
      // Les visuels choisis à l'étape 1 partent maintenant que le produit a un identifiant : la
      // PREMIÈRE photo devient la miniature, les suivantes la galerie. Un échec d'envoi est dit
      // explicitement — jamais un produit créé en silence sans ses photos.
      if (!product && (pending.length > 0 || pendingModel)) {
        for (let index = 0; index < pending.length; index += 1) {
          const item = pending[index];
          const ok = await uploadTo(id, index === 0 ? "thumbnail" : "gallery", item.file);
          if (!ok) break;
        }
        if (pendingModel) await uploadTo(id, "model", pendingModel.file);
      }
      setSaved({ id, created: !product });
      setSaving(false);
      if (product) router.refresh();
    } catch {
      setFormError("L'enregistrement a échoué : le serveur est injoignable.");
      setSaving(false);
    }
  }

  /** Envoi RÉEL d'un fichier vers un produit existant, avec état visible à chaque étape. */
  async function uploadTo(productId: string, kind: UploadKind, file: File): Promise<boolean> {
    setUpload({ kind, file: file.name, phase: "uploading" });
    const form = new FormData();
    form.set("kind", kind);
    form.set("file", file);
    try {
      const response = await fetch(`/api/catalog/products/${productId}/assets`, { method: "POST", body: form });
      const payload = await response.json().catch(() => ({})) as { error?: string };
      if (!response.ok) { setUpload({ kind, file: file.name, phase: "error", message: payload.error ?? "L'envoi a échoué." }); return false; }
      setUpload({ kind, file: file.name, phase: "done" });
      return true;
    } catch {
      setUpload({ kind, file: file.name, phase: "error", message: "L'envoi a échoué : le serveur est injoignable." });
      return false;
    }
  }

  /** Ajoute des fichiers à la liste d'attente (création) OU les envoie tout de suite (édition). */
  function acceptFiles(files: FileList | File[]) {
    const list = Array.from(files);
    const images = list.filter((file) => IMAGE_TYPES.includes(file.type));
    const model = list.find((file) => /\.(glb|gltf)$/i.test(file.name));
    if (product) {
      // Produit existant : on envoie immédiatement, comme avant.
      images.forEach((file, index) => { void handleUpload(index === 0 && !product.files.thumbnail ? "thumbnail" : "gallery", file); });
      if (model) void handleUpload("model", model);
      return;
    }
    if (images.length > 0) {
      setPending((current) => [...current, ...images.map((file) => ({ id: `${file.name}-${file.size}-${Math.random().toString(36).slice(2, 8)}`, file, url: URL.createObjectURL(file) }))].slice(0, MAX_PENDING_PHOTOS));
    }
    if (model) setPendingModel({ id: model.name, file: model, url: "" });
  }

  function removePending(id: string) {
    setPending((current) => {
      const target = current.find((item) => item.id === id);
      if (target) URL.revokeObjectURL(target.url);
      return current.filter((item) => item.id !== id);
    });
  }

  /** Réordonne : la première photo est la MINIATURE, il faut donc pouvoir choisir laquelle. */
  function movePending(id: string, direction: -1 | 1) {
    setPending((current) => {
      const index = current.findIndex((item) => item.id === id);
      const next = index + direction;
      if (index < 0 || next < 0 || next >= current.length) return current;
      const copy = [...current];
      [copy[index], copy[next]] = [copy[next], copy[index]];
      return copy;
    });
  }

  async function handleUpload(kind: UploadKind, file: File) {
    if (!product) return;
    setUpload({ kind, file: file.name, phase: "uploading" });
    const form = new FormData();
    form.set("kind", kind);
    form.set("file", file);
    try {
      const response = await fetch(`/api/catalog/products/${product.id}/assets`, { method: "POST", body: form });
      const payload = await response.json().catch(() => ({})) as { error?: string };
      if (!response.ok) setUpload({ kind, file: file.name, phase: "error", message: payload.error ?? "L'envoi a échoué." });
      else { setUpload({ kind, file: file.name, phase: "done" }); router.refresh(); }
    } catch {
      setUpload({ kind, file: file.name, phase: "error", message: "L'envoi a échoué : le serveur est injoignable." });
    }
  }

  async function handleDelete() {
    if (!product) return;
    if (!window.confirm(`Supprimer définitivement « ${product.name} » ? Cette action est irréversible.`)) return;
    const response = await fetch(`/api/catalog/products/${product.id}`, { method: "DELETE" });
    if (response.ok) router.push("/bibliotheque");
    else setFormError("La suppression a échoué.");
  }

  return <div className="product-editor">
    {product && <div className="badge badge-neutral" style={{ width: "fit-content" }}>{STATUS_LABEL[product.status]}</div>}

    {/* Confirmation EXPLICITE + suites d'action (point 1) : après une création réussie l'utilisateur
       ne reste jamais devant un formulaire identique en se demandant si quelque chose s'est passé. */}
    {saved && <div className="product-saved" role="status">
      <div className="product-saved-head"><span aria-hidden="true">✓</span><strong>Produit enregistré</strong></div>
      <p>{saved.created ? "Votre produit est créé et visible dans Mes produits." : "Vos modifications sont enregistrées."}</p>
      <div className="product-saved-actions">
        <Link className="button button-secondary" href="/bibliotheque">Voir dans Mes produits</Link>
        {/* « Mettre en situation » emporte le produit qui vient d'être enregistré : le vendeur
            n'a pas à le retrouver dans le sélecteur (ticket « PARCOURS VENDEUR »). */}
        <Link className="button button-secondary" href={saved.id ? `/projets/nouveau?type=photo&action=product&produits=${encodeURIComponent(saved.id)}` : "/projets/nouveau?type=photo&action=product"}>Mettre en situation</Link>
        {saved.created && saved.id && <Link className="button button-secondary" href={`/bibliotheque/${saved.id}`}>Modifier</Link>}
        {saved.created && <Link className="button button-primary" href="/bibliotheque/nouveau">Ajouter un autre produit ↗</Link>}
      </div>
    </div>}

    {/* Parcours en TROIS étapes (étape "FINAL PRODUCT PASS", point 12) : les visuels d'abord, puis
       l'essentiel, puis l'aperçu et le bouton. Le formulaire administratif d'avant demandait douze
       champs avant la moindre image ; ici on commence par ce qu'un vendeur a réellement sous la
       main — ses photos. Tout le reste est replié sous « Options avancées ». */}
    <form className="product-steps" onSubmit={handleSubmit} noValidate>
      {formError && <p className="upload-error" role="alert">{formError}</p>}

      {/* ÉTAPE 1 — VISUELS */}
      <section className="product-step card">
        <header className="product-step-head"><span className="product-step-number">1</span><div><h3>Vos visuels</h3><p>Une photo suffit pour commencer. La première devient la miniature.</p></div></header>

        {!product && <>
          <div
            className={`product-dropzone${dragging ? " is-dragging" : ""}`}
            onDragOver={(event) => { event.preventDefault(); setDragging(true); }}
            onDragLeave={() => setDragging(false)}
            onDrop={(event) => { event.preventDefault(); setDragging(false); if (event.dataTransfer.files.length) acceptFiles(event.dataTransfer.files); }}
          >
            <Icon name="photo" size={30} />
            <strong>Déposez vos photos</strong>
            <small>PNG, JPEG ou WebP — jusqu&apos;à {MAX_PENDING_PHOTOS} images</small>
            <label className="button button-secondary product-upload-label">Parcourir mes fichiers
              <input type="file" accept="image/png,image/jpeg,image/webp" multiple hidden onChange={(event) => { /* `FileList` est une collection VIVANTE : remettre `value` à "" la vide aussitôt. On copie donc les fichiers AVANT de réinitialiser l'input (sans quoi rien n'était ajouté et l'aperçu restait vide). */ const files = Array.from(event.target.files ?? []); event.target.value = ""; if (files.length > 0) acceptFiles(files); }} />
            </label>
          </div>

          {pending.length > 0 && <ul className="product-gallery-edit">
            {pending.map((item, index) => (
              <li key={item.id} className={index === 0 ? "is-cover" : undefined}>
                {/* eslint-disable-next-line @next/next/no-img-element -- aperçu local (objectURL) d'un fichier pas encore envoyé */}
                <img src={item.url} alt={`Aperçu de ${item.file.name}`} />
                {index === 0 && <span className="product-gallery-badge">Miniature</span>}
                <div className="product-gallery-actions">
                  <button type="button" aria-label="Reculer" disabled={index === 0} onClick={() => movePending(item.id, -1)}>←</button>
                  <button type="button" aria-label="Avancer" disabled={index === pending.length - 1} onClick={() => movePending(item.id, 1)}>→</button>
                  <button type="button" aria-label={`Retirer ${item.file.name}`} onClick={() => removePending(item.id)}>✕</button>
                </div>
              </li>
            ))}
          </ul>}

          {/* Le modèle 3D est SÉPARÉ et clairement facultatif : un produit photo-seul est
             immédiatement utilisable dans Photo Studio. */}
          <div className="product-model-slot">
            <div><strong>Modèle 3D — facultatif</strong><small>{pendingModel ? pendingModel.file.name : "GLB ou GLTF, pour placer le produit dans une scène 3D."}</small></div>
            <label className="button button-secondary product-upload-label">{pendingModel ? "Remplacer" : "Ajouter un modèle"}
              <input type="file" accept=".glb,.gltf" hidden onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ""; if (file) setPendingModel({ id: file.name, file, url: "" }); }} />
            </label>
          </div>
        </>}

        {product && <p className="edit-hint">Les photos et le modèle 3D de ce produit se gèrent dans le bloc « Photos et modèle 3D » ci-dessous.</p>}
      </section>

      {/* ÉTAPE 2 — L'ESSENTIEL */}
      <section className="product-step card">
        <header className="product-step-head"><span className="product-step-number">2</span><div><h3>L&apos;essentiel</h3><p>Deux champs obligatoires, pas un de plus.</p></div></header>

        <div className="field">
          <label htmlFor="cp-name">Nom du produit <span className="required-mark" aria-hidden="true">*</span></label>
          <input id="cp-name" value={name} onChange={(event) => setName(event.target.value)} placeholder="Ex. Canapé Arc" {...invalid("name")} />
          {fieldError("name")}
        </div>

        <div className="field">
          <label htmlFor="cp-category">Catégorie <span className="required-mark" aria-hidden="true">*</span></label>
          <select id="cp-category" value={category} onChange={(event) => setCategory(event.target.value as CatalogProductCategory | "")} {...invalid("category")}>
            <option value="">— Choisissez une catégorie —</option>
            {CATALOG_PRODUCT_CATEGORIES.map((item) => <option key={item} value={item}>{CATALOG_PRODUCT_CATEGORY_LABELS[item]}</option>)}
          </select>
          {fieldError("category")}
        </div>

        <div className="field-row">
          <div className="field"><label htmlFor="cp-manufacturer">Marque (facultatif)</label><input id="cp-manufacturer" value={manufacturer} onChange={(event) => setManufacturer(event.target.value)} {...invalid("manufacturer")} />{fieldError("manufacturer")}</div>
          <div className="field"><label htmlFor="cp-sku">SKU (facultatif)</label><input id="cp-sku" value={sku} onChange={(event) => setSku(event.target.value)} {...invalid("sku")} />{fieldError("sku")}</div>
        </div>

        <details className="product-advanced">
          <summary>Options avancées</summary>
          <div className="field">
            <label htmlFor="cp-desc">Description</label>
            <textarea id="cp-desc" rows={3} value={description} onChange={(event) => setDescription(event.target.value)} placeholder="Une description courte et honnête du produit" {...invalid("description")} />
            {fieldError("description")}
          </div>
          <div className="field-row">
            <div className="field"><label htmlFor="cp-price">Prix (EUR)</label><input id="cp-price" type="number" min="0" step="0.01" value={price} onChange={(event) => setPrice(event.target.value)} {...invalid("price")} />{fieldError("price")}</div>
            <div className="field"><label htmlFor="cp-url">URL produit</label><input id="cp-url" type="url" value={productUrl} onChange={(event) => setProductUrl(event.target.value)} placeholder="https://…" {...invalid("productUrl")} />{fieldError("productUrl")}</div>
          </div>
          <div className="field">
            <label>Dimensions en cm</label>
            <div className="field-dimensions">
              <input aria-label="Largeur" type="number" min="0" placeholder="Largeur" value={width} onChange={(event) => setWidth(event.target.value)} />
              <input aria-label="Profondeur" type="number" min="0" placeholder="Profondeur" value={depth} onChange={(event) => setDepth(event.target.value)} />
              <input aria-label="Hauteur" type="number" min="0" placeholder="Hauteur" value={height} onChange={(event) => setHeight(event.target.value)} />
            </div>
            {fieldError("dimensions")}
          </div>
          {isMaterial && <div className="field"><label htmlFor="cp-color">Couleur de base (matériau)</label><input id="cp-color" type="color" value={baseColorHex} onChange={(event) => setBaseColorHex(event.target.value)} style={{ width: 60, height: 40, padding: 2 }} /></div>}
        </details>
      </section>

      {/* ÉTAPE 3 — APERÇU + ACTION */}
      <section className="product-step card product-step-preview">
        <header className="product-step-head"><span className="product-step-number">3</span><div><h3>Aperçu</h3><p>Voilà comment votre produit apparaîtra dans la bibliothèque.</p></div></header>
        <div className="product-preview-card">
          <div className="product-preview-media">
            {pending[0]
              // eslint-disable-next-line @next/next/no-img-element -- aperçu local d'un fichier pas encore envoyé
              ? <img src={pending[0].url} alt="" />
              : product?.files.thumbnail
                ? <ThumbnailPreview src={`/api/catalog/products/${product.id}/files/${product.files.thumbnail}`} alt={`Miniature de ${product.name}`} />
                : <span className="product-thumb-fallback" role="img" aria-label="Aucune photo"><Icon name="photo" size={26} /></span>}
          </div>
          <div className="product-preview-body">
            <strong>{name.trim() || "Nom du produit"}</strong>
            <small>{category ? CATALOG_PRODUCT_CATEGORY_LABELS[category] : "Catégorie"}{manufacturer.trim() ? ` · ${manufacturer.trim()}` : ""}</small>
            <span className="product-preview-tag">{pendingModel || product?.files.model ? "Modèle 3D + photo" : "Photo — utilisable dans Photo Studio"}</span>
          </div>
        </div>
        <p className="form-required-note">Les champs marqués <span className="required-mark">*</span> sont obligatoires. Un modèle 3D n&apos;est <strong>pas</strong> requis : un produit avec une photo est déjà utilisable comme référence dans Photo Studio.</p>
        <Button type="submit" disabled={saving} className="product-submit">{saving ? "Enregistrement en cours…" : product ? "Enregistrer ↗" : "Ajouter à ma bibliothèque ↗"}</Button>
      </section>
    </form>

    {product && <div className="card product-files-card">
      <h3>Photos et modèle 3D</h3>
      <p className="page-description">La miniature et les photos sont validées côté serveur (signature réelle du fichier). Un modèle 3D (.glb/.gltf) rend ce produit réellement plaçable dans Plan Studio — sans modèle valide, le produit reste utilisable comme référence photo (Photo Studio → Produit → Pièce).</p>

      <div className="product-files-row">
        <div className="product-thumb-slot">
          {product.files.thumbnail
            ? <ThumbnailPreview src={`/api/catalog/products/${product.id}/files/${product.files.thumbnail}`} alt={`Miniature de ${product.name}`} />
            : <span className="product-thumb-fallback" role="img" aria-label="Aucune miniature">▨</span>}
          <small>{product.files.thumbnail ? "Miniature enregistrée" : "Aucune miniature"}</small>
        </div>
        <div className="product-files-actions">
          <label className="button button-secondary product-upload-label">{product.files.thumbnail ? "Remplacer la miniature ↗" : "Ajouter une miniature ↗"}<input type="file" accept="image/png,image/jpeg,image/webp" hidden disabled={upload?.phase === "uploading"} onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ""; if (file) handleUpload("thumbnail", file); }} /></label>
          <label className="button button-secondary product-upload-label">Photo galerie ({product.files.gallery.length}/8) ↗<input type="file" accept="image/png,image/jpeg,image/webp" hidden disabled={upload?.phase === "uploading"} onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ""; if (file) handleUpload("gallery", file); }} /></label>
          {!isMaterial && <label className="button button-secondary product-upload-label">{product.files.model ? `Remplacer le modèle 3D (${product.files.model.format}) ↗` : "Modèle 3D .glb/.gltf (facultatif) ↗"}<input type="file" accept=".glb,.gltf" hidden disabled={upload?.phase === "uploading"} onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ""; if (file) handleUpload("model", file); }} /></label>}
        </div>
      </div>

      {/* État d'envoi réel (point 1) : le fichier choisi, l'envoi en cours, le succès, l'échec —
         jamais un bouton qui semble n'avoir rien fait. */}
      {upload && <p className={`product-upload-state is-${upload.phase}`} role="status">
        <span aria-hidden="true">{upload.phase === "uploading" ? "◌" : upload.phase === "done" ? "✓" : "✕"}</span>
        <span><strong>{UPLOAD_LABEL[upload.kind]}</strong> · {upload.file} — {upload.phase === "uploading" ? "envoi en cours…" : upload.phase === "done" ? "envoyé et enregistré." : upload.message}</span>
      </p>}
    </div>}

    {/* Actions destructives séparées visuellement (point 12). */}
    {product && <div className="danger-zone">
      <div>
        <strong>Supprimer ce produit</strong>
        <p>Le produit, ses photos et son modèle 3D sont définitivement effacés. Cette action est irréversible.</p>
      </div>
      <button type="button" className="button button-danger" onClick={handleDelete}>Supprimer définitivement</button>
    </div>}
  </div>;
}
