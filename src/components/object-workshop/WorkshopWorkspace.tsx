'use client';
import { useTranslations } from "@/components/i18n/LanguageProvider";

import Image from 'next/image';
import { useState } from 'react';
import type { ObjectDesign, TEMPLATES } from '@/lib/object-workshop/design';
import type { PublicCatalogProduct } from '@/lib/catalog/catalog-product-types';
import type { WorkshopEntry } from '@/lib/object-workshop/entry-points';
import { ObjectWorkshop } from './ObjectWorkshop';
import { ImportedObjectEditor } from './ImportedObjectEditor';
import styles from './WorkshopWorkspace.module.css';
export type WorkshopMode='create'|'import'|'plans';
export function WorkshopWorkspace({initialMode='create',initialTool,initialDesign,product,startingTemplate}:{initialMode?:WorkshopMode;initialTool?:WorkshopEntry;initialDesign?:ObjectDesign;product?:PublicCatalogProduct;startingTemplate?:keyof typeof TEMPLATES}) {
  const ui = useTranslations();
  const [mode,setMode]=useState(initialMode),[pending,setPending]=useState<WorkshopMode|null>(null);
  return <div className={styles.workspace}>
    <header className={styles.hero}><div><span className={styles.eyebrow}>{ui("L’ATELIER · DU PREMIER TRAIT À LA PIÈCE SIGNÉE")}</span><h1>{ui("Dessinez l’objet.")}<br/><em>{ui("Signez le détail.")}</em></h1><p>{ui("Cuir cognac, tissu sauge, laiton brossé. Partez d’un modèle, de votre fichier 3D ou de vos plans. Nous vous guidons jusqu’à votre création.")}</p><div className={styles.promises}><span>{ui("Dimensions en cm")}</span><span>{ui("Couleurs & matières")}</span><span>{ui("Création sans crédit IA")}</span></div></div><div><Image width={1320} height={800} className={styles.heroImage} src="/images/workshop/signature.webp" alt={ui("Collection de modèles personnalisables de l’atelier")}/><p className={styles.previewNote}>{ui("Aperçus des modèles 3D proposés dans l’atelier.")}</p></div></header>
    <nav className={styles.routes} aria-label={ui("Comment souhaitez-vous créer ?")}>{([['create','01','Partir d’un modèle','Choisissez, mesurez, personnalisez.'],['import','02','Importer un objet 3D','Vos fichiers, vos dimensions, vos finitions.'],['plans','03','Créer depuis mes plans','Plusieurs vues cotées, un objet à assembler.']] as const).map(([key,n,title,detail])=><button key={key} className={styles.route} aria-pressed={mode===key} onClick={()=>{if(key!==mode)setPending(key);}}><b>{n}</b><span><strong>{ui(title)}</strong><small>{ui(detail)}</small></span></button>)}</nav>
    {pending&&<div role="alert" className={styles.pending}>{ui("Changer de parcours fermera la création affichée. Enregistrez-la dans votre bibliothèque pour la retrouver.")}<div><button className={styles.primary} onClick={()=>{setMode(pending);setPending(null);}}>{ui("Changer de parcours")}</button><button onClick={()=>setPending(null)}>{ui("Rester sur ma création")}</button></div></div>}
    {mode==='import'?<ImportedObjectEditor product={!initialDesign?product:undefined}/>:<ObjectWorkshop key={mode} initialTool={initialTool} startingTemplate={startingTemplate} initialDesign={initialDesign} product={initialDesign?product:undefined} fromPlans={mode==='plans'}/>}
  </div>;
}
