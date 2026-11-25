'use client';
import { useTranslations } from "@/components/i18n/LanguageProvider";

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { MeshStandardMaterial } from 'three';
import { ModelImportValidationError, type ModelImportDiagnostic } from '@/lib/catalog/model-import-diagnostic';
import { ImportErrorDetails } from './ImportErrorDetails';
import type { PublicCatalogProduct } from '@/lib/catalog/catalog-product-types';
import { applyImportedEdits, dimensionsOf, disposeImportedModel, exportImportedModel, importEditableModel, importedPreviewSize, importedSizeInUnit, IMPORTED_WORKSHOP_TAG, type ImportedEdits, type ImportedModel, type ImportedPartEdit } from '@/lib/object-workshop/imported-model';
import { splitImportedPart } from '@/lib/object-workshop/split-imported-part';
import type { ObjectManipulation } from './ImportedPartManipulator';
import { ImportedObjectPreview } from './ImportedObjectPreview';
import { ProductVideoButton } from '../3d/ProductVideoButton';
import { ProductRenderPanel, type ProductRenderView } from '../3d/ProductRenderPanel';
import styles from './WorkshopWorkspace.module.css';

function Field({ label, value, min = -2000, max = 2000, step = .1, change }: { label: string; value: number; min?: number; max?: number; step?: number; change: (n: number) => void }) {
  return <label>{label}<input key={value} type="number" aria-label={label} min={min} max={max} step={step} defaultValue={Number(value.toFixed(3))}
    onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }} onBlur={e => { const n = e.currentTarget.valueAsNumber; if (Number.isFinite(n) && n >= min && n <= max) { if (Math.abs(n-value) > 1e-5) change(n); } else e.currentTarget.value = String(Number(value.toFixed(3))); }}/></label>;
}

