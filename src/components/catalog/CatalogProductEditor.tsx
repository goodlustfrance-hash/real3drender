"use client";
import { useTranslations } from "@/components/i18n/LanguageProvider";

import { useRouter } from "next/navigation";
import { useCallback, useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { Button } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { CATALOG_MATERIAL_CATEGORIES, CATALOG_PRODUCT_CATEGORIES, CATALOG_PRODUCT_CATEGORY_LABELS, type CatalogProductCategory, type PublicCatalogProduct } from "@/lib/catalog/catalog-product-types";
import type { CatalogProductField, CatalogProductFieldError } from "@/lib/catalog/catalog-product-validation";
import { validateCatalogModel } from "@/lib/catalog/catalog-model-validation";
import { dimensionsFromInputs, errorsByField, validateCatalogProductDraft } from "@/lib/catalog/catalog-product-validation";
import { ProductViewer } from "@/components/catalog/ProductViewer";

function dimensionInput(value: number | undefined, unit?: "m" | "cm"): string { return value === undefined ? "" : String(Number((value * (unit === "m" ? 100 : 1)).toFixed(6))); }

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
  const ui = useTranslations();

  const [broken, setBroken] = useState(false);
  if (broken) return <span className="product-thumb-fallback" role="img" aria-label={ui("Miniature indisponible")}>▨</span>;
  return <Image src={src} alt={ui(alt)} width={96} height={96} unoptimized className="product-thumb-preview" onError={() => setBroken(true)} />;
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
  const ui = useTranslations();

  const router = useRouter();
  const [name, setName] = useState(product?.name ?? "");
  const [category, setCategory] = useState<CatalogProductCategory | "">(product?.category ?? "");
  const [description, setDescription] = useState(product?.description ?? "");
  const [manufacturer, setManufacturer] = useState(product?.manufacturer ?? "");
  const [sku, setSku] = useState(product?.sku ?? "");
  const [price, setPrice] = useState(product?.price?.toString() ?? "");
  const [productUrl, setProductUrl] = useState(product?.productUrl ?? "");
  const [width, setWidth] = useState(dimensionInput(product?.dimensions?.width, product?.dimensions?.unit));
  const [depth, setDepth] = useState(dimensionInput(product?.dimensions?.depth, product?.dimensions?.unit));
  const [height, setHeight] = useState(dimensionInput(product?.dimensions?.height, product?.dimensions?.unit));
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
  /** Pourquoi le modèle choisi est inutilisable, dit AU MOMENT DU CHOIX. */
  const [modelRefusal, setModelRefusal] = useState<string | null>(null);

  /** CONTRÔLER LE MODÈLE QUAND ON LE CHOISIT, PAS QUAND ON ENREGISTRE.
   *
   *  Le serveur refusait déjà correctement un glTF qui dépend d'un .bin voisin — mais il le
   *  refusait APRÈS que la fiche ait été créée. Entre les deux, l'aperçu affichait « Modèle 3D »
   *  pour un fichier inexploitable, et l'utilisateur ne l'apprenait qu'une fois le produit né.
   *
   *  La règle appliquée ici est EXACTEMENT celle du serveur (validateCatalogModel, module pur) :
   *  aucune seconde vérité, aucun risque de divergence. Elle accepte ou refuse le même fichier, au
   *  même motif — simplement plus tôt. */
  const chooseModel = useCallback(async (file: File) => {
    const verdict = validateCatalogModel(file.name, new Uint8Array(await file.arrayBuffer()));
    if ("error" in verdict) { setModelRefusal(verdict.error); setPendingModel(null); return; }
    setModelRefusal(null);
    setPendingModel({ id: file.name, file, url: "" });
  }, []);
  const [dragging, setDragging] = useState(false);
  const [createdId, setCreatedId] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState("");
  const [deleting, setDeleting] = useState(false);
  const busy = useRef(false);
  const [uploaded, setUploaded] = useState(() => new Set<File>());

  const isMaterial = category !== "" && CATALOG_MATERIAL_CATEGORIES.includes(category);
  const errorFor = (field: CatalogProductField) => fieldErrors[field];
  const invalid = (field: CatalogProductField) => (errorFor(field) ? { "aria-invalid": true, "aria-describedby": `cp-error-${field}` } : {});
  // Fonction qui RENVOIE du JSX, jamais un composant défini pendant le rendu : recréer un type de
  // composant à chaque rendu remonterait le sous-arbre et ferait perdre le focus de l'input en
  // cours de saisie dès qu'une erreur apparaît ou disparaît.
  const fieldError = (field: CatalogProductField) => {
    const message = errorFor(field);
    return message ? <p className="field-error" id={`cp-error-${field}`} role="alert">{ui(message)}</p> : null;
  };

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (busy.current) return;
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
    busy.current = true;
    setSaving(true);
    const body = {
      name: name.trim(), category, description: description.trim() || undefined, manufacturer: manufacturer.trim() || undefined,
      sku: sku.trim() || undefined, price: price ? Number(price) : undefined, currency: price ? "EUR" : undefined,
      productUrl: productUrl.trim() || undefined, dimensions: dimensionsFromInputs(width, depth, height),
      materialDefinition: isMaterial ? { baseColorHex, roughness: 0.85 } : undefined,
    };
    try {
      const existingId = product?.id ?? createdId;
      const response = await fetch(existingId ? `/api/catalog/products/${existingId}` : "/api/catalog/products", { method: existingId ? "PATCH" : "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(30_000) });
      const payload = await response.json().catch(() => ({})) as { product?: { id: string }; error?: string; fieldErrors?: CatalogProductFieldError[] };
      if (!response.ok) {
        // Le serveur peut refuser ce que le client a laissé passer (règle plus récente, appel
        // concurrent) : ses erreurs par champ sont affichées telles quelles, jamais avalées.
        if (payload.fieldErrors?.length) setFieldErrors(errorsByField(payload.fieldErrors));
        setFormError(payload.error ?? "L'enregistrement a échoué. Réessayez.");
        setSaving(false);
        return;
      }
      const id = payload.product?.id ?? existingId;
      if (!id) throw new Error("Identifiant produit absent");
      if (!product) setCreatedId(id);
      // Les visuels choisis à l'étape 1 partent maintenant que le produit a un identifiant : la
      // PREMIÈRE photo devient la miniature, les suivantes la galerie. Un échec d'envoi est dit
      // explicitement — jamais un produit créé en silence sans ses photos.
      if (!product && (pending.length > 0 || pendingModel)) {
        for (let index = 0; index < pending.length; index += 1) {
          const item = pending[index];
          if (uploaded.has(item.file)) continue;
          const ok = await uploadTo(id, index === 0 ? "thumbnail" : "gallery", item.file);
          if (!ok) { setFormError("La fiche est créée, mais l'envoi d'un fichier a échoué. Corrigez le fichier puis reprenez l'enregistrement ; aucun doublon de produit ne sera créé."); return; }
          setUploaded(current => new Set(current).add(item.file));
        }
        if (pendingModel && !uploaded.has(pendingModel.file)) {
          if (!await uploadTo(id, "model", pendingModel.file)) { setFormError("La fiche est créée, mais le modèle 3D n'a pas été enregistré. Remplacez-le puis reprenez l'enregistrement."); return; }
          setUploaded(current => new Set(current).add(pendingModel.file));
        }
      }
      setSaved({ id, created: !product });
      setSaving(false);
      if (product) router.refresh();
    } catch {
      setFormError("L'enregistrement a échoué ou le délai de 30 secondes est dépassé. Vérifiez la bibliothèque avant de réessayer.");
    } finally {
      setSaving(false);
      busy.current = false;
    }
  }

  /** Envoi RÉEL d'un fichier vers un produit existant, avec état visible à chaque étape. */
  async function uploadTo(productId: string, kind: UploadKind, file: File): Promise<boolean> {
    setUpload({ kind, file: file.name, phase: "uploading" });
    const form = new FormData();
    form.set("kind", kind);
    form.set("file", file);
    try {
      const response = await fetch(`/api/catalog/products/${productId}/assets`, { method: "POST", body: form, signal: AbortSignal.timeout(60_000) });
      const payload = await response.json().catch(() => ({})) as { error?: string };
      if (!response.ok) { setUpload({ kind, file: file.name, phase: "error", message: payload.error ?? "L'envoi a échoué." }); return false; }
      setUpload({ kind, file: file.name, phase: "done" });
      return true;
    } catch {
      setUpload({ kind, file: file.name, phase: "error", message: "L'envoi a échoué ou le délai de 60 secondes est dépassé. Vérifiez votre connexion puis réessayez." });
      return false;
    }
  }

  /** Ajoute des fichiers à la liste d'attente (création) OU les envoie tout de suite (édition). */
  async function acceptFiles(files: FileList | File[]) {
    if (busy.current) return;
    const list = Array.from(files);
    const images = list.filter((file) => IMAGE_TYPES.includes(file.type));
    const model = list.find((file) => /\.(glb|gltf)$/i.test(file.name));
    if (product) {
      // Produit existant : on envoie immédiatement, comme avant.
      busy.current = true;
      try {
        for (const [index, file] of images.entries()) {
          if (!await uploadTo(product.id, index === 0 && !product.files.thumbnail ? "thumbnail" : "gallery", file)) return;
        }
        if (model && !await uploadTo(product.id, "model", model)) return;
      } finally { busy.current = false; router.refresh(); }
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
    if (!product || busy.current) return;
    busy.current = true;
    try { if (await uploadTo(product.id, kind, file)) router.refresh(); }
    finally { busy.current = false; }
  }

  async function handleDelete() {
    if (!product || deleting) return;
    if (!window.confirm(`Supprimer définitivement « ${product.name} » ? Cette action est irréversible.`)) return;
    setDeleteError("");
    setDeleting(true);
    try {
      const response = await fetch(`/api/catalog/products/${product.id}`, { method: "DELETE", signal: AbortSignal.timeout(30_000) });
      if (response.ok) router.push("/bibliotheque");
      else setDeleteError("La suppression a échoué. Actualisez la fiche puis réessayez.");
    } catch { setDeleteError("La suppression a échoué ou le serveur ne répond pas. Vérifiez la bibliothèque avant de réessayer."); }
    finally { setDeleting(false); }
  }

  return <div className="product-editor">
    {product && <div className="badge badge-neutral" style={{ width: "fit-content" }}>{ui(STATUS_LABEL[product.status])}</div>}

    {/* Confirmation EXPLICITE + suites d'action (point 1) : après une création réussie l'utilisateur
       ne reste jamais devant un formulaire identique en se demandant si quelque chose s'est passé. */}
    {saved && <div className="product-saved" role="status">
      <div className="product-saved-head"><span aria-hidden="true">✓</span><strong>{ui("Produit enregistré")}</strong></div>
      <p>{ui(saved.created ? "Votre produit est créé et visible dans Mes produits." : "Vos modifications sont enregistrées.")}</p>
      <div className="product-saved-actions">
        <Link className="button button-secondary" href="/bibliotheque">{ui("Voir dans Mes produits")}</Link>
        {/* « Mettre en situation » emporte le produit qui vient d'être enregistré : le vendeur
            n'a pas à le retrouver dans le sélecteur (ticket « PARCOURS VENDEUR »). */}
        <Link className="button button-secondary" href={saved.id ? `/projets/nouveau?type=photo&action=product&produits=${encodeURIComponent(saved.id)}` : "/projets/nouveau?type=photo&action=product"}>{ui("Mettre en situation")}</Link>
        {saved.created && saved.id && <Link className="button button-secondary" href={`/bibliotheque/${saved.id}`}>{ui("Modifier")}</Link>}
        {saved.created && <button type="button" className="button button-primary" onClick={() => window.location.assign(new URL("/bibliotheque/nouveau", window.location.href).href)}>{ui("Ajouter un autre produit ↗")}</button>}
      </div>
    </div>}

    {/* Parcours en TROIS étapes (étape "FINAL PRODUCT PASS", point 12) : les visuels d'abord, puis
       l'essentiel, puis l'aperçu et le bouton. Le formulaire administratif d'avant demandait douze
       champs avant la moindre image ; ici on commence par ce qu'un vendeur a réellement sous la
       main — ses photos. Tout le reste est replié sous « Options avancées ». */}
    <form className="product-steps" onSubmit={handleSubmit} noValidate>
      {formError && <p className="upload-error" role="alert">{ui(formError)}</p>}
      {formError && createdId && <Link href={`/bibliotheque/${createdId}`}>{ui("Ouvrir la fiche déjà créée")}</Link>}

      {/* ÉTAPE 1 — VISUELS */}
      <section className="product-step card">
        <header className="product-step-head"><span className="product-step-number">1</span><div><h3>{ui("Vos visuels")}</h3><p>{ui("Une photo suffit pour commencer. La première devient la miniature.")}</p></div></header>

        {!product && <>
          <div
            className={`product-dropzone${dragging ? " is-dragging" : ""}`}
            onDragOver={(event) => { event.preventDefault(); setDragging(true); }}
            onDragLeave={() => setDragging(false)}
            onDrop={(event) => { event.preventDefault(); setDragging(false); if (event.dataTransfer.files.length) acceptFiles(event.dataTransfer.files); }}
          >
            <Icon name="photo" size={30} />
            <strong>{ui("Déposez vos photos")}</strong>
            <small>{ui("PNG, JPEG ou WebP — jusqu'à ")}{MAX_PENDING_PHOTOS} {ui(" images")}</small>
            <label className="button button-secondary product-upload-label">{ui("Parcourir mes fichiers")}<input type="file" accept="image/png,image/jpeg,image/webp" multiple hidden onChange={(event) => { /* `FileList` est une collection VIVANTE : remettre `value` à "" la vide aussitôt. On copie donc les fichiers AVANT de réinitialiser l'input (sans quoi rien n'était ajouté et l'aperçu restait vide). */ const files = Array.from(event.target.files ?? []); event.target.value = ""; if (files.length > 0) acceptFiles(files); }} />
            </label>
          </div>

          {pending.length > 0 && <ul className="product-gallery-edit">
            {pending.map((item, index) => (
              <li key={item.id} className={index === 0 ? "is-cover" : undefined}>
                {/* eslint-disable-next-line @next/next/no-img-element -- aperçu local (objectURL) d'un fichier pas encore envoyé */}
                <img src={item.url} alt={ui("Aperçu de {0}", item.file.name)} />
                {index === 0 && <span className="product-gallery-badge">{ui("Miniature")}</span>}
                <div className="product-gallery-actions">
                  <button type="button" aria-label={ui("Reculer")} disabled={saving || createdId !== null || index === 0} onClick={() => movePending(item.id, -1)}>←</button>
                  <button type="button" aria-label={ui("Avancer")} disabled={saving || createdId !== null || index === pending.length - 1} onClick={() => movePending(item.id, 1)}>→</button>
                  <button type="button" aria-label={ui("Retirer {0}", item.file.name)} disabled={saving || uploaded.has(item.file)} title={ui(uploaded.has(item.file) ? "Photo déjà enregistrée dans la fiche" : undefined)} onClick={() => removePending(item.id)}>✕</button>
                </div>
              </li>
            ))}
          </ul>}

          {/* Le modèle 3D est SÉPARÉ et clairement facultatif : un produit photo-seul est
             immédiatement utilisable dans Photo Studio. */}
          <div className="product-model-slot">
            <div><strong>{ui("Modèle 3D — facultatif")}</strong><small>{ui(pendingModel ? pendingModel.file.name : "GLB ou glTF autonome, géométrie et textures intégrées.")}</small></div>
            <label className="button button-secondary product-upload-label">{ui(pendingModel ? "Remplacer" : "Ajouter un modèle")}
              <input type="file" accept=".glb,.gltf" hidden onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ""; if (file) void chooseModel(file); }} />
            </label>
          </div>
          {modelRefusal && <p className="upload-error" role="alert" data-field="model-refusal">{ui(modelRefusal)}</p>}
        </>}

        {product && <p className="edit-hint">{ui("Les photos et le modèle 3D de ce produit se gèrent dans le bloc « Photos et modèle 3D » ci-dessous.")}</p>}
      </section>

      {/* ÉTAPE 2 — L'ESSENTIEL */}
      <section className="product-step card">
        <header className="product-step-head"><span className="product-step-number">2</span><div><h3>{ui("L'essentiel")}</h3><p>{ui("Deux champs obligatoires, pas un de plus.")}</p></div></header>

        <div className="field">
          <label htmlFor="cp-name">{ui("Nom du produit ")}<span className="required-mark" aria-hidden="true">*</span></label>
          <input id="cp-name" value={name} onChange={(event) => setName(event.target.value)} placeholder={ui("Ex. Canapé Arc")} {...invalid("name")} />
          {fieldError("name")}
        </div>

        <div className="field">
          <label htmlFor="cp-category">{ui("Catégorie ")}<span className="required-mark" aria-hidden="true">*</span></label>
          <select id="cp-category" value={category} onChange={(event) => setCategory(event.target.value as CatalogProductCategory | "")} {...invalid("category")}>
            <option value="">{ui("— Choisissez une catégorie —")}</option>
            {CATALOG_PRODUCT_CATEGORIES.map((item) => <option key={item} value={item}>{ui(CATALOG_PRODUCT_CATEGORY_LABELS[item])}</option>)}
          </select>
          {fieldError("category")}
        </div>

        <div className="field-row">
          <div className="field"><label htmlFor="cp-manufacturer">{ui("Marque (facultatif)")}</label><input id="cp-manufacturer" value={manufacturer} onChange={(event) => setManufacturer(event.target.value)} {...invalid("manufacturer")} />{fieldError("manufacturer")}</div>
          <div className="field"><label htmlFor="cp-sku">{ui("SKU (facultatif)")}</label><input id="cp-sku" value={sku} onChange={(event) => setSku(event.target.value)} {...invalid("sku")} />{fieldError("sku")}</div>
        </div>

        <details className="product-advanced">
          <summary>{ui("Options avancées")}</summary>
          <div className="field">
            <label htmlFor="cp-desc">{ui("Description")}</label>
            <textarea id="cp-desc" rows={3} value={description} onChange={(event) => setDescription(event.target.value)} placeholder={ui("Une description courte et honnête du produit")} {...invalid("description")} />
            {fieldError("description")}
          </div>
          <div className="field-row">
            <div className="field"><label htmlFor="cp-price">{ui("Prix (EUR)")}</label><input id="cp-price" type="number" min="0" step="0.01" value={price} onChange={(event) => setPrice(event.target.value)} {...invalid("price")} />{fieldError("price")}</div>
            <div className="field"><label htmlFor="cp-url">{ui("URL produit")}</label><input id="cp-url" type="url" value={productUrl} onChange={(event) => setProductUrl(event.target.value)} placeholder={ui("https://…")} {...invalid("productUrl")} />{fieldError("productUrl")}</div>
          </div>
          <div className="field">
            <label>{ui("Dimensions en cm")}</label>
            <div className="field-dimensions">
              <input aria-label={ui("Largeur")} type="number" min="0" placeholder={ui("Largeur")} value={width} onChange={(event) => setWidth(event.target.value)} />
              <input aria-label={ui("Profondeur")} type="number" min="0" placeholder={ui("Profondeur")} value={depth} onChange={(event) => setDepth(event.target.value)} />
              <input aria-label={ui("Hauteur")} type="number" min="0" placeholder={ui("Hauteur")} value={height} onChange={(event) => setHeight(event.target.value)} />
            </div>
            {fieldError("dimensions")}
          </div>
          {isMaterial && <div className="field"><label htmlFor="cp-color">{ui("Couleur de base (matériau)")}</label><input id="cp-color" type="color" value={baseColorHex} onChange={(event) => setBaseColorHex(event.target.value)} style={{ width: 60, height: 40, padding: 2 }} /></div>}
        </details>
      </section>

      {/* ÉTAPE 3 — APERÇU + ACTION */}
      <section className="product-step card product-step-preview">
        <header className="product-step-head"><span className="product-step-number">3</span><div><h3>{ui("Aperçu")}</h3><p>{ui("Voilà comment votre produit apparaîtra dans la bibliothèque.")}</p></div></header>
        <div className="product-preview-card">
          <div className="product-preview-media">
            {pending[0]
              // eslint-disable-next-line @next/next/no-img-element -- aperçu local d'un fichier pas encore envoyé
              ? <img src={pending[0].url} alt="" />
              : product?.files.thumbnail
                ? <ThumbnailPreview src={`/api/catalog/products/${product.id}/files/${product.files.thumbnail}`} alt={ui("Miniature de {0}", product.name)} />
                : <span className="product-thumb-fallback" role="img" aria-label={ui("Aucune photo")}><Icon name="photo" size={26} /></span>}
          </div>
          <div className="product-preview-body">
            <strong>{ui(name.trim() || "Nom du produit")}</strong>
            <small>{ui(category ? CATALOG_PRODUCT_CATEGORY_LABELS[category] : "Catégorie")}{ui(manufacturer.trim() ? ` · ${manufacturer.trim()}` : "")}</small>
            <span className="product-preview-tag">{ui(!modelRefusal && (pendingModel || (product?.files.model && product.files.model.format !== "obj")) ? "Modèle 3D" : "Sans modèle 3D")}{ui(pending.length > 0 || product?.files.thumbnail ? " · Photo disponible" : " · Ajoutez une photo pour Photo Studio")}</span>
          </div>
        </div>
        <p className="form-required-note">{ui("Les champs marqués ")}<span className="required-mark">*</span> {ui(" sont obligatoires. Un modèle 3D n'est ")}<strong>{ui("pas")}</strong> {ui(" requis : un produit avec une photo est déjà utilisable comme référence dans Photo Studio.")}</p>
        <Button type="submit" disabled={saving || upload?.phase === "uploading"} className="product-submit">{ui(saving ? "Enregistrement en cours…" : product || createdId ? "Enregistrer ↗" : "Ajouter à ma bibliothèque ↗")}</Button>
      </section>
    </form>

    {product && <div className="card product-files-card">
      <h3>{ui("Photos et modèle 3D")}</h3>
      <p className="page-description">{ui("La miniature et les photos sont validées côté serveur (signature réelle du fichier). Un modèle 3D (.glb/.gltf) rend ce produit réellement plaçable dans Plan Studio — sans modèle valide, le produit reste utilisable comme référence photo (Photo Studio → Produit → Pièce).")}</p>

      <div className="product-files-row">
        <div className="product-thumb-slot">
          {product.files.thumbnail
            ? <ThumbnailPreview src={`/api/catalog/products/${product.id}/files/${product.files.thumbnail}`} alt={ui("Miniature de {0}", product.name)} />
            : <span className="product-thumb-fallback" role="img" aria-label={ui("Aucune miniature")}>▨</span>}
          <small>{ui(product.files.thumbnail ? "Miniature enregistrée" : "Aucune miniature")}</small>
        </div>
        <div className="product-files-actions">
          <label className="button button-secondary product-upload-label">{ui(product.files.thumbnail ? "Remplacer la miniature ↗" : "Ajouter une miniature ↗")}<input type="file" accept="image/png,image/jpeg,image/webp" hidden disabled={upload?.phase === "uploading"} onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ""; if (file) handleUpload("thumbnail", file); }} /></label>
          <label className="button button-secondary product-upload-label">{ui("Photo galerie (")}{product.files.gallery.length}/8) ↗<input type="file" accept="image/png,image/jpeg,image/webp" hidden disabled={upload?.phase === "uploading"} onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ""; if (file) handleUpload("gallery", file); }} /></label>
          {!isMaterial && <label className="button button-secondary product-upload-label">{ui(product.files.model ? ui("Remplacer le modèle 3D ({0}) ↗", product.files.model.format) : "Modèle 3D .glb/.gltf (facultatif) ↗")}<input type="file" accept=".glb,.gltf" hidden disabled={upload?.phase === "uploading"} onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ""; if (file) handleUpload("model", file); }} /></label>}
        </div>
      </div>

      {/* État d'envoi réel (point 1) : le fichier choisi, l'envoi en cours, le succès, l'échec —
         jamais un bouton qui semble n'avoir rien fait. */}
    </div>}

      {upload && <p className={`product-upload-state is-${upload.phase}`} role={upload.phase === "error" ? "alert" : "status"}>
        <span aria-hidden="true">{ui(upload.phase === "uploading" ? "◌" : upload.phase === "done" ? "✓" : "✕")}</span>
        <span><strong>{ui(UPLOAD_LABEL[upload.kind])}</strong> · {ui(upload.file)} — {ui(upload.phase === "uploading" ? "envoi en cours…" : upload.phase === "done" ? "envoyé et enregistré." : upload.message)}</span>
      </p>}

    {product?.files.model && product.files.model.format !== "obj" && <ProductViewer key={product.files.model.file} sheet={{
      id: product.id, name: product.name, categoryLabel: CATALOG_PRODUCT_CATEGORY_LABELS[product.category], status: product.status === "published" ? "published" : "hidden", statusLabel: STATUS_LABEL[product.status],
      published: product.status === "published", premium: false, viewerMode: "360", facts: [], measurements: [],
      modelUrl: `/api/catalog/products/${product.id}/files/${encodeURIComponent(product.files.model.file)}`,
      views: [product.files.thumbnail, ...product.files.gallery].filter((file): file is string => Boolean(file)).map((file, index) => ({ url: `/api/catalog/products/${product.id}/files/${encodeURIComponent(file)}`, label: index === 0 ? "Photo produit" : `Vue ${index + 1}` })),
    }} />}

    {/* Actions destructives séparées visuellement (point 12). */}
    {product && <div className="danger-zone">
      <div>
        <strong>{ui("Supprimer ce produit")}</strong>
        <p>{ui("Le produit, ses photos et son modèle 3D sont définitivement effacés. Cette action est irréversible.")}</p>
        {deleteError && <p role="alert">{ui(deleteError)}</p>}
      </div>
      <button type="button" className="button button-danger" disabled={deleting || saving || upload?.phase === "uploading"} onClick={handleDelete}>{ui(deleting ? "Suppression…" : "Supprimer définitivement")}</button>
    </div>}
  </div>;
}
