'use client';
import { useTranslations } from "@/components/i18n/LanguageProvider";

import { VideoFromImage } from '@/components/video/VideoFromImage';
import { useEffect, useRef, useState, type RefObject } from 'react';
import Image from 'next/image';
import { Vector2, type Camera, type Scene, type WebGLRenderer } from 'three';
import { productCamera } from '@/lib/3d/product-camera';
import { prepareProductRender } from '@/lib/3d/product-render';
import { capturePresentation } from '@/lib/3d/capture-presentation';
import type { PathProgress, PathSettings } from '@/lib/3d/pathtracing/policy';
import styles from './ProductRenderPanel.module.css';
import { ProductAiRender } from './ProductAiRender';
import {GpuPreflightNotice,useGpuPreflight} from './GpuPreflightNotice';
import {preflightGpu,requireGpuAdmission} from '@/lib/3d/pathtracing/preflight';

export interface ProductRenderView { scene: Scene; camera: Camera; gl: WebGLRenderer; ready: boolean }
interface Result { url: string; width: number; height: number; method: string }
export function ProductRenderPanel({viewRef, name, onClose}: {viewRef: RefObject<ProductRenderView | null>; name: string; onClose: () => void}) {
  const ui = useTranslations();
  const dialog = useRef<HTMLDialogElement>(null), canvas = useRef<HTMLCanvasElement>(null), active = useRef<AbortController | null>(null);
  const [method, setMethod] = useState<'gpu' | 'studio' | 'cloud'>('studio'), [settings, setSettings] = useState<PathSettings>({longEdge: 1200, samples: 32});
  const [whole,setWhole]=useState(true);
  const [busy, setBusy] = useState(false), [progress, setProgress] = useState<PathProgress | null>(null), [error, setError] = useState(''), [result, setResult] = useState<Result | null>(null), [generation, setGeneration] = useState(0);
  useEffect(() => {dialog.current?.showModal(); return () => active.current?.abort();}, []);
  useEffect(() => () => {if (result) URL.revokeObjectURL(result.url);}, [result]);
  const close = () => {active.current?.abort(); onClose();};
  const gpuCheck=useGpuPreflight(async(settings,signal)=>{
    const view=viewRef.current;if(!view?.ready)throw Error('Attendez le chargement complet de votre objet.');
    return preflightGpu(view.scene,view.gl,settings,signal);
  },settings,method==='gpu');
  async function start() {
    if (active.current) return;
    if(method==='gpu'&&!gpuCheck.allowed){setError('Le rendu GPU reste désactivé après la vérification. Choisissez l’image studio rapide.');return;}
    const view = viewRef.current;
    if (!view?.ready) {setError('Attendez le chargement complet du meuble, de ses logos et de ses textures.'); return;}
    const controller = new AbortController(); active.current = controller;setBusy(true);setError('');setResult(null);setProgress(null);
    let prepared: ReturnType<typeof prepareProductRender> | undefined;
    const shadowEnabled = view.gl.shadowMap.enabled;
    try {
      if(method==='gpu')requireGpuAdmission(await preflightGpu(view.scene,view.gl,settings,controller.signal));
      setGeneration(n => n + 1);
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      if (controller.signal.aborted) return;
      prepared = prepareProductRender(view.scene);
      const size=view.gl.getDrawingBufferSize(new Vector2()),camera=productCamera(view.camera,prepared.productBounds,size.x/size.y,whole);
      view.gl.shadowMap.enabled = true;
      if (method === 'gpu') {
        if (!canvas.current) throw Error('Le canvas de calcul est indisponible. Rouvrez le rendu.');
        const {exportPathTracing} = await import('@/lib/3d/pathtracing/export');
        const frame = await exportPathTracing({source: prepared.scene, camera, studio: view.gl, canvas: canvas.current, settings, signal: controller.signal, progress: setProgress, sky: {color: '#ffffff', intensity: 1}});
        if (!controller.signal.aborted) setResult({url: URL.createObjectURL(frame.blob), width: frame.width, height: frame.height, method: `Rendu réaliste · ${frame.metadata.samples} échantillons`});
      } else {
        const frame = capturePresentation(view.gl, prepared.scene, camera, settings.longEdge, 'studio');
        const blob = await (await fetch(frame.dataUrl)).blob();
        if (!controller.signal.aborted) setResult({url: URL.createObjectURL(blob), width: frame.width, height: frame.height, method: 'Image studio · éclairage et ombres'});
      }
    } catch (failure) {if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : 'Le calcul a échoué.');}
    finally {prepared?.dispose();view.gl.shadowMap.enabled = shadowEnabled;view.gl.shadowMap.needsUpdate = true;active.current = null;setBusy(false);setProgress(null);}
  }
  return <dialog ref={dialog} className={styles.panel} aria-label={ui("Rendu de votre objet")} onCancel={e => {e.preventDefault();close();}}>
    <div className={styles.heading}><div><span className={styles.badge}>{ui(method==='cloud'?'Avec IA · choix du fournisseur':'Sans IA · sans crédit')}</span><h2>{ui("Votre objet, prêt à présenter.")}</h2><p>{name}{ui(" · Votre cadrage, vos matières et vos logos.")}</p></div><button type="button" aria-label={ui("Fermer le rendu")} onClick={close}>✕</button></div>
    <p>{ui(method==='cloud'?'L’IA part de la capture de votre modèle. Vérifiez les formes, les couleurs et le logo dans la proposition obtenue.':'Le rendu utilise votre modèle actuel. Les dimensions et les formes restent identiques. Un fond studio clair met le meuble en valeur.')}</p>
    <fieldset disabled={busy}>
      <label>{ui("Cadrage")}<select aria-label={ui("Cadrage du rendu")} value={whole?'whole':'view'} onChange={e=>setWhole(e.target.value==='whole')}><option value="whole">{ui("Objet entier · avec une marge")}</option><option value="view">{ui("Mon cadrage actuel · peut couper l’objet")}</option></select></label>
      <div className={styles.methods} role="group" aria-label={ui("Qualité du rendu produit")}>
        <button type="button" aria-pressed={method === 'gpu'} onClick={() => setMethod('gpu')}><strong>{ui("Sans IA · rendu GPU")}</strong><span>{ui("Reflets et lumière calculés progressivement sur un GPU compatible.")}</span></button>
        <button type="button" aria-pressed={method === 'studio'} onClick={() => setMethod('studio')}><strong>{ui("Sans IA · image studio rapide")}</strong><span>{ui("Éclairage, matières et ombres, avec un export immédiat.")}</span></button>
        <button type="button" aria-pressed={method === 'cloud'} onClick={() => setMethod('cloud')}><strong>{ui("Avec IA · rendu photoréaliste")}</strong><span>{ui("Vos clés API ou crédits · fournisseur et modèle au choix.")}</span></button>
      </div>
      {method!=='cloud'&&<div className={styles.settings}><label>{ui("Résolution du rendu")}<select aria-label={ui("Résolution du rendu")} value={settings.longEdge} onChange={e => setSettings({...settings,longEdge: Number(e.target.value) as PathSettings['longEdge']})}>{[800,1200,1600,2048].map(n => <option key={n} value={n}>{n}{ui(" px")}</option>)}</select></label>
        {method === 'gpu' && <label>{ui("Qualité du calcul")}<select aria-label={ui("Qualité du calcul")} value={settings.samples} onChange={e => setSettings({...settings,samples: Number(e.target.value) as PathSettings['samples']})}><option value={32}>{ui("Essai · 32 échantillons")}</option><option value={128}>{ui("Standard · 128 échantillons")}</option><option value={256}>{ui("Soigné · 256 échantillons")}</option><option value={500}>{ui("Fin · 500 échantillons")}</option></select></label>}
      </div>}
    </fieldset>
    {method==='cloud'&&<ProductAiRender key={`${whole}:${settings.longEdge}`} name={name} onBusy={setBusy} capture={async()=>{
      const view=viewRef.current;if(!view?.ready)throw Error('Attendez le chargement de votre objet.');
      const prepared=prepareProductRender(view.scene),shadows=view.gl.shadowMap.enabled;
      try{const size=view.gl.getDrawingBufferSize(new Vector2()),camera=productCamera(view.camera,prepared.productBounds,size.x/size.y,whole);view.gl.shadowMap.enabled=true;const frame=capturePresentation(view.gl,prepared.scene,camera,settings.longEdge,'studio');return {image:frame.dataUrl,width:frame.width,height:frame.height};}
      finally{prepared.dispose();view.gl.shadowMap.enabled=shadows;view.gl.shadowMap.needsUpdate=true;}
    }}/>}
    {method!=='cloud'&&<>
    {method === 'gpu' && !busy && <GpuPreflightNotice check={gpuCheck} onFallback={()=>{setMethod('studio');setSettings({longEdge:1200,samples:32});setError('');}}/>}
    {error && <div role="alert" className={styles.error}><p>{error}</p><button type="button" onClick={() => {setMethod('studio');setError('');}}>{ui("Passer à l’image studio rapide")}</button></div>}
    <canvas key={generation} ref={canvas} hidden={!busy || method !== 'gpu'} aria-label="Calcul progressif de l’objet"/>
    {busy && <div role="status"><p>{progress?.phase.replace('bâtiment complet','meuble') ?? ui('Préparation de votre image…')}</p>{progress && <><progress max={progress.target} value={progress.samples}/><p>{ui("Échantillon ")}{Math.floor(progress.samples)} / {progress.target}</p></>}</div>}
    {result && <figure><Image src={result.url} alt={ui("Rendu de votre objet avec ses couleurs et son logo")} width={result.width} height={result.height} unoptimized/><figcaption>{result.method} · {result.width} × {result.height}{ui(" px")}</figcaption></figure>}
    <div className={styles.footer}>
      {result && <VideoFromImage name={name} capture={async()=>({image:result.url})} label={ui("Animer ce rendu en vidéo")}/>}
      {result && <a className={styles.primary} href={result.url} download={`${name.replace(/[^\p{L}\p{N} -]/gu,'').slice(0,65)||'objet'}-real3drender-studio.png`}>{ui("Télécharger mon rendu PNG ↓")}</a>}
      {!busy && <button type="button" disabled={method==='gpu'&&!gpuCheck.allowed} className={result ? undefined : styles.primary} onClick={() => void start()}>{result ? ui('Créer un autre rendu') : method === 'gpu' ? ui('Lancer le rendu réaliste') : ui('Créer mon image studio')}</button>}
      <button type="button" onClick={close}>{ui(busy ? 'Annuler le calcul' : 'Revenir à mon objet')}</button>
    </div>
    </>}
  </dialog>;
}
