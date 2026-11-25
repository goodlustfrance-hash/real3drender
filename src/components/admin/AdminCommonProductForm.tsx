"use client";
import { useTranslations } from "@/components/i18n/LanguageProvider";

import Image from "next/image";
import { useMemo, useState } from "react";
import { Button } from "@/components/ui/Button";
import type { CommonCategory } from "@/lib/catalog/common-catalog-types";
import { measurementFamilyFor, measurementFieldsFor, MEASUREMENT_UNIT } from "@/lib/catalog/product-measurements";
import { SUGGESTED_VIEW_LABELS } from "@/lib/catalog/product-sheet";

// FORMULAIRE « Ajouter un produit » du CATALOGUE COMMUN (ticket « CATALOGUE COMMUN PRODUITS »).
//
// Il reprend délibérément le confort du parcours vendeur (« Mes produits ») : des sections claires,
// plusieurs images avec aperçu, le choix de la miniature principale, un modèle 3D facultatif, et
// des dimensions détaillées nommées — pas trois cases « largeur / profondeur / hauteur ».
//
// Rien n'est envoyé que l'administrateur n'ait saisi : les champs vides ne partent pas, et aucune
// valeur par défaut commerciale (prix, marque) n'est inventée.
interface PickedImage { file: File; url: string; label: string }

