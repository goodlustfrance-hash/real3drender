"use client";
import { useEffect, useMemo, useState } from "react";
import type { VideoDuration, VideoFormat, VideoMode, VideoSource, VideoStyle } from "@/lib/video/types";
import type { VideoMetadata } from "@/lib/video/video-store";
import { OperationProgress } from "@/components/ui/OperationProgress";
import { PIPELINE_STEPS, SERVER_SIDE_NOTE } from "@/lib/ui/operation-progress";
import { useVideoGeneration } from "@/components/projects/use-video-generation";
import { VIDEO_MOTION_PRESETS } from "@/lib/video/motion-catalog";
import { CreditCost } from "@/components/credits/CreditCost";

// Une source réellement disponible pour CE projet (voir video-handler.ts, resolveVideoSource) — le
// bouton du mockup "Source [Version active] [Rendu] [Produit]" reste littéral : au plus une entrée
// par nature de source, jamais un sélecteur ouvert sur tout l'historique. `mode` est déjà déduit
// par l'appelant (jamais choisi par l'utilisateur, voir PhotoStudio.tsx/Real3DScene.tsx) — le
// mockup de l'étape ne propose pas de sélecteur de mode séparé, seulement Source/Style/Durée/Format.
/** `previewUrl` (étape "CONSOLIDATION PRODUIT", point 28) : l'image RÉELLE dont partira la vidéo,
 *  quand l'appelant en dispose déjà — l'URL du rendu, ou la version Photo Studio active. Jamais
 *  une vignette reconstruite ou approchée : sans image sûre, l'aperçu n'est simplement pas
 *  affiché, et le panneau se comporte exactement comme avant. */
export interface VideoSourceOption { id: string; label: string; source: VideoSource; mode: VideoMode; previewUrl?: string; }

const STYLE_OPTIONS: Array<{ value: VideoStyle; label: string }> = [
  { value: "cinematique", label: "Cinématique" },
  { value: "produit", label: "Produit" },
  { value: "immobilier", label: "Immobilier" },
  { value: "reseaux-sociaux", label: "Social" },
];
const DURATION_OPTIONS: VideoDuration[] = [5, 10];
const FORMAT_OPTIONS: VideoFormat[] = ["16:9", "9:16", "1:1"];

const STATUS_LABEL: Record<"queued" | "processing", string> = { queued: "En file d'attente…", processing: "Génération en cours…" };

/** Une ligne de l'historique : le strict nécessaire pour LIRE une vidéo déjà enregistrée. La vidéo
 *  tout juste générée et une vidéo relue depuis le store produisent la même ligne, avec le même
 *  `id` — c'est ce qui rend la déduplication possible. */
interface VideoRow { id: string; createdAt: string; duration: VideoDuration; format: VideoFormat }

