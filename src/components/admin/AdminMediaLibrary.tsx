"use client";
import { useTranslations } from "@/components/i18n/LanguageProvider";

import { useMemo, useState } from "react";
import { Button } from "@/components/ui/Button";
import type { MediaLibraryItem } from "@/lib/media/media-library-types";
import { formatDuration } from "@/lib/media/media-probe";
import { formatBytes } from "@/lib/format-bytes";

/** Médiathèque Super Admin (ticket « FINITION ADMIN & VITRINE », points 5 à 8).
 *
 *  Trois principes visibles à l'écran :
 *   1. Ce qui est affiché est MESURÉ, pas déclaré : dimensions et durée sont lues dans les octets
 *      du fichier (media-probe.ts) et absentes quand le fichier ne les porte pas.
 *   2. On ne casse pas une page en supprimant un média : chaque carte dit où le média est utilisé,
 *      et la suppression est refusée — avec sa raison — tant qu'il l'est.
 *   3. Un média téléversé n'est visible nulle part tant qu'on ne l'a pas explicitement affecté à un
 *      emplacement (« Utiliser pour… ») : aucune publication automatique. */

const ACCEPT_IMAGES = "image/png,image/jpeg,image/webp";
const ACCEPT_ALL = `${ACCEPT_IMAGES},video/mp4,video/webm`;

type Dialog = { kind: "assign"; item: MediaLibraryItem } | { kind: "delete"; item: MediaLibraryItem } | null;

