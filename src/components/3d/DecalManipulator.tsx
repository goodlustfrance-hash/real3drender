'use client';
import { useTranslations } from "@/components/i18n/LanguageProvider";

import { useCallback, useEffect, useRef, type PointerEvent } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { Html } from '@react-three/drei';
import { Mesh, Plane, Raycaster, Vector2, Vector3 } from 'three';
import { surfaceDecal } from '@/lib/3d/surface-decal';

export interface DecalPlacement { position: Vector3; normal: Vector3; width: number; rotation: number }
interface Props extends DecalPlacement { target: Mesh; decal: Mesh; aspect: number; onCommit: (value: DecalPlacement) => void }
interface Drag { pointerId: number; kind: 'move' | 'resize' | 'rotate'; point: Vector3; original: DecalPlacement; current: DecalPlacement; ghost: Mesh; controlsEnabled?: boolean; moved: boolean }

function visibility(mesh:Mesh,visible:boolean){mesh.visible=visible;}
function orbit(control:{enabled:boolean}|null,enabled:boolean){if(control)control.enabled=enabled;}
/** Pointer capture and an owned preview keep each drag to one edit in the parent's history. */
export function DecalManipulator({target, decal, position, normal, width, aspect, rotation, onCommit}: Props) {
  const ui = useTranslations();
  const {camera, gl, scene, invalidate, size, controls} = useThree();
  const control = controls as unknown as {enabled: boolean} | null;
  const frame = useRef<HTMLDivElement>(null), hint = useRef<HTMLSpanElement>(null), drag = useRef<Drag | null>(null);
  const commit = useRef(onCommit); useEffect(()=>{commit.current=onCommit;},[onCommit]);
  const ray = useRef(new Raycaster());
  const pointAt = (x: number, y: number, placement: DecalPlacement) => {
    const rect = gl.domElement.getBoundingClientRect();
    ray.current.setFromCamera(new Vector2((x - rect.left) / rect.width * 2 - 1, -(y - rect.top) / rect.height * 2 + 1), camera);
    return ray.current.ray.intersectPlane(new Plane().setFromNormalAndCoplanarPoint(placement.normal, placement.position), new Vector3());
  };
  const clear = useCallback(() => {
    const active = drag.current; if (!active) return;
    scene.remove(active.ghost); active.ghost.geometry.dispose(); visibility(decal,true);
    if (active.controlsEnabled !== undefined) orbit(control,active.controlsEnabled);
    drag.current = null; if(hint.current)hint.current.textContent=''; invalidate();
  },[scene,decal,control,invalidate]);
  useEffect(() => clear, [clear]); // cleanup also cancels an unfinished touch gesture
  useFrame(() => {
    const element = frame.current, mesh = drag.current?.ghost ?? decal; if (!element) return;
    mesh.updateWorldMatrix(true, false);
    const points = mesh.geometry.getAttribute('position'), p = new Vector3();
    let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity, visible = false;
    for (let i = 0; i < points.count; i++) {
      p.fromBufferAttribute(points, i).applyMatrix4(mesh.matrixWorld).project(camera);
      if (p.z < -1 || p.z > 1) continue;
      visible = true; const x = (p.x + 1) / 2 * size.width, y = (1 - p.y) / 2 * size.height;
      left = Math.min(left, x); right = Math.max(right, x); top = Math.min(top, y); bottom = Math.max(bottom, y);
    }
    element.style.display = visible ? 'block' : 'none';
    if (visible) {element.style.left = `${left}px`;element.style.top = `${top}px`;element.style.width = `${Math.max(24,right-left)}px`;element.style.height = `${Math.max(24,bottom-top)}px`;}
  });
  const start = (event: PointerEvent, kind: Drag['kind']) => {
    event.preventDefault();event.stopPropagation();if (drag.current || event.button !== 0) return;
    const original = {position: position.clone(),normal: normal.clone(),width,rotation}, point = pointAt(event.clientX,event.clientY,original);
    if (!point) return;
    const ghost = new Mesh(decal.geometry.clone(),decal.material);ghost.userData.renderHelper = true;ghost.raycast = () => {};
    scene.add(ghost);visibility(decal,false);
    drag.current = {pointerId:event.pointerId,kind,point,original,current:original,ghost,controlsEnabled:control?.enabled,moved:false};
    orbit(control,false);
    frame.current?.setPointerCapture(event.pointerId);invalidate();
  };
  const move = (event: PointerEvent) => {
    const active=drag.current;if(!active||active.pointerId!==event.pointerId)return;
    event.stopPropagation();event.preventDefault();const point=pointAt(event.clientX,event.clientY,active.original);if(!point)return;
    const nextPosition=active.kind==='move'?active.original.position.clone().add(point.clone().sub(active.point)):active.original.position;
    const nextWidth=active.kind==='resize'?active.original.width*point.distanceTo(active.original.position)/Math.max(.0001,active.point.distanceTo(active.original.position)):active.original.width;
    let nextRotation=active.original.rotation;
    if(active.kind==='rotate'){
      const from=active.point.clone().sub(active.original.position).normalize(),to=point.clone().sub(active.original.position).normalize();
      const angle=Math.atan2(active.original.normal.dot(from.clone().cross(to)),from.dot(to));
      nextRotation=Math.atan2(Math.sin(nextRotation+angle),Math.cos(nextRotation+angle));
    }
    try {
      const fit=surfaceDecal(target,nextPosition,active.original.normal,Math.max(.001,nextWidth),aspect,nextRotation);
      active.ghost.geometry.dispose();active.ghost.geometry=fit.geometry;
      active.current={position:fit.position,normal:active.original.normal.clone(),width:fit.width,rotation:nextRotation};active.moved=true;
      if(hint.current)hint.current.textContent=fit.width<nextWidth*.99?'Limite de cette surface':active.kind==='rotate'?`${Math.round(nextRotation*180/Math.PI)}°`:'';
      invalidate();
    } catch { /* Keep the last valid placement while the pointer crosses an unavailable surface. */ }
  };
  const end=(event:PointerEvent,cancel=false)=>{
    const active=drag.current;if(!active||active.pointerId!==event.pointerId)return;
    event.stopPropagation();const next=active.current,changed=active.moved;
    clear();if(frame.current?.hasPointerCapture(event.pointerId))frame.current.releasePointerCapture(event.pointerId);
    if(changed&&!cancel)commit.current(next);
  };
  return <Html fullscreen calculatePosition={()=>[size.width/2,size.height/2]} style={{pointerEvents:'none'}} zIndexRange={[30,0]}>
    <div ref={frame} data-testid="logo-manipulator" onPointerDown={e=>{if(e.target===e.currentTarget)start(e,'move');}} onPointerMove={move} onPointerUp={e=>end(e)} onPointerCancel={e=>end(e,true)} onLostPointerCapture={e=>end(e,true)} style={{position:'absolute',border:'2px solid #047d9b',boxSizing:'border-box',pointerEvents:'auto',touchAction:'none',cursor:'move'}}>
      <div style={{position:'absolute',left:'50%',top:-54,transform:'translateX(-50%)',display:'flex',gap:6,whiteSpace:'nowrap'}}>
        <button type="button" aria-label={ui("Déplacer le logo en glissant")} onPointerDown={e=>start(e,'move')} style={{height:36,minHeight:36,padding:'0 8px',fontSize:12,border:'2px solid #047d9b',borderRadius:6,background:'white',color:'#047d9b',cursor:'move',touchAction:'none'}}>{ui("↔ Déplacer")}</button>
        <button type="button" aria-label={ui("Tourner le logo en glissant")} onPointerDown={e=>start(e,'rotate')} style={{height:36,minHeight:36,padding:'0 8px',fontSize:12,border:'2px solid #047d9b',borderRadius:6,background:'white',color:'#047d9b',cursor:'grab',touchAction:'none'}}>{ui("↻ Tourner")}</button>
      </div>
      <span ref={hint} role="status" style={{position:'absolute',left:'50%',top:'calc(100% + 16px)',transform:'translateX(-50%)',whiteSpace:'nowrap',background:'white',borderRadius:4,color:'#164c5a',fontSize:12,pointerEvents:'none'}}/>
      {(['left','right'] as const).flatMap(x=>(['top','bottom'] as const).map(y=><button key={x+y} type="button" aria-label={`Redimensionner le logo · ${y==='top'?'haut':'bas'} ${x==='left'?'gauche':'droite'}`} onPointerDown={e=>start(e,'resize')} style={{position:'absolute',[x]:-12,[y]:-12,width:24,height:24,minHeight:24,padding:0,border:'2px solid #047d9b',borderRadius:5,background:'white',cursor:(x==='left')===(y==='top')?'nwse-resize':'nesw-resize',pointerEvents:'auto',touchAction:'none'}}/>))}
    </div>
  </Html>;
}
