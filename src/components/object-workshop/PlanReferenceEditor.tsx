'use client';
import { useTranslations } from "@/components/i18n/LanguageProvider";

import Image from 'next/image';
import {useEffect,useRef,useState} from 'react';
import {contourProblem,type ObjectPart,type Point2} from '@/lib/object-workshop/design';
import {PLAN_VIEWS,MAX_PLAN_REFERENCES,validatePlanReferences,type PlanReference,type PlanView} from '@/lib/object-workshop/plan-references';
import styles from './PlanReferenceEditor.module.css';
export function PlanReferenceEditor({references,part,disabled,onReferences,onCreate}:{references:PlanReference[];part:ObjectPart;disabled:boolean;onReferences:(r:PlanReference[])=>void;onCreate:(p:ObjectPart,replace:boolean)=>void}){
  const ui = useTranslations();
  const [active,setActive]=useState(references[0]?.id??''),[points,setPoints]=useState<Point2[]>([]),[name,setName]=useState('Mon élément'),[size,setSize]=useState({width:60,height:60,depth:5}),[replace,setReplace]=useState(true),[error,setError]=useState(''),[busy,setBusy]=useState(false);
  const request=useRef<AbortController|null>(null),fileInput=useRef<HTMLInputElement>(null);
  useEffect(()=>()=>request.current?.abort(),[]);
  const current=references.find(r=>r.id===active)??references[0],problem=contourProblem(points);
  async function upload(files:FileList|null){if(!files?.length||busy)return;setBusy(true);setError('');request.current?.abort();const controller=new AbortController();request.current=controller;
    try{const body=new FormData();for(const f of Array.from(files))body.append('files',f);const response=await fetch('/api/object-workshop/plans',{method:'POST',body,signal:AbortSignal.any([controller.signal,AbortSignal.timeout(60000)])});const data=await response.json();if(!response.ok)throw Error(data.error??'Lecture impossible.');const next=validatePlanReferences([...references,...data.references]);if(!controller.signal.aborted){onReferences(next);setActive(data.references[0].id);setPoints([]);}}
    catch(e){if(!controller.signal.aborted)setError(e instanceof Error?e.message:'Import impossible.');}finally{if(!controller.signal.aborted)setBusy(false);}
  }
  return <section className={styles.panel} aria-label={ui("Recréer depuis des plans cotés")}>
    <header><span>{ui("VOS PLANS → VOTRE OBJET")}</span><h3>{ui("Un dessin prend du volume.")}</h3><p>{ui("Réunissez les vues de face, de dessus et de côté. Tracez une partie, indiquez ses mesures, puis assemblez les volumes.")}</p></header>
    <div className={styles.steps}><span><b>1</b>{ui(" Importer les vues")}</span><span><b>2</b>{ui(" Tracer & mesurer")}</span><span><b>3</b>{ui(" Créer en 3D")}</span></div>
    <button type="button" disabled={disabled||busy||references.length>=MAX_PLAN_REFERENCES} className={styles.upload} onClick={()=>fileInput.current?.click()}>{ui("+ Ajouter un plan complet ou plusieurs vues")}</button>
    <input ref={fileInput} hidden type="file" multiple accept=".pdf,.png,.jpg,.jpeg,.webp" aria-label={ui("Importer mes plans cotés")} onChange={e=>{void upload(e.target.files);e.target.value='';}}/>
    <p className={styles.note}>{ui("PDF multipage, JPG, PNG, WebP · 12 pages maximum · 30 Mo par import. Les cotes sont saisies par vous ; les plans servent de référence, sans interprétation automatique.")}</p>
    {busy&&<p role="status">{ui("Préparation de vos vues…")}</p>}{error&&<p role="alert">{error}</p>}
    {!!references.length&&<><div className={styles.thumbnails}>{references.map(r=><button type="button" key={r.id} disabled={disabled||busy} aria-pressed={current?.id===r.id} onClick={()=>{setActive(r.id);setPoints([]);}}><Image unoptimized width={160} height={100} src={r.dataUrl} alt=""/><strong>{r.name}</strong><small>{PLAN_VIEWS[r.view]}</small></button>)}</div>
      <fieldset disabled={disabled||busy}>
        <label>{ui("Cette vue montre")}<select aria-label={ui("Orientation du plan")} value={current.view} onChange={e=>{onReferences(references.map(r=>r.id===current.id?{...r,view:e.target.value as PlanView}:r));setPoints([]);}}>{Object.entries(PLAN_VIEWS).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label>
        <p className={styles.note}>{ui("Cliquez autour du contour d’un seul élément, sans suivre les lignes de cotation. Un plan complet peut servir pour plusieurs tracés. Pour une courbe, rapprochez les points.")}</p>
        <svg className={styles.trace} viewBox="0 0 1000 1000" role="img" aria-label={ui("Plan à tracer : cliquez les coins de votre élément")} onPointerDown={e=>{if(disabled||busy||points.length>=64)return;e.preventDefault();const box=e.currentTarget.getBoundingClientRect();setPoints([...points,{x:Math.max(0,Math.min(1,(e.clientX-box.left)/box.width)),y:Math.max(0,Math.min(1,(e.clientY-box.top)/box.height))}]);}}>
          <image href={current.dataUrl} width="1000" height="1000" preserveAspectRatio="xMidYMid meet"/><polygon points={points.map(p=>`${p.x*1000},${p.y*1000}`).join(' ')} fill="#b9985b44" stroke="#294c3f" strokeWidth="4"/>{points.map((p,i)=><g key={i}><circle cx={p.x*1000} cy={p.y*1000} r="10" fill="#294c3f"/><text x={p.x*1000+14} y={p.y*1000-12} fontSize="26" fill="#173a29">{i+1}</text></g>)}
        </svg>
        <div className={styles.actions}><button type="button" disabled={!points.length} onClick={()=>setPoints(points.slice(0,-1))}>{ui("↶ Dernier point")}</button><button type="button" disabled={!points.length} onClick={()=>setPoints([])}>{ui("Recommencer le tracé")}</button><button type="button" onClick={()=>{onReferences(references.filter(r=>r.id!==current.id));setPoints([]);}}>{ui("Retirer cette vue")}</button></div>
        <label>{ui("Nom de cet élément")}<input maxLength={80} value={name} onChange={e=>setName(e.target.value)}/></label>
        <div className={styles.fields}>{(['width','height','depth'] as const).map((key,i)=><label key={key}>{['Largeur (cm)','Hauteur (cm)','Profondeur (cm)'][i]}<input type="number" min="0.1" max="2000" step="0.1" value={size[key]} onChange={e=>setSize({...size,[key]:e.target.valueAsNumber})}/></label>)}</div>
        <p className={styles.note}>{current.view==='front'?ui('Face : la profondeur donne l’épaisseur du volume.'):current.view==='top'?ui('Dessus : la hauteur donne l’épaisseur du volume.'):ui('Côté : la largeur donne l’épaisseur du volume.')}{ui(" Recopiez les dimensions de la partie tracée, en centimètres.")}</p>
        <label>{ui("Créer ce volume")}<select value={replace?'replace':'add'} onChange={e=>setReplace(e.target.value==='replace')}><option value="replace">{ui("À la place de : ")}{part.name}</option><option value="add">{ui("Comme nouvel élément à assembler")}</option></select></label>
        <p className={styles.note}>{problem??`${points.length} points · contour fermé prêt à être créé.`}</p>
        <button type="button" className={styles.primary} disabled={!!problem||!name.trim()||Object.values(size).some(n=>!Number.isFinite(n)||n<.1||n>2000)} onClick={()=>{onCreate({...part,id:replace?part.id:crypto.randomUUID(),name:name.trim(),shape:'contour',profileView:current.view,points:[...points],...size,texture:undefined,decals:undefined},replace);setPoints([]);}}>{ui("Créer ce volume en 3D →")}</button>
      </fieldset>
    </>}
    <details><summary>{ui("Comment reconstituer un meuble complet ?")}</summary><p>{ui("Exemple d’une table : tracez le plateau sur la vue de dessus, saisissez sa largeur, sa profondeur et son épaisseur. Créez ensuite les pieds à partir d’une autre vue ou ajoutez des cylindres dans « Mon style → Assembler ».")}</p><p>{ui("Les vues ne sont pas fusionnées automatiquement. Chaque tracé crée un volume aux dimensions saisies. Les aperçus des plans sont conservés avec votre objet enregistré.")}</p></details>
  </section>;
}
