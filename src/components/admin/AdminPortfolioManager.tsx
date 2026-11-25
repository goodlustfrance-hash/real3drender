"use client";
import { useTranslations } from "@/components/i18n/LanguageProvider";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { PORTFOLIO_CATEGORIES, PORTFOLIO_CATEGORY_LABELS, type PortfolioCategory, type PortfolioItem } from "@/lib/portfolio/portfolio-types";

/** Portfolio administrable POUR DE VRAI (ticket « FINITION ADMIN & VITRINE », point 9).
 *
 *  « Pas de carte admin décorative qui n'impacte pas la vitrine » : chaque action de cet écran écrit
 *  dans le store que /portfolio et /api/portfolio lisent — publier, dépublier, réordonner, changer
 *  un titre ou ajouter une vue se voit immédiatement sur la page publique, sans autre étape.
 *
 *  Publier reste refusé tant qu'aucun média n'a été réellement téléversé (voir portfolio-store.ts,
 *  MISSING_MEDIA) : une réalisation publiée a toujours quelque chose à montrer. */

const ACCEPT_MEDIA = "image/png,image/jpeg,image/webp,video/mp4,video/webm";
const ACCEPT_IMAGE = "image/png,image/jpeg,image/webp";

interface Draft { title: string; category: PortfolioCategory; description: string; isDemo: boolean }

