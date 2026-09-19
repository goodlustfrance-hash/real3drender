"use client";
import { useRef, type ReactNode } from 'react';
import { useFrame } from '@react-three/fiber';
import { useMemo } from 'react';
import type { Group } from 'three';
import type { Room, Wall, PlanUnit } from '@/types';
import { toMeters } from '@/lib/3d/coordinates';
import { roomFacingSide } from '@/lib/3d/room-view';

/** Camera-side cutaway is temporary visibility, never an architectural edit. */
export function RoomCutWall({wall,room,unit,children}:{wall:Wall;room?:Room;unit:PlanUnit;children:ReactNode}) {
 const group=useRef<Group>(null);
 // CE QUI NE DÉPEND QUE DU MUR ET DE LA PIÈCE SE CALCULE UNE FOIS. Le côté « intérieur » d'un mur ne
 // change pas parce que la caméra bouge : le recalculer à chaque image — deux tests d'appartenance
 // au polygone, par mur, soixante fois par seconde — était du travail refait à l'identique.
 const side=useMemo(()=>{
  if(!room?.polygon)return null;
  const facing=roomFacingSide(wall,room,unit);
  if(!facing)return null;
  const mid={x:(wall.start.x+wall.end.x)/2,y:(wall.start.y+wall.end.y)/2};
  const dx=wall.end.x-wall.start.x,dy=wall.end.y-wall.start.y,len=Math.hypot(dx,dy)||1;
  // Normale tournée vers la pièce : la gauche du segment pour « front », la droite pour « back ».
  const sign=facing==='front'?1:-1;
  return {x:toMeters(mid.x,unit),z:toMeters(mid.y,unit),nx:-dy/len*sign,ny:dx/len*sign};
 },[wall,room,unit]);
 // Reste par image : une position de caméra, comparée à celle de l'image précédente. Tant qu'elle
 // n'a pas bougé, il n'y a rien à décider.
 const last=useRef({x:Number.NaN,z:Number.NaN});
 useFrame(({camera})=>{
  if(!group.current)return;
  if(!side){group.current.visible=true;return;}
  const {x,z}=camera.position;
  if(Math.abs(x-last.current.x)<1e-4&&Math.abs(z-last.current.z)<1e-4)return;
  last.current={x,z};
  group.current.visible=(x-side.x)*side.nx+(z-side.z)*side.ny>=-.03;
 });
 return <group ref={group}>{children}</group>;
}