export function AdminMediaLibrary({ initial }: { initial: MediaLibraryItem[] }) {
  const ui = useTranslations();

  const [items, setItems] = useState(initial);
  const [group, setGroup] = useState("tous");
  const [search, setSearch] = useState("");
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [editing, setEditing] = useState<string | null>(null);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [uploading, setUploading] = useState(false);

  const groups = useMemo(() => {
    const seen = new Map<string, string>();
    for (const item of items) if (!seen.has(item.group)) seen.set(item.group, item.groupLabel);
    return [...seen.entries()];
  }, [items]);

  const shown = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return items.filter((item) => (group === "tous" || item.group === group)
      && (!needle || `${item.filename} ${item.title ?? ""} ${item.usages.join(" ")} ${item.category ?? ""} ${item.legacyPath ?? ""}`.toLowerCase().includes(needle)));
  }, [items, group, search]);

  async function refresh() {
    const response = await fetch("/api/admin/media");
    if (response.ok) setItems(((await response.json()) as { items: MediaLibraryItem[] }).items);
  }
  async function call(reference: string, init: RequestInit, successMessage: string) {
    setError(""); setNotice(""); setBusyKey(reference);
    try {
      const response = await fetch(`/api/admin/media/${reference}`, init);
      const payload = await response.json().catch(() => ({})) as { error?: string };
      if (!response.ok) setError(payload.error ?? "Une erreur est survenue.");
      else { setNotice(successMessage); await refresh(); }
    } catch { setError("Une erreur est survenue."); }
    finally { setBusyKey(null); setDialog(null); }
  }

  async function upload(form: HTMLFormElement) {
    setError(""); setNotice(""); setUploading(true);
    try {
      const data = new FormData(form);
      const files = data.getAll("files").filter((entry): entry is File => entry instanceof File && entry.size > 0);
      if (files.length === 0) { setError("Choisissez au moins un fichier."); return; }
      const response = await fetch("/api/admin/media", { method: "POST", body: data });
      const payload = await response.json().catch(() => ({})) as { error?: string; rejected?: { filename: string; error: string }[] };
      if (!response.ok) { setError(payload.error ?? "L'import a échoué."); return; }
      const rejected = payload.rejected ?? [];
      setNotice(`${files.length - rejected.length} média(s) ajouté(s)${rejected.length ? ` — refusés : ${rejected.map((entry) => entry.filename).join(", ")}` : ""}. Ils ne sont visibles nulle part tant que vous ne les affectez pas à un emplacement.`);
      form.reset();
      await refresh();
    } catch { setError("L'import a échoué."); }
    finally { setUploading(false); }
  }

  return <div className="media-library">
    {error && <p className="upload-error" role="alert">{ui(error)}</p>}
    {notice && <p className="form-notice" role="status">{ui(notice)}</p>}

    <form className="form-card card media-upload" onSubmit={(event) => { event.preventDefault(); void upload(event.currentTarget); }}>
      <h3>{ui("Ajouter des médias")}</h3>
      <p className="form-hint">{ui("Images JPG, PNG ou WEBP · Vidéos MP4 ou WEBM. Plusieurs fichiers à la fois. Un média ajouté rejoint la bibliothèque : il n'apparaît sur le site que lorsque vous l'affectez à un emplacement.")}</p>
      <div className="field"><label htmlFor="m-files">{ui("FICHIERS")}</label><input id="m-files" name="files" type="file" accept={ACCEPT_ALL} multiple required /></div>
      <div className="field-row">
        <div className="field"><label htmlFor="m-category">{ui("CATÉGORIE (FACULTATIF)")}</label><input id="m-category" name="category" placeholder={ui("Intérieur, Extérieur, Produit…")} /></div>
        <div className="field"><label htmlFor="m-license">{ui("LICENCE (SI MÉDIA EXTERNE)")}</label><input id="m-license" name="license" placeholder={ui("Licence Pexels, CC0…")} /></div>
      </div>
      <div className="field-row">
        <div className="field"><label htmlFor="m-author">{ui("AUTEUR (SI CONNU)")}</label><input id="m-author" name="author" /></div>
        <div className="field"><label htmlFor="m-source">{ui("URL SOURCE (SI MÉDIA EXTERNE)")}</label><input id="m-source" name="source" type="url" placeholder={ui("https://…")} /></div>
      </div>
      <p className="form-hint">{ui("Sans source renseignée, le média est enregistré comme « Fourni par Real3DRender / Super Admin ». La provenance n'est jamais perdue : celle d'un média remplacé est conservée dans son historique.")}</p>
      <Button type="submit" disabled={uploading}>{ui(uploading ? "Import en cours…" : "Ajouter ↗")}</Button>
    </form>

    <div className="media-toolbar">
      <div className="catalog-filters">
        <button type="button" className={`filter ${group === "tous" ? "active" : ""}`} onClick={() => setGroup("tous")}>{ui("Tous (")}{items.length})</button>
        {groups.map(([id, label]) => <button type="button" key={id} className={`filter ${group === id ? "active" : ""}`} onClick={() => setGroup(id)}>{ui(label)} ({items.filter((item) => item.group === id).length})</button>)}
      </div>
      <input className="media-search" type="search" value={search} placeholder={ui("Rechercher un média, un usage…")} onChange={(event) => setSearch(event.target.value)} aria-label={ui("Rechercher un média")} />
    </div>

    <div className="media-grid">
      {shown.map((item) => (
        <article className="card media-card" key={item.id} data-media-id={item.id} data-media-key={item.legacyPath ?? item.id} data-media-origin={item.origin} data-media-used={item.usages.length > 0}>
          <div className="media-thumb">
            {item.kind === "video"
              ? <video src={`${item.url}?v=${encodeURIComponent(item.updatedAt ?? "")}`} muted playsInline preload="metadata" />
              /* eslint-disable-next-line @next/next/no-img-element -- l'optimiseur d'images sert une version mise en cache : ici il FAUT voir les octets réels, y compris juste après un remplacement */
              : <img src={`${item.url}?v=${encodeURIComponent(item.updatedAt ?? "")}`} alt={ui(item.alt ?? item.title ?? item.filename)} loading="lazy" />}
            <span className="media-kind">{ui(item.kind === "video" ? "Vidéo" : "Image")}</span>
          </div>

          <div className="media-body">
            <h3>{item.title ?? item.filename}</h3>
            <p className="media-file">{item.legacyPath ?? item.filename}</p>
            {!item.legacyPath && <p className="media-file" data-media-storage>{ui("Stocké hors du code · ")}{ui(item.storage)}</p>}
            <p className="media-specs">
              {ui([item.width && item.height ? `${item.width} × ${item.height}` : null, formatDuration(item.durationSeconds), item.bytes ? formatBytes(item.bytes) : null, item.category].filter(Boolean).join(" · ") || "Dimensions non lisibles dans ce fichier")}
            </p>
            {item.description && <p className="media-description">{ui(item.description)}</p>}

            <div className="media-usage">
              <p className="text-label">{ui("Utilisé dans")}</p>
              {item.usages.length > 0
                ? <ul>{item.usages.map((usage) => <li key={usage}>{ui(usage)}</li>)}</ul>
                : <p className="media-unused">{ui("Aucun emplacement — ce média n'est affiché nulle part.")}</p>}
            </div>

            {item.provenance && <p className="media-provenance">
              <span className="text-label">{ui("Provenance")}</span>
              {ui(item.provenance.note)}
              {ui(item.provenance.license ? ` · ${item.provenance.license}` : "")}
              {item.provenance.url && <> · <a href={item.provenance.url} target="_blank" rel="noreferrer noopener" className="text-link">{ui("source ↗")}</a></>}
            </p>}
            {item.history && item.history.length > 0 && <p className="media-history">{item.history.length} {ui(" version")}{ui(item.history.length > 1 ? "s" : "")} {ui(" précédente")}{ui(item.history.length > 1 ? "s" : "")} {ui(" conservée")}{ui(item.history.length > 1 ? "s" : "")} {ui(" — provenance d'origine préservée.")}</p>}

            {editing === item.id && <MediaMetadataForm item={item} busy={busyKey === item.id} onCancel={() => setEditing(null)}
              onSubmit={(patch) => { setEditing(null); void call(item.id, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(patch) }, "Informations enregistrées."); }} />}

            <div className="media-actions">
              <button type="button" className="button button-quiet" onClick={() => setEditing(editing === item.id ? null : item.id)}>{ui(editing === item.id ? "Fermer" : "Modifier")}</button>
              <label className="button button-quiet media-replace">
                {ui("Remplacer")}<input type="file" accept={item.kind === "video" ? "video/mp4,video/webm" : ACCEPT_IMAGES} hidden disabled={busyKey === item.id}
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    event.target.value = "";
                    if (!file) return;
                    const body = new FormData(); body.set("file", file);
                    void call(item.id, { method: "POST", body }, `Média remplacé — les ${item.usages.length || "autres"} emplacement(s) qui l'utilisent affichent déjà la nouvelle version.`);
                  }} />
              </label>
              {item.origin === "admin" && <button type="button" className="button button-quiet" onClick={() => setDialog({ kind: "assign", item })}>{ui("Utiliser pour…")}</button>}
              {item.replacedAt && <button type="button" className="button button-quiet" disabled={busyKey === item.id} onClick={() => void call(item.id, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "restore" }) }, "Version précédente restaurée.")}>{ui("Restaurer")}</button>}
              <button type="button" className="button button-quiet" data-danger disabled={busyKey === item.id || !item.deletable} title={ui(item.deleteBlockedReason)} onClick={() => setDialog({ kind: "delete", item })}>{ui("Supprimer")}</button>
            </div>
            {!item.deletable && <p className="media-locked">{ui(item.deleteBlockedReason)}</p>}
          </div>
        </article>
      ))}
      {shown.length === 0 && <div className="empty-state"><h3>{ui("Aucun média")}</h3><p>{ui("Aucun média ne correspond à ce filtre.")}</p></div>}
    </div>

    {dialog?.kind === "assign" && <AssignDialog source={dialog.item} targets={items.filter((item) => item.origin === "code" && item.kind === dialog.item.kind)} busy={busyKey === dialog.item.id}
      onCancel={() => setDialog(null)}
      onConfirm={(targetKey) => void call(targetKey, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "assign", source: dialog.item.id }) }, "Emplacement mis à jour — le média est maintenant visible dans son usage.")} />}

    {dialog?.kind === "delete" && <div className="modal-backdrop" role="presentation" onClick={() => setDialog(null)}>
      <div className="product-modal confirm-modal" role="dialog" aria-modal="true" onClick={(event) => event.stopPropagation()}>
        <button className="modal-close" onClick={() => setDialog(null)} aria-label={ui("Fermer")}>×</button>
        <p className="eyebrow">{ui("Action irréversible")}</p>
        <h2>{ui("Supprimer « ")}{dialog.item.title ?? dialog.item.filename}&nbsp;» ?</h2>
        <p className="confirm-note">{ui("Le fichier sera effacé du serveur. Ce média n'est utilisé à aucun emplacement : aucune page ne peut être cassée par cette suppression.")}</p>
        <div className="confirm-actions">
          <button type="button" className="button button-secondary" onClick={() => setDialog(null)}>{ui("Annuler")}</button>
          <button type="button" className="button button-danger" disabled={busyKey === dialog.item.id} onClick={() => void call(dialog.item.id, { method: "DELETE" }, "Média supprimé.")}>{ui("Supprimer définitivement")}</button>
        </div>
      </div>
    </div>}
  </div>;
}

