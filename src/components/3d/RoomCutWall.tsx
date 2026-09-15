"use client";
import { useRef, type ReactNode } from 'react';
import { useFrame } from '@react-three/fiber';
import type { Group } from 'three';
import type { Room, Wall, PlanUnit } from '@/types';
import { toMeters } from '@/lib/3d/coordinates';
import { insideRoom } from '@/lib/3d/furnishing-zones';

/** Camera-side cutaway is temporary visibility, never an architectural edit. */
export function RoomCutWall({wall,room,unit,children}:{wall:Wall;room?:Room;unit:PlanUnit;children:ReactNode}) {
 const group=useRef<Group>(null);
 useFrame(({camera})=>{
  if(!group.current)return;
  if(!room?.polygon){group.current.visible=true;return;}
  const mid={x:(wall.start.x+wall.end.x)/2,y:(wall.start.y+wall.end.y)/2};
  const dx=wall.end.x-wall.start.x,dy=wall.end.y-wall.start.y,len=Math.hypot(dx,dy)||1;
  let nx=-dy/len,ny=dx/len;
  const step=(wall.thickness??wall.estimatedThickness??0)/2+.12/toMeters(1,unit);
  const left=insideRoom({x:mid.x+nx*step,y:mid.y+ny*step},room.polygon);
  const right=insideRoom({x:mid.x-nx*step,y:mid.y-ny*step},room.polygon);
  if(left===right){group.current.visible=true;return;}
  if(right){nx=-nx;ny=-ny;}
  group.current.visible=(camera.position.x-toMeters(mid.x,unit))*nx+(camera.position.z-toMeters(mid.y,unit))*ny>=-.03;
 });
 return <group ref={group}>{children}</group>;
}
