"use client";
/* eslint-disable @next/next/no-img-element -- Review compares the exact authenticated image bytes. */
import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslations } from "@/components/i18n/LanguageProvider";
import { Icon } from "@/components/ui/Icon";
import type { RenderMetadata } from "@/lib/render/render-store";
import { RENDER_REVIEW_CHECKS, renderReviewStatus, usableFaithfulRender } from "@/lib/render/render-review";
import { RenderImageViewer, renderDownloadUrl } from "./RenderImageViewer";

const criteria = {
  camera: ["Caméra et cadrage", "Les deux images montrent le même angle et les mêmes limites."],
  proportions: ["Proportions et volumes", "La silhouette, les hauteurs et la taille des volumes restent identiques."],
  openings: ["Portes et fenêtres", "Chaque ouverture reste au même endroit, avec la même taille. Aucune porte ne disparaît."],
  levels: ["Niveaux", "Les étages, les marches et le terrain conservent leurs positions."],
  roof: ["Toiture", "Les pentes, les débords et la forme du toit sont conservés."],
  objects: ["Mobilier et objets choisis", "Les objets choisis restent présents et à leur place."],
  materials: ["Matériaux et textures", "Les surfaces respectent les matières et les couleurs choisies."],
  shadows: ["Lumière et ombres", "Les ombres suivent un éclairage cohérent, sans masquer une différence."],
  glazing: ["Vitrage", "Les vitrages restent transparents ou réfléchissants, sans devenir des murs."],
} as const;

type Props = { item: RenderMetadata; projectId: string; onChanged: () => void; onVideo?: () => void; onDelete: () => Promise<void> };

