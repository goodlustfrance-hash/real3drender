'use client';
import { useTranslations } from "@/components/i18n/LanguageProvider";

import { VideoFromImage } from '@/components/video/VideoFromImage';
import { useEffect, useRef, useState } from 'react';
import Image from 'next/image';
import { AiChoice, type AiChoiceValue } from '@/components/ai/AiChoice';
import { OperationProgress } from '@/components/ui/OperationProgress';
import styles from './ProductRenderPanel.module.css';

interface Frame {image:string;width:number;height:number}
export function ProductAiRender({capture,name,onBusy}:{capture:()=>Promise<Frame>;name:string;onBusy:(value:boolean)=>void}){
  const ui = useTranslations();
  const [ai,setAi]=useState<AiChoiceValue>({source:'credits',provider:'openrouter',model:''});
  const [unavailable,setUnavailable]=useState<string|null>('Vérification des IA…'),[prompt,setPrompt]=useState<string>(() => ui('Photographie de catalogue premium, matières réalistes, lumière douce et ombres naturelles. Conserver le meuble entier, ses couleurs et son logo.'));
  const [base,setBase]=useState<Frame|null>(null),[result,setResult]=useState<(Frame&{source:'personal'|'platform';model:string;provider:string})|null>(null);
  const [busy,setBusy]=useState(false),[error,setError]=useState('');
  const controller=useRef<AbortController|null>(null),preparing=useRef(false);
  const progressRef=useRef<HTMLDivElement>(null);
  useEffect(()=>()=>controller.current?.abort(),[]);
  useEffect(()=>{if(busy)progressRef.current?.scrollIntoView({block:'nearest',behavior:'auto'});},[busy]);
  async function prepare(){
    if(preparing.current||controller.current)return;preparing.current=true;setBusy(true);onBusy(true);setError('');setResult(null);
    try{setBase(await capture());}catch(failure){setError(failure instanceof Error?failure.message:'Capture impossible.');}
    finally{preparing.current=false;setBusy(false);onBusy(false);}
  }
  async function generate(){
    if(!base||unavailable||controller.current)return;
    const job=new AbortController();controller.current=job;setBusy(true);onBusy(true);setError('');
    try{
      const response=await fetch('/api/objects/render',{method:'POST',headers:{'Content-Type':'application/json'},signal:AbortSignal.any([job.signal,AbortSignal.timeout(120_000)]),body:JSON.stringify({...ai,image:base.image,prompt,confirmed:true,requestId:crypto.randomUUID()})});
      const data=await response.json();if(!response.ok)throw Error(data.error||'La génération a échoué.');
      if(!job.signal.aborted){setResult(data);setBase(null);}
    }catch(failure){if(!job.signal.aborted)setError(failure instanceof Error?failure.message:'La génération a échoué.');}
    finally{controller.current=null;setBusy(false);onBusy(false);}
  }
  return <section aria-label={ui("Rendu objet avec IA")} aria-busy={busy}>
    <p>{ui("Choisissez une IA disponible avec vos clés enregistrées ou les crédits Real3DRender. Vous vérifierez la capture avant de confirmer l’appel.")}</p>
    <fieldset disabled={busy}>
      <AiChoice capability="image-render" task="render-product" mode="pro" value={ai} onChange={value=>{setAi(value);setBase(null);}} onAvailabilityChange={setUnavailable} resultSource={result?.source}/>
      <label>{ui("Votre consigne pour l’objet")}<textarea rows={3} maxLength={4000} value={prompt} onChange={e=>{setPrompt(e.target.value);setBase(null);}}/></label>
    </fieldset>
    {error&&<p role="alert" className={styles.error}>{ui(error)}</p>}
    {base&&<div className={styles.confirmation}><h3>{ui("Voici l’image qui sera envoyée")}</h3><Image src={base.image} alt={ui("Maquette entière préparée pour le rendu IA")} width={base.width} height={base.height} unoptimized style={{width:'100%',height:'auto',maxHeight:280,objectFit:'contain'}}/><p>{ui("Fournisseur : ")}<strong>{ai.provider}</strong>{ui(" · Modèle : ")}<strong>{ai.model}</strong><br/>{ui(ai.source==='personal'?'Votre compte fournisseur sera facturé selon ses tarifs.':'Les crédits affichés ci-dessus s’appliquent à cette génération.')}</p><button type="button" className={styles.primary} disabled={busy||!!unavailable} onClick={()=>void generate()}>{ui(busy?'Création de votre proposition IA…':'Confirmer et générer avec cette IA')}</button></div>}
    {busy&&<div ref={progressRef} className={styles.aiProgress}><OperationProgress
      label={ui(base?'Création de votre proposition IA…':'Préparation de la capture…')}
      steps={[]}
      note={base?'L’IA traite votre image. Gardez cette fenêtre ouverte : le résultat apparaîtra ici. Un appel accepté par le fournisseur peut rester facturé si vous fermez la fenêtre.':'Capture de votre objet en cours. Aucun appel IA à cette étape.'}
    /></div>}
    {result&&<figure><Image src={result.image} alt={ui("Proposition photoréaliste produite par l’IA choisie")} width={result.width} height={result.height} unoptimized/><figcaption>{ui("Proposition IA · ")}{result.provider} · {result.model}{ui(". Vérifiez les formes et le logo avant de la remettre à votre client.")}</figcaption><a className={styles.primary} href={result.image} download={`${name.replace(/[^\p{L}\p{N} -]/gu,'').slice(0,65)||'objet'}-real3drender-ia.png`}>{ui("Télécharger le rendu IA PNG ↓")}</a><VideoFromImage name={name} capture={async()=>({image:result.image})} label={ui("Animer ce rendu IA en vidéo")}/></figure>}
    {!base&&<button type="button" className={styles.primary} disabled={busy||!!unavailable} onClick={()=>void prepare()}>{ui(result?'Préparer une autre proposition':'Préparer mon rendu IA')}</button>}
    {unavailable&&<p role="status" className={styles.hint}>{ui(unavailable)}</p>}
  </section>;
}