export function ImportedObjectEditor({ product }: { product?: PublicCatalogProduct }) {
  const ui = useTranslations();
  const [model,setModel] = useState<ImportedModel|null>(null), [name,setName] = useState(product?.name ?? 'Mon objet importé');
  const [edits,setEdits] = useState<ImportedEdits>({size:{width:100,height:100,depth:100},parts:{}});
  const [actualSize,setActualSize] = useState(edits.size);
  const [past,setPast] = useState<ImportedEdits[]>([]), [future,setFuture] = useState<ImportedEdits[]>([]);
  const [selected,setSelected] = useState(''),[error,setError] = useState(''),[message,setMessage] = useState(''),[busy,setBusy] = useState(false),[render,setRender] = useState(false),[saved,setSaved] = useState<string|null>(product?.id ?? null);
  const [diagnostic, setDiagnostic] = useState<ModelImportDiagnostic|null>(null);
  const request = useRef<AbortController|null>(null), work = useRef(false), input = useRef<HTMLInputElement>(null), capture = useRef<(()=>Promise<Blob>)|null>(null), view = useRef<ProductRenderView|null>(null);
  const ownedModel = useRef<ImportedModel|null>(null), loadedProduct = useRef<string|null>(null);
  const [separating,setSeparating] = useState(false);
  const [separations,setSeparations] = useState<{undo:()=>ImportedModel; edits:ImportedEdits; past:ImportedEdits[]; future:ImportedEdits[]; selected:string}[]>([]);
  const replaceModel = useCallback((next:ImportedModel) => {
    const previous=ownedModel.current;ownedModel.current=next;setModel(next);
    if(previous && previous.root!==next.root)disposeImportedModel(previous);
  },[]);
  const load = useCallback(async (source: File | string) => {
    request.current?.abort(); const controller = new AbortController(); request.current = controller; setBusy(true);setError('');setMessage('');setDiagnostic(null);
    try {
      const next = await importEditableModel(source,controller.signal);
      if (controller.signal.aborted) { disposeImportedModel(next); return; }
      const {size}=importedPreviewSize(next.size);
      replaceModel(next);setSeparations([]);setEdits({size,parts:{}});setActualSize(size);setPast([]);setFuture([]);setSelected(next.parts[0].id);
      if (source instanceof File) {setName(source.name.replace(/\.[^.]+$/,''));setSaved(null);}
    } catch (failure) { if (!controller.signal.aborted) { setError(failure instanceof Error ? failure.message : 'Import impossible.'); if (failure instanceof ModelImportValidationError) setDiagnostic(failure.diagnostic); } }
    finally { if (request.current === controller) setBusy(false); }
  },[replaceModel]);
  useEffect(() => {
    // Upload revalidation must not reload an old asset while its replacement is being saved.
    if (!product?.files.model || loadedProduct.current===product.id) return;
    const timer=setTimeout(()=>{loadedProduct.current=product.id;void load(`/api/catalog/products/${encodeURIComponent(product.id)}/files/${encodeURIComponent(product.files.model!.file)}`);},0);
    return ()=>clearTimeout(timer);
  },[product,load]);
  useEffect(() => () => { request.current?.abort();if (ownedModel.current) disposeImportedModel(ownedModel.current); },[]);
  const [manipulation,setManipulation]=useState<ObjectManipulation>('view'),[recenter,setRecenter]=useState(0);
  const change = (next:ImportedEdits) => {
    setDiagnostic(null);
    if(model){try{applyImportedEdits(model,next);if(Object.values(dimensionsOf(model.root)).some(n=>!Number.isFinite(n)||n<.1||n>2000))throw Error('Gardez une pièce visible et un objet compris entre 0,1 et 2 000 cm par dimension.');}catch(e){applyImportedEdits(model,edits);setError(e instanceof Error?e.message:'Modification impossible.');return false;}}
    setError('');setPast(items=>[...items,edits].slice(-30));setFuture([]);setEdits(next);setMessage('');return true;};
  const part = model?.parts.find(p=>p.id===selected), values = edits.parts[selected] ?? {};
  const changePart = (patch:ImportedPartEdit) => change({...edits,parts:{...edits.parts,[selected]:{...values,...patch}}});
  async function separate() {
    if(!model || work.current)return;
    work.current=true;setBusy(true);setSeparating(true);setError('');setMessage('');
    const controller=new AbortController();request.current=controller;
    try {
      applyImportedEdits(model,edits);
      const result=await splitImportedPart(model,selected,edits,controller.signal);
      setSeparations(items=>[...items,{undo:result.undo,edits,past,future,selected}]);
      replaceModel(result.model);setEdits(result.edits);setSelected(result.selected);setPast([]);setFuture([]);
      setMessage(ui("Pièces séparées : cliquez sur un élément pour le modifier."));
    } catch(failure) {if(!controller.signal.aborted)setError(failure instanceof Error?failure.message:'Séparation impossible.');}
    finally {work.current=false;setBusy(false);setSeparating(false);}
  }
  function undoSeparation() {
    const previous=separations.at(-1);if(!previous)return;
    const restored=previous.undo();applyImportedEdits(restored,previous.edits);replaceModel(restored);
    setEdits(previous.edits);setPast(previous.past);setFuture(previous.future);setSelected(previous.selected);setSeparations(items=>items.slice(0,-1));setError('');setMessage('');
  }
  async function finish(save:boolean) {
    if (!model || work.current) return;
    work.current=true;setBusy(true);setError('');setMessage('');setDiagnostic(null);
    try {
      if (!name.trim()) throw Error('Donnez un nom à votre objet.');
      applyImportedEdits(model,edits);
      const file=await exportImportedModel(model);
      if (!save) {const url=URL.createObjectURL(file),a=document.createElement('a');a.href=url;a.download=file.name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);return;}
      if (file.size > 30 * 1024 * 1024) throw Error('Le modèle exporté dépasse encore 30 Mo. Réduisez sa complexité avant de l’enregistrer dans la bibliothèque.');
      if (!capture.current) throw Error('Attendez l’affichage de la 3D avant d’enregistrer.');
      const thumbnail=await capture.current();
      const response=await fetch(saved?`/api/catalog/products/${saved}`:'/api/catalog/products',{method:saved?'PATCH':'POST',signal:AbortSignal.timeout(30000),headers:{'Content-Type':'application/json'},body:JSON.stringify({name:name.trim(),category:product?.category??'decoration',dimensions:{...actualSize,unit:'cm'},tags:[...new Set([...(product?.tags??[]).filter(t=>t!=='object-workshop-v1'),IMPORTED_WORKSHOP_TAG])]})});
      const data=await response.json();if(!response.ok||!data.product?.id)throw Error(data.error??'Enregistrement impossible.');
      const id=data.product.id;setSaved(id);
      for (const [kind,asset] of [['model',file],['thumbnail',new File([thumbnail],'apercu.png',{type:'image/png'})]] as const) {
        const body=new FormData();body.set('kind',kind);body.set('file',asset);
        const uploaded=await fetch(`/api/catalog/products/${id}/assets`,{method:'POST',body,signal:AbortSignal.timeout(60000)});
        if(!uploaded.ok){const result=await uploaded.json().catch(()=>({}));throw Error(result.error??'Fichier non enregistré. Réessayez pour terminer la fiche.');}
      }
      setMessage('Votre objet modifié est enregistré dans votre bibliothèque privée.');
    } catch(failure){setError(failure instanceof Error?failure.message:'Export impossible.');}
    finally{work.current=false;setBusy(false);}
  }
  return <section className={styles.importEditor} aria-label={ui("Modifier un objet importé")}>
    <div className={styles.intake}><div><span className={styles.eyebrow}>{ui("VOTRE OBJET, VOTRE SIGNATURE")}</span><h2>{ui("Importez. Ajustez. Réinventez.")}</h2><p>{ui("Changez les dimensions, les teintes et les finitions. Cliquez sur une pièce du modèle pour la personnaliser.")}</p></div>
      <button className={styles.primary} disabled={busy} onClick={()=>input.current?.click()}>{ui(model?'Importer un autre objet':'Choisir mon fichier 3D')} ↗</button>
      <input ref={input} type="file" hidden aria-label="Importer un objet 3D modifiable" accept=".glb,.gltf,.obj,.stl" onChange={event=>{const file=event.target.files?.[0];event.target.value='';if(file)void load(file);}}/>
    </div>
    <p className={styles.help}>{ui("GLB / glTF avec textures intégrées · OBJ sans fichier MTL · STL, millimètres par défaut · 30 Mo maximum. Ajustez les dimensions si votre fichier utilise une autre unité.")}</p>
    {busy&&<div role="status" aria-live="polite"><p>{ui(separating?"Séparation des pièces en cours…":"Préparation de votre objet…")}</p>{separating&&<button onClick={()=>request.current?.abort()}>{ui("Annuler la séparation en cours")}</button>}</div>}{error&&<p className={styles.error} role="alert">{ui(error)}</p>}{message&&<p className={styles.success} role="status">{message} {saved&&<Link href={`/bibliotheque/${saved}`}>{ui("Voir ma fiche →")}</Link>}</p>}
    {error && diagnostic && <ImportErrorDetails diagnostic={diagnostic}/>}
    {model ? <div className={styles.editorGrid}>
      <div className={styles.importStage}><div className={styles.stageTitle}><strong>{name}</strong><span>{model.parts.length}{ui(" pièces")}</span></div><div className={styles.manipulation} role="toolbar" aria-label={ui("Manipuler la pièce importée")}>{([['view','Tourner la vue'],['translate','Déplacer la pièce'],['rotate','Pivoter la pièce'],['scale','Redimensionner']] as const).map(([mode,label])=><button key={mode} aria-pressed={manipulation===mode} onClick={()=>setManipulation(mode)}>{label}</button>)}<button onClick={()=>setRecenter(n=>n+1)}>{ui("Tout voir")}</button></div><p className={styles.manipulationHint}>{manipulation==='view'?ui('Cliquez une pièce, puis choisissez une action ci-dessus.'):manipulation==='translate'?ui('Tirez une flèche pour déplacer la pièce : rouge = largeur, vert = hauteur, bleu = profondeur.'):manipulation==='rotate'?ui('Tirez l’anneau vert pour faire pivoter la pièce.'):ui('Tirez un petit carré pour changer une dimension. Le carré central change les trois.')} <strong>{values.name??part?.name}</strong></p><div className={styles.importCanvas}><ImportedObjectPreview showSelection={!busy&&!render} selected={selected} mode={busy||render?'view':manipulation} onTransform={changePart} recenter={recenter} model={model} edits={edits} onSelect={id=>{if(!busy)setSelected(id);}} viewRef={view} captureRef={capture} onDimensions={setActualSize}/></div>
        <p className={styles.help}>{ui("Glissez pour tourner · Molette ou deux doigts pour zoomer · Cliquez une pièce pour la modifier.")}</p>
        <div className={styles.actions}><button disabled={busy||!past.length} onClick={()=>{setFuture([edits,...future]);setEdits(past.at(-1)!);setPast(past.slice(0,-1));}}>{ui("↶ Annuler")}</button><button disabled={busy||!future.length} onClick={()=>{setPast([...past,edits]);setEdits(future[0]);setFuture(future.slice(1));}}>{ui("↷ Rétablir")}</button><button disabled={busy} className={styles.primary} onClick={()=>setRender(true)}>{ui("Rendu avec ou sans IA ↗")}</button><ProductVideoButton viewRef={view} name={name} disabled={busy}/></div>
      </div>
      <fieldset className={styles.editPanel} disabled={busy}>
        <span className={styles.eyebrow}>{ui("01 · LE FORMAT")}</span><h3>{ui("Les bonnes proportions")}</h3>
        <label>{ui("Nom de l’objet")}<input value={name} maxLength={120} onChange={e=>setName(e.target.value)}/></label>
        {importedPreviewSize(model.size).adjusted && <div role="note"><strong>{ui("Échelle du fichier à vérifier")}</strong><p className={styles.help}>{ui("L’échelle d’origine est inhabituelle. À l’ouverture, l’aperçu est ramené à 200 cm sur son plus grand côté. Ce n’est pas une mesure confirmée : ajustez les dimensions ou choisissez l’unité du fichier.")}</p></div>}
        <label>{ui("Unité utilisée dans le fichier")}<select value="" onChange={event=>{try{change({...edits,size:importedSizeInUnit(model.size,event.target.value as 'm'|'cm'|'mm',model.sourceUnit)});}catch(failure){setError(failure instanceof Error?failure.message:'Modification impossible.');}}}><option value="" disabled>{ui("Choisir une unité pour recalculer")}</option><option value="m">{ui("Mètres")}</option><option value="cm">{ui("Centimètres")}</option><option value="mm">{ui("Millimètres")}</option></select></label>
        <p className={styles.help}>{ui("Ce choix recalcule les trois dimensions depuis le fichier, en conservant ses proportions.")}</p>
        <div className={styles.fields}>{(['width','height','depth'] as const).map((key,i)=><Field key={key} label={['Largeur (cm)','Hauteur (cm)','Profondeur (cm)'][i]} value={actualSize[key]} min={.1} change={n=>change({...edits,size:{...edits.size,[key]:edits.size[key]*n/actualSize[key]}})}/>)}</div>
        <span className={styles.eyebrow}>{ui("02 · LA PERSONNALISATION")}</span><h3>{ui("Chaque détail compte")}</h3>
        <label>{ui("Pièce à modifier")}<select value={selected} onChange={e=>setSelected(e.target.value)}>{model.parts.map(p=><option key={p.id} value={p.id}>{edits.parts[p.id]?.name || p.name}</option>)}</select></label>
        <button disabled={busy||values.hidden} onClick={()=>void separate()}>{ui("Séparer les pièces")}</button>
        <p className={styles.help}>{ui("Sépare les éléments déjà distincts dans la géométrie : pieds, assise, boutons… Les parties soudées restent groupées. Cliquez ensuite sur la pièce dans la vue 3D.")}</p>
        {separations.length>0&&<><button onClick={undoSeparation}>{ui("Annuler la dernière séparation")}</button><p className={styles.help}>{ui("Rétablit l’objet juste avant la dernière séparation, y compris ses réglages.")}</p></>}
        <label>{ui("Nom de cette pièce")}<input key={selected+':'+(values.name??part?.name)} maxLength={120} defaultValue={values.name??part?.name} onBlur={event=>{const name=event.currentTarget.value.trim();if(name&&name!==(values.name??part?.name))changePart({name});}}/></label>
        <div className={styles.fields}>{(['scaleX','scaleY','scaleZ'] as const).map((axis,i)=><Field key={axis} label={ui(['Largeur de la pièce (%)','Hauteur de la pièce (%)','Profondeur de la pièce (%)'][i])} value={(values[axis]??1)*100} min={2} max={1000} change={n=>changePart({[axis]:n/100})}/>)}</div>
        <div className={styles.fields}><label>{ui("Couleur unie")}<input aria-label={ui("Couleur de la pièce importée")} type="color" value={values.color??(part?.materials[0] instanceof MeshStandardMaterial?'#'+part.materials[0].color.getHexString():'#c9b99e')} onChange={e=>changePart({color:e.target.value})}/></label>
        <label>{ui("Finition")}<select aria-label={ui("Finition de la pièce importée")} value={values.metalness===1?'metal':values.roughness===.9?'mat':values.roughness===.15?'gloss':'original'} onChange={e=>changePart(e.target.value==='metal'?{metalness:1,roughness:.2}:e.target.value==='mat'?{metalness:0,roughness:.9}:e.target.value==='gloss'?{metalness:0,roughness:.15}:{metalness:undefined,roughness:undefined})}><option value="original">{ui("D’origine")}</option><option value="mat">{ui("Mat doux")}</option><option value="gloss">{ui("Laqué")}</option><option value="metal">{ui("Métallique")}</option></select></label></div>
        <button onClick={()=>{const next={...edits.parts};delete next[selected];change({...edits,parts:next});}}>{ui("Rétablir cette pièce")}</button>
        <details><summary>{ui("Aller plus loin · pièces et assemblage")}</summary><p className={styles.help}>{ui("Les réglages ci-dessous concernent uniquement la pièce sélectionnée.")}</p>
          <Field label={ui("Taille de cette pièce (%)")} value={(values.scale??1)*100} min={10} max={500} change={n=>changePart({scale:n/100})}/>
          <Field label={ui("Rotation de cette pièce (°)")} value={values.rotation??0} min={-360} max={360} change={n=>changePart({rotation:n})}/>
          <div className={styles.fields}>{(['x','y','z'] as const).map((key,i)=><Field key={key} label={['Décalage horizontal (cm)','Décalage vertical (cm)','Décalage profondeur (cm)'][i]} value={values[key]??0} change={n=>changePart({[key]:n})}/>)}</div>
          <label><input type="checkbox" checked={values.hidden??false} disabled={!values.hidden&&model.parts.filter(p=>!edits.parts[p.id]?.hidden).length<2} onChange={e=>changePart({hidden:e.target.checked})}/>{ui(" Masquer ")}{values.name??part?.name}</label>
        </details>
        <span className={styles.eyebrow}>{ui("03 · À VOUS DE JOUER")}</span><div className={styles.actions}><button className={styles.primary} onClick={()=>void finish(true)}>{ui("Garder dans ma bibliothèque")}</button><button onClick={()=>void finish(false)}>{ui("Télécharger le GLB ↓")}</button></div>
      </fieldset>
    </div>:<div className={styles.empty}><strong>{ui("Votre prochain objet vous attend.")}</strong><p>{ui("Une lampe de fournisseur, un canapé de votre catalogue, un modèle créé ailleurs… Importez-le pour lui donner votre style.")}</p></div>}
    {render&&model&&<ProductRenderPanel viewRef={view} name={name} onClose={()=>setRender(false)}/>}
  </section>;
}
