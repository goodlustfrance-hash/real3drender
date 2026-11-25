'use client';
import { useTranslations } from "@/components/i18n/LanguageProvider";

import { useEffect, useRef } from 'react';
import { MATERIAL_PRESETS, type MaterialPreset } from '@/lib/object-workshop/material-library';
import { finishColorMap } from '@/lib/object-workshop/material-finish';
import type { ObjectPart } from '@/lib/object-workshop/design';
import styles from './ObjectWorkshop.module.css';
function Swatch({preset}:{preset:MaterialPreset}) {
  const ref=useRef<HTMLCanvasElement>(null);
  useEffect(()=>{
    const context=ref.current?.getContext('2d');if(!context)return;
    const texture=finishColorMap({finish:preset.finish,materialPreset:preset.id});
    context.fillStyle=preset.color;context.fillRect(0,0,256,256);
    if(texture){const image=context.createImageData(256,256);image.data.set(texture.image.data as Uint8Array);context.putImageData(image,0,0);context.globalCompositeOperation='multiply';context.fillStyle=preset.color;context.fillRect(0,0,256,256);context.globalCompositeOperation='source-over';texture.dispose();}
    else {const gradient=context.createLinearGradient(0,0,256,150);gradient.addColorStop(0,'#ffffff00');gradient.addColorStop(.45,'#ffffff99');gradient.addColorStop(.55,'#ffffff10');gradient.addColorStop(1,'#00000044');context.fillStyle=gradient;context.fillRect(0,0,256,256);}
  },[preset]);
  return <canvas aria-hidden="true" ref={ref} width={256} height={256}/>;
}
export function MaterialPresets({part,onChoose}:{part:ObjectPart;onChoose:(patch:Partial<ObjectPart>)=>void}) {
  const ui = useTranslations();
  const presets=MATERIAL_PRESETS.filter(p=>p.finish===part.finish);
  if(!presets.length)return null;
  return <div className={styles.presetLibrary}><h3>{ui("Choisir une finition")}</h3><p>{ui("Le motif et la couleur sont prêts à appliquer. Vous pouvez ensuite choisir votre propre teinte.")}</p><div className={styles.presetGrid}>{presets.map(preset=><button type="button" key={preset.id} aria-pressed={part.materialPreset===preset.id} onClick={()=>onChoose({finish:preset.finish,color:preset.color,materialPreset:preset.id,texture:undefined})}><Swatch preset={preset}/><span>{ui(preset.name)}</span></button>)}</div></div>;
}