export function AdminCommonProductForm({ categories, onCreated, onCancel }: {
  categories: CommonCategory[];
  onCreated: (message: string) => void;
  onCancel: () => void;
}) {
  const ui = useTranslations();

  const [images, setImages] = useState<PickedImage[]>([]);
  const [mainIndex, setMainIndex] = useState(0);
  const [categoryId, setCategoryId] = useState("");
  const [measurements, setMeasurements] = useState<Record<string, string>>({});
  const [model, setModel] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  // Les mesures proposées suivent la CATÉGORIE choisie : un canapé demande une profondeur
  // d'assise, une table un diamètre. Aucune n'est jamais interdite — seul l'ordre change.
  const fields = useMemo(() => {
    const label = categories.find((category) => category.id === categoryId)?.label ?? categoryId;
    return measurementFieldsFor(measurementFamilyFor(label || "assise"));
  }, [categories, categoryId]);

  function addImages(files: FileList | null) {
    if (!files) return;
    const picked = [...files].map((file) => ({ file, url: URL.createObjectURL(file), label: "" }));
    setImages((current) => [...current, ...picked].slice(0, 12));
  }

  function removeImage(index: number) {
    setImages((current) => current.filter((_, position) => position !== index));
    setMainIndex((current) => (index === current ? 0 : index < current ? current - 1 : current));
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (images.length === 0) { setError("Ajoutez au moins une image du produit."); return; }
    const form = new FormData(event.currentTarget);
    // Les fichiers sont ajoutés à la main, dans l'ordre affiché : c'est cet ordre qui devient celui
    // de la galerie, et `mainImage` désigne la miniature principale.
    form.delete("imagePicker");
    for (const image of images) { form.append("images", image.file); form.append("viewLabels", image.label); }
    form.set("mainImage", String(mainIndex));
    if (model) form.set("model", model);
    const filled = Object.fromEntries(Object.entries(measurements).filter(([, value]) => value.trim().length > 0));
    form.set("measurements", JSON.stringify(filled));

    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/admin/common-catalog", { method: "POST", body: form });
      const payload = await response.json().catch(() => ({})) as { asset?: { name: string }; error?: string };
      if (!response.ok || !payload.asset) throw new Error(payload.error ?? "La création a échoué.");
      onCreated(payload.asset.name);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "La création a échoué.");
    } finally {
      setBusy(false);
    }
  }

  return <form className="product-form" onSubmit={submit} data-form="common-product">
    <section className="product-form-section">
      <h3>{ui("Produit")}</h3>
      <div className="product-form-grid">
        <label>{ui("Nom du produit ")}<span className="required-mark">*</span><input name="name" required maxLength={120} placeholder={ui("Ex. Canapé 3 places Lisbonne")} /></label>
        <label>{ui("Catégorie ")}<span className="required-mark">*</span>
          <select name="categoryId" required value={categoryId} onChange={(event) => setCategoryId(event.target.value)}>
            <option value="" disabled>{ui("— Choisissez —")}</option>
            {categories.map((category) => <option key={category.id} value={category.id}>{ui(category.label)}</option>)}
          </select>
        </label>
        <label>{ui("Marque")}<input name="brand" maxLength={80} placeholder={ui("Ex. Atelier Nord")} /></label>
        <label>{ui("Référence / SKU")}<input name="sku" maxLength={60} placeholder={ui("Ex. CAN-3P-LIS-BEI")} /></label>
        <label>{ui("Prix (€)")}<input name="price" type="number" min="0" step="0.01" placeholder={ui("Ex. 1290")} /></label>
        <label>{ui("URL produit (facultatif)")}<input name="productUrl" type="url" maxLength={300} placeholder={ui("https://…")} /></label>
        <label className="product-form-wide">{ui("Description")}<textarea name="description" rows={3} maxLength={600} placeholder={ui("Ce que le produit est, en une ou deux phrases honnêtes.")} /></label>
        <label className="product-form-wide">{ui("Matériaux")}<input name="materials" maxLength={200} placeholder={ui("Ex. Chêne massif, tissu bouclé, pieds laiton")} /></label>
      </div>
    </section>

    <section className="product-form-section">
      <h3>{ui("Images du produit")}</h3>
      <p className="product-form-hint">{ui("JPG, JPEG, PNG ou WEBP — plusieurs images acceptées. Choisissez la miniature principale, et nommez chaque vue si vous le souhaitez (")}{ui(SUGGESTED_VIEW_LABELS.slice(0, 5).join(", "))}).</p>
      <label className="button button-secondary product-form-file">
        {ui("Ajouter des images")}<input name="imagePicker" type="file" accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp" multiple hidden onChange={(event) => { addImages(event.target.files); event.target.value = ""; }} />
      </label>
      {images.length > 0 && <div className="product-form-images" data-field="images">
        {images.map((image, index) => (
          <div key={image.url} className={`product-form-image${index === mainIndex ? " is-main" : ""}`} data-image-index={index}>
            <span className="product-form-image-visual"><Image src={image.url} alt="" fill sizes="120px" style={{ objectFit: "cover" }} unoptimized /></span>
            <label className="product-form-main"><input type="radio" name="mainImageChoice" checked={index === mainIndex} onChange={() => setMainIndex(index)} /> {ui(" Miniature principale")}</label>
            <input
              className="product-form-label" list="view-label-suggestions" placeholder={ui(index === 0 ? "Vue principale" : ui("Vue {0}", index + 1))} maxLength={40} value={image.label}
              onChange={(event) => setImages((current) => current.map((item, position) => (position === index ? { ...item, label: event.target.value } : item)))}
            />
            <button type="button" className="product-form-remove" onClick={() => removeImage(index)} aria-label={ui("Retirer l'image {0}", index + 1)}>{ui("Retirer")}</button>
          </div>
        ))}
        <datalist id="view-label-suggestions">{SUGGESTED_VIEW_LABELS.map((label) => <option key={label} value={label} />)}</datalist>
      </div>}
    </section>

    <section className="product-form-section">
      <h3>{ui("Modèle 3D (facultatif)")}</h3>
      <p className="product-form-hint">{ui("Un fichier GLB ou GLTF ajoute une ")}<strong>{ui("vue 360°")}</strong> {ui(" réellement tournable sur la fiche, et rend le produit plaçable dans une scène. Sans lui, le produit reste utilisable comme référence visuelle.")}</p>
      <label className="button button-secondary product-form-file">
        {ui(model ? ui("Modèle : {0}", model.name) : "Choisir un fichier GLB / GLTF")}
        <input type="file" accept=".glb,.gltf" hidden onChange={(event) => { setModel(event.target.files?.[0] ?? null); event.target.value = ""; }} />
      </label>
    </section>

    <section className="product-form-section">
      <h3>{ui("Dimensions (")}{ui(MEASUREMENT_UNIT)})</h3>
      <p className="product-form-hint">{ui("Renseignez ce qui est mesuré ; les champs vides n'apparaissent pas sur la fiche.")}</p>
      <div className="product-form-grid">
        {fields.map((field) => (
          <label key={field.id}>{ui(field.label)}{field.hint ? <small> — {ui(field.hint)}</small> : null}
            <input type="number" min="0" step="0.1" data-measurement={field.id} value={measurements[field.id] ?? ""} onChange={(event) => setMeasurements((current) => ({ ...current, [field.id]: event.target.value }))} placeholder={ui(MEASUREMENT_UNIT)} />
          </label>
        ))}
      </div>
    </section>

    {error && <p className="upload-error" role="alert">{ui(error)}</p>}
    <div className="product-form-actions">
      <Button type="submit" disabled={busy}>{ui(busy ? "Création…" : "Créer le produit ↗")}</Button>
      <button type="button" className="button button-quiet" onClick={onCancel}>{ui("Annuler")}</button>
    </div>
  </form>;
}
