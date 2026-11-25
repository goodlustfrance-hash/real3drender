'use client';
import { useTranslations } from "@/components/i18n/LanguageProvider";

import { useState,useEffect } from 'react';
import type { ProjectPlan } from '@/types';
import { resolvedPlanElements } from '@/lib/architecture/resolved-plan-elements';
import { resolutionCandidates } from '@/lib/architecture/user-resolution';
export function ArchitecturalResolutionPanel({plan,projectId,onResolved}:{plan:ProjectPlan;projectId:string;onResolved:(p:ProjectPlan)=>void}) {
  const ui = useTranslations();

 const pending=resolvedPlanElements(plan).filter(e=>e.status==='requires_user_resolution'||(e.status==='unresolved'&&!!e.geometry&&!Number.isFinite(e.dimensions.elevation)));
 const [selected,setSelected]=useState(''),[hostId,setHostId]=useState(''),[z,setZ]=useState(''),[confirmed,setConfirmed]=useState(false),[error,setError]=useState(''),[saving,setSaving]=useState(false);
 const [newHost,setNewHost]=useState({x:'',y:'',width:'',length:'',thickness:''});
 const element=pending.find(e=>e.id===selected)??pending[0];
 const candidates=element?resolutionCandidates(plan,element):[],candidate=candidates.find(c=>c.host.id===hostId);
 useEffect(()=>{
  const x=Number(newHost.x),y=Number(newHost.y),width=Number(newHost.width),length=Number(newHost.length);
  const polygon=hostId==='new'&&width>0&&length>0?[{x,y},{x:x+width,y},{x:x+width,y:y+length},{x,y:y+length}]:candidate?.host.geometry?.footprint;
  const elevation=z!==''&&Number.isFinite(Number(z))?Number(z):candidate?.host.dimensions.elevation;
  window.dispatchEvent(new CustomEvent('architecture-resolution-preview',{detail:polygon&&element?.geometry&&elevation!==undefined?{footprint:element.geometry.footprint,host:polygon,z:elevation}:null}));
  return()=>{window.dispatchEvent(new CustomEvent('architecture-resolution-preview',{detail:null}));};
 },[hostId,element?.id,z,newHost]);
 if(!element)return null;
 return <section aria-label={ui("Résolution architecturale")} className="source-issue architectural-resolution"><strong>{ui("Élément à résoudre : ")}{ui(element.label)}</strong>
 <p>{ui(element.reason)}</p><label>{ui("Élément")}<select aria-label={ui("Élément à résoudre")} value={element.id} onChange={e=>{setSelected(e.target.value);setHostId('');setZ('');setConfirmed(false);}}>{pending.map(e=><option key={e.id} value={e.id}>{ui(e.label)}</option>)}</select></label>
 <label>{ui("Surface porteuse")}<select aria-label={ui("Surface porteuse")} value={hostId} onChange={e=>{setHostId(e.target.value);if(e.target.value==='new'&&element.geometry){const xs=element.geometry.footprint.map(p=>p.x),ys=element.geometry.footprint.map(p=>p.y);setNewHost({x:String(Math.min(...xs)),y:String(Math.min(...ys)),width:String(Math.max(...xs)-Math.min(...xs)),length:String(Math.max(...ys)-Math.min(...ys)),thickness:''});}const c=candidates.find(c=>c.host.id===e.target.value);setZ(c?String(c.host.dimensions.elevation):'');setConfirmed(false);}}><option value="">{ui("Choisir un support")}</option><option value="new">{ui("Définir une surface porteuse utilisateur")}</option>{candidates.map(c=><option key={c.host.id} value={c.host.id} >{ui(c.host.label)} · {ui(c.sameLevel?'même niveau':'autre niveau')} · Z {c.host.dimensions.elevation} m{ui(!c.contains?' — hors emprise':'')}</option>)}</select></label>
 {hostId==='new'&&<fieldset><legend>{ui("Surface utilisateur — aucune mesure PDF ajoutée")}</legend><p>{ui("L’emprise initialement proposée encadre l’élément. Corrigez-la pour définir le support réel. L’épaisseur et l’altitude doivent être saisies.")}</p>{(['x','y','width','length','thickness'] as const).map(key=><label key={key}>{ui({x:'Origine X',y:'Origine Y',width:'Largeur',length:'Longueur',thickness:'Épaisseur'}[key])} (m)<input type="number" step="0.01" value={newHost[key]} onChange={e=>{setNewHost(v=>({...v,[key]:e.target.value}));setConfirmed(false);}}/></label>)}</fieldset>}
 {candidate&&<p>{ui("Provenance du support : ")}{ui(candidate.host.sourceRefs.map(s=>`${s.label}, p.${s.page}`).join(' ; '))}</p>}
 {hostId!=='new'&&!candidates.some(c=>c.contains)&&<p>{ui("Aucun support documenté ne couvre cette emprise. Une surface porteuse doit être qualifiée avant confirmation.")}</p>}
 <label>{ui("Altitude confirmée (m)")}<input type="number" step="0.01" value={z} onChange={e=>{setZ(e.target.value);setConfirmed(false);}}/></label>
 <label><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/>{ui("Je confirme ce support et cette altitude. Une correction d’altitude déplacera aussi la surface porteuse. Toute nouvelle surface saisie est une donnée utilisateur. Cette décision sera conservée comme confirmation utilisateur.")}</label>
 <button disabled={saving||(hostId==='new'?Object.values(newHost).some(v=>v===''||!Number.isFinite(Number(v))):!candidate?.contains)||!confirmed||z===''||!Number.isFinite(Number(z))} onClick={async()=>{setSaving(true);setError('');try{const response=await fetch(`/api/projects/${projectId}/architectural-resolution`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({elementId:element.id,hostId,...(hostId==='new'?{newHost:Object.fromEntries(Object.entries(newHost).map(([k,v])=>[k,Number(v)]))}:{}),elevation:Number(z),confirmed,expectedElement:JSON.stringify(plan.canonicalArchitecture!.elements.find(e=>e.id===element.id))})});const data=await response.json();if(!response.ok)throw Error(data.error==='STALE_ELEMENT'?'Le projet a changé. Rechargez avant de confirmer.':data.error==='HOST_DOES_NOT_SUPPORT_FOOTPRINT'?'Le support ne couvre pas l’emprise de cet élément.':'La résolution n’a pas été enregistrée.');onResolved(data.plan);setConfirmed(false);}catch(e){setError(e instanceof Error?e.message:'Enregistrement impossible');}finally{setSaving(false);}}}>{ui("Confirmer la résolution")}</button>{error&&<p role="alert">{ui(error)}</p>}</section>;
}