export function RenderReviewCard({ item, projectId, onChanged, onVideo, onDelete }: Props) {
  const ui = useTranslations();
  const [open, setOpen] = useState(false);
  const [viewing, setViewing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState(false);
  const status = renderReviewStatus(item), usable = usableFaithfulRender(item);
  const url = `/api/projects/${projectId}/renders/${item.id}`;
  const statusLabel = ui(status === "accepted" ? "Comparaison validée" : status === "rejected" ? "Écarts signalés" : "Fidélité à vérifier");
  async function remove() {
    setDeleteBusy(true); setDeleteError(false);
    try { await onDelete(); setDeleting(false); } catch { setDeleteError(true); } finally { setDeleteBusy(false); }
  }
  return <li className={`render-review-card review-${status}`} data-render-review={status}>
    <button type="button" className="review-preview" onClick={() => setViewing(true)} aria-label={ui("Voir l’image en grand")}>
      <img src={`${url}?review=1`} alt={ui("Aperçu du rendu à comparer")} loading="lazy" />
      <span className="review-preview-action"><Icon name="expand" size={16} />{ui("Explorer le rendu")}</span>
    </button>
    <div className="review-card-body">
      <div className="review-card-meta"><span className="review-status"><Icon name={status === "accepted" ? "check" : "layers"} size={14} />{statusLabel}</span><time dateTime={item.createdAt}>{new Date(item.createdAt).toLocaleDateString(ui.formatLocale, { day: "numeric", month: "short" })}</time></div>
      <p className="review-card-caption">{ui(status === "accepted" ? "Votre comparaison est enregistrée. Retrouvez-la à tout moment." : "Illustration disponible. La fidélité à la maquette n’est pas validée ; consulter ou télécharger cette image ne relance pas l’IA.")}</p>
      {!usable && <a className="review-button review-button-primary" href={renderDownloadUrl(projectId, item.id, true)} download={`illustration-non-validee-real3drender-${item.id}.png`}><Icon name="download" size={15} />{ui("Télécharger l’image")}</a>}
      <button type="button" className="review-button review-compare" onClick={() => setOpen(true)}><Icon name="layers" size={17} />{ui(status === "accepted" ? "Revoir la comparaison" : "Comparer · facultatif")}<Icon name="arrow-right" size={16} /></button>
      {usable && <div className="review-card-actions">
        <a className="review-button" href={url} target="_blank" rel="noreferrer" aria-label={ui("Ouvrir le rendu dans un nouvel onglet")}><Icon name="expand" size={15} />{ui("Ouvrir")}</a>
        <a className="review-button" href={url} download={`rendu-real3drender-${item.id}.png`}><Icon name="download" size={15} />{ui("Télécharger")}</a>
        {onVideo && <button type="button" className="review-button" onClick={onVideo}><Icon name="video" size={15} />{ui("Créer une vidéo")}</button>}
        <button type="button" className="review-button review-delete" onClick={() => setDeleting(v => !v)} aria-expanded={deleting} aria-label={ui("Supprimer ce rendu")} title={ui("Supprimer ce rendu")}><Icon name="trash" size={16} /></button>
      </div>}
      {deleting && <div className="review-delete-confirm"><p>{ui("Supprimer définitivement cette image ?")}</p><button className="review-button" disabled={deleteBusy} onClick={() => setDeleting(false)}>{ui("Annuler")}</button><button className="review-button review-button-danger" disabled={deleteBusy} onClick={() => void remove()}>{ui(deleteBusy ? "Suppression…" : "Supprimer")}</button>{deleteError && <p role="alert">{ui("Suppression impossible. Réessayez.")}</p>}</div>}
    </div>
    {open && createPortal(<RenderComparison item={item} projectId={projectId} onChanged={onChanged} onClose={() => setOpen(false)} />, document.body)}
    {viewing && <RenderImageViewer projectId={projectId} renderId={item.id} image={`${url}?review=1`} unverified={!usable} onClose={() => setViewing(false)} onCompare={() => { setViewing(false); setOpen(true); }} />}
  </li>;
}

export function RenderComparison({ item, projectId, onChanged, onClose }: Omit<Props, "onVideo" | "onDelete"> & { onClose: () => void }) {
  const ui = useTranslations(), titleId = useId(), hintId = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const [source, setSource] = useState<{ image: string; hash: string } | null>(null);
  const [loading, setLoading] = useState(true), [retry, setRetry] = useState(0);
  const [checks, setChecks] = useState<string[]>([]), [reason, setReason] = useState("");
  const [error, setError] = useState(""), [busy, setBusy] = useState(false);
  const [layout, setLayout] = useState<"slider" | "pair">("slider"), [split, setSplit] = useState(50);
  const [loadedImages, setLoadedImages] = useState({ source: false, render: false });
  const [imageError, setImageError] = useState(false);
  const [aspect, setAspect] = useState(16 / 9);
  const url = `/api/projects/${projectId}/renders/${item.id}`;
  const count = checks.length, total = RENDER_REVIEW_CHECKS.length;
  const systemBlocked = item.architectureValidation?.potentialVerdict === "REJECTED" || item.architectureValidation?.status === "unavailable";
  const ready = !!source && loadedImages.source && loadedImages.render && !imageError && !loading;
  const canAccept = ready && count === total && reason.trim().length >= 3 && !systemBlocked && !busy;
  useEffect(() => {
    const node = dialog.current, previousFocus = document.activeElement as HTMLElement | null;
    const overflow = document.body.style.overflow;
    node?.showModal(); document.body.style.overflow = "hidden";
    return () => { node?.close(); document.body.style.overflow = overflow; previousFocus?.focus(); };
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        if (!item.renderJobId) throw Error();
        const response = await fetch(`/api/projects/${projectId}/renders/jobs/${item.renderJobId}`, { signal: controller.signal });
        if (!response.ok) throw Error();
        const data = await response.json();
        if (!data.source?.sourceRgb || !data.sourceHash || data.sourceHash !== item.sourceHash) throw Error();
        if (!controller.signal.aborted) setSource({ image: data.source.sourceRgb, hash: data.sourceHash });
      } catch { if (!controller.signal.aborted) setError("Capture source indisponible : validation impossible."); }
      finally { if (!controller.signal.aborted) setLoading(false); }
    }
    void load(); return () => controller.abort();
  }, [item.renderJobId, item.sourceHash, projectId, retry]);
  async function decide(status: "accepted" | "rejected") {
    if (busy || (status === "accepted" && !canAccept)) return;
    setBusy(true); setError("");
    try {
      const response = await fetch(url, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ status, checks, reason, sourceHash: source?.hash ?? "" }) });
      const data = await response.json();
      if (!response.ok) throw Error(data.error ?? "Enregistrement impossible");
      onChanged(); onClose();
    } catch (e) { setError(e instanceof Error ? e.message : "Enregistrement impossible"); } finally { setBusy(false); }
  }
  return <dialog ref={dialog} className="render-comparison" aria-labelledby={titleId} aria-describedby={hintId} onCancel={event => { event.preventDefault(); if (!busy) onClose(); }}>
    <header className="comparison-header"><div><span className="comparison-eyebrow">{ui("LE DÉTAIL FAIT LA DIFFÉRENCE")}</span><h2 id={titleId}>{ui("Comparez votre projet, détail par détail.")}</h2><p id={hintId}>{ui("Faites glisser le curseur, comparez les détails, puis donnez votre avis.")}</p></div><button type="button" className="review-button comparison-close" disabled={busy} onClick={onClose} aria-label={ui("Fermer la comparaison")}>×</button></header>
    <div className="comparison-body">
      <section className="comparison-visual" aria-label={ui("Comparer la vue source et le résultat")}>
        <div className="comparison-visual-toolbar"><span><Icon name="layers" size={17} />{ui("1. Observez")}</span><div className="comparison-layout" role="group" aria-label={ui("Mode de comparaison")}><button aria-pressed={layout === "slider"} onClick={() => setLayout("slider")}>{ui("Curseur")}</button><button aria-pressed={layout === "pair"} onClick={() => setLayout("pair")}>{ui("Côte à côte")}</button></div></div>
        <div className={`comparison-images comparison-${layout}`} style={{ "--comparison-aspect": aspect } as React.CSSProperties}>
          <figure className="comparison-source" style={layout === "slider" ? { clipPath: `inset(0 ${100 - split}% 0 0)` } : undefined}>
            {source ? <img key={`source-${retry}`} src={source.image} alt={ui("Vue 3D source exacte")} onLoad={event => { const img = event.currentTarget; setAspect(img.naturalWidth / img.naturalHeight); setLoadedImages(v => ({ ...v, source: true })); }} onError={() => { setImageError(true); setError("Image indisponible : validation impossible."); }} /> : <div className="comparison-placeholder" role="status"><Icon name="structure" size={32} />{ui(loading ? "Chargement de la vue source…" : "Capture source indisponible")}</div>}
            <figcaption>{ui("Maquette 3D source")}</figcaption>
          </figure>
          <figure className="comparison-result"><img key={`render-${retry}`} src={`${url}?review=1`} alt={ui("Image produite à comparer")} onLoad={() => setLoadedImages(v => ({ ...v, render: true }))} onError={() => { setImageError(true); setError("Image indisponible : validation impossible."); }} /><figcaption>{ui("Rendu généré")}</figcaption></figure>
          {layout === "slider" && <><div className="comparison-divider" style={{ left: `${split}%` }} aria-hidden="true"><span>↔</span></div><input className="comparison-slider" type="range" min="0" max="100" value={split} onChange={event => setSplit(Number(event.target.value))} aria-label={ui("Révéler la maquette 3D source")} aria-valuetext={ui("{0} % de la maquette visible", split)} disabled={!ready} /></>}
        </div>
        <p className="comparison-gesture"><Icon name="cursor" size={16} />{ui(layout === "slider" ? "Glissez sur l’image. Au clavier, utilisez les flèches gauche et droite." : "Retrouvez chaque détail au même endroit dans les deux images.")}</p>
        {!loading && (!source || imageError) && <button className="review-button" onClick={() => { setSource(null); setLoading(true); setError(""); setImageError(false); setLoadedImages({ source: false, render: false }); setChecks([]); setRetry(v => v + 1); }}>{ui("Recharger les images")}</button>}
        <div className="comparison-tip"><Icon name="help" size={19} /><p>{ui("Commencez par les portes et les fenêtres : même nombre, même position, même taille. Un beau rendu peut tout de même avoir modifié le bâtiment.")}</p></div>
        <p className="comparison-scope">{ui("Cette comparaison porte sur la maquette affichée. Elle ne certifie pas sa conformité au plan d’architecte et ne complète pas les éléments manquants.")}</p>
        {item.review?.decidedAt && <details className="comparison-previous"><summary>{ui("Voir votre décision précédente")}</summary><p>{new Date(item.review.decidedAt).toLocaleString(ui.formatLocale)}</p><p>{item.review.reason}</p><small>{ui("Une nouvelle décision demande une nouvelle vérification des 9 points.")}</small></details>}
      </section>
      <section className="comparison-checklist" aria-label={ui("Vérification de fidélité")}>
        <div className="comparison-checklist-heading"><h3>{ui("2. Vérifiez")}</h3><span role="status" aria-live="polite">{ui("{0} / {1}", count, total)}</span></div>
        <progress max={total} value={count} aria-label={ui("Points de comparaison vérifiés")} />
        <p>{ui("Cochez uniquement les détails que vous avez réellement comparés.")}</p>
        <fieldset disabled={!ready || busy}><legend className="sr-only">{ui("Éléments vérifiés sans différence architecturale")}</legend>{RENDER_REVIEW_CHECKS.map(key => <label className={`comparison-check ${checks.includes(key) ? "is-checked" : ""}`} key={key}><input type="checkbox" checked={checks.includes(key)} onChange={event => setChecks(previous => event.target.checked ? [...previous, key] : previous.filter(value => value !== key))} /><span><strong>{ui(criteria[key][0])}</strong><small>{ui(criteria[key][1])}</small></span><Icon name="check" size={15} /></label>)}</fieldset>
      </section>
    </div>
    <footer className="comparison-decision"><div className="comparison-reason"><label htmlFor={`${titleId}-reason`}>{ui("3. Votre avis")}</label><textarea id={`${titleId}-reason`} value={reason} disabled={busy} maxLength={2000} placeholder={ui("Ex. : les ouvertures et les volumes sont conservés…")} onChange={event => setReason(event.target.value)} /><p>{ui("Une différence ? Décrivez-la, puis écartez ce rendu.")}</p></div><div className="comparison-submit">
      {error && <p className="comparison-error" role="alert">{ui(error)}</p>}
      <p className="comparison-accept-hint" role="status">{ui(systemBlocked ? "Des écarts empêchent la validation architecturale. L’image reste téléchargeable comme illustration non validée, sans nouvelle génération." : !ready ? "Les deux images doivent être chargées pour valider." : count < total ? "Vérifiez les 9 points pour activer la validation." : reason.trim().length < 3 ? "Ajoutez votre avis pour enregistrer la décision." : "Les 9 points sont vérifiés. Vous pouvez enregistrer votre décision.")}</p>
      {systemBlocked && ready && <a className="review-button" href={renderDownloadUrl(projectId, item.id, true)} download={`illustration-non-validee-real3drender-${item.id}.png`}>{ui("Télécharger l’illustration non validée")}</a>}
      <div className="comparison-submit-buttons"><button className="review-button" disabled={busy || reason.trim().length < 3} onClick={() => void decide("rejected")}>{ui("Écarter ce rendu")}</button><button className="review-button review-button-primary" disabled={!canAccept} onClick={() => void decide("accepted")}><Icon name="check" size={17} />{ui(busy ? "Enregistrement…" : "Valider la comparaison")}</button></div>
    </div></footer>
  </dialog>;
}