function MediaMetadataForm({ item, busy, onCancel, onSubmit }: { item: MediaLibraryItem; busy: boolean; onCancel: () => void; onSubmit: (patch: Record<string, string>) => void }) {
  const ui = useTranslations();

  const [title, setTitle] = useState(item.title ?? "");
  const [description, setDescription] = useState(item.description ?? "");
  const [alt, setAlt] = useState(item.alt ?? "");
  const [category, setCategory] = useState(item.category ?? "");
  return <form className="media-edit" onSubmit={(event) => { event.preventDefault(); onSubmit({ title, description, alt, category }); }}>
    <div className="field"><label htmlFor={`t-${item.id}`}>{ui("TITRE")}</label><input id={`t-${item.id}`} value={title} onChange={(event) => setTitle(event.target.value)} /></div>
    <div className="field"><label htmlFor={`a-${item.id}`}>{ui("TEXTE ALTERNATIF")}</label><input id={`a-${item.id}`} value={alt} onChange={(event) => setAlt(event.target.value)} placeholder={ui("Ce que montre l'image, pour la lecture d'écran")} /></div>
    <div className="field"><label htmlFor={`d-${item.id}`}>{ui("DESCRIPTION")}</label><textarea id={`d-${item.id}`} rows={2} value={description} onChange={(event) => setDescription(event.target.value)} /></div>
    <div className="field"><label htmlFor={`c-${item.id}`}>{ui("CATÉGORIE")}</label><input id={`c-${item.id}`} value={category} onChange={(event) => setCategory(event.target.value)} /></div>
    <div className="media-edit-actions">
      <button type="button" className="button button-quiet" onClick={onCancel}>{ui("Annuler")}</button>
      <button type="submit" className="button button-primary" disabled={busy}>{ui("Enregistrer")}</button>
    </div>
  </form>;
}

