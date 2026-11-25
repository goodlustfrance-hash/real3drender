"use client";
import { useTranslations } from "@/components/i18n/LanguageProvider";

import {useState} from 'react';
import type {ProjectPlan} from '@/types';
import type {SceneEditOperation} from '@/lib/3d/types';
import {roomAddition} from '@/lib/3d/room-addition';
import {convertUnit} from '@/lib/3d/coordinates';
export function AddDimensionedRoom({plan,levelId,onCommit}:{plan:ProjectPlan;levelId:string;onCommit:(operation:SceneEditOperation)=>boolean}) {
  const ui = useTranslations();

 const [error,setError]=useState(''),[created,setCreated]=useState(false);
 const x=Math.max(0,...plan.walls.filter(w=>!w.levelId||w.levelId===levelId).flatMap(w=>[convertUnit(w.start.x,plan.unit,'m'),convertUnit(w.end.x,plan.unit,'m')]))+1;
 return <details><summary>{ui("Créer une pièce cotée dans ce projet")}</summary><p>{ui("Nouvelle pièce rectangulaire dans un espace libre du niveau. Les murs existants restent fixes. Pour aménager à l’intérieur du bâtiment, sélectionnez sa pièce ou délimitez une zone.")}</p>
 <form onSubmit={e=>{e.preventDefault();const f=new FormData(e.currentTarget);try{const op=roomAddition(plan,levelId,{name:String(f.get('name')),width:Number(f.get('width')),length:Number(f.get('length')),height:Number(f.get('height')),thickness:Number(f.get('thickness')),x:Number(f.get('x')),y:Number(f.get('y'))},`zone-${crypto.randomUUID()}`);if(onCommit(op)){setError('');setCreated(true);}}catch(e){setError(e instanceof Error?e.message:'Création impossible.');}}}>
 <label>{ui("Nom de la nouvelle pièce")}<input name="name" required maxLength={120} defaultValue="Pièce cotée"/></label>
 {([{key:'width',label:'Largeur intérieure',value:4,min:1,max:50},{key:'length',label:'Longueur intérieure',value:3.2,min:1,max:50},{key:'height',label:'Hauteur des murs',value:2.6,min:2,max:10},{key:'thickness',label:'Épaisseur des murs',value:.2,min:.05,max:1},{key:'x',label:'Position X dans le plan',value:x,min:-1000,max:1000},{key:'y',label:'Position Y dans le plan',value:0,min:-1000,max:1000}]).map(f=><label key={f.key}>{ui(f.label)} (m)<input name={f.key} type="number" step=".01" required min={f.min} max={f.max} defaultValue={f.value}/></label>)}
 <p>{ui("La nouvelle pièce est une conception utilisateur. Son raccord et sa couverture restent à définir avec les outils de structure.")}</p>
 <button type="submit">{ui("Créer la pièce dans ce projet")}</button>{error&&<p role="alert">{ui(error)}</p>}{created&&<p role="status">{ui("Pièce ajoutée. Sélectionnez-la dans « Pièce à aménager ». Annuler retire cet ajout en une action.")}</p>}
 </form></details>;
}
