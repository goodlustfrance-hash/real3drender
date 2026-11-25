"use client";
import { useTranslations } from "@/components/i18n/LanguageProvider";

import { useEffect, useMemo, useState, useRef, useId } from "react";
import type { VideoDuration, VideoFormat, VideoMode, VideoSource, VideoStyle } from "@/lib/video/types";
import type { VideoMetadata } from "@/lib/video/video-store";
import { OperationProgress } from "@/components/ui/OperationProgress";
import { PIPELINE_STEPS, SERVER_SIDE_NOTE } from "@/lib/ui/operation-progress";
import { useVideoGeneration } from "@/components/projects/use-video-generation";
import { VIDEO_MOTION_PRESETS } from "@/lib/video/motion-catalog";
import { MotionPreview } from "./MotionPreview";
import styles from "./VideoWorkspace.module.css";
import { VideoAiChoice, type VideoChoiceStatus } from "./VideoAiChoice";
import { readVideoImage } from "./video-upload";
import { videoModelProblem, type VideoAiSelection } from "@/lib/video/video-models";
import { CreditCost } from "@/components/credits/CreditCost";
import { VideoDeliveryNotice } from "./VideoDeliveryNotice";

/** Une image enregistrée dans ce projet. Les imports départ/fin sont traités séparément,
 * puis vérifiés côté serveur avant toute génération. */
export interface VideoSourceOption { id: string; label: string; source: VideoSource; mode: VideoMode; previewUrl?: string; }

const STYLE_OPTIONS: Array<{ value: VideoStyle; label: string }> = [
  { value: "cinematique", label: "Cinématique" },
  { value: "produit", label: "Produit" },
  { value: "immobilier", label: "Immobilier" },
  { value: "reseaux-sociaux", label: "Social" },
];
const MOTION_EN: Record<string, { label: string; hint: string }> = {
  "orbit-slow": {label: "Slow orbit", hint: "The camera moves gently around the subject at a constant height."},
  "dolly-in": {label: "Dolly in", hint: "The camera moves straight towards the scene."},
  "dolly-side": {label: "Lateral tracking", hint: "The camera glides sideways, parallel to the scene."},
  "soft-zoom": {label: "Gentle zoom", hint: "The camera stays still while the framing slowly tightens."},
  "interior-walk": {label: "Interior walkthrough", hint: "An eye-level move into the room, without crossing walls."},
  "exterior-cinematic": {label: "Aerial reveal", hint: "A rising, wide shot revealing the building and its surroundings."},
};

const STATUS_LABEL: Record<"queued" | "processing", string> = { queued: "En file d'attente…", processing: "Génération en cours…" };

/** Une ligne de l'historique : le strict nécessaire pour LIRE une vidéo déjà enregistrée. La vidéo
 *  tout juste générée et une vidéo relue depuis le store produisent la même ligne, avec le même
 *  `id` — c'est ce qui rend la déduplication possible. */
interface VideoRow { providerName?:string; model?:string; id: string; createdAt: string; duration: VideoDuration; format: VideoFormat; technicalCheck?: VideoMetadata["technicalCheck"] }

const dateFormatter = (locale: string) => new Intl.DateTimeFormat(locale, { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });

/** Panneau "Créer une vidéo" (étape "VIDEO STUDIO V1", puis "FINITION DU WORKFLOW CORE" pour le
 *  workflow asynchrone) : partagé par Photo Studio (sources "Version active"/"Produit") et le
 *  Studio 3D (source "Rendu") — entièrement piloté par ses props, jamais un second état. Chaque
 *  génération part d'une source RÉELLEMENT déjà disponible pour ce projet (`sources`, construite par
 *  l'appelant) : aucune vidéo n'est jamais générée depuis une scène inventée. La génération est
 *  ASYNCHRONE (voir useVideoGeneration) : "Générer" répond en file d'attente, jamais un blocage de
 *  plusieurs minutes — quitter puis revenir sur ce panneau retrouve la génération en cours. */