function AssignDialog({ source, targets, busy, onCancel, onConfirm }: { source: MediaLibraryItem; targets: MediaLibraryItem[]; busy: boolean; onCancel: () => void; onConfirm: (targetId: string) => void }) {
  const ui = useTranslations();

  const [target, setTarget] = useState(targets[0]?.id ?? "");
  const chosen = targets.find((item) => item.id === target);
  return <div className="modal-backdrop" role="presentation" onClick={onCancel}>
    <div className="product-modal confirm-modal" role="dialog" aria-modal="true" onClick={(event) => event.stopPropagation()}>
      <button className="modal-close" onClick={onCancel} aria-label={ui("Fermer")}>×</button>
      <p className="eyebrow">{ui("Affecter un média")}</p>
      <h2>{ui("Utiliser « ")}{source.title ?? source.filename}{ui(" » pour…")}</h2>
      <p className="confirm-note">{ui("L'emplacement choisi affichera ce média partout où il est utilisé. La version actuelle est sauvegardée et reste restaurable ; sa provenance est conservée.")}</p>
      <div className="field">
        <label htmlFor="assign-target">{ui("EMPLACEMENT")}</label>
        <select id="assign-target" value={target} onChange={(event) => setTarget(event.target.value)}>
          {targets.map((item) => <option key={item.id} value={item.id}>{ui(item.groupLabel)} — {item.legacyPath ?? item.filename}{ui(item.usages.length ? ui(" ({0} usage{1})", item.usages.length, item.usages.length > 1 ? "s" : "") : " (non utilisé)")}</option>)}
        </select>
      </div>
      {chosen && <p className="confirm-note">{ui(chosen.usages.length ? ui("Sera visible dans : {0}.", chosen.usages.join(", ")) : "Cet emplacement n'est référencé nulle part : le média ne sera visible sur aucune page.")}</p>}
      <div className="confirm-actions">
        <button type="button" className="button button-secondary" onClick={onCancel}>{ui("Annuler")}</button>
        <button type="button" className="button button-primary" disabled={busy || !target} onClick={() => onConfirm(target)}>{ui("Utiliser ce média")}</button>
      </div>
    </div>
  </div>;
}
