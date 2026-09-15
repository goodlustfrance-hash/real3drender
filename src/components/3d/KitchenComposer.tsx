"use client";
import { useState } from 'react';
import type { FurnitureAssetRef, FurniturePlacement, SceneEdits, SceneEditOperation } from '@/lib/3d/types';
import type { Coordinate, Opening, PlanUnit, Wall } from '@/types';
import { kitchenComposition, moveFurnitureGroup } from '@/lib/3d/kitchen-composition';
import { kitchenConflicts } from '@/lib/3d/kitchen-conflicts';
import { convertUnit } from '@/lib/3d/coordinates';

export function KitchenComposer({edits,placements,catalog,unit,levelId,roomId,origin,walls,openings,onCommit,onSelect}:{edits:SceneEdits;placements:FurniturePlacement[];catalog:FurnitureAssetRef[];unit:PlanUnit;levelId?:string;roomId?:string;origin:Coordinate;walls:Wall[];openings:Opening[];onCommit:(op:SceneEditOperation)=>boolean;onSelect:(p:FurniturePlacement)=>void}) {
 const [x,setX]=useState(origin.x),[y,setY]=useState(origin.y),[dx,setDx]=useState(0),[dy,setDy]=useState(0),[angle,setAngle]=useState(0),[groupId,setGroupId]=useState(''),[memberId,setMemberId]=useState(''),[replacement,setReplacement]=useState('asset-kitchen-base-60'),[notice,setNotice]=useState('');
 const groups=(edits.furnitureGroups??[]).filter(g=>g.entityIds.some(id=>placements.some(p=>p.entityId===id&&p.levelId===levelId&&(!roomId||p.roomId===roomId))));
 const group=groups.find(g=>g.id===groupId)??groups.at(-1),members=placements.filter(p=>group?.entityIds.includes(p.entityId)),member=members.find(p=>p.entityId===memberId)??members[0];
 const warnings=kitchenConflicts(placements,catalog,walls,openings,unit).filter(w=>members.some(p=>p.entityId===w.entityId));
 const apply=(op:SceneEditOperation)=>{const ok=onCommit(op);setNotice(ok?'Modification enregistrée dans l’historique, annulable.':'Modification refusée. Consultez la raison dans les propriétés.');return ok;};
 return <details className="kitchen-composer"><summary>Composer une cuisine</summary><p>Modules génériques paramétriques, en mètres. Les plans de travail intégrés suivent chaque caisson ; aucun plateau ne comble un passage entre modules. Appareil et évier simplifiés.</p>
   <div className="edit-grid"><label>Origine X ({unit})<input aria-label="Cuisine origine X" type="number" step=".05" value={x} onChange={e=>setX(Number(e.target.value))}/></label><label>Origine Y ({unit})<input aria-label="Cuisine origine Y" type="number" step=".05" value={y} onChange={e=>setY(Number(e.target.value))}/></label></div>
   <button disabled={!levelId} onClick={()=>{const id=`group-${crypto.randomUUID()}`;if(apply(kitchenComposition({shape:'straight',origin:{x,y},levelId:levelId!,roomId,unit,id})))setGroupId(id);}}>Ajouter une cuisine droite</button>
   <button disabled={!levelId} onClick={()=>{const id=`group-${crypto.randomUUID()}`;if(apply(kitchenComposition({shape:'l',origin:{x,y},levelId:levelId!,roomId,unit,id})))setGroupId(id);}}>Ajouter une cuisine en L</button>
   {!levelId&&<p>Choisissez le niveau ou la pièce cible.</p>}
   {!!groups.length&&<><label>Composition<select aria-label="Composition cuisine" value={group?.id??''} onChange={e=>setGroupId(e.target.value)}>{groups.map(g=><option key={g.id} value={g.id}>{g.name} · {g.entityIds.filter(id=>placements.some(p=>p.entityId===id)).length} modules</option>)}</select></label>
     <label>Module<select aria-label="Module cuisine" value={member?.entityId??''} onChange={e=>setMemberId(e.target.value)}>{members.map((p,i)=><option key={p.entityId} value={p.entityId}>{i+1} · {catalog.find(a=>a.id===p.assetId)?.name??p.assetId}</option>)}</select></label>
     {member&&<><button onClick={()=>onSelect(member)}>Régler ce module</button><label>Remplacer par<select aria-label="Remplacement cuisine" value={replacement} onChange={e=>setReplacement(e.target.value)}>{catalog.filter(a=>a.metadata?.kitchenKind).map(a=><option key={a.id} value={a.id}>{a.name}</option>)}</select></label><button onClick={()=>apply({kind:'furniture-replace',entityId:member.entityId,assetId:replacement})}>Remplacer le module</button></>}
     <div className="edit-grid">{[{label:'Déplacement X',value:dx,set:setDx},{label:'Déplacement Y',value:dy,set:setDy},{label:'Rotation du groupe',value:angle,set:setAngle}].map(f=><label key={f.label}>{f.label}<input aria-label={f.label} type="number" value={f.value} step={f.label.startsWith('Rotation')?15:.05} onChange={e=>f.set(Number(e.target.value))}/></label>)}</div>
     <button disabled={!members.length} onClick={()=>group&&apply(moveFurnitureGroup(placements,group,dx,dy,angle))}>Déplacer la composition</button>
     <p>Décalages en {unit}, rotation en degrés. Les positions relatives et hauteurs sont conservées.</p>
     {member&&<><label>Hauteur de pose ({unit})<input aria-label="Hauteur de pose du module" type="number" step={convertUnit(.05,'m',unit)} value={member.transform.elevationZ} onChange={e=>apply({kind:'furniture-transform',entityId:member.entityId,patch:{elevationZ:Number(e.target.value)}})}/></label>
       <button onClick={()=>{const others=members.filter(p=>p.entityId!==member.entityId&&Math.abs(p.transform.elevationZ-member.transform.elevationZ)<.01),neighbor=others.sort((a,b)=>Math.hypot(a.transform.position.x-member.transform.position.x,a.transform.position.y-member.transform.position.y)-Math.hypot(b.transform.position.x-member.transform.position.x,b.transform.position.y-member.transform.position.y))[0];if(!neighbor){setNotice('Choisissez une composition avec un module voisin à la même hauteur.');return;}const a=catalog.find(a=>a.id===member.assetId),b=catalog.find(a=>a.id===neighbor.assetId);const width=convertUnit((Number(a?.metadata?.carcassWidth??a?.nominalDimensions?.width??.6)*member.transform.scale.x+Number(b?.metadata?.carcassWidth??b?.nominalDimensions?.width??.6)*neighbor.transform.scale.x)/2,'m',unit),r=neighbor.transform.rotationZ;apply({kind:'furniture-transform',entityId:member.entityId,patch:{position:{x:neighbor.transform.position.x+Math.cos(r)*width,y:neighbor.transform.position.y+Math.sin(r)*width},rotationZ:r}});}}>Aligner à droite du voisin</button>
       <button onClick={()=>apply({kind:'furniture-delete',entityId:member.entityId})}>Supprimer ce module</button></>}
   </>}
   {notice&&<p role="status">{notice}</p>}
   {!!warnings.length&&<div role="alert"><strong>Conflits à corriger</strong><ul>{Array.from(new Set(warnings.map(w=>w.message))).slice(0,12).map(m=><li key={m}>{m}</li>)}</ul><p>Aucun objet n’a été supprimé ou déplacé automatiquement.</p></div>}
 </details>;
}