export function VideoCreatePanel({ projectId, sources, viewName, initialImage, embedded=false, onClose }: { projectId: string; sources: VideoSourceOption[]; viewName?: string; initialImage?: {name:string;image:string}; embedded?:boolean; onClose: () => void }) {
  const ui = useTranslations();
  const t = (fr: string, en: string) => ui.locale === "en" ? en : fr;

  const [selectedId, setSelectedId] = useState(sources[0]?.id ?? "");
  const [style, setStyle] = useState<VideoStyle>("cinematique");
  const [requestedDuration, setDuration] = useState<VideoDuration>(5);
  const [requestedFormat, setFormat] = useState<VideoFormat>("16:9");
  const [prompt, setPrompt] = useState("");
  // Mouvement de caméra (étape "PASSE CIBLÉE STUDIO 3D", point 5) : `null` = aucun mouvement
  // imposé, exactement le comportement d'avant cette étape — le style seul oriente alors la
  // génération. Jamais un preset appliqué par défaut sans que l'utilisateur l'ait choisi.
  const [motionId, setMotionId] = useState<string | null>(null);
  const { status, startedAt: videoStartedAt, error, result, generate } = useVideoGeneration(projectId);
  const [history, setHistory] = useState<VideoMetadata[] | null>(null);
  const progressRef = useRef<HTMLDivElement>(null);
  const historyRef = useRef<HTMLDivElement>(null);
  const [playbackInfo, setPlaybackInfo] = useState<Record<string, { width: number; height: number; duration: number }>>({});
  const [creditProblem, setCreditProblem] = useState<string | null>("Vérification du coût…");

  const [ai,setAi]=useState<VideoAiSelection>({source:'credits',provider:'openrouter',model:''});
  const [choice,setChoice]=useState<VideoChoiceStatus>({problem:'Vérification des IA…',compatible:[],alternatives:[]});
  const {problem:aiProblem,model}=choice;
  const choiceRef=useRef<HTMLDivElement>(null),startRef=useRef<HTMLInputElement>(null),endRef=useRef<HTMLInputElement>(null);
  const readinessId=useId();
  const [start,setStart]=useState<{name:string;image:string}|null>(initialImage??null),[end,setEnd]=useState<{name:string;image:string}|null>(null);
  const [endId,setEndId]=useState(''),[uploadError,setUploadError]=useState(''),[uploading,setUploading]=useState(false),[reviewing,setReviewing]=useState(false);
  const uploadToken=useRef(0);
  useEffect(()=>()=>{uploadToken.current++;},[]);
  const duration=model?.durations.includes(requestedDuration)?requestedDuration:model?.durations[0]??requestedDuration;
  const format=model?.formats.includes(requestedFormat)?requestedFormat:model?.formats[0]??requestedFormat;
  const ending=sources.find(item=>item.id===endId);
  const hasEnd=!!end||!!ending;
  const selected = sources.find((item) => item.id === selectedId) ?? sources[0] ?? null;
  const isGenerating = status === "queued" || status === "processing";
  useEffect(() => {
    if (status === "queued") progressRef.current?.scrollIntoView({ block: "nearest", behavior: "auto" });
    if (status === "done") historyRef.current?.scrollIntoView({ block: "nearest", behavior: "auto" });
  }, [status]);
  const modelProblem=videoModelProblem(model,duration,format,hasEnd);
  const blockers = [isGenerating ? 'Une vidéo est déjà en cours. Attendez sa fin avant d’en lancer une autre.' : null,
    uploading ? 'Préparation locale de l’image…' : null,
    !start&&!selected ? 'Ajoutez une image de départ : l’image de fin seule ne suffit pas.' : null,
    aiProblem, !aiProblem ? modelProblem : null, !aiProblem ? creditProblem : null].filter((message):message is string=>!!message);
  const canGenerate = blockers.length===0;
  const showAiChoice=()=>{choiceRef.current?.scrollIntoView({block:'start',behavior:'auto'});choiceRef.current?.querySelector('select')?.focus({preventScroll:true});};

  // Déduplication par IDENTIFIANT de vidéo, jamais par URL ni par titre : la vidéo tout juste
  // terminée est ajoutée en tête UNIQUEMENT tant que l'historique rafraîchi ne la contient pas
  // encore (les deux appels — fin du job, relecture de l'historique — ne sont pas simultanés).
  // Une entrée déjà présente n'est jamais doublée : c'est le même `id`.
  const rows = useMemo<VideoRow[]>(() => {
    const list: VideoRow[] = (history ?? []).map((item) => ({ id: item.id, createdAt: item.createdAt, duration: item.duration, format: item.format, technicalCheck: item.technicalCheck, providerName:item.providerName, model:item.model }));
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

  async function upload(file:File|undefined,target:'start'|'end'){
    if(!file)return;const token=++uploadToken.current;setUploading(true);setUploadError('');setReviewing(false);
    try{const image=await readVideoImage(file);if(token!==uploadToken.current)return;if(target==='start')setStart(image);else{setEnd(image);setEndId('');}}
    catch(error){if(token===uploadToken.current)setUploadError(error instanceof Error?error.message:'Image illisible.');}
    finally{if(token===uploadToken.current)setUploading(false);}
  }
  const handleGenerate = () => {
    if (!canGenerate) return;
    if(!reviewing){setReviewing(true);return;}
    setReviewing(false);
    void generate(projectId, { ai, confirmed:true, source: start?{kind:'upload',projectId,name:start.name}:selected!.source, ...(start?{startImage:start.image}:{}), ...(end?{endImage:end.image}:ending?{endSource:ending.source}:{}), mode: style==='immobilier'?'visite':selected?.mode??'produit', style, duration, format, prompt: prompt.trim(), ...(motionId ? { motionId } : {}), ...(!start&&viewName ? { viewName } : {}) });
  };

  return <aside className={`video-studio-panel entity-panel ${styles.panel}`} aria-label={ui("Créer une vidéo")}>
    {!embedded&&<><div className="entity-panel-head">
      <p className="eyebrow">{ui("Créer une vidéo")}</p>
      <button type="button" className="entity-panel-clear" onClick={onClose}>{ui("Fermer")}</button>
    </div>
    <h2 className={styles.heading}>{t("Mettez votre projet en mouvement.", "Set your project in motion.")}</h2>
    <p className="video-studio-intro">{ui("Animez votre image avec un mouvement de caméra et une ambiance à votre mesure.")}</p>

    <p className={styles.caption}>{ui("Une courte visite à partir de vos images : ajoutez un cadrage de départ et, si vous le souhaitez, le cadrage d’arrivée. Pour un résultat cohérent, utilisez deux vues du même bien ou du même meuble.")}</p></>}

    <>
      <fieldset disabled={isGenerating||uploading} className={styles.settings} onChangeCapture={()=>setReviewing(false)} onClickCapture={()=>setReviewing(false)}>
      <div ref={choiceRef}><VideoAiChoice projectId={projectId} value={ai} onChange={setAi} onStatus={setChoice} refreshKey={status} hasEnd={hasEnd}/></div>
      <div className="photo-toolbar-group">
        <h3 className={styles.stepTitle}><span>01</span>{t("Votre image de départ", "Your starting image")}</h3>
        <div className="catalog-filters">{sources.map((item) => <button key={item.id} type="button" disabled={isGenerating} aria-pressed={!start && selected?.id === item.id} className={`catalog-filter${!start && selected?.id === item.id ? " is-active" : ""}`} onClick={() => {setSelectedId(item.id);setStart(null);}}>{ui(item.label)}</button>)}</div>
      </div>
      <label className={styles.upload}>{ui("Importer mon image de départ")}<input ref={startRef} aria-label={ui("Importer l’image de départ")} type="file" accept="image/png,image/jpeg,image/webp" onChange={e=>{void upload(e.target.files?.[0],'start');e.target.value='';}}/></label>
      {(start?.image||selected?.previewUrl)&&<figure className="video-source-card">
        {/* eslint-disable-next-line @next/next/no-img-element -- Authenticated image or local upload. */}
        <img src={start?.image||selected?.previewUrl} alt={ui("Image de départ")} className="video-source-preview" style={{aspectRatio:format.replace(':','/'),objectFit:'contain',background:'#e7e4dd'}}/>
        <figcaption>{ui("Départ · ")}{start?.name||selected?.label} · {format}</figcaption>
      </figure>}
      {start&&<button type="button" onClick={()=>setStart(null)}>{ui("Retirer l’image importée")}</button>}
      <div className={styles.endFrame}><h3>{ui("Image de fin · facultative")}</h3><p>{ui("Choisissez le cadrage sur lequel la vidéo doit se terminer. Les modèles « Départ + fin » acceptent cette option.")}</p>
        {!!sources.length&&<label>{ui("Choisir une image du projet")}<select aria-label={ui("Image de fin du projet")} value={endId} onChange={e=>{setEndId(e.target.value);setEnd(null);}}><option value="">{ui("Aucune image de fin")}</option>{sources.map(item=><option key={item.id} value={item.id}>{item.label}</option>)}</select></label>}
        <label className={styles.upload}>{ui("Importer mon image de fin")}<input ref={endRef} aria-label={ui("Importer l’image de fin")} type="file" accept="image/png,image/jpeg,image/webp" onChange={e=>{void upload(e.target.files?.[0],'end');e.target.value='';}}/></label>
        {(end?.image||ending?.previewUrl)&&<figure className="video-source-card">
          {/* eslint-disable-next-line @next/next/no-img-element -- Authenticated image or local upload. */}
          <img src={end?.image||ending?.previewUrl} alt={ui("Image de fin")} className="video-source-preview" style={{aspectRatio:format.replace(':','/'),objectFit:'contain',background:'#e7e4dd'}}/><figcaption>{ui("Arrivée · ")}{end?.name||ending?.label}</figcaption>
        </figure>}
        {hasEnd&&<button type="button" onClick={()=>{setEnd(null);setEndId('');}}>{ui("Retirer l’image de fin")}</button>}
      </div>
      <p className={styles.caption}>{ui("PNG, JPEG ou WebP · 8 Mo maximum par image. Les nouveaux fichiers importés ici restent locaux jusqu’à votre confirmation.")}</p>
      {uploadError&&<p role="alert">{uploadError}</p>}
      <div className="photo-toolbar-group">
        <p className="photo-toolbar-group-title">{ui("Style")}</p>
        <div className="catalog-filters">{STYLE_OPTIONS.map((option) => <button key={option.value} type="button" disabled={isGenerating} aria-pressed={style === option.value} className={`catalog-filter${style === option.value ? " is-active" : ""}`} onClick={() => setStyle(option.value)}>{ui(option.label)}</button>)}</div>
      </div>
      <div className="photo-toolbar-group">
        <h3 className={styles.stepTitle}><span>02</span>{t("Choisissez un mouvement", "Choose a camera move")}</h3>
        <div className={styles.motions} role="group" aria-label={ui("Mouvement de caméra")}>
          {VIDEO_MOTION_PRESETS.map(preset => <button key={preset.id} type="button" disabled={isGenerating} aria-pressed={motionId === preset.id} title={t(preset.hint, MOTION_EN[preset.id].hint)} onClick={() => setMotionId(preset.id)}>
            <MotionPreview motion={preset.id} /><strong>{t(preset.id === "exterior-cinematic" ? "Survol extérieur" : preset.label, MOTION_EN[preset.id].label)}</strong><small>{preset.id === "orbit-slow" ? t("Tourner autour du sujet", "Move around the subject") : preset.id === "dolly-in" ? t("S’approcher en douceur", "Move smoothly closer") : preset.id === "dolly-side" ? t("Glisser sur le côté", "Glide sideways") : preset.id === "soft-zoom" ? t("Resserrer le cadrage", "Tighten the framing") : preset.id === "interior-walk" ? t("Avancer dans la pièce", "Move into the room") : t("Prendre de la hauteur", "Rise above the scene")}</small>
          </button>)}
        </div>
        <button type="button" disabled={isGenerating} aria-pressed={motionId === null} className={styles.reset} onClick={() => setMotionId(null)}>{t("Laisser l’IA choisir le mouvement", "Let AI choose the movement")}</button>
        <p className={styles.caption}>{t("Les schémas illustrent le mouvement demandé. L’IA anime votre image ; ils ne prévisualisent pas la vidéo finale.", "Diagrams illustrate the requested movement. AI animates your image; these are not previews of the final video.")}</p>
        {motionId && <p className="edit-hint" style={{ marginTop: 6 }}>{t(VIDEO_MOTION_PRESETS.find(preset => preset.id === motionId)?.hint ?? "", MOTION_EN[motionId]?.hint ?? "")}</p>}
      </div>
      {viewName && <div className="photo-toolbar-group">
        <p className="photo-toolbar-group-title">{ui("Point de vue")}</p>
        <p className="edit-hint" style={{ marginTop: 0 }}>{ui("La vidéo part du rendu produit depuis « ")}{ui(viewName)} {ui(" » — changez de vue dans le panneau Rendu, puis générez un nouveau rendu, pour partir d'un autre cadrage.")}</p>
      </div>}
      <div className="photo-toolbar-group">
        <h3 className={styles.stepTitle}><span>03</span>{t("Durée et format", "Duration and format")}</h3>
        <div className="catalog-filters">{(model?.durations??[]).map((value) => <button key={value} type="button" disabled={isGenerating} aria-pressed={duration === value} className={`catalog-filter${duration === value ? " is-active" : ""}`} onClick={() => setDuration(value)}>{value}s</button>)}</div>
      </div>
      <div className="photo-toolbar-group">
        <p className="photo-toolbar-group-title">{ui("Format")}</p>
        <div className="catalog-filters">{(model?.formats??[]).map((value) => <button key={value} type="button" disabled={isGenerating} aria-pressed={format === value} className={`catalog-filter${format === value ? " is-active" : ""}`} onClick={() => setFormat(value)}>{ui(value)}</button>)}</div>
      </div>
      <p className="edit-hint">{t("Le format conserve l’image entière. Des bandes peuvent être ajoutées pour éviter de couper le bâtiment.", "The format preserves the whole image. Padding may be added to avoid cropping the building.")}</p>
      <div className="field"><label htmlFor="video-prompt">{ui("Instruction facultative")}</label>
        <textarea id="video-prompt" maxLength={400} rows={2} placeholder={ui("ex. Travelling lent, lumière chaleureuse, gros plan final sur le tissu.")} value={prompt} onChange={(event) => setPrompt(event.target.value)} disabled={isGenerating} />
      </div>

      </fieldset>
      {status === "failed" && error && <div role="alert" className={styles.failure}>
        <strong>{ui("La vidéo n’a pas pu être livrée")}</strong><p>{ui(error)}</p>
        <p>{ui("Un appel accepté peut être facturé par le fournisseur, même si la livraison échoue. Un nouvel essai est une nouvelle génération payante.")}</p>
      </div>}
      {/* Coût AVANT le clic (ticket « CRÉDITS ») : une vidéo est la génération la plus chère du
         produit, l'annoncer après coup n'aurait aucun sens. */}
      <div hidden={Boolean(aiProblem)}><CreditCost capability="video" selection={ai} personalOverride={ai.source==='personal'} refreshKey={status} onAvailabilityChange={setCreditProblem} /></div>
      <div className="video-generate-actions">
        <p className="video-generation-summary">{duration} {ui(" secondes · ")}{ui(format)} · {ui(STYLE_OPTIONS.find(option => option.value === style)?.label)}</p>
        <div id={readinessId} className={styles.readiness} data-testid="video-readiness" aria-live="polite">
          <strong>{isGenerating?ui('Votre vidéo est en cours de génération'):canGenerate?ui('Vérifiez, puis lancez votre vidéo'):ui('Pour générer votre vidéo')}</strong>
          {blockers.length>0?<ul>{blockers.map((message,index)=><li key={index}>{ui(message)}</li>)}</ul>:<p>{ui(hasEnd?'Vos deux images seront envoyées à {0}, via {1}. La prochaine étape vous demande de confirmer.':'Votre image sera envoyée à {0}, via {1}. La prochaine étape vous demande de confirmer.', model?.name??'', ai.provider==='fal'?'fal.ai':'OpenRouter')}</p>}
          {!isGenerating&&!uploading&&<>
            {!start&&!selected&&<button type="button" className="button button-secondary" onClick={()=>startRef.current?.click()}>{ui("Ajouter l’image de départ")}</button>}
            {aiProblem&&choice.alternatives.map(option=><button key={`${option.selection.source}:${option.selection.provider}`} type="button" className="button button-secondary" onClick={()=>{setReviewing(false);setAi(option.selection);}}>{ui("Utiliser ")}{option.label}</button>)}
            {modelProblem&&choice.compatible.length>0&&<label>{ui("Choisir une IA compatible avec ")}{ui(hasEnd?'mes deux images':'mon image')}<select aria-label={ui("Corriger le modèle vidéo")} value="" onChange={event=>{setReviewing(false);setAi({...ai,model:event.target.value});}}><option value="" disabled>{ui("Choisir un modèle compatible")}</option>{choice.compatible.map(option=><option key={option.id} value={option.id}>{option.name}</option>)}</select></label>}
            {aiProblem&&<button type="button" className="button button-secondary" onClick={showAiChoice}>{ui("Vérifier l’IA et la clé choisies")}</button>}
            {modelProblem&&!hasEnd&&model?.requiresLastFrame&&<button type="button" className="button button-secondary" onClick={()=>endRef.current?.click()}>{ui("Ajouter l’image de fin")}</button>}
          </>}
        </div>
        {reviewing&&<div className={styles.confirmation}><h3>{ui("Vérifiez avant de lancer")}</h3><p><strong>{model?.name}</strong> · {ai.provider}<br/>{duration}{ui(" secondes · ")}{format} · {ui(hasEnd?'Images de départ et de fin':'Image de départ seule')}</p><p>{ui(ai.source==='personal'?'L’appel sera facturé sur votre compte fournisseur.':'Les crédits Real3DRender sont indiqués ci-dessus. Le fournisseur facture séparément le compte de la clé plateforme.')}{ui(" Un appel accepté peut rester facturé par le fournisseur même si le fichier livré est inutilisable.")}</p><p>{ui("Un seul appel sera lancé. Aucun changement automatique d’IA.")}</p><button type="button" onClick={()=>setReviewing(false)}>{ui("Modifier mes choix")}</button></div>}
        <button type="button" className="button button-primary" onClick={handleGenerate} disabled={!canGenerate} aria-describedby={readinessId}>{ui(isGenerating ? STATUS_LABEL[status] : reviewing ? "Confirmer et générer la vidéo" : status === "failed" ? "Vérifier avant un nouvel essai" : "Vérifier avant de générer")}</button>
      </div>
      {/* Étapes pilotées par le VRAI statut du job (queued / processing / completed, voir
         video-job-store.ts) : le seul cas du produit où l'avancement affiché vient du serveur. */}
      {isGenerating && <div ref={progressRef}><OperationProgress
        label={ui(status === "queued" ? "Votre vidéo est en file d'attente" : "Génération de votre vidéo")}
        steps={PIPELINE_STEPS.video}
        activeStep={status === "queued" ? 0 : 1}
        startedAt={videoStartedAt}
        note={SERVER_SIDE_NOTE}
        compact
      /></div>}
      <p className="entity-panel-note">{ui("L’IA anime l’image choisie. Vérifiez les ouvertures, les volumes et les détails avant de partager la vidéo : les zones hors champ peuvent être interprétées.")}</p>

      {/* UNE seule liste de vidéos (ticket « FINITION PRODUIT — BUG VIDÉO EN DOUBLE »). La vidéo
         qui vient d'être générée n'a plus son propre lecteur AU-DESSUS de l'historique : elle EST
         la première entrée de l'historique, simplement signalée comme nouvelle. Avant ce
         correctif, une seule génération affichait bien deux lecteurs identiques l'un sous
         l'autre — le résultat courant, puis la même vidéo relue depuis l'historique rafraîchi. */}
      {rows.length > 0 && <div ref={historyRef} className="video-history" style={{ marginTop: 20 }}>
        {status === "done" && <p role="status"><strong>{ui("Votre vidéo est disponible ci-dessous.")}</strong></p>}
        <p className="eyebrow">{ui("Historique de ce projet")}</p>
        <ul className="video-history-list">
          {rows.map((item) => <li key={item.id} className="video-history-item" data-video-id={item.id}>
            <video src={`/api/projects/${projectId}/videos/${item.id}`} controls playsInline preload="metadata" onLoadedMetadata={(event) => { const video = event.currentTarget; setPlaybackInfo(current => ({ ...current, [item.id]: { width: video.videoWidth, height: video.videoHeight, duration: video.duration } })); }} style={{ width: "100%", display: "block", border: "1px solid var(--border)", borderRadius: "var(--radius-md)" }} />
            <p className="video-history-meta">{item.id === result?.id && <strong className="video-history-new">{ui("Nouvelle · ")}</strong>}{ui(dateFormatter(ui.formatLocale).format(new Date(item.createdAt)))} · {ui("Durée demandée")} : {item.duration}s · {ui("Format demandé : {0}", item.format)}</p>
            <VideoDeliveryNotice check={item.technicalCheck} duration={item.duration} format={item.format}/>
            {item.model&&<p className="edit-hint">{item.providerName} · {item.model}</p>}
            {item.technicalCheck && <p className="edit-hint">{ui("Fichier contrôlé")} · {item.technicalCheck.width} × {item.technicalCheck.height} · {item.technicalCheck.durationSeconds.toFixed(1)} s · {Math.round(item.technicalCheck.framesPerSecond)} {ui("images/s")}</p>}
            {!item.technicalCheck && playbackInfo[item.id] && <p className="edit-hint">{ui("Fichier lu")} · {playbackInfo[item.id].width} × {playbackInfo[item.id].height} · {playbackInfo[item.id].duration.toFixed(1)} s</p>}
            <a className="button button-secondary" href={`/api/projects/${projectId}/videos/${item.id}`} download={`video-real3drender-${item.id}.mp4`}>{ui("Télécharger la vidéo")}</a>
          </li>)}
        </ul>
      </div>}
    </>
  </aside>;
}
