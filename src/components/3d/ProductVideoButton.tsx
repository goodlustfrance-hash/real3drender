'use client';
import { useTranslations } from "@/components/i18n/LanguageProvider";

import type { RefObject } from 'react';
import { Vector2 } from 'three';
import { productCamera } from '@/lib/3d/product-camera';
import { prepareProductRender } from '@/lib/3d/product-render';
import { capturePresentation } from '@/lib/3d/capture-presentation';
import { VideoFromImage } from '@/components/video/VideoFromImage';
import type { ProductRenderView } from './ProductRenderPanel';

export function ProductVideoButton({viewRef,name,disabled,className}: {viewRef:RefObject<ProductRenderView|null>;name:string;disabled?:boolean;className?:string}) {
  const ui = useTranslations();
  return <VideoFromImage name={name} disabled={disabled} className={className} label={ui("Créer une vidéo de cet objet")} capture={async()=>{
    const view=viewRef.current;if(!view?.ready)throw Error('Attendez le chargement complet de votre objet.');
    const prepared=prepareProductRender(view.scene),shadows=view.gl.shadowMap.enabled;
    try {
      const size=view.gl.getDrawingBufferSize(new Vector2()),camera=productCamera(view.camera,prepared.productBounds,size.x/size.y,true);
      view.gl.shadowMap.enabled=true;
      return {image:capturePresentation(view.gl,prepared.scene,camera,1200,'studio').dataUrl};
    }finally{prepared.dispose();view.gl.shadowMap.enabled=shadows;view.gl.shadowMap.needsUpdate=true;}
  }}/>;
}
