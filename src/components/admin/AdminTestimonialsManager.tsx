"use client";
import { useTranslations } from "@/components/i18n/LanguageProvider";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { StarPicker, StarRating } from "@/components/ui/StarRating";
import type { Testimonial } from "@/lib/testimonials/testimonial-types";

/** Témoignages (ticket « FINITION ADMIN & VITRINE », point 11) : citation, nom, rôle, entreprise,
 *  photo, note 1→5, approbation — tout est modifiable, et la note est réellement persistée.
 *
 *  La homepage n'affiche QUE `approved === true` (voir /api/testimonials, listApproved) : cette
 *  page reste le SEUL endroit qui peut faire passer un témoignage à l'état approuvé. */
export function AdminTestimonialsManager({ initial }: { initial: Testimonial[] }) {
  const ui = useTranslations();

  const router = useRouter();
  const [items, setItems] = useState(initial);
  const [quote, setQuote] = useState("");
  const [authorName, setAuthorName] = useState("");
  const [role, setRole] = useState("");
  const [company, setCompany] = useState("");
  const [rating, setRating] = useState<number | undefined>(undefined);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);

  async function refresh() {
    const response = await fetch("/api/admin/testimonials");
    if (response.ok) setItems(((await response.json()) as { testimonials: Testimonial[] }).testimonials);
    router.refresh();
  }
  async function call(id: string, init: RequestInit, message?: string, path = "") {
    setError(""); setNotice(""); setBusyId(id);
    try {
      const response = await fetch(`/api/admin/testimonials/${id}${path}`, init);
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
    if (!quote.trim() || !authorName.trim()) { setError("Citation et nom requis."); return; }
    const response = await fetch("/api/admin/testimonials", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ quote, authorName, role: role || undefined, company: company || undefined, rating }) });
    if (!response.ok) { setError("Une erreur est survenue."); return; }
    setQuote(""); setAuthorName(""); setRole(""); setCompany(""); setRating(undefined);
    setNotice("Témoignage créé. Il n'apparaîtra sur la homepage qu'une fois approuvé.");
    await refresh();
  }

  return <div className="admin-testimonials">
    {error && <p className="upload-error" role="alert">{ui(error)}</p>}
    {notice && <p className="form-notice" role="status">{ui(notice)}</p>}

    <form className="form-card card" onSubmit={create}>
      <h3>{ui("Ajouter un témoignage")}</h3>
      <div className="field"><label htmlFor="t-quote">{ui("CITATION")}</label><textarea id="t-quote" rows={3} value={quote} onChange={(event) => setQuote(event.target.value)} /></div>
      <div className="field-row">
        <div className="field"><label htmlFor="t-author">{ui("NOM")}</label><input id="t-author" value={authorName} onChange={(event) => setAuthorName(event.target.value)} /></div>
        <div className="field"><label htmlFor="t-role">{ui("RÔLE (FACULTATIF)")}</label><input id="t-role" value={role} onChange={(event) => setRole(event.target.value)} /></div>
      </div>
      <div className="field-row">
        <div className="field"><label htmlFor="t-company">{ui("ENTREPRISE (FACULTATIF)")}</label><input id="t-company" value={company} onChange={(event) => setCompany(event.target.value)} /></div>
        <div className="field"><label htmlFor="t-rating-1">{ui("NOTE (FACULTATIVE)")}</label><StarPicker id="t-rating" value={rating} onChange={setRating} /></div>
      </div>
      <p className="form-hint">{ui("Sans note saisie, aucune étoile ne sera affichée : le produit n'invente jamais une note absente.")}</p>
      <Button type="submit">{ui("Créer ↗")}</Button>
    </form>

    <div className="testimonial-admin-list">
      {items.map((item) => (
        <article className="card testimonial-admin-card" key={item.id} data-testimonial-id={item.id} data-approved={item.approved}>
          <div className="testimonial-admin-portrait">
            {item.imageFile
              /* eslint-disable-next-line @next/next/no-img-element -- octets réels attendus juste après un remplacement de photo */
              ? <img src={`/api/admin/testimonials/${item.id}/image?v=${encodeURIComponent(item.updatedAt)}`} alt="" loading="lazy" />
              : <span aria-hidden="true">{item.authorName.slice(0, 1).toUpperCase()}</span>}
          </div>
          <div className="testimonial-admin-body">
            <header className="testimonial-admin-head">
              <div>
                <h3>{item.authorName}</h3>
                <p>{ui([item.role, item.company].filter(Boolean).join(" · ") || "Rôle et entreprise non renseignés")}</p>
              </div>
              <span className={`badge ${item.approved ? "badge-green" : "badge-neutral"}`}>{ui(item.approved ? "Approuvé — visible" : "En attente")}</span>
            </header>
            <StarRating rating={item.rating} />
            <blockquote className="testimonial-admin-quote">{ui("« ")}{item.quote}{ui(" »")}</blockquote>

            {editing === item.id && <TestimonialEditForm item={item} busy={busyId === item.id} onCancel={() => setEditing(null)}
              onSubmit={(body) => { setEditing(null); void patch(item.id, body, "Témoignage mis à jour."); }} />}

            <div className="testimonial-admin-actions">
              <button type="button" className="button button-quiet" onClick={() => setEditing(editing === item.id ? null : item.id)}>{ui(editing === item.id ? "Fermer" : "Modifier")}</button>
              <label className="button button-quiet">{ui("Photo")}<input type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={(event) => {
                const file = event.target.files?.[0]; event.target.value = "";
                if (!file) return;
                const form = new FormData(); form.set("file", file);
                void call(item.id, { method: "POST", body: form }, "Photo mise à jour.", "/image");
              }} /></label>
              <button type="button" className="button button-secondary" disabled={busyId === item.id} onClick={() => void patch(item.id, { approved: !item.approved }, item.approved ? "Retiré de la homepage." : "Approuvé — visible sur la homepage.")}>{ui(item.approved ? "Retirer l'approbation" : "Approuver")}</button>
              <button type="button" className="button button-quiet" data-danger disabled={busyId === item.id}
                onClick={() => { if (window.confirm(`Supprimer le témoignage de ${item.authorName} ? Action irréversible.`)) void call(item.id, { method: "DELETE" }, "Témoignage supprimé."); }}>{ui("Supprimer")}</button>
            </div>
          </div>
        </article>
      ))}
      {items.length === 0 && <div className="empty-state"><h3>{ui("Aucun témoignage")}</h3><p>{ui("La page d'accueil présente des exemples de parcours tant qu'aucun témoignage réel n'est approuvé.")}</p></div>}
    </div>
  </div>;
}

