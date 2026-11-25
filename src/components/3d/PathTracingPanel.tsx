"use client";
import { useTranslations } from "@/components/i18n/LanguageProvider";

import {useEffect,useRef,useState} from 'react';
import type {PathProgress,PathSettings} from '@/lib/3d/pathtracing/policy';
import type {exportPathTracing} from '@/lib/3d/pathtracing/export';
import {buildPathDiagnostic,classifyPathFailure,type PathStep} from '@/lib/3d/pathtracing/report';
import {GpuPreflightNotice,useGpuPreflight,type GpuCheck} from "./GpuPreflightNotice";
import Image from 'next/image';
export type PathResult=Awaited<ReturnType<typeof exportPathTracing>> & {projectId?:string;editHash?:string;planHash?:string};
const STEP_LABELS:Record<PathStep['status'],string>={pending:'en attente',running:'en cours…',ok:'terminé',failed:'échec',cancelled:'annulé'};
export function PathTracingPanel({onStart,onInspect,onClose,onFallback,onPreflight,projectId}:{onPreflight:GpuCheck;onStart:(canvas:HTMLCanvasElement,settings:PathSettings,signal:AbortSignal,progress:(p:PathProgress)=>void)=>Promise<PathResult>;onInspect:(signal:AbortSignal,settings:PathSettings)=>Promise<unknown>;onClose:()=>void;onFallback:()=>void;projectId?:string}) {
  const ui = useTranslations();

 const dialog=useRef<HTMLDialogElement>(null),canvas=useRef<HTMLCanvasElement>(null),controller=useRef<AbortController|null>(null);
 const [settings,setSettings]=useState<PathSettings>({longEdge:800,samples:32}),[progress,setProgress]=useState<PathProgress|null>(null),[inspection,setInspection]=useState<unknown>(null),[error,setError]=useState(''),[result,setResult]=useState<PathResult|null>(null),[cancelled,setCancelled]=useState(false);
 const [steps,setSteps]=useState<PathStep[]>([]),[copyState,setCopyState]=useState<'idle'|'copied'|'unavailable'>('idle');
 const [canvasGeneration,setCanvasGeneration]=useState(0);
 const busy=!!progress;
 const gpuCheck=useGpuPreflight(onPreflight,settings);
 const downloadAnchor=useRef<HTMLAnchorElement>(null);
 useEffect(() => { if (!result || !downloadAnchor.current) return; const url = URL.createObjectURL(result.blob); downloadAnchor.current.href=url; return () => URL.revokeObjectURL(url); }, [result]);
 useEffect(()=>{dialog.current?.showModal();return()=>controller.current?.abort();},[]);
 const close=()=>{controller.current?.abort();onClose();};
 async function start() {
  if(!gpuCheck.allowed){setError("Le rendu GPU n’a pas été autorisé par la vérification préalable. Choisissez l’image rapide.");return;}
  if(controller.current){setError('Une vérification ou un calcul est déjà en cours.');return;}
  if(!dialog.current){setError('Fenêtre de calcul indisponible : fermez puis rouvrez « Calculer l’image haute qualité ».');return;}
  if(!canvas.current){setError('Zone d’aperçu indisponible : fermez puis rouvrez « Calculer l’image haute qualité ».');return;}
  const c=new AbortController();controller.current=c;setResult(null);setError('');setCancelled(false);setCopyState('idle');
  const clickStep:PathStep={id:'client-click',label:'Clic sur « Lancer le calcul sur mon GPU »',status:'ok',startedAt:performance.now(),endedAt:performance.now(),durationMs:0};
  setSteps([clickStep]);setProgress({phase:'Démarrage du calcul',samples:0,target:settings.samples,elapsedMs:0,steps:[clickStep]});
  try {
   // The previous export deliberately lost its owned GPU context during cleanup.
   // A new DOM canvas guarantees a fresh context on every explicit retry.
   setCanvasGeneration(n=>n+1);
   await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
   if(c.signal.aborted)return;
   if(!canvas.current)throw new Error('La zone d’aperçu du calcul n’a pas pu être recréée. Fermez puis rouvrez « Calculer l’image haute qualité ».');
   setSteps(s=>[...s,{id:'client-canvas',label:'Zone de calcul GPU prête',status:'ok',durationMs:0}]);
   const image=await onStart(canvas.current,settings,c.signal,p=>{if(p.steps)setSteps(p.steps);setProgress(p);});
   if(c.signal.aborted&&!image){setCancelled(true);return;}
   setResult(image);
  }catch(e){
   const failure=classifyPathFailure(e);
   if(failure.kind==='cancelled')setCancelled(true);
   else setError(failure.message);
  }finally{controller.current=null;setProgress(null);}
 }
 const copyDiagnostic=async()=>{
  const diagnostic=buildPathDiagnostic({outcome:result?'done':cancelled?'cancelled':error?'failed':'idle',message:error||undefined,steps,lastProgress:progress,inspection,result:result?{width:result.width,height:result.height,samples:result.metadata.samples,preparationMs:result.metadata.preparationMs,calculationMs:result.metadata.calculationMs,encodingMs:result.metadata.encodingMs,stepMs:result.metadata.stepMs}:undefined});
  const text=JSON.stringify(diagnostic,null,2);
  try{await navigator.clipboard.writeText(text);setCopyState('copied');}
  catch{setCopyState('unavailable');}
 };
 return <dialog ref={dialog} data-project-id={projectId} className="pathtracing-panel presentation-result" aria-label={ui("Export haute qualité")} onCancel={e=>{e.preventDefault();close();}}>
  <h2>{ui("Calculer l’image haute qualité")}</h2>
  <p>{ui("Depuis votre aménagement courant · GPU de votre navigateur · aucun appel IA.")}</p>
  <p>{ui("Le bâtiment complet et votre aménagement sont conservés. Les couvertures déduites et les réserves du dossier restent à vérifier.")}</p>
  {!busy&&<GpuPreflightNotice check={gpuCheck} onFallback={()=>{onClose();onFallback();}}/>}
  {cancelled&&<p role="status">{ui("Calcul annulé")}{ui(steps.filter(s=>s.status==='cancelled').length?ui(" à l’étape « {0} »", steps.filter(s=>s.status==='cancelled').map(s=>s.label).join(' », « ')):'')}{ui(". Vous pouvez relancer ou revenir à l’aménagement.")}</p>}
  {error&&<p role="alert"><strong>{ui("Échec du calcul :")}</strong> {ui(error)} {ui(" L’export actuel reste disponible.")}</p>}
  {result&&<p role="status"><strong>{ui("Calcul terminé :")}</strong> {result.metadata.samples} {ui(" échantillons · ")}{result.width} × {result.height} {ui(" px.")}</p>}
  {!busy&&!result&&<>
   <label>{ui("Résolution maximale")}<select value={settings.longEdge} onChange={e=>setSettings({...settings,longEdge:Number(e.target.value) as PathSettings['longEdge']})}>{[800,1200,1600,2048].map(n=><option key={n} value={n}>{n} {ui(" px")}</option>)}</select></label>
   <label>{ui("Échantillons par pixel")}<select value={settings.samples} onChange={e=>setSettings({...settings,samples:Number(e.target.value) as PathSettings['samples']})}>{[32,128,256,500].map(n=><option key={n} value={n}>{n}{ui(n===32?' — essai court':'')}</option>)}</select></label>
   <p>{ui("6 rebonds de lumière · textures 1 024 px · budget mémoire 512 Mio · durée maximale 10 min. Vérification préalable requise ; la mémoire libre et la température ne sont pas mesurées. Image brute sans débruitage ; le bruit résiduel dépend de la scène et du GPU.")}</p>
  </>}
  <canvas key={canvasGeneration} ref={canvas} hidden={!busy} aria-label={ui("Aperçu progressif du calcul haute qualité")}/>
  {progress&&<div role="status"><p>{ui(progress.phase)} · {ui((progress.elapsedMs/1000).toFixed(1))} s</p><progress max={progress.target} value={progress.samples}/><p>{ui(progress.samples.toFixed(1))} / {progress.target} {ui(" échantillons par pixel")}{ui(progress.preparationProgress!==undefined?ui(" · géométrie {0} %", Math.round(progress.preparationProgress*100)):'')}</p><p>{ui("Aperçu en cours — aucun résultat final disponible.")}</p></div>}
  {steps.length>0&&(busy||!!result||cancelled||!!error)&&<details className="pathtracing-steps" open={!!error||cancelled}><summary>{ui("Étapes du calcul")}</summary><ol>{steps.map(s=><li key={s.id} data-step-status={s.status}><span>{ui(s.label)}</span> <span>· {ui(STEP_LABELS[s.status])}{ui(s.durationMs!==undefined?` · ${(s.durationMs/1000).toFixed(1)} s`:'')}{ui(s.detail?` · ${s.detail}`:'')}</span>{s.error&&<span role="alert"> · {ui(s.error)}</span>}</li>)}</ol></details>}
  {result&&<>
   <h3>{ui("Comparaison issue du même instantané")}</h3>
   <div className="pathtracing-comparison"><figure><Image unoptimized width={result.width} height={result.height} src={result.reference.dataUrl} alt={ui("Export de présentation actuel")}/><figcaption>{ui("Présentation actuelle")}</figcaption></figure><figure><Image unoptimized width={result.width} height={result.height} src={result.dataUrl} alt={ui("Export path tracing brut")}/><figcaption>{ui("Path tracing — ")}{result.metadata.samples} {ui(" échantillons")}</figcaption></figure></div>
   <p>{result.width} × {result.height} {ui(" px · préparation ")}{ui((result.metadata.preparationMs/1000).toFixed(2))} {ui(" s · calcul ")}{ui((result.metadata.calculationMs/1000).toFixed(2))} {ui(" s · encodage ")}{ui((result.metadata.encodingMs/1000).toFixed(2))} s</p>
   <p>{ui(result.metadata.device.renderer)}</p>
   <details><summary>{ui("Réglages, ressources et adaptations")}</summary><pre>{ui(JSON.stringify({...result.metadata,editHash:result.editHash,planHash:result.planHash,projectId:result.projectId},null,2))}</pre></details>
   <div className="panel-actions"><a ref={downloadAnchor} href={result.dataUrl} download="real3drender-pathtracing.png">{ui("Télécharger le PNG haute qualité")}</a><a href={result.reference.dataUrl} download="real3drender-presentation.png">{ui("Télécharger la comparaison")}</a><a href={`data:application/json;charset=utf-8,${encodeURIComponent(JSON.stringify({...result.metadata,projectId:result.projectId,editHash:result.editHash,planHash:result.planHash},null,2))}`} download="real3drender-mesures.json">{ui("Télécharger les mesures")}</a></div>
  </>}
  {!!inspection&&<details><summary>{ui("Rapport des objets, textures et du GPU")}</summary><pre>{ui(JSON.stringify(inspection,null,2))}</pre></details>}
  <details className="pathtracing-diagnostic" open={!!error}><summary>{ui("Diagnostic path tracing")}</summary>
   <div className="panel-actions"><button onClick={()=>void copyDiagnostic()}>{ui(copyState==='copied'?'Diagnostic copié':'Copier le diagnostic')}</button></div>
   {copyState==='unavailable'&&<p role="alert">{ui("Copie automatique refusée par le navigateur : sélectionnez le texte ci-dessous et copiez-le manuellement.")}</p>}
   <pre aria-label={ui("Diagnostic technique")}>{ui(JSON.stringify(buildPathDiagnostic({outcome:result?'done':cancelled?'cancelled':error?'failed':'idle',message:error||undefined,steps,lastProgress:progress,inspection,result:result?{width:result.width,height:result.height,samples:result.metadata.samples,preparationMs:result.metadata.preparationMs,calculationMs:result.metadata.calculationMs,encodingMs:result.metadata.encodingMs,stepMs:result.metadata.stepMs}:undefined}),null,2))}</pre>
  </details>
  <div className="panel-actions">{!busy&&!result&&<button disabled={!gpuCheck.allowed} onClick={async()=>{if(!gpuCheck.allowed||controller.current)return;const c=new AbortController();controller.current=c;setError('');setCancelled(false);setProgress({phase:'Vérification des objets et textures',samples:0,target:settings.samples,elapsedMs:0});try{const report=await onInspect(c.signal,settings);if(!c.signal.aborted)setInspection(report);}catch(e){const failure=classifyPathFailure(e);if(failure.kind==='failed')setError(failure.message);else setCancelled(true);}finally{controller.current=null;setProgress(null);}}}>{ui("Vérifier les objets et textures")}</button>}{!busy&&<button disabled={!gpuCheck.allowed} onClick={()=>void start()}>{ui(result?'Relancer volontairement':'Lancer le calcul sur mon GPU')}</button>}{!busy&&<button onClick={()=>{onClose();onFallback();}}>{ui("Utiliser l’export actuel")}</button>}<button autoFocus onClick={close}>{ui(busy?'Annuler et modifier l’aménagement':'Modifier l’aménagement')}</button></div>
 </dialog>;
}