export function AdminPortfolioManager({ initial }: { initial: PortfolioItem[] }) {
  const ui = useTranslations();

  const router = useRouter();
  const [items, setItems] = useState(initial);
  const [draft, setDraft] = useState<Draft>({ title: "", category: "interieur", description: "", isDemo: true });
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);

  async function refresh() {
    const response = await fetch("/api/admin/portfolio");
    if (response.ok) setItems(((await response.json()) as { items: PortfolioItem[] }).items);
    router.refresh();
  }
  async function call(id: string, init: RequestInit, message?: string, path = "") {
    setError(""); setNotice(""); setBusyId(id);
    try {
      const response = await fetch(`/api/admin/portfolio/${id}${path}`, init);
      const payload = await response.json().catch(() => ({})) as { error?: string };
      if (!response.ok) setError(payload.error ?? "Une erreur est survenue.");
      else { if (message) setNotice(message); await refresh(); }
    } catch { setError("Une erreur est survenue."); }
    finally { setBusyId(null); }
  }
  const patch = (id: string, body: Record<string, unknown>, message?: string) => call(id, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }, message);

  async function create(event: React.FormEvent) {
    event.preventDefault();
    setError(""); setNotice("");
    if (!draft.title.trim()) { setError("Le titre est requis."); return; }
    const response = await fetch("/api/admin/portfolio", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...draft, description: draft.description || undefined }) });
    if (!response.ok) { setError("Une erreur est survenue."); return; }
    setDraft({ title: "", category: draft.category, description: "", isDemo: draft.isDemo });
    setNotice("Réalisation créée. Ajoutez sa couverture, puis publiez-la pour qu'elle apparaisse sur /portfolio.");
    await refresh();
  }

  async function upload(item: PortfolioItem, kind: "media" | "poster" | "gallery", file: File) {
    const form = new FormData();
    form.set("kind", kind);
    form.set("file", file);
    await call(item.id, { method: "POST", body: form }, kind === "gallery" ? "Vue ajoutée à la galerie." : kind === "poster" ? "Poster mis à jour." : "Couverture mise à jour.", "/media");
  }

  /** Réordonnancement RÉEL : on échange les `displayOrder` des deux voisins, ce que la vitrine
   *  respecte (listPublished trie sur ce champ) — jamais un simple déplacement visuel. */
  async function move(item: PortfolioItem, direction: -1 | 1) {
    const sorted = [...items].sort((a, b) => a.displayOrder - b.displayOrder);
    const index = sorted.findIndex((entry) => entry.id === item.id);
    const neighbour = sorted[index + direction];
    if (!neighbour) return;
    setBusyId(item.id);
    await fetch(`/api/admin/portfolio/${item.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ displayOrder: neighbour.displayOrder }) });
    await fetch(`/api/admin/portfolio/${neighbour.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ displayOrder: item.displayOrder }) });
    await refresh();
    setBusyId(null);
  }

  return <div className="admin-portfolio">
    {error && <p className="upload-error" role="alert">{ui(error)}</p>}
    {notice && <p className="form-notice" role="status">{ui(notice)}</p>}

    <form className="form-card card" onSubmit={create}>
      <h3>{ui("Ajouter une réalisation")}</h3>
      <div className="field"><label htmlFor="p-title">{ui("TITRE")}</label><input id="p-title" value={draft.title} onChange={(event) => setDraft({ ...draft, title: event.target.value })} /></div>
      <div className="field-row">
        <div className="field"><label htmlFor="p-category">{ui("CATÉGORIE")}</label>
          <select id="p-category" value={draft.category} onChange={(event) => setDraft({ ...draft, category: event.target.value as PortfolioCategory })}>
            {PORTFOLIO_CATEGORIES.map((entry) => <option key={entry} value={entry}>{ui(PORTFOLIO_CATEGORY_LABELS[entry])}</option>)}
          </select>
        </div>
        <div className="field"><label htmlFor="p-demo">{ui("NATURE")}</label>
          <select id="p-demo" value={draft.isDemo ? "demo" : "reel"} onChange={(event) => setDraft({ ...draft, isDemo: event.target.value === "demo" })}>
            <option value="demo">{ui("Exemple Real3DRender")}</option>
            <option value="reel">{ui("Projet réel (accord client obtenu)")}</option>
          </select>
        </div>
      </div>
      <div className="field"><label htmlFor="p-desc">{ui("DESCRIPTION (FACULTATIF)")}</label><textarea id="p-desc" rows={3} value={draft.description} onChange={(event) => setDraft({ ...draft, description: event.target.value })} /></div>
      <Button type="submit">{ui("Créer ↗")}</Button>
    </form>

    <div className="portfolio-admin-list">
      {items.map((item, index) => (
        <article className="card portfolio-admin-card" key={item.id} data-portfolio-id={item.id} data-published={item.published}>
          <div className="portfolio-admin-preview">
            {item.mediaFile
              /* eslint-disable-next-line @next/next/no-img-element -- octets réels attendus juste après un remplacement, sans cache d'optimiseur */
              ? <img src={`/api/portfolio/${item.id}/${item.mediaType === "video" && item.posterFile ? "poster" : "media"}?v=${encodeURIComponent(item.updatedAt)}`} alt="" loading="lazy" />
              : <span className="portfolio-admin-empty">{ui("Aucune couverture")}</span>}
          </div>

          <div className="portfolio-admin-body">
            <header className="portfolio-admin-head">
              <div>
                <h3>{ui(item.title)}</h3>
                <p>{ui(PORTFOLIO_CATEGORY_LABELS[item.category])} · {ui(item.isDemo ? "Exemple" : "Projet réel")} · {ui(item.mediaFile ? (item.mediaType === "video" ? "Vidéo" : "Image") : "aucun média")}{ui(item.gallery?.length ? ui(" · {0} vue(s) en plus", item.gallery.length) : "")}</p>
              </div>
              <span className={`badge ${item.published ? "badge-green" : "badge-neutral"}`}>{ui(item.published ? "Publié" : "Brouillon")}</span>
            </header>

            {item.description && <p className="portfolio-admin-desc">{ui(item.description)}</p>}

            {item.gallery && item.gallery.length > 0 && <div className="portfolio-admin-gallery">
              {item.gallery.map((media, position) => (
                <div className="portfolio-admin-thumb" key={media.file}>
                  {media.type === "video"
                    ? <video src={`/api/portfolio/${item.id}/g${position}`} muted playsInline preload="metadata" />
                    /* eslint-disable-next-line @next/next/no-img-element -- même raison que la couverture */
                    : <img src={`/api/portfolio/${item.id}/g${position}`} alt="" loading="lazy" />}
                  <button type="button" aria-label={ui("Retirer la vue {0}", position + 1)} disabled={busyId === item.id} onClick={() => void patch(item.id, { removeGalleryIndex: position }, "Vue retirée.")}>×</button>
                </div>
              ))}
            </div>}

            {editing === item.id && <PortfolioEditForm item={item} busy={busyId === item.id} onCancel={() => setEditing(null)}
              onSubmit={(body) => { setEditing(null); void patch(item.id, body, "Modifications publiées — la vitrine les affiche déjà."); }} />}

            <div className="portfolio-admin-actions">
              <button type="button" className="button button-quiet" onClick={() => setEditing(editing === item.id ? null : item.id)}>{ui(editing === item.id ? "Fermer" : "Modifier")}</button>
              <label className="button button-quiet">{ui("Couverture")}<input type="file" accept={ACCEPT_MEDIA} hidden onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ""; if (file) void upload(item, "media", file); }} /></label>
              <label className="button button-quiet">{ui("Ajouter une vue")}<input type="file" accept={ACCEPT_MEDIA} hidden onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ""; if (file) void upload(item, "gallery", file); }} /></label>
              {item.mediaType === "video" && <label className="button button-quiet">{ui("Poster")}<input type="file" accept={ACCEPT_IMAGE} hidden onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ""; if (file) void upload(item, "poster", file); }} /></label>}
              <button type="button" className="button button-secondary" disabled={busyId === item.id} onClick={() => void patch(item.id, { published: !item.published }, item.published ? "Retiré de la vitrine." : "Publié — visible sur /portfolio.")}>{ui(item.published ? "Dépublier" : "Publier")}</button>
              <span className="portfolio-admin-order">
                <button type="button" className="button button-quiet" aria-label={ui("Monter")} disabled={index === 0 || busyId === item.id} onClick={() => void move(item, -1)}>↑</button>
                <button type="button" className="button button-quiet" aria-label={ui("Descendre")} disabled={index === items.length - 1 || busyId === item.id} onClick={() => void move(item, 1)}>↓</button>
              </span>
              <button type="button" className="button button-quiet" data-danger disabled={busyId === item.id}
                onClick={() => { if (window.confirm(`Supprimer « ${item.title} » et tous ses médias ? Action irréversible.`)) void call(item.id, { method: "DELETE" }, "Réalisation supprimée."); }}>{ui("Supprimer")}</button>
            </div>
          </div>
        </article>
      ))}
      {items.length === 0 && <div className="empty-state"><h3>{ui("Aucune réalisation")}</h3><p>{ui("Ajoutez une première réalisation pour alimenter la vitrine publique.")}</p></div>}
    </div>
  </div>;
}

