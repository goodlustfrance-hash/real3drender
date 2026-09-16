"use client";
import {useEffect,useRef,useState} from 'react';
import type {PathProgress,PathSettings} from '@/lib/3d/pathtracing/policy';
import type {exportPathTracing} from '@/lib/3d/pathtracing/export';
import Image from 'next/image';
export type PathResult=Awaited<ReturnType<typeof exportPathTracing>> & {projectId?:string;editHash?:string;planHash?:string};
export function PathTracingPanel({onStart,onInspect,onClose,onFallback,projectId}:{onStart:(canvas:HTMLCanvasElement,settings:PathSettings,signal:AbortSignal,progress:(p:PathProgress)=>void)=>Promise<PathResult>;onInspect:(signal:AbortSignal)=>Promise<unknown>;onClose:()=>void;onFallback:()=>void;projectId?:string}) {
 const dialog=useRef<HTMLDialogElement>(null),canvas=useRef<HTMLCanvasElement>(null),controller=useRef<AbortController|null>(null);
 const [settings,setSettings]=useState<PathSettings>({longEdge:1200,samples:128}),[progress,setProgress]=useState<PathProgress|null>(null),[inspection,setInspection]=useState<unknown>(null),[error,setError]=useState(''),[result,setResult]=useState<PathResult|null>(null);
 const [canvasGeneration,setCanvasGeneration]=useState(0);
 const busy=!!progress;
 useEffect(()=>{dialog.current?.showModal();return()=>controller.current?.abort();},[]);
 const close=()=>{controller.current?.abort();onClose();};
 async function start() {
  if(controller.current||!canvas.current)return;
  const c=new AbortController();controller.current=c;setResult(null);setError('');setProgress({phase:'Chargement du calcul',samples:0,target:settings.samples,elapsedMs:0});
  try {
   // The previous export deliberately lost its owned GPU context during cleanup.
   // A new DOM canvas guarantees a fresh context on every explicit retry.
   setCanvasGeneration(n=>n+1);
   await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
   if(c.signal.aborted||!canvas.current)return;
   const image=await onStart(canvas.current,settings,c.signal,setProgress);if(!c.signal.aborted)setResult(image);}
  catch(e){if(!c.signal.aborted)setError(e instanceof Error?e.message:'Calcul impossible.');}
  finally{controller.current=null;setProgress(null);}
 }
 return <dialog ref={dialog} data-project-id={projectId} className="pathtracing-panel presentation-result" aria-label="Export haute qualité" onCancel={e=>{e.preventDefault();close();}}>
  <h2>Calculer l’image haute qualité</h2>
  <p>Depuis votre aménagement courant · GPU de votre navigateur · aucun appel IA.</p>
  <p>Le bâtiment complet et votre aménagement sont conservés. Les couvertures déduites et les réserves du dossier restent à vérifier.</p>
  {!busy&&!result&&<>
   <label>Résolution maximale<select value={settings.longEdge} onChange={e=>setSettings({...settings,longEdge:Number(e.target.value) as PathSettings['longEdge']})}>{[800,1200,1600].map(n=><option key={n} value={n}>{n} px</option>)}</select></label>
   <label>Échantillons par pixel<select value={settings.samples} onChange={e=>setSettings({...settings,samples:Number(e.target.value) as PathSettings['samples']})}>{[32,128,256].map(n=><option key={n} value={n}>{n}{n===32?' — essai court':''}</option>)}</select></label>
   <p>8 rebonds · textures 1 024 px · estimation mémoire ≤ 512 Mio · durée maximale 180 s. Image brute sans débruitage ; le bruit résiduel dépend de la scène et du GPU.</p>
  </>}
  <canvas key={canvasGeneration} ref={canvas} hidden={!busy} aria-label="Aperçu progressif du calcul haute qualité"/>
  {progress&&<div role="status"><p>{progress.phase} · {(progress.elapsedMs/1000).toFixed(1)} s</p><progress max={progress.target} value={progress.samples}/><p>{progress.samples.toFixed(1)} / {progress.target} échantillons par pixel{progress.preparationProgress!==undefined?` · géométrie ${Math.round(progress.preparationProgress*100)} %`:''}</p><p>Aperçu en cours — aucun résultat final disponible.</p></div>}
  {error&&<p role="alert">{error} L’export actuel reste disponible.</p>}
  {result&&<>
   <h3>Comparaison issue du même instantané</h3>
   <div className="pathtracing-comparison"><figure><Image unoptimized width={result.width} height={result.height} src={result.reference.dataUrl} alt="Export de présentation actuel"/><figcaption>Présentation actuelle</figcaption></figure><figure><Image unoptimized width={result.width} height={result.height} src={result.dataUrl} alt="Export path tracing brut"/><figcaption>Path tracing — {result.metadata.samples} échantillons</figcaption></figure></div>
   <p>{result.width} × {result.height} px · préparation {(result.metadata.preparationMs/1000).toFixed(2)} s · calcul {(result.metadata.calculationMs/1000).toFixed(2)} s · encodage {(result.metadata.encodingMs/1000).toFixed(2)} s</p>
   <p>{result.metadata.device.renderer}</p>
   <details><summary>Réglages, ressources et adaptations</summary><pre>{JSON.stringify({...result.metadata,editHash:result.editHash,planHash:result.planHash,projectId:result.projectId},null,2)}</pre></details>
   <div className="panel-actions"><a href={result.dataUrl} download="real3drender-pathtracing.png">Télécharger le PNG haute qualité</a><a href={result.reference.dataUrl} download="real3drender-presentation.png">Télécharger la comparaison</a><a href={`data:application/json;charset=utf-8,${encodeURIComponent(JSON.stringify({...result.metadata,projectId:result.projectId,editHash:result.editHash,planHash:result.planHash},null,2))}`} download="real3drender-mesures.json">Télécharger les mesures</a></div>
  </>}
  {!!inspection&&<details><summary>Rapport des objets, textures et du GPU</summary><pre>{JSON.stringify(inspection,null,2)}</pre></details>}
  <div className="panel-actions">{!busy&&!result&&<button onClick={async()=>{if(controller.current)return;const c=new AbortController();controller.current=c;setError('');setProgress({phase:'Vérification des objets et textures',samples:0,target:settings.samples,elapsedMs:0});try{const report=await onInspect(c.signal);if(!c.signal.aborted)setInspection(report);}catch(e){if(!c.signal.aborted)setError(e instanceof Error?e.message:'Vérification impossible.');}finally{controller.current=null;setProgress(null);}}}>Vérifier les objets et textures</button>}{!busy&&<button onClick={()=>void start()}>{result?'Relancer volontairement':'Lancer le calcul sur mon GPU'}</button>}{!busy&&<button onClick={()=>{onClose();onFallback();}}>Utiliser l’export actuel</button>}<button autoFocus onClick={close}>{busy?'Annuler et modifier l’aménagement':'Modifier l’aménagement'}</button></div>
 </dialog>;
}
