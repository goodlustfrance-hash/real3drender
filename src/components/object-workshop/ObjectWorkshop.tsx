'use client';
import { useTranslations } from "@/components/i18n/LanguageProvider";


import { PartEditingPanel } from './PartEditingPanel';
import { MaterialPresets } from './MaterialPresets';
import { crystalPendant, removeObjectPart, restoreObjectPart, type RemovedPart } from '@/lib/object-workshop/part-editing';
import { WORKSHOP_ENTRY_POINTS, type WorkshopEntry } from '@/lib/object-workshop/entry-points';
import { MoodboardContext } from '../graphic-design/MoodboardContext';
import { MoodboardPanel } from '../graphic-design/MoodboardPanel';
import { GraphicTools, type BrandingTool } from './GraphicTools';
import { PlanReferenceEditor } from './PlanReferenceEditor';
import { SplineEditor } from './SplineEditor';
import { graphicCanvas, importGraphic } from '@/lib/object-workshop/graphic-canvas';
import { cropGraphicCanvas } from '@/lib/object-workshop/graphic-crop';
import type { GraphicDecal } from '@/lib/object-workshop/graphics';
import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { WorkshopTemplateCards, type WorkshopTemplate } from './WorkshopTemplateCards';
import { applyFinish, preferredPart, WORKSHOP_STEPS, type WorkshopStep, type FinishScope } from '@/lib/object-workshop/guided-workflow';
import { contourProblem, designBounds, FINISHES, MAX_OBJECT_PARTS, newObjectDesign, resizeObject, SHAPES, TEMPLATES, validateObjectDesign, WORKSHOP_TAG, type ObjectDesign, type ObjectPart, type ObjectShape, type Point2 } from '@/lib/object-workshop/design';
import type { PublicCatalogProduct } from '@/lib/catalog/catalog-product-types';
import { CATALOG_PRODUCT_CATEGORY_LABELS } from '@/lib/catalog/catalog-product-types';
import { ProductVideoButton } from '../3d/ProductVideoButton';
import { ProductRenderPanel, type ProductRenderView } from '../3d/ProductRenderPanel';
import { ObjectPreview, type ObjectCapture } from './ObjectPreview';
import { DimensionDrawing } from './DimensionDrawing';
import { exportObjectGlb } from './object-export';
import styles from './ObjectWorkshop.module.css';

const rounded=(n:number)=>Number(n.toFixed(2));