function PortfolioEditForm({ item, busy, onCancel, onSubmit }: { item: PortfolioItem; busy: boolean; onCancel: () => void; onSubmit: (body: Record<string, unknown>) => void }) {
  const ui = useTranslations();

  const [title, setTitle] = useState(item.title);
  const [category, setCategory] = useState(item.category);
  const [description, setDescription] = useState(item.description ?? "");
  const [isDemo, setIsDemo] = useState(item.isDemo);
  return <form className="portfolio-admin-edit" onSubmit={(event) => { event.preventDefault(); onSubmit({ title, category, description, isDemo }); }}>
    <div className="field"><label htmlFor={`e-t-${item.id}`}>{ui("TITRE")}</label><input id={`e-t-${item.id}`} value={title} onChange={(event) => setTitle(event.target.value)} /></div>
    <div className="field-row">
      <div className="field"><label htmlFor={`e-c-${item.id}`}>{ui("CATÉGORIE")}</label>
        <select id={`e-c-${item.id}`} value={category} onChange={(event) => setCategory(event.target.value as PortfolioCategory)}>
          {PORTFOLIO_CATEGORIES.map((entry) => <option key={entry} value={entry}>{ui(PORTFOLIO_CATEGORY_LABELS[entry])}</option>)}
        </select>
      </div>
      <div className="field"><label htmlFor={`e-n-${item.id}`}>{ui("NATURE")}</label>
        <select id={`e-n-${item.id}`} value={isDemo ? "demo" : "reel"} onChange={(event) => setIsDemo(event.target.value === "demo")}>
          <option value="demo">{ui("Exemple Real3DRender")}</option>
          <option value="reel">{ui("Projet réel (accord client obtenu)")}</option>
        </select>
      </div>
    </div>
    <div className="field"><label htmlFor={`e-d-${item.id}`}>{ui("DESCRIPTION")}</label><textarea id={`e-d-${item.id}`} rows={3} value={description} onChange={(event) => setDescription(event.target.value)} /></div>
    <div className="media-edit-actions">
      <button type="button" className="button button-quiet" onClick={onCancel}>{ui("Annuler")}</button>
      <button type="submit" className="button button-primary" disabled={busy}>{ui("Enregistrer")}</button>
    </div>
  </form>;
}
