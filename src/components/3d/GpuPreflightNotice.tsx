'use client';
import { useTranslations } from "@/components/i18n/LanguageProvider";

import {useEffect,useRef,useState} from 'react';
import type {GpuPreflight} from '@/lib/3d/pathtracing/preflight';
import type {PathSettings} from '@/lib/3d/pathtracing/policy';
import styles from './GpuPreflightNotice.module.css';

export type GpuCheck=(settings:PathSettings,signal:AbortSignal)=>Promise<GpuPreflight>;
export function useGpuPreflight(check:GpuCheck,settings:PathSettings,enabled=true){
 const {longEdge,samples}=settings;
 const callback=useRef(check);useEffect(()=>{callback.current=check;},[check]);
 const [revision,setRevision]=useState(0),[state,setState]=useState<{key:string;report?:GpuPreflight;error?:string}|null>(null);
 const key=`${enabled}:${longEdge}:${samples}:${revision}`;
 useEffect(()=>{
  if(!enabled)return;
  const controller=new AbortController();
  // Yield before the metadata-only check so the explanation can be painted first.
  const timer=setTimeout(()=>{void callback.current({longEdge,samples},controller.signal).then(report=>{
   if(!controller.signal.aborted)setState({key,report});
  }).catch(error=>{if(!controller.signal.aborted)setState({key,error:error instanceof Error?error.message:'Vérification indisponible.'});});},0);
  return()=>{clearTimeout(timer);controller.abort();};
 },[enabled,key,longEdge,samples]);
 const current=state?.key===key?state:null;
 return {report:current?.report,error:current?.error,busy:enabled&&!current,allowed:enabled&&current?.report?.allowed===true,retry:()=>setRevision(n=>n+1)};
}
export function GpuPreflightNotice({check,onFallback}:{check:ReturnType<typeof useGpuPreflight>;onFallback:()=>void}){
  const ui = useTranslations();
 return <section className={styles.notice} data-gpu-admission={check.busy?'checking':check.allowed?'allowed':'blocked'} aria-label={ui("Vérification avant le rendu GPU")}>
  <div role="status"><strong>{check.busy?ui('Vérification légère de votre appareil…'):check.allowed?ui('Vérification préalable terminée'):ui('Rendu GPU trop exigeant ou non vérifiable')}</strong>
   {check.busy?<p>{ui("Lecture des capacités et des ressources déjà chargées. Aucun test de charge ni calcul d’image.")}</p>:<>
    {check.report?.device.renderer&&<p className={styles.device}>{check.report.device.renderer}</p>}
    {check.error&&<p>{check.error}</p>}
    {check.report?.reasons.map(reason=><p key={reason}>{reason}</p>)}
    <p>{ui(check.allowed?'Les limites préalables sont respectées. Le rendu reste intensif ; lancez-le seulement quand vous êtes prêt.':'Le calcul intensif n’a pas été lancé. L’image rapide conserve votre modèle et demande moins de ressources.')}</p>
    {check.report?.cost&&<small>{Math.round(check.report.cost.triangles).toLocaleString('fr-FR')}{ui(" triangles · environ ")}{Math.ceil(check.report.cost.estimatedBytes/1024**2)}{ui(" Mio pour le calcul")}</small>}
   </>}
  </div>
  {!check.busy&&!check.allowed&&<div className={styles.actions}><button type="button" onClick={onFallback}>{ui("Choisir l’image rapide sans IA")}</button><button type="button" onClick={check.retry}>{ui("Vérifier à nouveau")}</button></div>}
  <small>{ui("Estimation de charge, pas une mesure de consommation électrique. Aucune génération IA automatique.")}</small>
 </section>;
}
