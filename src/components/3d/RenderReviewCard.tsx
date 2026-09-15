"use client";
/* eslint-disable @next/next/no-img-element -- Authenticated comparison images and in-memory Studio captures must use their exact bytes. */
import { useState } from 'react';
import type { RenderMetadata } from '@/lib/render/render-store';
import { RENDER_REVIEW_CHECKS, renderReviewStatus, usableFaithfulRender } from '@/lib/render/render-review';
const labels:Record<string,string>={camera:'Caméra et cadrage',proportions:'Proportions et volumes',openings:'Portes et fenêtres',levels:'Niveaux',roof:'Toiture',objects:'Mobilier et objets choisis',materials:'Matériaux et textures',shadows:'Lumière et ombres',glazing:'Vitrage'};
export function RenderReviewCard({item,projectId,onChanged,onVideo,onDelete}:{item:RenderMetadata;projectId:string;onChanged:()=>void;onVideo?:()=>void;onDelete:()=>void}) {
 const [open,setOpen]=useState(false),[source,setSource]=useState<string|null>(null),[sourceHash,setSourceHash]=useState(''),[checks,setChecks]=useState<string[]>([]),[reason,setReason]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false);
 const status=renderReviewStatus(item),usable=usableFaithfulRender(item),url=`/api/projects/${projectId}/renders/${item.id}`,reviewUrl=url+'?review=1';
 const compare=async()=>{setOpen(true);setError('');if(!item.renderJobId){setError('Capture source indisponible : vous pouvez rejeter cette sortie, mais pas la valider.');return;}try{const r=await fetch(`/api/projects/${projectId}/renders/jobs/${item.renderJobId}`);if(!r.ok)throw Error();const data=await r.json();if(!data.source?.sourceRgb||data.sourceHash!==item.sourceHash)throw Error();setSource(data.source.sourceRgb);setSourceHash(data.sourceHash);}catch{setError('Capture source indisponible : validation impossible.');}};
 const decide=async(status:'accepted'|'rejected')=>{setBusy(true);setError('');try{const r=await fetch(url,{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({status,checks,reason,sourceHash})});const data=await r.json();if(!r.ok)throw Error(data.error??'Enregistrement impossible');setOpen(false);onChanged();}catch(e){setError(e instanceof Error?e.message:'Enregistrement impossible');}finally{setBusy(false);}};
 return <li className={`render-review-card review-${status}`} data-render-review={status}>
   
   <img src={reviewUrl} alt={`Sortie ${status==='accepted'?'validée':status==='rejected'?'rejetée':'en attente de vérification'}`} loading="lazy"/>
   <strong>{status==='accepted'?'Validée par comparaison utilisateur':status==='rejected'?'Rejetée — non utilisable comme rendu fidèle':'En attente — comparaison requise'}</strong>
   <p>{new Date(item.createdAt).toLocaleString('fr-FR')}{item.review?.reason?` · ${item.review.reason}`:''}</p>
   {item.review?.decidedAt&&<p>Décision enregistrée le {new Date(item.review.decidedAt).toLocaleString('fr-FR')}</p>}
   <button onClick={()=>void compare()}>Comparer et décider</button>
   {usable&&<div><a href={url} target="_blank" rel="noreferrer">Ouvrir</a> · <a href={url} download={`rendu-${item.id}.png`}>Télécharger</a>{onVideo&&<button onClick={onVideo}>Vidéo</button>}<button onClick={onDelete}>Supprimer ce rendu</button></div>}
   {open&&<div className="render-review-dialog" role="dialog" aria-modal="true" aria-label="Comparer la vue source et le résultat">
     <header><h2>Vérification de fidélité</h2><button disabled={busy} onClick={()=>setOpen(false)}>Fermer la comparaison</button></header>
     <p>Comparez le même bâtiment et les mêmes objets. Une décision ne valide pas les périmètres ou la toiture encore provisoires du modèle.</p>
     <div className="render-review-pair"><figure>{source?<>
       <img src={source} alt="Vue 3D source exacte"/></>:<p>Capture source indisponible</p>}<figcaption>Scène Studio source</figcaption></figure><figure>
       <img src={reviewUrl} alt="Image produite à comparer"/><figcaption>Image produite · {status==='rejected'?'rejetée':status==='pending'?'à vérifier':'validée par l’utilisateur'}</figcaption></figure></div>
     <fieldset><legend>Éléments vérifiés sans différence architecturale</legend>{RENDER_REVIEW_CHECKS.map(c=><label key={c}><input type="checkbox" checked={checks.includes(c)} onChange={e=>setChecks(e.target.checked?[...checks,c]:checks.filter(v=>v!==c))}/>{labels[c]}</label>)}</fieldset>
     <label>Raison de la décision<textarea aria-label="Raison de la décision" value={reason} maxLength={2000} onChange={e=>setReason(e.target.value)}/></label>
     {error&&<p role="alert">{error}</p>}
     <footer><button disabled={busy||reason.trim().length<3} onClick={()=>void decide('rejected')}>Rejeter et conserver la preuve</button><button disabled={busy||!source||checks.length!==RENDER_REVIEW_CHECKS.length||reason.trim().length<3||item.architectureValidation?.potentialVerdict==='REJECTED'||item.architectureValidation?.status==='unavailable'} onClick={()=>void decide('accepted')}>Valider cette comparaison</button></footer>
   </div>}
 </li>;
}
