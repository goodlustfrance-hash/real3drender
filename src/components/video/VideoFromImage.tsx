'use client';
import { useTranslations } from "@/components/i18n/LanguageProvider";

import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { VideoCreatePanel } from './VideoCreatePanel';
import { readVideoImage } from './video-upload';
import styles from './VideoFromImage.module.css';

/** Reuses the owned-project video pipeline. Opening never submits an AI generation. */
export function VideoFromImage({name,capture,projectId,disabled=false,label='Créer une vidéo',className}: {
  name:string; capture:()=>Promise<{image:string}>; projectId?:string; disabled?:boolean; label?:string; className?:string;
}) {
  const ui = useTranslations();
  const [workspace,setWorkspace]=useState<{id:string;image:string}|null>(null),[open,setOpen]=useState(false);
  const [busy,setBusy]=useState(false),[error,setError]=useState('');
  const active=useRef<AbortController|null>(null),draft=useRef<{id:string;image:string}|null>(null);
  const dialog=useRef<HTMLDialogElement>(null);
  useEffect(()=>()=>active.current?.abort(),[]);
  useEffect(()=>{if(open)dialog.current?.showModal();else dialog.current?.close();},[open]);
  async function prepare(){
    if(active.current)return;
    const controller=new AbortController();active.current=controller;setBusy(true);setError('');
    const signal=AbortSignal.any([controller.signal,AbortSignal.timeout(40_000)]);
    try {
      const frame=await capture();signal.throwIfAborted();
      const blob=await (await fetch(frame.image,{signal})).blob();
      const prepared=await readVideoImage(new File([blob],`${name}.png`,{type:blob.type}));
      signal.throwIfAborted();
      let id=projectId;
      if(!id){
        // Keep an interrupted draft for retry; never change an existing workshop project.
        if(draft.current?.image!==prepared.image){
          const response=await fetch('/api/projects',{method:'POST',signal,headers:{'Content-Type':'application/json'},body:JSON.stringify({name:`Vidéo — ${name}`.slice(0,120),sourceType:'photo'})});
          const payload=await response.json();
          if(!response.ok||!payload.project?.id)throw Error(payload.error||'Impossible de préparer le projet vidéo.');
          draft.current={id:payload.project.id,image:prepared.image};
        }
        id=draft.current!.id;
        if(workspace?.id!==id){
          const response=await fetch(`/api/projects/${encodeURIComponent(id!)}/photo`,{method:'PUT',signal,headers:{'Content-Type':'application/json'},body:JSON.stringify({photo:prepared.image})});
          const payload=await response.json();
          // The prior upload may have succeeded while its response was interrupted.
          if(!response.ok&&response.status!==409)throw Error(payload.error||'Impossible de conserver votre image de départ.');
        }
      }
      signal.throwIfAborted();setWorkspace({id:id!,image:prepared.image});setOpen(true);
    }catch(failure){if(!controller.signal.aborted)setError(failure instanceof Error?failure.message:'La préparation de la vidéo a échoué.');}
    finally{if(active.current===controller){active.current=null;setBusy(false);}}
  }
  return <>
    <button type="button" className={className} disabled={disabled||busy} onClick={()=>void prepare()}>{busy?ui('Préparation de votre vidéo…'):ui(label)}</button>
    {error&&<p role="alert">{ui(error)}</p>}
    {open&&workspace&&createPortal(<dialog ref={dialog} className={styles.dialog} aria-label={ui("Créer une vidéo depuis cet atelier")} onCancel={event=>{event.preventDefault();event.stopPropagation();setOpen(false);}}>
      <div className={styles.header}><span>{ui("VIDÉO STUDIO · ")}{name}</span><button type="button" aria-label={ui("Fermer l’atelier vidéo")} onClick={()=>setOpen(false)}>✕</button></div>
      <p className={styles.note}>{ui("Votre image est prête. Choisissez l’IA et, si vous le souhaitez, une image de fin. Aucun appel IA avant votre confirmation. Vos vidéos seront conservées dans ")}<a href={`/projets/${workspace.id}`} target="_blank" rel="noreferrer">{ui("ce projet ↗")}</a>{ui(" et dans Mes vidéos.")}</p>
      <VideoCreatePanel key={`${workspace.id}:${workspace.image.slice(-40)}`} projectId={workspace.id} sources={[]} initialImage={{name,image:workspace.image}} embedded onClose={()=>setOpen(false)}/>
    </dialog>,document.body)}
  </>;
}
