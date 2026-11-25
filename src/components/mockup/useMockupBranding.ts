'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Mesh, Vector3, type Group } from 'three';
import { graphicCanvas, importGraphic } from '@/lib/object-workshop/graphic-canvas';
import { surfaceDecal } from '@/lib/3d/surface-decal';
import { EMPTY_DECORATIONS, type MockupArtwork, type MockupDecorations, type MockupHit, type MockupLogo } from '@/lib/mockup/branding';
import { cropGraphicCanvas } from '@/lib/object-workshop/graphic-crop';

export function useMockupBranding(onChange: () => void, model?: Group) {
  const [artwork, setArtwork] = useState<MockupArtwork | null>(null), [decorations, setDecorations] = useState<MockupDecorations>(EMPTY_DECORATIONS);
  const [mode, setMode] = useState<'logo' | 'pattern'>('logo'), [placing, setPlacing] = useState(false);
  const [selectedId,setSelectedId]=useState<string|null>(null);
  const [width, setWidth] = useState(40), [rotation, setRotation] = useState(0), [repeat, setRepeat] = useState(3);
  const [target, setTarget] = useState<MockupHit | null>(null), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const operation = useRef(0);
  useEffect(() => () => {operation.current++;}, []);
  const reset = useCallback(() => {
    operation.current++; setArtwork(null); setDecorations(EMPTY_DECORATIONS); setTarget(null); setPlacing(false); setBusy(false); setError('');setSelectedId(null);
  }, []);
  async function upload(file: File) {
    const version = ++operation.current; setBusy(true); setError('');
    try {
      const graphic = await importGraphic(file), canvas = await graphicCanvas(graphic);
      if (version !== operation.current) return;
      // Transparent upload margins must not consume the usable size of the furniture face.
      setArtwork({id: graphic.id, name: graphic.name, canvas:mode==='logo'?cropGraphicCanvas(canvas):canvas});setSelectedId(null); setPlacing(true);
    } catch (failure) {if (version === operation.current) setError(failure instanceof Error ? failure.message : 'Visuel illisible.');}
    finally {if (version === operation.current) setBusy(false);}
  }
  function fit(logo: MockupLogo, percent?: number): MockupLogo {
    const mesh=model?.getObjectByProperty('uuid',logo.meshId);
    if(!(mesh instanceof Mesh))return logo;
    const args=[mesh,new Vector3(...logo.position),new Vector3(...logo.normal)] as const;
    const aspect=logo.artwork.canvas.width/logo.artwork.canvas.height,angle=logo.rotation*Math.PI/180;
    let requestedWidth=logo.width;
    if(percent!==undefined){const limits=surfaceDecal(...args,Infinity,aspect,angle);requestedWidth=limits.width*Math.max(1,Math.min(100,percent))/100;limits.geometry.dispose();}
    const result=surfaceDecal(...args,requestedWidth,aspect,angle);result.geometry.dispose();
    return {...logo,width:result.width,position:result.position.toArray()};
  }
  function pick(hit: MockupHit) {
    if (!artwork || !placing || busy) return;
    setError(''); setTarget(hit);
    try{
      if (mode === 'logo') {
        if (!selectedId && decorations.logos.length >= 8) {setError('Huit logos maximum. Retirez-en un avant de continuer.'); return;}
        const logo=fit({id:selectedId??crypto.randomUUID(),meshId:hit.meshId,artwork,position:hit.position,normal:hit.normal,width:1,rotation},width);
        setDecorations({...decorations,logos:[...decorations.logos.filter(l=>l.id!==logo.id),logo]});setSelectedId(logo.id);setPlacing(false);
      } else {
        if (!hit.hasUv) {setError('Cette partie ne possède pas de coordonnées de texture. Vous pouvez y poser un logo à la place.'); return;}
        setDecorations({...decorations, patterns: [...decorations.patterns.filter(pattern => pattern.meshId !== hit.meshId), {meshId: hit.meshId, artwork, repeat, rotation}]});
      }
      onChange();
    }catch(failure){setError(failure instanceof Error?failure.message:'Placement impossible.');}
  }
  function settings(patch: {width?: number; rotation?: number; repeat?: number}) {
    setError('');
    if (patch.width !== undefined) setWidth(patch.width);
    if (patch.rotation !== undefined) setRotation(patch.rotation);
    if (patch.repeat !== undefined) setRepeat(patch.repeat);
    try{
      if (mode === 'logo' && selectedId) {
        const selected=decorations.logos.find(logo=>logo.id===selectedId);if(!selected)return;
        // Rotation preserves the current physical width unless the surface requires a smaller fit.
        const next=fit({...selected,rotation:patch.rotation??selected.rotation},patch.width);
        setDecorations({...decorations, logos: decorations.logos.map(logo => logo.id === selectedId ? next : logo)});
        reflect(next);onChange();
      } else if (mode === 'pattern' && target) {
        setDecorations({...decorations, patterns: decorations.patterns.map(pattern => pattern.meshId === target.meshId ? {...pattern, ...(patch.repeat !== undefined ? {repeat: patch.repeat} : {}), ...(patch.rotation !== undefined ? {rotation: patch.rotation} : {})} : pattern)});onChange();
      }
    }catch(failure){setError(failure instanceof Error?failure.message:'Modification impossible.');}
  }
  function select(id:string){
    const logo=decorations.logos.find(l=>l.id===id);setSelectedId(logo?.id??null);setPlacing(false);
    if(logo){setArtwork(logo.artwork);reflect(logo);}
  }
  function reflect(logo:MockupLogo){setRotation(Math.round(logo.rotation*10)/10);setWidth(Math.max(1,Math.min(100,Math.round(logo.width/fit(logo,100).width*100))));}
  function add(){setSelectedId(null);setPlacing(true);}
  function crop(){
    if(!artwork)return;
    try{const next={...artwork,canvas:cropGraphicCanvas(artwork.canvas)};setArtwork(next);setDecorations({...decorations,logos:decorations.logos.map(l=>l.artwork.id===next.id?fit({...l,artwork:next},width):l),patterns:decorations.patterns.map(p=>p.artwork.id===next.id?{...p,artwork:next}:p)});onChange();}
    catch(failure){setError(failure instanceof Error?failure.message:'Recadrage impossible.');}
  }
  function transform(id:string,patch:Pick<MockupLogo,'position'|'width'|'normal'|'rotation'>){
    const logo=decorations.logos.find(l=>l.id===id);if(!logo)return;
    const next={...logo,...patch};setDecorations({...decorations,logos:decorations.logos.map(l=>l.id===id?next:l)});
    reflect(next);onChange();
  }
  function removeLast() {setDecorations({...decorations, logos: decorations.logos.filter(l=>l.id!==selectedId)});setSelectedId(null);onChange();}
  function restorePatterns() {setDecorations({...decorations, patterns: []}); onChange();}
  return {artwork, decorations, mode, setMode, placing, setPlacing, width, rotation, repeat, target, busy, error, reset, upload, pick, settings, removeLast, restorePatterns,selectedId,select,add,transform,crop};
}
