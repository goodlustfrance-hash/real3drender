"use client";
import { useTranslations } from "@/components/i18n/LanguageProvider";

/* eslint-disable @next/next/no-img-element -- Local SVG source previews must retain their original coordinate drawing. */
import { useState } from 'react';
type View={id:string;name:string;role:string;titles?:string[];preview:string|null};
/** Existing read-only CAD view endpoint. Loading evidence never recreates documents or levels. */
export function ReviewSourceViews({projectId}:{projectId:string}){
  const ui = useTranslations();

 const [views,setViews]=useState<View[]>([]),[selected,setSelected]=useState(''),[message,setMessage]=useState('');
 async function load(){
  setMessage('Lecture locale des vues source…');
  try{
   const response=await fetch(`/api/projects/${projectId}/documents`);if(!response.ok)throw new Error('Documents indisponibles');
   const data=await response.json() as {documents:Array<{id:string;isViewSource?:boolean;filename:string;sourceDocumentId?:string}>};
   const sources=data.documents.filter(d=>d.isViewSource || (!d.sourceDocumentId&&/\.(dwg|dxf)$/i.test(d.filename)));
   const collected:View[]=[];
   for(const doc of sources){const r=await fetch(`/api/projects/${projectId}/documents/${doc.id}/vues?annotations=1`);if(!r.ok)throw new Error('Vues source indisponibles');const p=await r.json();collected.push(...(p.views??[]));}
   setViews(collected);setSelected(collected.find(v=>v.role==='section')?.id??collected[0]?.id??'');setMessage(collected.length?'':'Aucune vue CAD disponible. Consultez le dossier Sources.');
  }catch(e){setMessage(e instanceof Error?e.message:'Lecture impossible');}
 }
 const view=views.find(v=>v.id===selected);
 return <details className="review-source-views"><summary>{ui("Coupes, façades et toiture du document")}</summary><p>{ui("Ces vues servent de preuve uniquement. Elles ne deviennent pas des murs ou des niveaux. Une altitude écrite doit être rattachée au bon ouvrage avant de la saisir.")}</p><button onClick={()=>void load()}>{ui("Afficher les vues source du dossier")}</button>{message&&<p role="status">{ui(message)}</p>}{!!views.length&&<label>{ui("Vue source à examiner")}<select value={selected} onChange={e=>setSelected(e.target.value)}>{views.map(v=><option key={v.id} value={v.id}>{v.name}</option>)}</select></label>}{view?.preview&&<><div style={{overflow:'auto',maxHeight:500}}><img src={view.preview} alt={ui("Dessin source : {0}", view.name)} style={{width:'100%',minWidth:650}}/></div><p>{ui(view.titles?.join(' · '))}</p><a href={view.preview} download={`source-real3drender-${view.id}.svg`}>{ui("Télécharger cette vue source pour l’examiner")}</a></>}</details>;
}
