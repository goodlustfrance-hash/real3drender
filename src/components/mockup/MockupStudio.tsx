'use client';
import { useTranslations } from "@/components/i18n/LanguageProvider";

import dynamic from 'next/dynamic';
import Image from 'next/image';
import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { Group } from 'three';
import type { MockupSource } from '@/lib/mockup/sources';
import { disposeMockupModel } from '@/lib/mockup/model';
import { loadMockupModel } from '@/lib/mockup/load-model';
import type { MockupAngle, MockupCapture } from './MockupPreview';
import styles from './MockupStudio.module.css';
import { useMockupBranding } from './useMockupBranding';
import { MockupBrandingPanel } from './MockupBrandingPanel';
import { MockupLogoControls } from './MockupLogoControls';
import { ProductVideoButton } from '../3d/ProductVideoButton';
import { ProductRenderPanel, type ProductRenderView } from '../3d/ProductRenderPanel';
import { MockupPhotoComposer } from './MockupPhotoComposer';

function MockupLoading() {
  const ui = useTranslations();
  return <p>{ui("Ouverture de la vue 3D…")}</p>;
}

const MockupPreview = dynamic(() => import('./MockupPreview').then(module => module.MockupPreview), {ssr: false, loading: MockupLoading});
interface Loaded {model: Group; name: string; source?: MockupSource}

