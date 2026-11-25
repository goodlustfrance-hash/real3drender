"use client";
import { useTranslations } from "@/components/i18n/LanguageProvider";

import type { Wall } from '@/types';
/** Illustrations of the existing parametric joinery, not a separate object catalogue. */
export function OpeningCatalog({walls,hostId,onHost,onAdd}:{walls:Wall[];hostId?:string;onHost:(wall:Wall)=>void;onAdd:(type:'door'|'window')=>void}) {
  const ui = useTranslations();

 return <details className="opening-catalog"><summary>{ui("Portes et fenêtres")}</summary>
  <label className="edit-field">{ui("Mur hôte")}<select aria-label={ui("Mur hôte de la nouvelle ouverture")} value={hostId??''} onChange={e=>{const w=walls.find(w=>w.id===e.target.value);if(w)onHost(w);}}><option value="">{ui("Mur proche de la pièce")}</option>{walls.map((w,i)=><option key={w.id} value={w.id}>{ui("Mur ")}{i+1}</option>)}</select></label>
  <div className="opening-catalog-grid">{(['door','window'] as const).map(type=><button key={type} onClick={()=>onAdd(type)}>
   <svg viewBox="0 0 120 120" aria-hidden="true"><rect width="120" height="120" fill="#ece9e3"/><rect x={type==='door'?30:12} y={type==='door'?8:25} width={type==='door'?60:96} height={type==='door'?104:70} fill={type==='door'?'#b48d64':'#a9ced7'} stroke="#677578" strokeWidth="5"/>{type==='door'?<path d="M75 65h10" stroke="#3d4548" strokeWidth="3"/>:<path d="M60 26v68" stroke="#677578" strokeWidth="4"/>}</svg>
   <strong>{ui(type==='door'?'Porte':'Fenêtre')}</strong><span>{ui(type==='door'?'90 × 210':'120 × 120')} {ui(" cm")}</span><span>{ui("Placer et régler")}</span>
  </button>)}</div>
 </details>;
}
