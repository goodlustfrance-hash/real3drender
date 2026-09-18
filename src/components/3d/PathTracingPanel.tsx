"use client";
import {useEffect,useRef,useState} from 'react';
import type {PathProgress,PathSettings} from '@/lib/3d/pathtracing/policy';
import type {exportPathTracing} from '@/lib/3d/pathtracing/export';
import {buildPathDiagnostic,classifyPathFailure,type PathStep} from '@/lib/3d/pathtracing/report';
import Image from 'next/image';
export type PathResult=Awaited<ReturnType<typeof exportPathTracing>> & {projectId?:string;editHash?:string;planHash?:string};
const STEP_LABELS:Record<PathStep['status'],string>={pending:'en attente',running:'en cours…',ok:'terminé',failed:'échec',cancelled:'annulé'};
export function PathTracingPanel({onStart,onInspect,onClose,onFallback,projectId}:{onStart:(canvas:HTMLCanvasElement,settings:PathSettings,signal:AbortSignal,progress:(p:PathProgress)=>void)=>Promise<PathResult>;onInspect:(signal:AbortSignal)=>Promise<unknown>;onClose:()=>void;onFallback:()=>void;projectId?:string}) {
 const dialog=useRef<HTMLDialogElement>(null),canvas=useRef<HTMLCanvasElement>(null),controller=useRef<AbortController|null>(null);
 const [settings,setSettings]=useState<PathSettings>({longEdge:1200,samples:128}),[progress,setProgress]=useState<PathProgress|null>(null),[inspection,setInspection]=useState<unknown>(null),[error,setError]=useState(''),[result,setResult]=useState<PathResult|null>(null),[cancelled,setCancelled]=useState(false);
 const [steps,setSteps]=useState<PathStep[]>([]),[copyState,setCopyState]=useState<'idle'|'copied'|'unavailable'>('idle');
 const [canvasGeneration,setCanvasGeneration]=useState(0);
 const busy=!!progress;
 useEffect(()=>{dialog.current?.showModal();return()=>controller.current?.abort();},[]);
 const close=()=>{controller.current?.abort();onClose();};
 async function start() {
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
 return <dialog ref={dialog} data-project-id={projectId} className="pathtracing-panel presentation-result" aria-label="Export haute qualité" onCancel={e=>{e.preventDefault();close();}}>
  <h2>Calculer l’image haute qualité</h2>
  <p>Depuis votre aménagement courant · GPU de votre navigateur · aucun appel IA.</p>
  <p>Le bâtiment complet et votre aménagement sont conservés. Les couvertures déduites et les réserves du dossier restent à vérifier.</p>
  {cancelled&&<p role="status">Calcul annulé{steps.filter(s=>s.status==='cancelled').length?` à l’étape « ${steps.filter(s=>s.status==='cancelled').map(s=>s.label).join(' », « ')} »`:''}. Vous pouvez relancer ou revenir à l’aménagement.</p>}
  {error&&<p role="alert"><strong>Échec du calcul :</strong> {error} L’export actuel reste disponible.</p>}
  {result&&<p role="status"><strong>Calcul terminé :</strong> {result.metadata.samples} échantillons · {result.width} × {result.height} px.</p>}
  {!busy&&!result&&<>
   <label>Résolution maximale<select value={settings.longEdge} onChange={e=>setSettings({...settings,longEdge:Number(e.target.value) as PathSettings['longEdge']})}>{[800,1200,1600].map(n=><option key={n} value={n}>{n} px</option>)}</select></label>
   <label>Échantillons par pixel<select value={settings.samples} onChange={e=>setSettings({...settings,samples:Number(e.target.value) as PathSettings['samples']})}>{[32,128,256].map(n=><option key={n} value={n}>{n}{n===32?' — essai court':''}</option>)}</select></label>
   <p>6 rebonds de lumière · textures 1 024 px · estimation mémoire ≤ 512 Mio · durée maximale 180 s. Image brute sans débruitage ; le bruit résiduel dépend de la scène et du GPU.</p>
  </>}
  <canvas key={canvasGeneration} ref={canvas} hidden={!busy} aria-label="Aperçu progressif du calcul haute qualité"/>
  {progress&&<div role="status"><p>{progress.phase} · {(progress.elapsedMs/1000).toFixed(1)} s</p><progress max={progress.target} value={progress.samples}/><p>{progress.samples.toFixed(1)} / {progress.target} échantillons par pixel{progress.preparationProgress!==undefined?` · géométrie ${Math.round(progress.preparationProgress*100)} %`:''}</p><p>Aperçu en cours — aucun résultat final disponible.</p></div>}
  {steps.length>0&&(busy||!!result||cancelled||!!error)&&<details className="pathtracing-steps" open={!!error||cancelled}><summary>Étapes du calcul</summary><ol>{steps.map(s=><li key={s.id} data-step-status={s.status}><span>{s.label}</span> <span>· {STEP_LABELS[s.status]}{s.durationMs!==undefined?` · ${(s.durationMs/1000).toFixed(1)} s`:''}{s.detail?` · ${s.detail}`:''}</span>{s.error&&<span role="alert"> · {s.error}</span>}</li>)}</ol></details>}
  {result&&<>
   <h3>Comparaison issue du même instantané</h3>
   <div className="pathtracing-comparison"><figure><Image unoptimized width={result.width} height={result.height} src={result.reference.dataUrl} alt="Export de présentation actuel"/><figcaption>Présentation actuelle</figcaption></figure><figure><Image unoptimized width={result.width} height={result.height} src={result.dataUrl} alt="Export path tracing brut"/><figcaption>Path tracing — {result.metadata.samples} échantillons</figcaption></figure></div>
   <p>{result.width} × {result.height} px · préparation {(result.metadata.preparationMs/1000).toFixed(2)} s · calcul {(result.metadata.calculationMs/1000).toFixed(2)} s · encodage {(result.metadata.encodingMs/1000).toFixed(2)} s</p>
   <p>{result.metadata.device.renderer}</p>
   <details><summary>Réglages, ressources et adaptations</summary><pre>{JSON.stringify({...result.metadata,editHash:result.editHash,planHash:result.planHash,projectId:result.projectId},null,2)}</pre></details>
   <div className="panel-actions"><a href={result.dataUrl} download="real3drender-pathtracing.png">Télécharger le PNG haute qualité</a><a href={result.reference.dataUrl} download="real3drender-presentation.png">Télécharger la comparaison</a><a href={`data:application/json;charset=utf-8,${encodeURIComponent(JSON.stringify({...result.metadata,projectId:result.projectId,editHash:result.editHash,planHash:result.planHash},null,2))}`} download="real3drender-mesures.json">Télécharger les mesures</a></div>
  </>}
  {!!inspection&&<details><summary>Rapport des objets, textures et du GPU</summary><pre>{JSON.stringify(inspection,null,2)}</pre></details>}
  <details className="pathtracing-diagnostic" open={!!error}><summary>Diagnostic path tracing</summary>
   <div className="panel-actions"><button onClick={()=>void copyDiagnostic()}>{copyState==='copied'?'Diagnostic copié':'Copier le diagnostic'}</button></div>
   {copyState==='unavailable'&&<p role="alert">Copie automatique refusée par le navigateur : sélectionnez le texte ci-dessous et copiez-le manuellement.</p>}
   <pre aria-label="Diagnostic technique">{JSON.stringify(buildPathDiagnostic({outcome:result?'done':cancelled?'cancelled':error?'failed':'idle',message:error||undefined,steps,lastProgress:progress,inspection,result:result?{width:result.width,height:result.height,samples:result.metadata.samples,preparationMs:result.metadata.preparationMs,calculationMs:result.metadata.calculationMs,encodingMs:result.metadata.encodingMs,stepMs:result.metadata.stepMs}:undefined}),null,2)}</pre>
  </details>
  <div className="panel-actions">{!busy&&!result&&<button onClick={async()=>{if(controller.current)return;const c=new AbortController();controller.current=c;setError('');setCancelled(false);setProgress({phase:'Vérification des objets et textures',samples:0,target:settings.samples,elapsedMs:0});try{const report=await onInspect(c.signal);if(!c.signal.aborted)setInspection(report);}catch(e){const failure=classifyPathFailure(e);if(failure.kind==='failed')setError(failure.message);else setCancelled(true);}finally{controller.current=null;setProgress(null);}}}>Vérifier les objets et textures</button>}{!busy&&<button onClick={()=>void start()}>{result?'Relancer volontairement':'Lancer le calcul sur mon GPU'}</button>}{!busy&&<button onClick={()=>{onClose();onFallback();}}>Utiliser l’export actuel</button>}<button autoFocus onClick={close}>{busy?'Annuler et modifier l’aménagement':'Modifier l’aménagement'}</button></div>
 </dialog>;
}