export function ObjectWorkshop({ initialDesign, product, initialTool, fromPlans = false, startingTemplate }: { initialDesign?:ObjectDesign;product?:PublicCatalogProduct;initialTool?:WorkshopEntry;fromPlans?:boolean;startingTemplate?:WorkshopTemplate }) {
  const ui = useTranslations();
  const [renderOpen,setRenderOpen]=useState(false);
  const renderView=useRef<ProductRenderView|null>(null);
  const initialTemplate=fromPlans||initialTool==='formes'?'custom':startingTemplate??'sofa';
  const [design,setDesign]=useState<ObjectDesign>(()=>initialDesign??newObjectDesign(initialTemplate));
  const [curveMode,setCurveMode]=useState(initialTool==='formes');
  const [moodboard,setMoodboard]=useState(initialTool==='couleurs'),[mockup,setMockup]=useState(initialTool==='mockup');
  const [step,setStep]=useState<WorkshopStep>(fromPlans?2:initialTool==='mockup'||initialTool==='pdf'?4:initialTool?3:initialDesign?2:1);
  const [template,setTemplate]=useState<WorkshopTemplate|null>(initialDesign?null:initialTemplate);
  const [pendingTemplate,setPendingTemplate]=useState<WorkshopTemplate|null>(null);
  const [finishScope,setFinishScope]=useState<FinishScope>('element');
  const [advanced,setAdvanced]=useState(initialTool==='formes'||initialTool==='motifs');
  const editorTop=useRef<HTMLDivElement>(null),previewTop=useRef<HTMLDivElement>(null);
  const [branding,setBranding]=useState<BrandingTool>({active:false,assetId:'',widthCm:15,rotation:0});
  const [removedParts,setRemovedParts]=useState<RemovedPart[]>([]);
  const [history,setHistory]=useState<ObjectDesign[]>([]),[future,setFuture]=useState<ObjectDesign[]>([]);
  const [selectedId,setSelected]=useState(()=>preferredPart(design).id),[view,setView]=useState<'3d'|'front'|'top'>('3d');
  const [error,setError]=useState(''),[message,setMessage]=useState(''),[saving,setSaving]=useState(false),[savedId,setSavedId]=useState(product?.id??null);
  const [savedRevision,setSavedRevision]=useState('');
  const busy=useRef(false),capture=useRef<ObjectCapture|null>(null);
  const [image,setImage]=useState<string|null>(null),[points,setPoints]=useState<Point2[]>([]),[drawing,setDrawing]=useState(false);
  useEffect(()=>()=>{if(image)URL.revokeObjectURL(image);},[image]);
  const valid=useMemo(()=>{try{return {design:validateObjectDesign(design),error:''};}catch(e){return {design:null,error:e instanceof Error?e.message:'Vérifiez les mesures.'};}},[design]);
  const selected=design.parts.find(p=>p.id===selectedId)??design.parts[0],bounds=designBounds(design);
  // Translate only unchanged template labels. Customer names remain exactly as entered.
  const templateParts=useMemo(()=>template?newObjectDesign(template).parts:[],[template]);
  const partLabel=(part:ObjectPart)=>{
    if(ui.locale!=='en'||!templateParts.some(original=>original.id===part.id&&original.name===part.name))return part.name;
    if(part.name==='Dossier')return ui('Dossier du meuble');
    if(part.name==='Fond')return ui('Fond du meuble');
    if(part.name==='Bas')return ui('Bas du meuble');
    return ui(part.name);
  };
  const designLabel=design.name?(template&&design.name===TEMPLATES[template]?ui(design.name):design.name):ui('Mon meuble');
  const currentSaved=savedRevision===JSON.stringify(design);
  const commit=(next:ObjectDesign)=>{setHistory(h=>[...h,design].slice(-40));setFuture([]);setDesign(next);setError('');setMessage('');};
  const changePart=(patch:Partial<ObjectPart>)=>commit({...design,parts:design.parts.map(p=>p.id===selected.id?{...p,...patch}:p)});
  const removeSelected=()=>{
    try {const result=removeObjectPart(design,selected.id);commit(result.design);setRemovedParts(items=>[result.removed,...items.filter(item=>item.part.id!==selected.id)].slice(0,32));setSelected(result.design.parts[Math.min(result.removed.index,result.design.parts.length-1)].id);setBranding(b=>({...b,active:false,editingId:undefined}));setMessage(ui('« {0} » est retiré. Recréez-le ci-dessous ou utilisez Annuler.', partLabel(selected)));}catch(e){setError(e instanceof Error?e.message:'Suppression impossible.');}
  };
  const restorePart=(entry:RemovedPart)=>{
    try {commit(restoreObjectPart(design,entry));setSelected(entry.part.id);setRemovedParts(items=>items.filter(item=>item!==entry));setMessage(ui('« {0} » est recréé à sa place, avec ses dimensions et finitions.', partLabel(entry.part)));}catch(e){setError(e instanceof Error?e.message:'Restauration impossible.');}
  };
  const duplicateSelected=()=>{const clone={...structuredClone(selected),id:crypto.randomUUID(),name:`${selected.name} copie`.slice(0,80),x:selected.x+selected.width+5};commit({...design,parts:[...design.parts,clone]});setSelected(clone.id);};
  const addPendant=()=>{const part=crystalPendant(selected,crypto.randomUUID());commit({...design,parts:[...design.parts,part]});setSelected(part.id);setView('3d');setMessage('Pampille ajoutée sous la pièce. Réglez sa taille et son altitude dans le panneau.');};
  const addGraphic=async(file:File)=>{
    if(busy.current)return;busy.current=true;setSaving(true);setError('');
    try{const asset=await importGraphic(file);const next=validateObjectDesign({...design,graphics:{...design.graphics,[asset.id]:asset}});commit(next);setBranding(b=>({...b,assetId:asset.id,editingId:undefined,active:false}));}
    catch(e){setError(e instanceof Error?e.message:'Import du visuel impossible.');}finally{busy.current=false;setSaving(false);}
  };
  const cropGraphic=async(id:string)=>{
    const asset=design.graphics?.[id];if(!asset||busy.current)return;busy.current=true;setSaving(true);setError('');
    try{const canvas=cropGraphicCanvas(await graphicCanvas(asset));const updated={...asset,dataUrl:canvas.toDataURL('image/png'),width:canvas.width,height:canvas.height};
      commit(validateObjectDesign({...design,graphics:{...design.graphics,[id]:updated},parts:design.parts.map(part=>({...part,decals:part.decals?.map(decal=>decal.assetId===id?{...decal,size:[decal.size[0],decal.size[0]*updated.height/updated.width,decal.size[2]]}:decal)}))}));
    }catch(failure){setError(failure instanceof Error?failure.message:'Recadrage impossible.');}finally{busy.current=false;setSaving(false);}
  };
  const placeDecal=(id:string,decal:GraphicDecal)=>{
    if(saving)return;
    const placed={...decal,id:branding.editingId??decal.id};
    try{const next=validateObjectDesign({...design,parts:design.parts.map(p=>{
      const decals=(p.decals??[]).filter(d=>d.id!==placed.id);
      return {...p,decals:p.id===id?[...decals,placed]:decals};
    })});commit(next);const target=next.parts.find(p=>p.id===id)!;setBranding(b=>({...b,editingId:placed.id,active:false,widthCm:placed.size[0]*Math.max(target.width,target.height,target.depth)}));}catch(e){setError(e instanceof Error?e.message:'Projection impossible.');}
  };
  const undo=()=>{if(!history.length)return;setTemplate(null);setFuture(f=>[design,...f]);setDesign(history.at(-1)!);setHistory(h=>h.slice(0,-1));setError('');};
  const redo=()=>{if(!future.length)return;setTemplate(null);setHistory(h=>[...h,design]);setDesign(future[0]);setFuture(f=>f.slice(1));setError('');};
  const addPart=(shape:ObjectShape)=>{
    if(design.parts.length>=MAX_OBJECT_PARTS)return;
    const part:ObjectPart={id:crypto.randomUUID(),name:SHAPES[shape],shape,x:bounds.min.x+bounds.width+5,y:0,z:0,width:30,height:30,depth:30,color:'#c8b694',finish:'wood'};
    commit({...design,parts:[...design.parts,part]});setSelected(part.id);
  };
  const number=(label:string,key:'width'|'height'|'depth'|'x'|'y'|'z',whole=false)=><label key={key}>{ui(label)}<input aria-label={ui(whole ? "{0} totale en cm" : "{0} de l’élément en cm", ui(label))} type="number" min={['x','y','z'].includes(key)?-2000:.1} max={2000} step="0.1" value={rounded(whole?bounds[key as 'width'|'height'|'depth']:selected[key])} onChange={event=>{
    const n=Number(event.target.value);if(!Number.isFinite(n))return;
    if(whole){if(n<=0)return;commit(resizeObject(design,{width:bounds.width,height:bounds.height,depth:bounds.depth,[key]:n}));}
    else changePart({[key]:n});
  }}/></label>;
  const save=async()=>{
    if(busy.current||!valid.design)return;busy.current=true;setSaving(true);setError('');setMessage('');
    let id=savedId;
    try {
      if(!capture.current)throw Error('Ouvrez la vue 3D et attendez son affichage avant d’enregistrer.');
      const snapshot=valid.design,revision=JSON.stringify(design),box=designBounds(snapshot);
      const file=await exportObjectGlb(snapshot),thumbnail=await capture.current();
      const response=await fetch(id?`/api/catalog/products/${id}`:'/api/catalog/products',{method:id?'PATCH':'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name:snapshot.name,category:snapshot.category,dimensions:{width:box.width,height:box.height,depth:box.depth,unit:'cm'},tags:[...new Set([...(product?.tags??[]),WORKSHOP_TAG])]}),signal:AbortSignal.timeout(30000)});
      const payload=await response.json();if(!response.ok||!payload.product?.id)throw Error(payload.error??'L’enregistrement de la fiche a échoué.');
      id=payload.product.id;setSavedId(id);
      for(const [kind,asset] of [['model',file],['thumbnail',new File([thumbnail],'apercu-creation.png',{type:'image/png'})]] as const) {
        const body=new FormData();body.set('kind',kind);body.set('file',asset);
        const result=await fetch(`/api/catalog/products/${id}/assets`,{method:'POST',body,signal:AbortSignal.timeout(60000)});
        if(!result.ok){const problem=await result.json().catch(()=>({}));throw Error(problem.error??`L’enregistrement du ${kind==='model'?'modèle':'visuel'} a échoué.`);}
      }
      setSavedRevision(revision);setMessage('Votre objet est enregistré dans votre bibliothèque privée, avec ses cotes et ses finitions.');
    } catch(e){setError(`${e instanceof Error?e.message:'Enregistrement impossible.'}${id?' La fiche existe : réessayez pour terminer l’enregistrement sur ce même produit.':''}`);}
    finally{busy.current=false;setSaving(false);}
  };
  const download=async()=>{
    if(!valid.design||busy.current)return;busy.current=true;setSaving(true);setError('');
    try{const file=await exportObjectGlb(valid.design),url=URL.createObjectURL(file),a=document.createElement('a');a.href=url;a.download=file.name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
    catch(e){setError(e instanceof Error?e.message:'Export impossible.');}finally{busy.current=false;setSaving(false);}
  };
  const downloadBlueprint=async()=>{
    if(busy.current||!valid.design)return;busy.current=true;setSaving(true);setError('');
    try{
      const snapshot={...valid.design,graphics:undefined,references:undefined,parts:valid.design.parts.map(p=>({...p,texture:undefined,decals:undefined}))};
      const response=await fetch('/api/object-workshop/blueprint',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(snapshot),signal:AbortSignal.timeout(60000)});
      if(!response.ok){const data=await response.json();throw Error(data.error??'Export impossible.');}
      const url=URL.createObjectURL(await response.blob()),a=document.createElement('a');a.href=url;a.download='dossier-real3drender-creation.pdf';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
    }catch(e){setError(e instanceof Error?e.message:'Export impossible.');}finally{busy.current=false;setSaving(false);}
  };
  const downloadImage=async()=>{
    if(busy.current)return;
    if(!capture.current){setError('La vue 3D se prépare encore. Attendez son affichage avant de télécharger l’image.');return;}busy.current=true;setSaving(true);setError('');
    try{const blob=await capture.current(),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=mockup?'produit-real3drender-transparent.png':'creation-real3drender.png';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}catch(e){setError(e instanceof Error?e.message:'Export impossible.');}finally{busy.current=false;setSaving(false);}
  };
  const templateRevision=useRef(JSON.stringify(initialDesign??newObjectDesign(initialTemplate)));
  const chooseTemplate=(key:WorkshopTemplate)=>{
    if(saving)return;
    if(product||JSON.stringify(design)!==templateRevision.current){setPendingTemplate(key);return;}
    loadTemplate(key);
  };
  const loadTemplate=(key:WorkshopTemplate)=>{
    const next=newObjectDesign(key);commit(next);setRemovedParts([]);setTemplate(key);setSelected(preferredPart(next).id);
    templateRevision.current=JSON.stringify(next);setPendingTemplate(null);setPoints([]);setImage(null);
    setBranding(b=>({...b,active:false,assetId:''}));setView('3d');setFinishScope('element');
    if(key==='custom'){setCurveMode(true);setStep(3);}
  };
  const goStep=(next:WorkshopStep)=>{
    if(saving)return;setPendingTemplate(null);setStep(next);setBranding(b=>({...b,active:false}));
    if(next!==3)setMoodboard(false);
    requestAnimationFrame(()=>editorTop.current?.scrollIntoView({block:'start',behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'}));
  };
  const openCurves=()=>{setCurveMode(true);setView('3d');setMoodboard(false);goStep(3);};
  const selectPart=(id:string)=>{if(saving)return;setSelected(id);setFinishScope('element');setStep(3);};
  const paint=(patch:Pick<Partial<ObjectPart>,'color'|'finish'|'materialPreset'|'texture'>)=>commit(applyFinish(design,selected.id,finishScope,patch));
  const applyShape=(patch:Partial<ObjectPart>)=>{changePart({...patch,profileView:'front',upholstery:undefined});setView('3d');setMessage(ui('La forme de « {0} » est appliquée. Faites tourner le meuble pour la voir ; Annuler permet de revenir en arrière.', partLabel(selected)));};
  const stepInfo=WORKSHOP_STEPS[step-1];
  const colors=[['Lin','#dfd1b8'],['Crème','#f1ebdf'],['Vert sauge','#718570'],['Bleu profond','#355a74'],['Terracotta','#b86d50'],['Anthracite','#363d3e']] as const;

  return <MoodboardContext.Provider value={{design,selectedId:selected.id,select:selectPart,update:(id,patch)=>commit({...design,parts:design.parts.map(p=>p.id===id?{...p,...patch}:p)}),disabled:saving}}>
    <div className={styles.workshop} data-testid="object-workshop">
      <details className={styles.welcome}>
        <summary>{ui(fromPlans?'Comment transformer mes plans en objet ?':'Je débute · Comment créer mon premier objet ?')}</summary>
        <p>{ui(fromPlans?'Importez vos vues dans « Mes dimensions ». Tracez les contours à partir des cotes, puis assemblez et personnalisez vos éléments 3D.':'1. Choisissez un modèle. 2. Ajustez ses dimensions. 3. Sélectionnez une partie pour changer sa forme ou sa matière. 4. Enregistrez ou préparez votre rendu.')}</p>
        <div className={styles.actions}><button type="button" disabled={saving} onClick={openCurves}>{ui("Dessin libre & courbes")}</button><button type="button" disabled={saving} onClick={()=>{goStep(1);chooseTemplate('custom');}}>{ui("Créer un objet libre ↗")}</button></div>
      </details>
      {initialTool&&<div className={styles.entryHelp}><p>{ui(WORKSHOP_ENTRY_POINTS[initialTool])}</p><button type="button" disabled={saving} onClick={()=>goStep(1)}>{ui("Je débute : choisir mon modèle")}</button></div>}
      <div ref={editorTop} className={styles.editorTop}>
        <nav className={styles.stepper} aria-label={ui("Étapes de création")}>{WORKSHOP_STEPS.map((item,i)=><button type="button" key={item.title} disabled={saving} aria-current={step===i+1?'step':undefined} onClick={()=>goStep((i+1) as WorkshopStep)}><span>{i+1}</span><strong>{ui(item.title)}</strong></button>)}</nav>
      </div>
      <div className={styles.layout}>
        <section className={styles.stage} aria-label={ui("Votre meuble en direct")}>
          <div className={styles.previewHeading}><div><small>{ui("VOTRE CRÉATION EN DIRECT")}</small><h2>{designLabel}</h2></div><span className={styles.badge}>{design.parts.length}{ui(" éléments")}</span></div>
          <div className={styles.tabs} role="group" aria-label={ui("Vue de la création")}>{([['3d','Vue 3D'],['front','Face cotée'],['top','Dessus coté']] as const).map(([v,label])=><button type="button" key={v} disabled={saving} aria-pressed={view===v} onClick={()=>setView(v)}>{ui(label)}</button>)}<button type="button" disabled={saving||!valid.design} onClick={()=>{setBranding(b=>({...b,active:false}));setRenderOpen(true);}}>{ui("Rendu réaliste de cet objet")}</button><ProductVideoButton viewRef={renderView} name={designLabel} disabled={saving||!valid.design}/><button type="button" disabled={saving||!history.length} onClick={undo}>{ui("↶ Annuler")}</button><button type="button" disabled={saving||!future.length} onClick={redo}>{ui("↷ Rétablir")}</button></div>
          <div id="atelier-vue" className={moodboard&&step===3?styles.splitBoard:undefined}>{moodboard&&step===3&&<MoodboardPanel/>}<div ref={previewTop} className={`${styles.viewer} ${mockup?styles.transparent:''}`} data-testid="object-preview">{valid.design?<><div style={{position:'absolute',inset:0,height:'100%',visibility:view==='3d'?'visible':'hidden'}}><ObjectPreview selectedId={step===3?selected.id:undefined} renderViewRef={renderView} design={valid.design} onSelect={selectPart} captureRef={capture} mockup={mockup} branding={branding} onDecal={placeDecal}/></div>{view!=='3d'&&<DimensionDrawing design={valid.design} selected={selected.id} onSelect={selectPart} view={view}/>}</>:<p role="alert" className={styles.hint}>{ui(valid.error)}</p>}</div></div>
          <p className={styles.previewHint}>{ui(branding.active?'Cliquez sur la surface pour poser votre logo. Terminez la pose pour tourner la vue.':'Faites glisser pour tourner. Cliquez une partie du meuble pour la personnaliser.')}</p>
          <div className={styles.measurements}><span>{ui("Largeur ")}<strong>{rounded(bounds.width)}{ui(" cm")}</strong></span><span>{ui("Profondeur ")}<strong>{rounded(bounds.depth)}{ui(" cm")}</strong></span><span>{ui("Hauteur ")}<strong>{rounded(bounds.height)}{ui(" cm")}</strong></span></div>
          {step===3&&<p className={styles.selection}>{ui("Je personnalise : ")}<strong>{partLabel(selected)}</strong></p>}
        </section>
        <div className={styles.controls}>
          <section className={styles.panel} aria-labelledby="workshop-step-title">
            <p className={styles.counter}>{ui("ÉTAPE ")}{step}{ui(" SUR 4")}</p><h2 id="workshop-step-title">{ui(stepInfo.title)}</h2><p className={styles.hint}>{ui(stepInfo.instruction)}</p>
            {error&&<p role="alert" className={`${styles.status} ${styles.error}`}>{ui(error)}</p>}
            {message&&<p role="status" className={styles.status}>{ui(message)}</p>}
            <fieldset disabled={saving}>
              {step===1&&<>
                <WorkshopTemplateCards selected={template} disabled={saving} onChoose={chooseTemplate}/>
                {pendingTemplate&&<div className={styles.status} role="alert"><strong>{ui("Changer de modèle ?")}</strong><p>{ui("Le nouveau modèle remplacera la création affichée. Vos changements restent récupérables avec « Annuler ».")}</p><div className={styles.actions}><button type="button" className={styles.primary} onClick={()=>loadTemplate(pendingTemplate)}>{ui("Utiliser ")}{ui(TEMPLATES[pendingTemplate])}</button><button type="button" onClick={()=>setPendingTemplate(null)}>{ui("Garder ma création")}</button></div></div>}
                <p className={styles.hint}>{ui("Pour un premier essai, choisissez « Canapé » ou « Table ». Vous pourrez ajouter des formes personnelles ensuite.")}</p>
              </>}
              {step===2&&<div data-workshop="dimensions">
                <label>{ui("Nom de la création")}<input maxLength={120} value={design.name} onChange={e=>commit({...design,name:e.target.value})}/></label>
                <div className={styles.grid}>{number('Largeur','width',true)}{number('Profondeur','depth',true)}{number('Hauteur','height',true)}</div>
                <div className={styles.lesson}><strong>{ui("Comment lire ces mesures ?")}</strong><p>{ui("Largeur : de gauche à droite.")}<br/>{ui("Profondeur : de l’avant vers l’arrière.")}<br/>{ui("Hauteur : du sol jusqu’au point le plus haut.")}</p><p>{ui("Ces mesures ajustent le meuble entier. Par exemple, passez la largeur du canapé de 220 à 180 cm pour l’adapter à un petit salon.")}</p></div>
                <PlanReferenceEditor references={design.references??[]} part={selected} disabled={saving} onReferences={references=>commit({...design,references})} onCreate={(part,replace)=>{
                  if(!replace&&design.parts.length>=MAX_OBJECT_PARTS){setError('Vous avez atteint les 32 éléments.');return;}
                  const next=replace?{...design,parts:design.parts.map(p=>p.id===selected.id?part:p)}:{...design,parts:[...design.parts,{...part,x:bounds.min.x+bounds.width+5,y:0,z:0}]};
                  commit(next);setSelected(part.id);setView('3d');setMessage(ui('« {0} » est créé. Vous pouvez poursuivre avec une autre vue ou passer à Mon style pour l’assembler et le personnaliser.', part.name));
                }}/>
                <label>{ui("Catégorie")}<select aria-label={ui("Catégorie")} value={design.category} onChange={e=>commit({...design,category:e.target.value as ObjectDesign['category']})}>{['canape','fauteuil','table','chaise','luminaire','rangement','tapis','decoration','autre'].map(c=><option value={c} key={c}>{c==='autre'?ui('Autre objet'):CATALOG_PRODUCT_CATEGORY_LABELS[c as ObjectDesign['category']]}</option>)}</select></label>
              </div>}
              {step===3&&<>
                <label>{ui("Quelle partie souhaitez-vous personnaliser ?")}<select value={selected.id} onChange={e=>{setSelected(e.target.value);setFinishScope('element');}}>{design.parts.map((part,i)=><option key={part.id} value={part.id}>{i+1}. {partLabel(part)}</option>)}</select></label>
                <PartEditingPanel partLabel={partLabel} part={selected} canRemove={design.parts.length>1} canAdd={design.parts.length<MAX_OBJECT_PARTS} removed={removedParts.filter(item=>!design.parts.some(p=>p.id===item.part.id))} onChange={changePart} onRemove={removeSelected} onRestore={restorePart} onDuplicate={duplicateSelected} onPendant={addPendant}/>
                <div className={styles.tabs} role="group" aria-label={ui("Personnaliser mon objet")}><button type="button" aria-pressed={!curveMode} onClick={()=>setCurveMode(false)}>{ui("Couleurs & matières")}</button><button type="button" aria-pressed={curveMode} onClick={()=>{setCurveMode(true);setBranding(b=>({...b,active:false}));}}>{ui("Dessin & courbes")}</button></div>
                {curveMode&&<div className={styles.curvePanel}>
                  <label>{ui("Nom de l’élément")}<input maxLength={80} value={selected.name} onChange={e=>changePart({name:e.target.value})}/></label>
                  <div className={styles.grid}>{number('Largeur','width')}{number('Profondeur','depth')}{number('Hauteur','height')}</div>
                  <p className={styles.hint}>{ui("Pour un contour de face, la profondeur règle son épaisseur. Pour un profil tourné, largeur et profondeur règlent les diamètres.")}</p>
                  <SplineEditor initiallyOpen key={`${selected.id}:${selected.shape}:${JSON.stringify(selected.points)}`} part={selected} disabled={saving} onApply={applyShape}/>
                  <button type="button" className={styles.previewJump} onClick={()=>{setView('3d');previewTop.current?.scrollIntoView({block:'center',behavior:'instant'});}}>{ui("Voir ma forme en 3D ↑")}</button>
                  <div className={styles.actions}><button type="button" disabled={design.parts.length>=MAX_OBJECT_PARTS} onClick={()=>addPart('box')}>{ui("+ Dessiner un autre élément")}</button><button type="button" onClick={()=>setCurveMode(false)}>{ui("Choisir ses couleurs et matières →")}</button></div>
                  <p className={styles.hint}>{ui("Pour assembler plusieurs formes, réglez leurs positions dans « Assembler » ci-dessous. Chaque élément peut être redessiné séparément.")}</p>
                </div>}
                {!curveMode&&<><label>{ui("Appliquer les couleurs et matières à")}<select value={finishScope} onChange={e=>setFinishScope(e.target.value as FinishScope)}><option value="element">{ui("Cet élément seulement : ")}{partLabel(selected)}</option><option value="material">{ui("Toutes les parties en ")}{ui(FINISHES[selected.finish]).toLowerCase()}</option><option value="all">{ui("Tout le meuble")}</option></select></label>
                <h3>{ui("Une couleur à essayer")}</h3><div className={styles.colorChoices}>{colors.map(([label,color])=><button type="button" key={label} aria-label={ui("Couleur : {0}", ui(label))} aria-pressed={selected.color===color} onClick={()=>paint({color})}><span style={{background:color}}/>{ui(label)}</button>)}</div>
                <label>{ui("Ou choisir ma propre couleur")}<input aria-label={ui("Couleur de l’élément")} type="color" value={selected.color} onChange={e=>paint({color:e.target.value})}/></label>
                <div className={styles.upholsteryEditor}><label>{ui("Détails de sellerie")}<select aria-label={ui("Détails de sellerie")} value={selected.upholstery??'plain'} onChange={e=>changePart({upholstery:e.target.value==='plain'?undefined:e.target.value as ObjectPart['upholstery']})}><option value="plain">{ui("Surface lisse")}</option><option value="tufted">{ui("Chesterfield · capitonnage en losanges")}</option>{['box','rounded'].includes(selected.shape)&&<option value="stitched">{ui("Double surpiqûre · dessus")}</option>}</select></label>
                {selected.upholstery==='tufted'&&<><label>{ui("Surface à capitonner")}<select aria-label={ui("Surface à capitonner")} value={selected.upholsterySurface??'front'} onChange={e=>changePart({upholsterySurface:e.target.value as ObjectPart['upholsterySurface']})}><option value="front">{ui("Face avant · dossier")}</option><option value="top">{ui("Dessus · coussin, assise")}</option><option value="all">{ui("Tout autour · accoudoir roulé")}</option></select></label><label>{ui("Taille des losanges : ")}{selected.upholsterySize??18}{ui(" cm")}<input aria-label={ui("Taille des losanges en cm")} type="range" min={4} max={50} step={1} value={selected.upholsterySize??18} onChange={e=>changePart({upholsterySize:Number(e.target.value)})}/></label><p className={styles.hint}>{ui("Le capitonnage creuse cette pièce sans remplacer sa forme. Choisissez « Tout autour » pour un accoudoir arrondi.")}</p></>}
                </div>
                <h3>{ui("Une matière")}</h3><div className={styles.finishChoices}>{Object.entries(FINISHES).map(([key,label])=><button type="button" key={key} aria-pressed={selected.finish===key} onClick={()=>paint({finish:key as ObjectPart['finish']})}><span data-finish={key} aria-hidden="true"/>{ui(label)}</button>)}</div>
                <MaterialPresets part={selected} onChoose={paint}/>
                {['crystal','diamond'].includes(selected.finish)&&<p className={styles.hint}>{ui("Matière transparente et réfractive. Pour un aspect taillé, choisissez « Pierre facettée » dans les réglages de cette pièce, ou ajoutez une pampille.")}</p>}
                <button type="button" className={styles.previewJump} onClick={()=>{setView('3d');previewTop.current?.scrollIntoView({block:'center',behavior:'instant'});}}>{ui("Voir mon meuble en 3D ↑")}</button>
                <button type="button" className={styles.fullButton} aria-pressed={moodboard} onClick={()=>setMoodboard(!moodboard)}>{ui("Planche de couleurs + 3D")}</button>
                <p className={styles.hint}>{ui("La planche rassemble vos teintes, propose des harmonies et permet d’importer votre nuancier.")}</p>
                </>}
                <details className={styles.advanced} open={advanced} onToggle={e=>setAdvanced(e.currentTarget.open)}><summary>{ui("Assembler, croquis de référence & logos")}</summary><p className={styles.hint}>{ui("Ces outils modifient la partie sélectionnée : ")}<strong>{partLabel(selected)}</strong>{ui(". Pour débuter, les couleurs et matières ci-dessus suffisent.")}</p>
                  {!curveMode&&<><label>{ui("Nom de l’élément")}<input maxLength={80} value={selected.name} onChange={e=>changePart({name:e.target.value})}/></label>
                  <div className={styles.grid}>{number('Largeur','width')}{number('Profondeur','depth')}{number('Hauteur','height')}</div></>}
                  <details className={styles.details}><summary>{ui("Assembler : ajouter, déplacer ou retirer un volume")}</summary><p className={styles.hint}>{ui("Chaque meuble est un assemblage. Ajoutez un bloc pour une étagère, un cylindre pour un pied. Le nouveau volume apparaît à côté du meuble ; ses positions règlent son emplacement.")}</p><div className={styles.actions}>{(['box','rounded','cylinder','sphere'] as const).map(shape=><button type="button" key={shape} disabled={design.parts.length>=MAX_OBJECT_PARTS} onClick={()=>addPart(shape)}>+ {SHAPES[shape]}</button>)}</div><div className={styles.grid}>{number('Gauche','x')}{number('Bas','y')}{number('Arrière','z')}</div><p className={styles.hint}>{ui("Positions en cm : Gauche = décalage horizontal ; Bas = hauteur depuis le sol ; Arrière = profondeur dans le meuble.")}</p><div className={styles.actions}><button type="button" disabled={design.parts.length>=MAX_OBJECT_PARTS} onClick={duplicateSelected}>{ui("Dupliquer cet élément")}</button><button type="button" disabled={design.parts.length===1} onClick={removeSelected}>{ui("Retirer cet élément")}</button></div></details>
                  <details className={styles.details} data-workshop="sketch" onToggle={event=>setDrawing(event.currentTarget.open)}>
                    <summary>{ui("Mon croquis : tracer le contour d’une partie")}</summary><p className={styles.hint}>{ui("Exemple : dessiner un dossier original. Importez une vue de face, puis touchez au moins trois points autour de sa forme. Le contour remplacera ")}<strong>{partLabel(selected)}</strong>{ui(", avec les dimensions indiquées ci-dessus.")}</p>
                    <label>{ui("Votre croquis ou photo de face")}<input type="file" accept="image/png,image/jpeg,image/webp" onChange={e=>{const file=e.target.files?.[0];if(!file)return;if(!['image/png','image/jpeg','image/webp'].includes(file.type)||file.size>10*1024*1024){setError('Choisissez un JPG, PNG ou WebP de moins de 10 Mo.');return;}setImage(URL.createObjectURL(file));setPoints([]);}}/></label>
                    {drawing&&<svg className={styles.sketch} viewBox="0 0 1000 1000" role="img" aria-label={ui("Tracez le contour de face")} onPointerDown={e=>{if(saving||points.length>=64)return;e.preventDefault();const r=e.currentTarget.getBoundingClientRect();setPoints(p=>[...p,{x:Math.max(0,Math.min(1,(e.clientX-r.left)/r.width)),y:Math.max(0,Math.min(1,(e.clientY-r.top)/r.height))}]);}}>{image&&<image href={image} x="0" y="0" width="1000" height="1000" preserveAspectRatio="xMidYMid meet" opacity=".7"/>}{!image&&<text x="500" y="470" textAnchor="middle" fontSize="30" fill="#687b60">{ui("Touchez les coins de votre forme")}</text>}<polygon points={points.map(p=>`${p.x*1000},${p.y*1000}`).join(' ')} fill="#d9a45333" stroke="#31573d" strokeWidth="5"/>{points.map((p,i)=><g key={i}><circle cx={p.x*1000} cy={p.y*1000} r="10" fill="#294c34"/><text x={p.x*1000+15} y={p.y*1000-15} fontSize="27" fill="#203f2a">{i+1}</text></g>)}</svg>}
                    <div className={styles.actions}><button type="button" disabled={!points.length} onClick={()=>setPoints(p=>p.slice(0,-1))}>{ui("Retirer le dernier point")}</button><button type="button" disabled={!points.length} onClick={()=>setPoints([])}>{ui("Effacer le tracé")}</button></div><p className={styles.hint}>{contourProblem(points)??`${points.length} points · contour prêt.`}</p><button type="button" className={styles.primary} disabled={!!contourProblem(points)} onClick={()=>applyShape({shape:'contour',points:[...points]})}>{ui("Transformer ce contour en volume 3D")}</button>
                  </details>
                  <GraphicTools onCrop={id=>void cropGraphic(id)} initiallyOpen={initialTool==='motifs'} design={design} part={selected} onPart={changePart} onImport={file=>void addGraphic(file)} branding={branding} onBranding={tool=>{setBranding(tool);if(tool.active)setView('3d');}}/>
                </details>
              </>}
              {step===4&&<div id="atelier-livrables" data-workshop="save"><div className={styles.deliverable}><h3>{ui("Rendu de mon objet")}</h3><p>{ui("Créez une image studio ou calculez la lumière et les reflets sur votre GPU, directement depuis cette création.")}</p><button type="button" className={styles.primary} disabled={!valid.design} onClick={()=>setRenderOpen(true)}>{ui("Créer un rendu réaliste")}</button></div>
                <div className={styles.lesson}><strong>{design.name}</strong><p>{rounded(bounds.width)} × {rounded(bounds.depth)} × {rounded(bounds.height)} cm · {design.parts.length}{ui(" éléments")}</p><p>{ui("Relisez les dimensions et les finitions avant de partager votre création.")}</p></div>
                <div className={styles.deliverable}><h3>{ui("Retrouver mon meuble plus tard")}</h3><p>{ui("Conservez-le dans votre bibliothèque privée. Vous pourrez le modifier ou le placer dans un projet.")}</p><button type="button" className={styles.primary} disabled={!valid.design} onClick={save}>{saving?ui('Enregistrement…'):savedId?ui('Enregistrer les modifications'):ui('Enregistrer dans ma bibliothèque')}</button></div>
                <div className={styles.deliverable}><h3>{ui("Une image pour mon catalogue")}</h3><Link className="text-link" href="/bibliotheque/mockup">{ui("Intégrer un autre produit dans le Studio Mockup →")}</Link><p>{ui("Exportez la vue 3D actuelle. Le fond transparent permet de poser le meuble sur une page ou une présentation.")}</p><button type="button" aria-pressed={mockup} onClick={()=>{setMockup(!mockup);setView('3d');}}>{ui("Studio Mockup · fond transparent")}</button><button type="button" disabled={!valid.design} onClick={downloadImage}>{ui("Télécharger le PNG")}{mockup?ui(' transparent'):''}</button></div>
                <div className={styles.deliverable}><h3>{ui("Un document coté à partager")}</h3><p>{ui("Vues de face, de dessus et de côté, mesures, couleurs et matières dans un PDF vectoriel.")}</p><button type="button" disabled={!valid.design} onClick={downloadBlueprint}>{ui("Dossier PDF vectoriel · plans & couleurs")}</button></div>
                <div className={styles.deliverable}><h3>{ui("Mon objet pour un logiciel 3D")}</h3><p>{ui("Le GLB conserve le modèle, ses matières et les paramètres de l’atelier.")}</p><button type="button" disabled={!valid.design} onClick={download}>{ui("Télécharger le modèle 3D (.glb)")}</button></div>
                {savedId&&currentSaved&&<div className={styles.actions}><Link className={styles.link} href={`/bibliotheque/${savedId}`}>{ui("Ouvrir ma fiche produit ↗")}</Link><Link className={styles.link} href={`/projets/nouveau?type=photo&produits=${encodeURIComponent(savedId)}`}>{ui("Placer dans la photo d’un client ↗")}</Link><Link className={styles.link} href="/bibliotheque">{ui("Ajouter à un projet 3D ↗")}</Link></div>}
              </div>}
            </fieldset>
            <footer className={styles.stepActions}>{step>1&&<button type="button" disabled={saving} onClick={()=>goStep((step-1) as WorkshopStep)}>{ui("← Précédent")}</button>}{step<4&&<button type="button" className={styles.primary} disabled={saving||!!pendingTemplate||!valid.design} onClick={()=>goStep((step+1) as WorkshopStep)}>{ui(stepInfo.next)} →</button>}</footer>
          </section>
          <p className={styles.hint}>{ui("La maquette, les couleurs et les exports de cet atelier ne consomment aucun crédit IA. « Rendu réaliste de cet objet » prépare directement votre image, sans créer de projet.")}</p>
        </div>
      </div>
      {renderOpen&&<ProductRenderPanel viewRef={renderView} name={designLabel} onClose={()=>setRenderOpen(false)}/>}
    </div>
  </MoodboardContext.Provider>;
}