export function MockupStudio({sources, initialId}: {sources: MockupSource[]; initialId?: string}) {
  const ui = useTranslations();
  const [renderOpen,setRenderOpen]=useState(false);
  const renderView=useRef<ProductRenderView|null>(null);
  const [loaded, setLoaded] = useState<Loaded | null>(null), [loading, setLoading] = useState(false);
  const [ready, setReady] = useState(false), [error, setError] = useState(''), [exporting, setExporting] = useState(false);
  const [picker, setPicker] = useState(!initialId), [query, setQuery] = useState('');
  const [origin, setOrigin] = useState<'private' | 'catalog'>(sources.some(source => source.origin === 'private') ? 'private' : 'catalog');
  const [angle, setAngle] = useState<MockupAngle>('perspective'), [framing, setFraming] = useState(0);
  const [mode, setMode] = useState<'product' | 'branding' | 'photo'>('product'), [revision, setRevision] = useState(0);
  const changed = useCallback(() => setRevision(value => value + 1), []);
  const branding = useMockupBranding(changed,loaded?.model), resetBranding = branding.reset;
  const capture = useRef<MockupCapture | null>(null), request = useRef<AbortController | null>(null);
  const fileInput = useRef<HTMLInputElement>(null), viewer = useRef<HTMLDivElement>(null);
  const onReady = useCallback(() => setReady(true), []);
  const onError = useCallback((message: string) => {setReady(false); setError(message);}, []);

  const integrate = useCallback(async (input: File | MockupSource) => {
    request.current?.abort();
    const controller = new AbortController(); request.current = controller;
    setLoading(true); setError('');
    try {
      const local = input instanceof File;
      const model = await loadMockupModel(local ? input : input.modelUrl, controller.signal);
      if (controller.signal.aborted) {disposeMockupModel(model); return;}
      setReady(false); setLoaded({model, name: local ? input.name.replace(/\.(glb|gltf)$/i, '') : input.name, source: local ? undefined : input});
      resetBranding(); changed();
      setAngle('perspective'); setPicker(false);
      viewer.current?.scrollIntoView({behavior: 'smooth', block: 'start'});
    } catch (failure) {
      if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : 'Ce modèle n’a pas pu être chargé.');
    } finally {if (request.current === controller) setLoading(false);}
  }, [resetBranding, changed]);

  useEffect(() => {
    const initial = sources.find(source => source.id === initialId);
    // Defer the initial network load; cancelling also handles React's development remount.
    const start = initial ? window.setTimeout(() => void integrate(initial), 0) : undefined;
    return () => {window.clearTimeout(start); request.current?.abort();};
  }, [initialId, sources, integrate]);
  useEffect(() => () => {if (loaded) disposeMockupModel(loaded.model);}, [loaded]);

  async function download() {
    if (!loaded || !capture.current || loading || exporting || !ready) return;
    setExporting(true); setError('');
    try {
      const blob = await capture.current(), url = URL.createObjectURL(blob), anchor = document.createElement('a');
      anchor.href = url; anchor.download = `${loaded.name.replace(/[^\p{L}\p{N}_ -]/gu, '').slice(0, 70) || 'produit'}-real3drender-mockup.png`;
      anchor.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (failure) {setError(failure instanceof Error ? failure.message : 'Le téléchargement a échoué.');}
    finally {setExporting(false);}
  }
  // Localise built-in catalogue labels, preserving customer product names.
  const sourceLabel = (source: MockupSource) => source.id.startsWith('common:') ? ui(source.name) : source.name;
  const shown = sources.filter(source => source.origin === origin && sourceLabel(source).toLocaleLowerCase(ui.formatLocale).includes(query.trim().toLocaleLowerCase(ui.formatLocale)));
  const loadedLabel = loaded ? (loaded.source ? sourceLabel(loaded.source) : loaded.name) : ui('Votre produit apparaîtra ici');
  const captureProduct = async () => {
    if (!capture.current || !ready || loading) throw Error('Ajoutez d’abord votre meuble et attendez la fin du chargement 3D.');
    return capture.current();
  };
  const photoStudioHref = `/projets/nouveau?type=photo&action=product${loaded?.source?.origin === 'private' ? `&produits=${encodeURIComponent(loaded.source.id.slice('product:'.length))}` : ''}`;
  return <section className={styles.studio} aria-label="Studio Mockup">
    <div className={styles.modes} aria-label={ui("Que souhaitez-vous créer ?")}>
      <button type="button" aria-pressed={mode === 'product'} onClick={() => setMode('product')}><strong>{ui("Mon produit 3D")}</strong><span>{ui("Choisir un meuble et préparer son visuel")}</span></button>
      <button type="button" aria-pressed={mode === 'branding'} onClick={() => {setMode('branding'); if (loaded) setPicker(false);}}><strong>{ui("Logo & motif")}</strong><span>{ui("Personnaliser la surface du meuble")}</span></button>
      <button type="button" aria-pressed={mode === 'photo'} onClick={() => {setMode('photo'); setPicker(false);}}><strong>{ui("Dans une pièce")}</strong><span>{ui("Placer mon meuble dans une photo")}</span></button>
    </div>
    <ol className={styles.steps}><li><span>1</span>{ui(" Ajoutez votre produit")}</li><li><span>2</span>{ui(" Personnalisez votre présentation")}</li><li><span>3</span>{ui(" Téléchargez votre image")}</li></ol>
    <div className={styles.intake}>
      <button type="button" aria-expanded={picker} aria-controls="mockup-library" onClick={() => setPicker(!picker)}><strong>{ui("Choisir dans la bibliothèque")}</strong><span>{ui("Vos créations, vos produits et le catalogue général →")}</span></button>
      <button type="button" onClick={() => fileInput.current?.click()}><strong>{ui("Importer mon modèle 3D")}</strong><span>{ui("Depuis mon ordinateur ou mon téléphone · GLB / glTF →")}</span></button>
      <input ref={fileInput} type="file" accept=".glb,.gltf" aria-label={ui("Fichier 3D pour le mockup")} hidden onChange={event => {const file = event.target.files?.[0]; event.target.value = ''; if (file) void integrate(file);}}/>
    </div>
    <p className={styles.hint}>{ui("Import local, sans crédit IA · 30 Mo maximum · Textures intégrées au fichier. Votre import reste sur cet appareil pendant cette session.")}</p>
    {picker && <section id="mockup-library" className={styles.library} aria-label={ui("Choisir mon produit")}>
      <div className={styles.filters}>
        <div className={styles.actions}>{(['private', 'catalog'] as const).map(value => <button key={value} type="button" aria-pressed={origin === value} onClick={() => setOrigin(value)}>{ui(value === 'private' ? 'Mes produits' : 'Catalogue général')} ({sources.filter(source => source.origin === value).length})</button>)}</div>
        <label>{ui("Rechercher un produit")}<input type="search" value={query} onChange={event => setQuery(event.target.value)} placeholder={ui("Canapé, table, fauteuil…")}/></label>
      </div>
      {shown.length ? <div className={styles.products}>{shown.map(source => <button key={source.id} type="button" className={styles.product} onClick={() => void integrate(source)} aria-label={ui("Intégrer : {0}", sourceLabel(source))} aria-pressed={loaded?.source?.id === source.id}>
        <span className={styles.thumbnail}>{source.thumbnailUrl ? <Image src={source.thumbnailUrl} alt="" fill sizes="180px" style={{objectFit: 'contain'}} unoptimized/> : <span aria-hidden="true">◇<small>{ui("Modèle 3D")}</small></span>}</span>
        <strong>{sourceLabel(source)}</strong><span className={styles.use}>{ui("Utiliser ce produit ↗")}</span>
      </button>)}</div> : <div className={styles.emptyLibrary}><p>{ui(query ? 'Aucun modèle ne correspond à cette recherche.' : 'Aucun produit 3D dans cette sélection. Vous pouvez importer un fichier ou créer votre premier meuble.')}</p><Link href="/bibliotheque/atelier" className="text-link">{ui("Créer mon meuble dans l’atelier →")}</Link></div>}
      <p className={styles.hint}>{ui("Seuls les produits qui possèdent un modèle 3D sont proposés ici.")}</p>
    </section>}
    {loading && <div className={styles.notice} role="status">{ui("Préparation de votre produit 3D… ")}<button type="button" onClick={() => {request.current?.abort(); request.current = null; setLoading(false);}}>{ui("Annuler le chargement")}</button></div>}
    {error && <p className={styles.error} role="alert">{ui(error)}</p>}
    <div className={`${styles.workspace} ${mode === 'photo' ? styles.photoMode : ''}`}>
      <div className={styles.stage} ref={viewer}>
        <div className={styles.stageHeading}><strong>{loadedLabel}</strong><span>{ui("Fond transparent")}</span></div>
        <div className={`${styles.viewer} ${mode === 'branding' && branding.placing ? styles.crosshair : ''}`} data-testid="mockup-preview">{loaded ? <MockupPreview selectedLogo={mode==='branding'&&branding.mode==='logo'?branding.selectedId:null} onTransform={(id,value)=>branding.transform(id,{position:value.position.toArray(),normal:value.normal.toArray(),width:value.width,rotation:value.rotation*180/Math.PI})} renderViewRef={renderView} model={loaded.model} angle={angle} framing={framing} captureRef={capture} onReady={onReady} onError={onError} decorations={branding.decorations} placing={mode === 'branding' && branding.placing} onPick={branding.pick} onInteractionError={setError} onViewChange={changed}/> : <div className={styles.empty}>
          <svg width="100" height="100" viewBox="0 0 100 100" fill="none" aria-hidden="true"><path d="M50 10 86 30v40L50 90 14 70V30L50 10Z M14 30l36 20 36-20M50 50v40M32 20l36 20v20" stroke="currentColor" strokeWidth="2"/></svg>
          <h2>{ui("Commençons avec votre produit")}</h2><p>{ui("Choisissez un meuble de la bibliothèque ou importez son fichier 3D avec les boutons ci-dessus.")}</p>
        </div>}</div>
        {mode==='branding'&&<MockupLogoControls tool={branding}/>}
        <p className={styles.hint}>{ui("Glissez hors du cadre bleu pour tourner le meuble · Molette ou deux doigts pour zoomer. Le damier représente la transparence et n’apparaît pas dans votre PNG.")}</p>
      </div>
      <aside className={styles.controls}>
        {mode === 'branding' ? <MockupBrandingPanel tool={branding} disabled={!loaded || loading || exporting}/> : <><span className={styles.kicker}>{ui("VOTRE VISUEL PRODUIT")}</span><h2>{ui("Le bon angle, en un geste.")}</h2><p>{ui("Présentez votre meuble seul, avec une ombre douce. Son image sera facile à placer dans un catalogue ou un devis.")}</p></>}
        <fieldset disabled={!loaded || loading || exporting}><legend>{ui("Choisir mon angle")}</legend><div className={styles.actions}>
          {([{id: 'perspective', label: 'Trois quarts'}, {id: 'front', label: 'Face'}, {id: 'side', label: 'Côté'}] as const).map(view => <button key={view.id} type="button" aria-pressed={angle === view.id} onClick={() => {setAngle(view.id); setFraming(value => value + 1); changed();}}>{ui(view.label)}</button>)}
          <button type="button" onClick={() => {setFraming(value => value + 1); changed();}}>{ui("Recentrer")}</button>
        </div></fieldset>
        <button type="button" className={styles.download} disabled={!loaded||!ready||loading||exporting} onClick={()=>{branding.setPlacing(false);setRenderOpen(true);}}>{ui("Rendu réaliste de cet objet")}</button><ProductVideoButton viewRef={renderView} name={loaded?.name??'Mon objet'} disabled={!loaded||!ready||loading||exporting} className={styles.download}/><p className={styles.hint}>{ui("Éclairage studio ou calcul GPU · Votre modèle, vos textures et vos logos.")}</p>
        <button type="button" className={styles.download} disabled={!loaded || !ready || loading || exporting} onClick={download}>{ui(exporting ? 'Création de votre image…' : 'Télécharger le PNG transparent ↓')}</button>
        <p className={styles.hint}>{ui("Image jusqu’à 2 048 px · Sans crédit IA")}</p>
        {loaded?.source?.workshopHref && <Link href={loaded.source.workshopHref} className="text-link">{ui("Modifier les couleurs ou ajouter mon logo dans l’atelier →")}</Link>}
        <details className={styles.help}><summary>{ui("J’ai seulement une photo : comment faire ?")}</summary><p>{ui("Pour ce studio, utilisez un modèle 3D GLB ou glTF. Pour placer le meuble de votre photo chez votre client, ouvrez « Produit → Pièce ».")}</p><Link className="text-link" href="/projets/nouveau?type=photo&action=product">{ui("Ouvrir Produit → Pièce →")}</Link><p>{ui("Vous souhaitez fabriquer un meuble à vos mesures ?")}</p><Link className="text-link" href="/bibliotheque/atelier">{ui("Créer mon objet 3D →")}</Link></details>
      </aside>
    </div>
    <div hidden={mode !== 'photo'}><MockupPhotoComposer captureProduct={captureProduct} canCapture={!!loaded && ready && !loading} revision={revision} photoStudioHref={photoStudioHref}/></div>
    {renderOpen&&loaded&&<ProductRenderPanel viewRef={renderView} name={loaded.name} onClose={()=>setRenderOpen(false)}/>}
  </section>;
}
