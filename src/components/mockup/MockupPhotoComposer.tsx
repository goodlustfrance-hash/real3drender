'use client';
import { useTranslations } from "@/components/i18n/LanguageProvider";

import { VideoFromImage } from '@/components/video/VideoFromImage';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { compositionRect, constrainPhotoPlacement, cropMockupImage, DEFAULT_PHOTO_PLACEMENT, drawPhotoComposition, hitCompositionProduct, photoCanvasBlob, readPhotoImage, type PhotoPlacement } from '@/lib/mockup/photo-composition';
import styles from './MockupStudio.module.css';

export function MockupPhotoComposer({captureProduct, canCapture, revision, photoStudioHref}: {captureProduct: () => Promise<Blob>; canCapture: boolean; revision: number; photoStudioHref: string}) {
  const ui = useTranslations();
  const [photo, setPhoto] = useState<HTMLCanvasElement | null>(null), [product, setProduct] = useState<{image: HTMLCanvasElement; revision?: number} | null>(null);
  const [placement, setPlacement] = useState<PhotoPlacement>(DEFAULT_PHOTO_PLACEMENT), [before, setBefore] = useState(false);
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  const roomInput = useRef<HTMLInputElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null), drag = useRef<{id: number; x: number; y: number; placement: PhotoPlacement} | null>(null), operation = useRef(0);
  useEffect(() => () => {operation.current++;}, []);
  useEffect(() => {if (canvas.current && photo) drawPhotoComposition(canvas.current, photo, before ? null : product?.image ?? null, placement, !!product && !before);}, [photo, product, placement, before]);
  const stale = product?.revision !== undefined && product.revision !== revision;
  async function load(file: File, target: 'room' | 'product') {
    const version = ++operation.current; setBusy(true); setError('');
    try {
      const image = await readPhotoImage(file);
      const cropped = target === 'product' ? cropMockupImage(image) : image;
      if (version !== operation.current) return;
      if (target === 'room') setPhoto(image); else setProduct({image: cropped});
      setBefore(false); setPlacement(DEFAULT_PHOTO_PLACEMENT);
    } catch (failure) {if (version === operation.current) setError(failure instanceof Error ? failure.message : 'Image illisible.');}
    finally {if (version === operation.current) setBusy(false);}
  }
  async function from3d() {
    const version = ++operation.current; setBusy(true); setError('');
    try {
      const image = cropMockupImage(await readPhotoImage(await captureProduct()));
      if (version !== operation.current) return;
      setProduct({image, revision}); setBefore(false);
    } catch (failure) {if (version === operation.current) setError(failure instanceof Error ? failure.message : 'Préparation du produit impossible.');}
    finally {if (version === operation.current) setBusy(false);}
  }
  async function download() {
    if (!photo || !product) return;
    setBusy(true); setError('');
    try {
      const result = document.createElement('canvas'); drawPhotoComposition(result, photo, product.image, placement);
      const url = URL.createObjectURL(await photoCanvasBlob(result)), link = document.createElement('a');
      link.href = url; link.download = 'real3drender-meuble-dans-la-piece.png'; link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (failure) {setError(failure instanceof Error ? failure.message : 'Export impossible.');}
    finally {setBusy(false);}
  }
  const move = (patch: Partial<PhotoPlacement>) => setPlacement(value => constrainPhotoPlacement({...value, ...patch}));
  return <section className={styles.photoWorkspace} aria-label={ui("Meuble dans une photo")}>
    <div className={styles.photoStage}>
      <div className={styles.stageHeading}><strong>{ui("Votre meuble, chez votre client")}</strong><div className={styles.actions}><button type="button" disabled={!photo} aria-pressed={before} onClick={() => setBefore(true)}>{ui("Avant")}</button><button type="button" disabled={!product || !photo} aria-pressed={!before} onClick={() => setBefore(false)}>{ui("Après")}</button></div></div>
      {photo ? <canvas ref={canvas} className={styles.composition} tabIndex={0} role="img" aria-label={ui("Photo de la pièce avec le meuble déplaçable. Utilisez les flèches pour le déplacer.")}
        onKeyDown={event => {if (!product || before || busy) return; const changes: Record<string, [number, number]> = {ArrowLeft: [-.01, 0], ArrowRight: [.01, 0], ArrowUp: [0, -.01], ArrowDown: [0, .01]}; const delta = changes[event.key]; if (delta) {event.preventDefault(); move({x: placement.x + delta[0], y: placement.y + delta[1]});}}}
        onPointerDown={event => {
          if (!product || before || busy) return; const box = event.currentTarget.getBoundingClientRect();
          const x = (event.clientX - box.left) / box.width, y = (event.clientY - box.top) / box.height;
          if (!hitCompositionProduct(x * photo.width, y * photo.height, compositionRect(photo, product.image, placement))) return;
          event.preventDefault(); event.currentTarget.setPointerCapture(event.pointerId); drag.current = {id: event.pointerId, x, y, placement};
        }}
        onPointerMove={event => {const start = drag.current; if (!start || start.id !== event.pointerId) return; const box = event.currentTarget.getBoundingClientRect(); move({x: start.placement.x + (event.clientX - box.left) / box.width - start.x, y: start.placement.y + (event.clientY - box.top) / box.height - start.y});}}
        onPointerUp={() => {drag.current = null;}} onPointerCancel={() => {drag.current = null;}} onLostPointerCapture={() => {drag.current = null;}}/> : <div className={styles.photoEmpty}><h2>{ui("Commencez par la photo de la pièce.")}</h2><p>{ui("Ajoutez ensuite le meuble préparé en 3D, ou un PNG de produit déjà détouré.")}</p><button type="button" className={styles.download} disabled={busy} onClick={() => roomInput.current?.click()}>{ui("Importer la photo de ma pièce")}</button></div>}
      <p className={styles.hint}>{ui("Glissez le meuble pour le placer. Ajustez sa taille et son angle avec les réglages. Le cadre blanc sert de guide et ne sera pas exporté.")}</p>
    </div>
    <aside className={styles.controls}>
      <h2>{ui("Composez votre mise en scène.")}</h2><p>{ui("Placement manuel sur votre photo, sans crédit IA. Choisissez un espace libre : ce montage ne supprime pas les meubles déjà présents.")}</p>
      <Link href={photoStudioHref} className="text-link">{ui("Je veux remplacer un meuble avec Photo Studio IA →")}</Link>
      <fieldset disabled={busy}><label>{ui("1 · Photo de la pièce")}<input ref={roomInput} type="file" accept="image/jpeg,image/png,image/webp" onChange={event => {const file = event.target.files?.[0]; event.target.value = ''; if (file) void load(file, 'room');}}/></label>
        <p className={styles.hint}>{ui("JPG, PNG ou WebP · 15 Mo maximum")}</p>
        <button type="button" className={styles.download} disabled={!canCapture} onClick={from3d}>{ui(product?.revision !== undefined ? 'Actualiser le meuble depuis la 3D' : '2 · Utiliser mon meuble 3D')}</button>
        <p className={styles.hint}>{ui("L’angle, les logos et les motifs de la vue 3D sont conservés.")}</p>
        <details className={styles.help}><summary>{ui("J’ai déjà une image de produit détourée")}</summary><label>{ui("Importer le produit en PNG transparent")}<input type="file" accept="image/png" onChange={event => {const file = event.target.files?.[0]; event.target.value = ''; if (file) void load(file, 'product');}}/></label></details>
        <fieldset disabled={!product || !photo}><legend>{ui("3 · Placer le meuble")}</legend>
          <label>{ui("Taille dans la pièce : ")}{Math.round(placement.width * 100)} %<input aria-label={ui("Taille dans la pièce")} type="range" min="5" max="150" value={Math.round(placement.width * 100)} onChange={event => move({width: Number(event.target.value) / 100})}/></label>
          <label>{ui("Position horizontale")}<input aria-label={ui("Position horizontale du meuble")} type="range" min="0" max="100" value={placement.x * 100} onChange={event => move({x: Number(event.target.value) / 100})}/></label>
          <label>{ui("Position verticale")}<input aria-label={ui("Position verticale du meuble")} type="range" min="0" max="100" value={placement.y * 100} onChange={event => move({y: Number(event.target.value) / 100})}/></label>
          <label>{ui("Inclinaison : ")}{placement.rotation}°<input aria-label={ui("Inclinaison dans la pièce")} type="range" min="-45" max="45" value={placement.rotation} onChange={event => move({rotation: Number(event.target.value)})}/></label>
          <button type="button" onClick={() => setPlacement(DEFAULT_PHOTO_PLACEMENT)}>{ui("Replacer au centre")}</button>
        </fieldset>
      </fieldset>
      {busy && <p role="status">{ui("Préparation de votre image…")}</p>}
      {error && <p role="alert" className={styles.error}>{error}</p>}
      {stale && <p className={styles.notice}>{ui("Votre meuble 3D a changé. Actualisez-le pour reprendre les dernières modifications.")}</p>}
      <button type="button" className={styles.download} disabled={!photo || !product || busy || stale} onClick={download}>{ui("Télécharger la composition après ↓")}</button>
      <VideoFromImage name="Mon meuble dans la pièce" disabled={!photo||!product||busy||stale} className={styles.download} label={ui("Créer une vidéo de cette composition")} capture={async()=>{
        if(!photo||!product)throw Error('Ajoutez votre photo et votre meuble.');
        const result=document.createElement('canvas');drawPhotoComposition(result,photo,product.image,placement);
        return {image:result.toDataURL('image/png')};
      }}/>
      <p className={styles.hint}>{ui("PNG jusqu’à 2 048 px. La pièce et ses objets restent ceux de la photo ; placez le meuble dans un espace libre.")}</p>
      <details className={styles.help}><summary>{ui("Remplacer un meuble ou harmoniser la scène avec l’IA")}</summary><p>{ui("Téléchargez votre PNG personnalisé pour le réutiliser dans Photo Studio. Ajoutez la photo et le produit, puis choisissez la zone à modifier. Le coût et la confirmation sont affichés avant la génération.")}</p><Link href={photoStudioHref} className="text-link">{ui("Ouvrir Produit → Pièce avec l’IA →")}</Link></details>
    </aside>
  </section>;
}
