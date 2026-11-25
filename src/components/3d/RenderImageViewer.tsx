"use client";
/* eslint-disable @next/next/no-img-element -- Show the exact authenticated render, without recompression. */
import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslations } from "@/components/i18n/LanguageProvider";
import { Icon } from "@/components/ui/Icon";
import { renderDownloadUrl } from "@/lib/render/render-review";
import styles from "./RenderImageViewer.module.css";
export { renderDownloadUrl } from "@/lib/render/render-review";

export function RenderImageViewer({ projectId, renderId, image, unverified, onClose, onCompare }: {
  projectId: string; renderId: string; image: string; unverified: boolean;
  onClose: () => void; onCompare?: () => void;
}) {
  const ui = useTranslations(), title = useId(), dialog = useRef<HTMLDialogElement>(null);
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);
  const [original, setOriginal] = useState(false), [error, setError] = useState(false);
  useEffect(() => {
    const node = dialog.current, focus = document.activeElement as HTMLElement | null, overflow = document.body.style.overflow;
    node?.showModal(); document.body.style.overflow = "hidden";
    return () => { node?.close(); document.body.style.overflow = overflow; focus?.focus(); };
  }, []);
  return createPortal(<dialog ref={dialog} className={styles.dialog} aria-labelledby={title} onCancel={event => { event.preventDefault(); onClose(); }}>
    <header className={styles.header}><div><span className={styles.eyebrow}>{ui("VOTRE IMAGE IA")}</span><h2 id={title}>{ui("L’image a bien été créée.")}</h2><p>{size ? `${size.width} × ${size.height} px · ` : ""}{ui("Consultation et téléchargement sans nouvel appel IA")}</p></div><button autoFocus type="button" className={styles.close} aria-label={ui("Fermer l’image")} onClick={onClose}>×</button></header>
    {unverified && <p className={styles.notice}>{ui("Illustration IA disponible sans comparaison obligatoire. Sa fidélité architecturale reste à vérifier : la comparaison est un outil facultatif pour examiner les différences avec votre maquette.")}</p>}
    <div className={styles.preview} data-original={original || undefined}>
      <img src={image} alt={ui("Image IA produite pour votre projet")} style={original && size ? { width: size.width, maxWidth: "none", maxHeight: "none" } : undefined} onLoad={event => setSize({ width: event.currentTarget.naturalWidth, height: event.currentTarget.naturalHeight })} onError={() => setError(true)} />
    </div>
    {error && <p role="alert" className={styles.notice}>{ui("L’image ne peut pas être chargée. Fermez puis rouvrez-la depuis Mes rendus ; ne relancez pas une génération pour la consulter.")}</p>}
    <footer className={styles.footer}>
      <button type="button" className={styles.secondary} disabled={!size} aria-pressed={original} onClick={() => setOriginal(value => !value)}><Icon name="expand" size={16} />{ui(original ? "Adapter à l’écran" : "Examiner à 100 %")}</button>
      <div className={styles.actions}>{onCompare && <button type="button" className={styles.secondary} onClick={onCompare}>{ui("Comparer à la maquette")}</button>}
        {!error && <a className={styles.download} href={renderDownloadUrl(projectId, renderId, unverified)} download={`${unverified ? "illustration-non-validee" : "rendu"}-real3drender-${renderId}.png`}><Icon name="download" size={16} />{ui("Télécharger l’image")}</a>}
      </div>
    </footer>
  </dialog>, document.body);
}

/** Mounted for the delivered image, including a 422 with a saved proposal. No generation here. */
export function RenderDelivery({ projectId, renderId, image, unverified, autoOpen = false, onCompare, onSeen }: {
  projectId: string; renderId: string; image: string; unverified: boolean; autoOpen?: boolean; onCompare?: () => void; onSeen?: () => void;
}) {
  const ui = useTranslations(), [opened, setOpen] = useState<boolean | null>(null);
  const open = opened ?? autoOpen;
  return <section className={styles.delivery} aria-label={ui("Image générée disponible")}>
    <h3>{ui("Votre image est prête.")}</h3>
    <button type="button" className={styles.thumbnail} onClick={() => setOpen(true)} aria-label={ui("Voir l’image en grand")}><img src={image} alt={ui("Aperçu de votre image IA")} /><span><Icon name="expand" size={16} />{ui("Voir l’image en grand")}</span></button>
    <p>{ui("Cette image existe déjà. L’ouvrir ou la télécharger ne consomme aucun crédit supplémentaire.")}</p>
    <a className={styles.download} href={renderDownloadUrl(projectId, renderId, unverified)} download={`${unverified ? "illustration-non-validee" : "rendu"}-real3drender-${renderId}.png`}>{ui("Télécharger l’image")}</a>
    {open && <RenderImageViewer projectId={projectId} renderId={renderId} image={image} unverified={unverified} onClose={() => { setOpen(false); onSeen?.(); }} onCompare={onCompare ? () => { setOpen(false); onSeen?.(); onCompare(); } : undefined} />}
  </section>;
}