const DATE_FORMATTER = new Intl.DateTimeFormat("fr-FR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });

/** Panneau "Créer une vidéo" (étape "VIDEO STUDIO V1", puis "FINITION DU WORKFLOW CORE" pour le
 *  workflow asynchrone) : partagé par Photo Studio (sources "Version active"/"Produit") et le
 *  Studio 3D (source "Rendu") — entièrement piloté par ses props, jamais un second état. Chaque
 *  génération part d'une source RÉELLEMENT déjà disponible pour ce projet (`sources`, construite par
 *  l'appelant) : aucune vidéo n'est jamais générée depuis une scène inventée. La génération est
 *  ASYNCHRONE (voir useVideoGeneration) : "Générer" répond en file d'attente, jamais un blocage de
 *  plusieurs minutes — quitter puis revenir sur ce panneau retrouve la génération en cours. */
export function VideoCreatePanel({ projectId, sources, viewName, onClose }: { projectId: string; sources: VideoSourceOption[]; viewName?: string; onClose: () => void }) {
  const [selectedId, setSelectedId] = useState(sources[0]?.id ?? "");
  const [style, setStyle] = useState<VideoStyle>("cinematique");
  const [duration, setDuration] = useState<VideoDuration>(5);
  const [format, setFormat] = useState<VideoFormat>("16:9");
  const [prompt, setPrompt] = useState("");
  // Mouvement de caméra (étape "PASSE CIBLÉE STUDIO 3D", point 5) : `null` = aucun mouvement
  // imposé, exactement le comportement d'avant cette étape — le style seul oriente alors la
  // génération. Jamais un preset appliqué par défaut sans que l'utilisateur l'ait choisi.
  const [motionId, setMotionId] = useState<string | null>(null);
  const { status, startedAt: videoStartedAt, error, result, generate } = useVideoGeneration(projectId);
  const [history, setHistory] = useState<VideoMetadata[] | null>(null);

  const selected = sources.find((item) => item.id === selectedId) ?? null;
  const isGenerating = status === "queued" || status === "processing";
  const canGenerate = Boolean(selected) && !isGenerating;

  // Déduplication par IDENTIFIANT de vidéo, jamais par URL ni par titre : la vidéo tout juste
  // terminée est ajoutée en tête UNIQUEMENT tant que l'historique rafraîchi ne la contient pas
  // encore (les deux appels — fin du job, relecture de l'historique — ne sont pas simultanés).
  // Une entrée déjà présente n'est jamais doublée : c'est le même `id`.
  const rows = useMemo<VideoRow[]>(() => {
    const list: VideoRow[] = (history ?? []).map((item) => ({ id: item.id, createdAt: item.createdAt, duration: item.duration, format: item.format }));
    if (status !== "done" || !result || list.some((item) => item.id === result.id)) return list;
    return [{ id: result.id, createdAt: result.createdAt, duration: result.duration, format: result.format }, ...list];
  }, [history, result, status]);

  // Même principe que RenderPanel.tsx/use-dynamic-furniture-catalog.ts : l'effet dérive l'état
  // directement depuis ses dépendances (`status` fait réapparaître une génération tout juste
  // terminée dans l'historique), jamais un appel impératif à une fonction référencée.
  useEffect(() => {
    let cancelled = false;
    fetch(`/api/projects/${projectId}/videos`)
      .then((response) => response.json().catch(() => ({})))
      .then((payload: { videos?: VideoMetadata[] }) => { if (!cancelled) setHistory(payload.videos ?? []); })
      .catch(() => { /* historique indisponible ponctuellement : le panneau reste utilisable sans lui */ });
    return () => { cancelled = true; };
  }, [projectId, status]);

  const handleGenerate = () => {
    if (!selected) return;
    void generate(projectId, { source: selected.source, mode: selected.mode, style, duration, format, prompt: prompt.trim(), ...(motionId ? { motionId } : {}), ...(viewName ? { viewName } : {}) });
  };

  return <aside className="video-studio-panel entity-panel" aria-label="Créer une vidéo">
    <div className="entity-panel-head">
      <p className="eyebrow">Créer une vidéo</p>
      <button type="button" className="entity-panel-clear" onClick={onClose}>Fermer</button>
    </div>

    {sources.length === 0 && <p className="entity-panel-empty">Aucune source disponible pour le moment : générez d&apos;abord une version, un rendu ou un produit intégré.</p>}

    {sources.length > 0 && <>
      <div className="photo-toolbar-group">
        <p className="photo-toolbar-group-title">Source</p>
        <div className="catalog-filters">{sources.map((item) => <button key={item.id} type="button" disabled={isGenerating} className={`catalog-filter${selectedId === item.id ? " is-active" : ""}`} onClick={() => setSelectedId(item.id)}>{item.label}</button>)}</div>
      </div>
      <div className="photo-toolbar-group">
        <p className="photo-toolbar-group-title">Style</p>
        <div className="catalog-filters">{STYLE_OPTIONS.map((option) => <button key={option.value} type="button" disabled={isGenerating} className={`catalog-filter${style === option.value ? " is-active" : ""}`} onClick={() => setStyle(option.value)}>{option.label}</button>)}</div>
      </div>
      <div className="photo-toolbar-group">
        <p className="photo-toolbar-group-title">Mouvement de caméra</p>
        <div className="catalog-filters">
          <button type="button" disabled={isGenerating} className={`catalog-filter${motionId === null ? " is-active" : ""}`} onClick={() => setMotionId(null)}>Aucun</button>
          {VIDEO_MOTION_PRESETS.map((preset) => <button key={preset.id} type="button" disabled={isGenerating} title={preset.hint} className={`catalog-filter${motionId === preset.id ? " is-active" : ""}`} onClick={() => setMotionId(preset.id)}>{preset.label}</button>)}
        </div>
        {motionId && <p className="edit-hint" style={{ marginTop: 6 }}>{VIDEO_MOTION_PRESETS.find((preset) => preset.id === motionId)?.hint}</p>}
      </div>
      {selected?.previewUrl && <div className="photo-toolbar-group">
        <p className="photo-toolbar-group-title">Image de départ</p>
        {/* eslint-disable-next-line @next/next/no-img-element -- data URI ou route de fichier
            servie par l'application : next/image n'apporterait aucune optimisation ici. */}
        <img src={selected.previewUrl} alt={`Image de départ : ${selected.label}`} className="video-source-preview" />
      </div>}

      {viewName && <div className="photo-toolbar-group">
        <p className="photo-toolbar-group-title">Point de vue</p>
        <p className="edit-hint" style={{ marginTop: 0 }}>La vidéo part du rendu produit depuis « {viewName} » — changez de vue dans le panneau Rendu, puis générez un nouveau rendu, pour partir d&apos;un autre cadrage.</p>
      </div>}
      <div className="photo-toolbar-group">
        <p className="photo-toolbar-group-title">Durée</p>
        <div className="catalog-filters">{DURATION_OPTIONS.map((value) => <button key={value} type="button" disabled={isGenerating} className={`catalog-filter${duration === value ? " is-active" : ""}`} onClick={() => setDuration(value)}>{value}s</button>)}</div>
      </div>
      <div className="photo-toolbar-group">
        <p className="photo-toolbar-group-title">Format</p>
        <div className="catalog-filters">{FORMAT_OPTIONS.map((value) => <button key={value} type="button" disabled={isGenerating} className={`catalog-filter${format === value ? " is-active" : ""}`} onClick={() => setFormat(value)}>{value}</button>)}</div>
      </div>
      <div className="field"><label htmlFor="video-prompt">Instruction facultative</label>
        <textarea id="video-prompt" rows={2} placeholder="ex. Travelling lent, lumière chaleureuse, gros plan final sur le tissu." value={prompt} onChange={(event) => setPrompt(event.target.value)} disabled={isGenerating} />
      </div>

      {status === "failed" && error && <p className="upload-error">{error}</p>}
      {/* Coût AVANT le clic (ticket « CRÉDITS ») : une vidéo est la génération la plus chère du
         produit, l'annoncer après coup n'aurait aucun sens. */}
      <CreditCost capability="video" refreshKey={status} />
      <div className="edit-actions" style={{ marginTop: 14 }}>
        <button type="button" onClick={handleGenerate} disabled={!canGenerate}>{isGenerating ? STATUS_LABEL[status] : "Générer"}</button>
      </div>
      {/* Étapes pilotées par le VRAI statut du job (queued / processing / completed, voir
         video-job-store.ts) : le seul cas du produit où l'avancement affiché vient du serveur. */}
      {isGenerating && <OperationProgress
        label={status === "queued" ? "Votre vidéo est en file d'attente" : "Génération de votre vidéo"}
        steps={PIPELINE_STEPS.video}
        activeStep={status === "queued" ? 0 : 1}
        startedAt={videoStartedAt}
        note={SERVER_SIDE_NOTE}
        compact
      />}
      <p className="entity-panel-note">La vidéo reste fidèle à la source choisie : seuls le mouvement de caméra, le rythme et l&apos;ambiance sont générés, jamais une réinvention de la pièce ou du produit.</p>

      {/* UNE seule liste de vidéos (ticket « FINITION PRODUIT — BUG VIDÉO EN DOUBLE »). La vidéo
         qui vient d'être générée n'a plus son propre lecteur AU-DESSUS de l'historique : elle EST
         la première entrée de l'historique, simplement signalée comme nouvelle. Avant ce
         correctif, une seule génération affichait bien deux lecteurs identiques l'un sous
         l'autre — le résultat courant, puis la même vidéo relue depuis l'historique rafraîchi. */}
      {rows.length > 0 && <div className="video-history" style={{ marginTop: 20 }}>
        <p className="eyebrow">Historique de ce projet</p>
        <ul className="video-history-list">
          {rows.map((item) => <li key={item.id} className="video-history-item" data-video-id={item.id}>
            <video src={`/api/projects/${projectId}/videos/${item.id}`} controls preload="metadata" style={{ width: "100%", display: "block", border: "1px solid var(--border)", borderRadius: "var(--radius-md)" }} />
            <p className="video-history-meta">{item.id === result?.id && <strong className="video-history-new">Nouvelle · </strong>}{DATE_FORMATTER.format(new Date(item.createdAt))} · {item.duration}s · {item.format}</p>
          </li>)}
        </ul>
      </div>}
    </>}
  </aside>;
}