function TestimonialEditForm({ item, busy, onCancel, onSubmit }: { item: Testimonial; busy: boolean; onCancel: () => void; onSubmit: (body: Record<string, unknown>) => void }) {
  const ui = useTranslations();

  const [quote, setQuote] = useState(item.quote);
  const [authorName, setAuthorName] = useState(item.authorName);
  const [role, setRole] = useState(item.role ?? "");
  const [company, setCompany] = useState(item.company ?? "");
  const [rating, setRating] = useState<number | undefined>(item.rating);
  return <form className="testimonial-admin-edit" onSubmit={(event) => { event.preventDefault(); onSubmit({ quote, authorName, role, company, rating: rating ?? null }); }}>
    <div className="field"><label htmlFor={`q-${item.id}`}>{ui("CITATION")}</label><textarea id={`q-${item.id}`} rows={3} value={quote} onChange={(event) => setQuote(event.target.value)} /></div>
    <div className="field-row">
      <div className="field"><label htmlFor={`n-${item.id}`}>{ui("NOM")}</label><input id={`n-${item.id}`} value={authorName} onChange={(event) => setAuthorName(event.target.value)} /></div>
      <div className="field"><label htmlFor={`r-${item.id}`}>{ui("RÔLE")}</label><input id={`r-${item.id}`} value={role} onChange={(event) => setRole(event.target.value)} /></div>
    </div>
    <div className="field-row">
      <div className="field"><label htmlFor={`c-${item.id}`}>{ui("ENTREPRISE")}</label><input id={`c-${item.id}`} value={company} onChange={(event) => setCompany(event.target.value)} /></div>
      <div className="field"><label htmlFor={`s-${item.id}-1`}>{ui("NOTE")}</label><StarPicker id={`s-${item.id}`} value={rating} onChange={setRating} /></div>
    </div>
    <div className="media-edit-actions">
      <button type="button" className="button button-quiet" onClick={onCancel}>{ui("Annuler")}</button>
      <button type="submit" className="button button-primary" disabled={busy}>{ui("Enregistrer")}</button>
    </div>
  </form>;
}
