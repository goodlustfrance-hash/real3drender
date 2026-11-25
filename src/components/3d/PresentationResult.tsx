"use client";
import { VideoFromImage } from '@/components/video/VideoFromImage';
import { useTranslations } from "@/components/i18n/LanguageProvider";

import {useEffect,useRef,useState} from 'react';
import Image from 'next/image';
import { Icon } from "@/components/ui/Icon";
import styles from "./PresentationResult.module.css";
export function PresentationResult({image,open,onClose,projectId}:{projectId?:string;image:{dataUrl:string;width:number;height:number;metadata?:{mode:string;calculationMs:number;warning?:string}};open:boolean;onClose:()=>void}) {
  const ui = useTranslations();

 const dialog=useRef<HTMLDialogElement>(null);
 const [originalSize,setOriginalSize]=useState(false);
 useEffect(()=>{if(open&&!dialog.current?.open)dialog.current?.showModal();if(!open&&dialog.current?.open)dialog.current?.close();},[open]);
 return <dialog ref={dialog} onClose={onClose} className={`presentation-result ${styles.dialog}`} aria-label={ui("Image 3D exportée")}>
   <header className={styles.header}><div><span className={styles.eyebrow}>{ui("RENDU 3D FIDÈLE À LA MAQUETTE")}</span><h2>{ui("Votre image est prête.")}</h2><p>{image.width} × {image.height} px · PNG · {ui("Sans crédit IA")}</p></div><button autoFocus className={styles.close} onClick={onClose} aria-label={ui("Fermer l’aperçu")}>×</button></header>
   <p className={styles.caption}>{ui("Vue conservée au moment de l’export. Pour l’actualiser, choisissez votre vue dans le Studio puis exportez à nouveau.")}</p>
   {image.metadata?.warning&&<p className={styles.notice} role="status">{ui(image.metadata.warning)}</p>}
   <div className={styles.preview} data-original={originalSize || undefined}>
     <Image src={image.dataUrl} width={image.width} height={image.height} unoptimized style={{maxWidth:originalSize?"none":"100%",maxHeight:originalSize?"none":"66vh",width:originalSize?image.width:"auto",margin:originalSize?0:"auto"}} alt={ui("Rendu local de la scène éditée, sans outils de travail")}/>
   </div>
   <footer className={styles.footer}><button className={styles.secondary} aria-pressed={originalSize} onClick={()=>setOriginalSize(value=>!value)}><Icon name="expand" size={16}/>{ui(originalSize ? "Adapter à l’écran" : "Examiner les détails à 100 %")}</button><div className={styles.actions}>{projectId&&<VideoFromImage projectId={projectId} name="Vue du projet" capture={async()=>({image:image.dataUrl})} label={ui("Créer une vidéo de cette vue")} className={styles.secondary}/>}<button className={styles.secondary} onClick={onClose}>{ui("Retour au studio")}</button><a className={styles.download} href={image.dataUrl} download={`real3drender-${image.width}x${image.height}.png`}><Icon name="download" size={17}/>{ui("Télécharger le PNG")}</a></div></footer>
 </dialog>;
}
