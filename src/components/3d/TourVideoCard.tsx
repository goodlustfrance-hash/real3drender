"use client";

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "@/components/i18n/LanguageProvider";
import { Icon } from "@/components/ui/Icon";
import { TOUR_FORMATS, TOUR_KINDS, tourDimensions, type TourFormatId, type TourKind } from "@/lib/3d/tour-path";
import type { TourVideoResult, TourVideoSettings } from "@/lib/3d/tour-video";
import styles from "./FaithfulRenderCard.module.css";

export interface TourVideoControl {
  blocked: boolean;
  /** Nom du fichier proposé au téléchargement, sans extension. */
  fileName: string;
  onRecord: (settings: TourVideoSettings, signal: AbortSignal, progress: (done: number) => void) => Promise<TourVideoResult>;
}

/** La vidéo de visite filmée depuis la maquette : réglages, tournage, lecture et téléchargement. */
export function TourVideoCard({ blocked, fileName, onRecord }: TourVideoControl) {
  const ui = useTranslations();
  const [kind, setKind] = useState<TourKind>("orbit");
  const [format, setFormat] = useState<TourFormatId>("landscape");
  const [seconds, setSeconds] = useState(12);
  const [longEdge, setLongEdge] = useState(1920);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [video, setVideo] = useState<{ url: string; result: TourVideoResult } | null>(null);
  const controller = useRef<AbortController | null>(null);
  const url = video?.url;
  // L'adresse de la vidéo vit en mémoire : elle est libérée quand une autre la remplace.
  useEffect(() => () => { if (url) URL.revokeObjectURL(url); }, [url]);
  useEffect(() => () => controller.current?.abort(), []);
  const busy = progress !== null;

  const record = async () => {
    if (busy || blocked) return;
    const abort = new AbortController();
    controller.current = abort;
    setError(null); setProgress(0);
    try {
      const result = await onRecord({ kind, seconds, fps: 30, ...tourDimensions(format, longEdge) }, abort.signal, setProgress);
      setVideo({ url: URL.createObjectURL(result.blob), result });
    } catch (failure) {
      setError(abort.signal.aborted ? ui("Enregistrement annulé. Votre projet est inchangé.") : failure instanceof Error && failure.message ? ui(failure.message) : ui("La vidéo n’a pas pu être enregistrée. Réessayez avec une définition plus légère."));
    } finally { controller.current = null; setProgress(null); }
  };

  const megabytes = video ? Math.max(0.1, video.result.blob.size / 1_048_576) : 0;
  return <section className={styles.card} aria-labelledby="tour-video-title">
    <div className={styles.badge}><Icon name="render" size={16} />{ui("VIDÉO · DIRECTEMENT DEPUIS LA 3D")}</div>
    <h3 id="tour-video-title">{ui("La vidéo de visite de votre projet.")}</h3>
    <p>{ui("La caméra filme votre maquette telle qu’elle est : mêmes murs, mêmes matières, même lumière. Le parcours part de votre vue actuelle. Calcul sur votre appareil, aucun crédit IA.")}</p>
    <div className={styles.palettes} role="group" aria-label={ui("Parcours de la caméra")}>
      {TOUR_KINDS.map(item => <button key={item.id} type="button" className={styles.palette} aria-pressed={kind === item.id} disabled={busy} onClick={() => setKind(item.id)}>
        <span><strong>{ui(item.name)}</strong><small>{ui(item.description)}</small></span>
      </button>)}
    </div>
    <label className={styles.field}>{ui("Format")}
      <select aria-label={ui("Format")} value={format} disabled={busy} onChange={event => setFormat(event.target.value as TourFormatId)}>
        {TOUR_FORMATS.map(item => <option key={item.id} value={item.id}>{ui(item.name)} · {ui(item.detail)}</option>)}
      </select>
    </label>
    <label className={styles.field} style={{ marginTop: 12 }}>{ui("Durée")}
      <select aria-label={ui("Durée")} value={seconds} disabled={busy} onChange={event => setSeconds(Number(event.target.value))}>
        <option value={8}>{ui("8 secondes")}</option>
        <option value={12}>{ui("12 secondes")}</option>
        <option value={20}>{ui("20 secondes")}</option>
        <option value={30}>{ui("30 secondes")}</option>
      </select>
    </label>
    <label className={styles.field} style={{ marginTop: 12 }}>{ui("Définition")}
      <select aria-label={ui("Définition")} value={longEdge} disabled={busy} onChange={event => setLongEdge(Number(event.target.value))}>
        <option value={1280}>{ui("HD 720p · plus rapide")}</option>
        <option value={1920}>{ui("Full HD 1080p")}</option>
      </select>
    </label>
    <span className={styles.note}>{ui("30 images par seconde · MP4 quand votre navigateur le permet")}</span>
    <button className={styles.primary} type="button" disabled={busy || blocked} onClick={() => void record()}>
      <Icon name="render" size={17} />{busy ? ui("Tournage en cours… {0} %", String(Math.round((progress ?? 0) * 100))) : video ? ui("Tourner une nouvelle vidéo") : ui("Tourner la vidéo de visite")}
    </button>
    {busy && <div role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round((progress ?? 0) * 100)} aria-label={ui("Avancement du tournage")} style={{ height: 4, borderRadius: 2, background: "#494236", marginTop: 12, overflow: "hidden" }}>
      <div style={{ height: "100%", width: `${Math.round((progress ?? 0) * 100)}%`, background: "#c9a961", transition: "width .2s linear" }} />
    </div>}
    {busy && <button className={styles.secondary} type="button" onClick={() => controller.current?.abort()}>{ui("Annuler le tournage")}</button>}
    {error && <p role="alert" className={styles.error}>{error}</p>}
    {video && !busy && <div style={{ marginTop: 16 }}>
      <video key={video.url} src={video.url} controls loop muted playsInline style={{ width: "100%", borderRadius: 12, background: "#000", display: "block" }} />
      <span className={styles.note}>{ui("{0} × {1} px · {2} s · {3} Mo · {4}", String(video.result.width), String(video.result.height), String(Math.round(video.result.seconds)), megabytes.toFixed(1), video.result.extension.toUpperCase())}</span>
      <a className={styles.primary} style={{ textDecoration: "none", boxSizing: "border-box" }} href={video.url} download={`${fileName}.${video.result.extension}`}>
        <Icon name="render" size={17} />{ui("Télécharger la vidéo")}
      </a>
    </div>}
  </section>;
}
