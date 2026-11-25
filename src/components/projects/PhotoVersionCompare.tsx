"use client";

import { useId, useRef, useState } from "react";
import { useTranslations } from "@/components/i18n/LanguageProvider";
import type { PhotoRedesignProposal } from "@/lib/projects/project-types";
import styles from "./PhotoVersionCompare.module.css";
import { PhotoBeforeAfter } from "./PhotoBeforeAfter";

/** Compare stored versions without generating again. Export fits, never crops or stretches
 * either image, including when a provider returned a different aspect ratio. */
export function PhotoVersionCompare({ photo, proposals, activeId }: { photo: string; proposals: PhotoRedesignProposal[]; activeId: string | null }) {
  const ui = useTranslations();
  const en = ui.locale === "en";
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useId();
  const [leftId, setLeftId] = useState("");
  const [rightId, setRightId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const options = [{ id: "", image: photo, label: en ? "Original photo" : "Photo originale" }, ...proposals.map((p, index) => ({ id: p.id, image: p.image, label: `${en ? "Version" : "Version"} ${index + 1}` }))];
  const left = options.find(o => o.id === leftId) ?? options[0];
  const right = options.find(o => o.id === rightId) ?? options.at(-1)!;
  async function downloadBoard() {
    if (busy) return;
    setBusy(true); setError("");
    try {
      const load = async (src: string) => { const img = new window.Image(); img.crossOrigin = "anonymous"; img.src = src; await img.decode(); return img; };
      const images = await Promise.all([load(left.image), load(right.image)]);
      const canvas = document.createElement("canvas"); canvas.width = 2560; canvas.height = 1120;
      const ctx = canvas.getContext("2d"); if (!ctx) throw new Error("canvas");
      ctx.fillStyle = "#f6f5ef"; ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = "#263c2e"; ctx.font = "500 40px sans-serif"; ctx.fillText("Real3DRender / Design Studio", 48, 70);
      images.forEach((img, i) => {
        const scale = Math.min(1208 / img.naturalWidth, 830 / img.naturalHeight);
        const width = img.naturalWidth * scale; const height = img.naturalHeight * scale;
        ctx.fillStyle = "#e7e9e0"; ctx.fillRect(48 + i * 1256, 136, 1208, 830);
        ctx.drawImage(img, 48 + i * 1256 + (1208 - width) / 2, 136 + (830 - height) / 2, width, height);
        ctx.fillStyle = "#263c2e"; ctx.font = "30px sans-serif"; ctx.fillText([left.label, right.label][i], 48 + i * 1256, 1016);
      });
      ctx.fillStyle = "#697364"; ctx.font = "22px sans-serif";
      ctx.fillText(en ? "AI design proposals · Compare with the source before use · Original framing retained in this board" : "Propositions visuelles IA · À comparer à la source avant utilisation · Images sans recadrage sur cette planche", 48, 1080);
      const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob(value => value ? resolve(value) : reject(new Error("export")), "image/png"));
      const url = URL.createObjectURL(blob); const a = document.createElement("a"); a.href = url; a.download = "real3drender-comparaison.png"; a.click(); setTimeout(() => URL.revokeObjectURL(url), 5000);
    } catch { setError(en ? "Unable to export these images. Try again when they have loaded." : "Impossible d’exporter ces images. Réessayez une fois leur chargement terminé."); }
    finally { setBusy(false); }
  }
  if (!proposals.length) return null;
  return <>
    <button type="button" className="button button-secondary" onClick={() => { setLeftId(""); setRightId(activeId ?? proposals.at(-1)!.id); setError(""); dialog.current?.showModal(); }}>{en ? "See before / after" : "Voir l’avant / après"} ↗</button>
    <dialog ref={dialog} className={styles.dialog} aria-labelledby={heading} onClick={e => { if (e.target === dialog.current) dialog.current.close(); }}>
      <div className={styles.content}>
        <header><div><p>{en ? "YOUR DESIGN BOARD" : "VOTRE PLANCHE DE PRÉSENTATION"}</p><h2 id={heading}>{en ? "See what changed." : "Voyez ce qui change."}</h2></div><button type="button" onClick={() => dialog.current?.close()} aria-label={en ? "Close comparison" : "Fermer la comparaison"}>✕</button></header>
        <p className={styles.help}>{en ? "Choose any two saved versions. Check openings, proportions and finishes. Comparing and exporting uses no AI credits." : "Choisissez deux versions enregistrées. Contrôlez les ouvertures, les proportions et les finitions. Comparer et exporter ne consomme aucun crédit IA."}</p>
        <div className={styles.grid}>{[{ item: left, set: setLeftId, side: en ? "Before" : "Avant" }, { item: right, set: setRightId, side: en ? "After" : "Après" }].map(({ item, set, side }) => <section key={side}>
          <label htmlFor={`${heading}-${side}`}>{side}</label><select id={`${heading}-${side}`} aria-label={side} value={item.id} onChange={e => set(e.target.value)}>{options.map(o => <option key={o.id} value={o.id}>{o.label}</option>)}</select>
        </section>)}</div>
        <PhotoBeforeAfter key={`${left.id}-${right.id}`} before={left.image} after={right.image} canSlide={left.id !== right.id} />
        <footer><p>{en ? "Different framing remains visible: images are never cropped to force a match." : "Les différences de cadrage restent visibles : aucune image n’est recadrée pour forcer la comparaison."}</p><button type="button" className="button button-primary" disabled={busy} onClick={() => void downloadBoard()}>{busy ? (en ? "Exporting…" : "Export en cours…") : (en ? "Download presentation board" : "Télécharger la planche")}</button></footer>
        {error && <p role="alert">{error}</p>}
      </div>
    </dialog>
  </>;
}
