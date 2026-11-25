"use client";
import { useTranslations } from "@/components/i18n/LanguageProvider";

import { useState } from 'react';
import type { Coordinate, ProjectPlan } from '@/types';
import type { FurnishingZone } from '@/lib/3d/furnishing-zones';
import { validFurnishingZone } from '@/lib/3d/furnishing-zones';

/** Same plan-space point editing as BoundaryReviewEditor; this layer never authors masonry. */
export function FurnishingZoneEditor({plan,levelId,onSave}:{plan:ProjectPlan;levelId:string;onSave:(zone:FurnishingZone)=>boolean}) {
  const ui = useTranslations();

  const [points,setPoints]=useState<Coordinate[]>([]),[name,setName]=useState('Ma zone'),[error,setError]=useState('');
  const walls=plan.walls.filter(w=>!w.levelId||w.levelId===levelId), corners=walls.flatMap(w=>[w.start,w.end]);
  const all=[...corners,...points];
  const minX=Math.min(0,...all.map(p=>p.x)),minY=Math.min(0,...all.map(p=>p.y)),width=Math.max(5,...all.map(p=>p.x))-minX,height=Math.max(5,...all.map(p=>p.y))-minY;
  return <details><summary>{ui("Délimiter une zone non reconnue")}</summary><p>{ui("Cliquez les sommets dans l’ordre, ou réglez leurs coordonnées. La fermeture relie le dernier point au premier. Aucun mur ne sera créé.")}</p>
    <label>{ui("Nom de la zone")}<input value={name} onChange={e=>setName(e.target.value)} maxLength={120}/></label>
    <svg aria-label={ui("Dessiner la zone aménageable")} viewBox={`${minX} ${minY} ${width} ${height}`} preserveAspectRatio="none" style={{width:'100%',height:160,background:'#f4f5f7',cursor:'crosshair'}} onClick={e=>{const r=e.currentTarget.getBoundingClientRect();const raw={x:minX+(e.clientX-r.left)/r.width*width,y:minY+(e.clientY-r.top)/r.height*height};const snap=corners.find(p=>Math.hypot(p.x-raw.x,p.y-raw.y)<width*.025);setPoints([...points,snap??{x:Math.round(raw.x*100)/100,y:Math.round(raw.y*100)/100}]);}}>
      {walls.map(w=><line key={w.id} x1={w.start.x} y1={w.start.y} x2={w.end.x} y2={w.end.y} stroke="#697789" strokeWidth={width/120}/>)}
      <polygon points={points.map(p=>`${p.x},${p.y}`).join(' ')} stroke="#245fd1" strokeWidth={width/150} fill="#245fd133"/>
      {points.map((p,i)=><circle key={i} cx={p.x} cy={p.y} r={width/90} fill="#245fd1"/>)}
    </svg>
    {points.map((p,i)=><div key={i} style={{display:'flex',gap:4}}>{(['x','y'] as const).map(axis=><label key={axis}>{i+1} {ui(axis)} ({ui(plan.unit)})<input aria-label={ui("Sommet {0} {1}", i+1, axis)} style={{width:95}} type="number" step=".01" value={p[axis]} onChange={e=>setPoints(points.map((q,j)=>j===i?{...q,[axis]:Number(e.target.value)}:q))}/></label>)}</div>)}
    <button onClick={()=>setPoints([...points,{x:minX+width/2,y:minY+height/2}])}>{ui("Ajouter un sommet")}</button><button onClick={()=>setPoints(points.slice(0,-1))}>{ui("Retirer le dernier sommet")}</button>
    <button onClick={()=>{const zone={id:`zone-${crypto.randomUUID()}`,name,levelId,polygon:points};if(!validFurnishingZone(zone)){setError('Contour invalide : au moins trois sommets distincts, sans croisement.');return;}if(onSave(zone)){setPoints([]);setError('');}}}>{ui("Créer la zone aménageable")}</button>{error&&<p role="alert">{ui(error)}</p>}
  </details>;
}
