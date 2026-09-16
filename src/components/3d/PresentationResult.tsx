"use client";
import {useEffect,useRef} from 'react';
import Image from 'next/image';
export function PresentationResult({image,open,onClose}:{image:{dataUrl:string;width:number;height:number;metadata?:{mode:string;calculationMs:number}};open:boolean;onClose:()=>void}) {
 const dialog=useRef<HTMLDialogElement>(null);
 useEffect(()=>{if(open&&!dialog.current?.open)dialog.current?.showModal();if(!open&&dialog.current?.open)dialog.current?.close();},[open]);
 return <dialog ref={dialog} onClose={onClose} className="presentation-result" aria-label="Image 3D exportée">
   <h2>Image calculée depuis votre scène 3D</h2>
   <p>{image.width} × {image.height} pixels · PNG · aucun coût fournisseur</p>
   {image.metadata&&<p>{image.metadata.mode} · {(image.metadata.calculationMs/1000).toFixed(1)} s de calcul</p>}
   <Image src={image.dataUrl} width={image.width} height={image.height} unoptimized alt="Rendu local de la scène éditée, sans outils de travail"/>
   <div className="panel-actions"><a href={image.dataUrl} download="real3drender-studio.png">Télécharger le PNG</a><button autoFocus onClick={onClose}>Revenir à la scène et comparer</button></div>
 </dialog>;
}
