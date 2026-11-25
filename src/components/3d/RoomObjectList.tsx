"use client";
import { useTranslations } from "@/components/i18n/LanguageProvider";

import Image from 'next/image';
import type { Room, Wall, Opening } from '@/types';
import type { FurnitureAssetRef, FurniturePlacement, SceneSelection } from '@/lib/3d/types';
import { furnitureInRoom } from '@/lib/3d/workshop-room';
import { pointSegmentDistance } from '@/lib/3d/room-view';
import { toMeters } from '@/lib/3d/coordinates';
import type { PlanUnit } from '@/types';
export function RoomObjectList({room,rooms,placements,catalog,walls,openings,unit,onSelect,onAdd,onReview}:{room:Room;rooms:Room[];placements:FurniturePlacement[];catalog:FurnitureAssetRef[];walls:Wall[];openings:Opening[];unit:PlanUnit;onSelect:(s:SceneSelection)=>void;onAdd:()=>void;onReview:()=>void}) {
  const ui = useTranslations();

 // `rooms` sert à distinguer un `roomId` VALIDE d'un `roomId` orphelin : un meuble posé avant une
 // renumérotation des pièces doit rester rattaché à la pièce où il se trouve (voir workshop-room.ts).
 const members=placements.filter(p=>furnitureInRoom(p,room,rooms));
 const boundary=walls.filter(w=>(!room.levelId||w.levelId===room.levelId)&&room.polygon?.some(p=>toMeters(pointSegmentDistance(p,w.start,w.end),unit)<toMeters(w.thickness??w.estimatedThickness??0,unit)/2+.15));
 const cuts=openings.filter(o=>boundary.some(w=>w.id===o.hostWallId));
 return <section className="room-object-list"><h3>{room.name}</h3><p>{ui("Sélectionnez dans la pièce ou dans cette liste.")}</p>
  <button onClick={onAdd}>{ui("Ajouter un objet")}</button><button onClick={()=>onSelect({entityId:room.id,entityType:'room',levelId:room.levelId})}>{ui("Sol et matériaux")}</button>
  {members.map(p=>{const asset=catalog.find(a=>a.id===p.assetId);return <button className="room-object" key={p.entityId} onClick={()=>onSelect({entityId:p.entityId,entityType:'furniture',levelId:p.levelId})}>{asset?.thumbnailRef&&<Image src={asset.thumbnailRef} alt="" width={40} height={40}/>}<span>{ui(asset?.name??'Objet personnel')}</span></button>;})}
  <details><summary>{ui("Portes, fenêtres et faces de murs")}</summary>{cuts.map(o=><button key={o.id} onClick={()=>onSelect({entityId:o.id,entityType:o.type,levelId:o.levelId})}>{ui(o.type==='door'?'Porte':o.type==='window'?'Fenêtre':'Ouverture')} · {ui(toMeters(o.width??o.estimatedWidth??0,unit).toFixed(2))} m</button>)}{boundary.map((w,i)=>{const side=(room.position.x-w.start.x)*(-(w.end.y-w.start.y))+(room.position.y-w.start.y)*(w.end.x-w.start.x);return <button key={w.id} onClick={()=>onSelect({entityId:w.id,entityType:'wall',levelId:w.levelId,wallFace:side>=0?'front':'back'})}>{ui("Face intérieure du mur ")}{i+1}</button>;})}</details>
  {room.provenance?.source!=='user'&&<p className="edit-hint">{ui("Les réserves architecturales du dossier restent à vérifier. ")}<button onClick={onReview}>{ui("Voir les réserves")}</button></p>}
 </section>;
}
