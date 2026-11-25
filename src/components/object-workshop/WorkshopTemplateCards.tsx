'use client';
import { useTranslations } from "@/components/i18n/LanguageProvider";

import { useState } from 'react';
import Image from 'next/image';

import { designBounds, newObjectDesign, TEMPLATES } from '@/lib/object-workshop/design';
import styles from './ObjectWorkshop.module.css';

export type WorkshopTemplate = keyof typeof TEMPLATES;
const templates = (Object.keys(TEMPLATES) as WorkshopTemplate[]).map(key => ({key, design:newObjectDesign(key)}));
const descriptions:Record<WorkshopTemplate,string> = {
  chesterfield: 'Cuir cognac, dossier capitonné et doubles coutures.',
  stitched: 'Assises soulignées de doubles surpiqûres contrastées.',
  club: 'Un fauteuil enveloppant au dossier capitonné.',
  ottoman: 'Un pouf en cuir avec une assise surpiquée.',
  sofa: 'Dossier, coussins et accoudoirs à personnaliser.',
  armchair: 'Une assise pour essayer vos couleurs et tissus.',
  table: 'Un plateau et quatre pieds à vos mesures.',
  cabinet: 'Portes, étagère et structure à adapter.',
  lamp:'Un abat-jour, une tige et un socle à composer.',
  floorlamp:'Une présence sculpturale aux bonnes dimensions.',
  chandelier:'Quatre globes et une structure à votre signature.',
  rug:'Bordure, texture et teinte pour habiller le sol.',
  mirror:'Un cadre élégant et une surface réfléchissante.',
  vase:'Un profil tourné à redessiner avec les courbes.',
  custom: 'Dessinez à main levée un objet, une lampe ou une partie de meuble.',
};

export function WorkshopTemplateCards({selected, disabled, onChoose}:{selected:WorkshopTemplate|null;disabled:boolean;onChoose:(key:WorkshopTemplate)=>void}) {
  const ui = useTranslations();
  const [family,setFamily]=useState('all');
  const families=[['all','Tout'],['assises','Assises'],['meubles','Meubles'],['lumiere','Luminaires'],['decor','Décoration']] as const;
  const group=(key:string)=>['sofa','chesterfield','stitched','club','ottoman','armchair'].includes(key)?'assises':['table','cabinet'].includes(key)?'meubles':['lamp','floorlamp','chandelier'].includes(key)?'lumiere':'decor';
  return <><div className={styles.templateFilters} role="group" aria-label={ui("Familles de modèles")}>{families.map(([key,label])=><button type="button" key={key} aria-pressed={family===key} onClick={()=>setFamily(key)}>{ui(label)}</button>)}</div><div className={styles.templateCards} data-workshop="templates">
    {templates.filter(t=>family==='all'||group(t.key)===family).map(({key,design})=>{
      const bounds=designBounds(design);
      return <button type="button" className={styles.templateCard} data-custom={key==='custom'} key={key} disabled={disabled} aria-pressed={selected===key} aria-label={ui("Choisir : {0}", ui(TEMPLATES[key]))} onClick={()=>onChoose(key)}>
        <span className={styles.templateImage} aria-hidden="true"><Image width={700} height={500} src={`/images/workshop/${key}.webp`} alt="" loading="lazy"/></span>
        <strong>{ui(TEMPLATES[key])}</strong><span>{ui(descriptions[key])}</span>
        <small>{bounds.width} × {bounds.depth} × {bounds.height}{ui(" cm")}</small>
      </button>;
    })}
  </div></>;
}
