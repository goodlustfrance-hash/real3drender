'use client';
import { useTranslations } from "@/components/i18n/LanguageProvider";

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';

/** Manual photo adjustments: browser canvas only, with the exact same pixels in preview and PNG. */
export function LocalPhotoEditor({source}:{source:string}){
  const ui = useTranslations();
  const canvas=useRef<HTMLCanvasElement>(null);
  const [brightness,setBrightness]=useState(100),[contrast,setContrast]=useState(100),[saturation,setSaturation]=useState(100),[loaded,setLoaded]=useState<{source:string;image:HTMLImageElement}|null>(null),[error,setError]=useState('');
  const image = loaded?.source === source ? loaded.image : null;
  useEffect(()=>{
    let cancelled=false;const image=new Image();image.crossOrigin='anonymous';
    image.onload=()=>{if(!cancelled){setLoaded({source,image});setError('');}};
    image.onerror=()=>{if(!cancelled){setLoaded(null);setError('La photo n’a pas pu être chargée.');}};image.src=source;
    return()=>{cancelled=true;image.onload=null;image.onerror=null;image.src='';};
  },[source]);
  useEffect(()=>{if(canvas.current&&image)paint(canvas.current,image,brightness,contrast,saturation);},[image,brightness,contrast,saturation]);
  function download(){try{const output=canvas.current;if(!output||!image)return;paint(output,image,brightness,contrast,saturation);output.toBlob(blob=>{if(!blob)return;const url=URL.createObjectURL(blob),link=document.createElement('a');link.href=url;link.download='photo-real3drender-retouche-manuelle.png';link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);},'image/png');}catch{setError('L’export de cette photo est indisponible. Importez-la depuis votre appareil.');}}
  return <section aria-label={ui("Photo sans IA")} className="form-card"><h2>{ui("Votre photo, vos réglages.")}</h2><p>{ui("Ajustez la lumière, le contraste et les couleurs. Ces réglages s’effectuent sur votre appareil, sans crédit ni clé API.")}</p><canvas ref={canvas} aria-label={ui("Photo retouchée manuellement")} style={{display:'block',maxWidth:'100%',maxHeight:600,objectFit:'contain',margin:'20px auto'}}/>
    <div className="form-grid">{[{label:'Luminosité',value:brightness,set:setBrightness},{label:'Contraste',value:contrast,set:setContrast},{label:'Saturation',value:saturation,set:setSaturation}].map(item=><label key={item.label}>{item.label} · {item.value} %<input aria-label={item.label} type="range" min={0} max={200} value={item.value} onChange={e=>item.set(Number(e.target.value))}/></label>)}</div>
    {error&&<p role="alert">{error}</p>}<div className="edit-actions"><button type="button" className="button button-primary" disabled={!image} onClick={download}>{ui("Télécharger mon PNG sans IA")}</button><button type="button" className="button button-secondary" onClick={()=>{setBrightness(100);setContrast(100);setSaturation(100);}}>{ui("Rétablir les couleurs d’origine")}</button><Link href="/bibliotheque/mockup" className="button button-secondary">{ui("Ajouter un meuble ou un logo manuellement →")}</Link></div><p>{ui("Pour remplacer ou supprimer un objet de la photo, choisissez « Avec IA ».")}</p>
  </section>;
}

function paint(output:HTMLCanvasElement,image:HTMLImageElement,brightness:number,contrast:number,saturation:number){
  const scale=Math.min(1,4096/Math.max(image.naturalWidth,image.naturalHeight));
  output.width=Math.round(image.naturalWidth*scale);output.height=Math.round(image.naturalHeight*scale);
  const context=output.getContext('2d');if(!context)return;
  context.filter=`brightness(${brightness}%) contrast(${contrast}%) saturate(${saturation}%)`;
  context.drawImage(image,0,0,output.width,output.height);
}
