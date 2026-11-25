'use client';
import { useTranslations } from "@/components/i18n/LanguageProvider";

import {useState} from 'react';
import type {KeyCheckResult,SavedKeyChoice} from '@/lib/ai-guard/saved-key-check';
import styles from './AiConnectionCheck.module.css';

export function AiConnectionCheck({choice,endpoint='/api/account/api-keys/check',label='Tester la clé utilisée'}:{choice:SavedKeyChoice;endpoint?:string;label?:string}){
  const ui = useTranslations();
  const key=JSON.stringify([endpoint,choice]);
  const [state,setState]=useState<{key:string;busy:boolean;result?:KeyCheckResult;error?:string}|null>(null);
  const current=state?.key===key?state:null;
  async function check(){
    setState({key,busy:true});
    try{
      const response=await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(choice),signal:AbortSignal.timeout(60_000)});
      const result=await response.json();
      if(!response.ok)throw Error(result.error||'Vérification indisponible.');
      setState({key,busy:false,result});
    }catch(error){setState({key,busy:false,error:error instanceof Error?error.message:'Vérification indisponible.'});}
  }
  return <div className={styles.check}>
    <button type="button" className="button button-secondary" disabled={state?.busy} onClick={()=>void check()}>{state?.busy?ui('Vérification de la connexion…'):ui(label)}</button>
    <small>{ui("Aucune génération ni crédit consommé.")}</small>
    {(current?.result||current?.error)&&<div role="status" className={styles.result} data-ok={current.result?.ok||false}>
      <strong>{current.error?ui('Test interrompu'):current.result?.ok?ui('Connexion acceptée'):ui('Connexion à vérifier')}</strong>
      <p>{ui(current.error||current.result?.message)}</p>
      {current.result?.provider&&<p>{current.result.provider}{ui(" · clé ")}{ui(current.result.source==='personal'?'personnelle':'de l’application')}{current.result.model?` · ${current.result.model}`:''}</p>}
      {current.result?.modelStatus==='listed'&&<p>{ui("Modèle présent dans le catalogue. Son accès payant et le solde restent à vérifier chez le fournisseur.")}</p>}
      {current.result?.modelStatus==='unconfirmed'&&<p>{ui("Clé acceptée, mais ce modèle n’a pas pu être confirmé dans le catalogue. Vérifiez son identifiant avant de produire.")}</p>}
      {current.result&&<small>{ui("Vérifié le ")}{new Date(current.result.checkedAt).toLocaleString(ui.formatLocale)}{ui(". Ce test ne garantit pas une génération.")}</small>}
    </div>}
  </div>;
}
const usages: Array<{id:SavedKeyChoice['capability'];label:string}>=[{id:'image-render',label:'Rendu photo'},{id:'photo-redesign',label:'Photo Studio'},{id:'video-generation',label:'Vidéo'},{id:'plan-analysis',label:'Analyse de plan'},{id:'design-suggestion',label:'Imagine'}];
export function AiConnectionPanel(){
  const ui = useTranslations();
  const [source,setSource]=useState<SavedKeyChoice['source']>('credits');
  return <details className={styles.panel}><summary><span>{ui("Mes connexions IA")}</span><small>{ui("Vérifier les clés avant de créer")}</small></summary>
    <p>{ui("Testez la clé déjà enregistrée, sans la ressaisir. La clé de l’application est gérée par l’administrateur ; votre clé personnelle appartient à votre compte.")}</p>
    <label>{ui("Clé à vérifier")}<select aria-label={ui("Clé à vérifier")} value={source} onChange={e=>setSource(e.target.value as SavedKeyChoice['source'])}><option value="credits">{ui("Application · crédits Real3DRender")}</option><option value="personal">{ui("Ma clé personnelle")}</option></select></label>
    <div className={styles.grid}>{usages.map(usage=><article key={usage.id}><h3>{ui(usage.label)}</h3><AiConnectionCheck choice={{capability:usage.id,source}} label={`Tester ${ui(usage.label)}`}/></article>)}</div>
    <a href="/parametres?tab=ia">{ui("Gérer mes clés API →")}</a>
  </details>;
}
