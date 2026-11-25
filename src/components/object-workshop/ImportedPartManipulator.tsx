'use client';
import { useRef } from 'react';
import { TransformControls } from '@react-three/drei';
import { Vector3 } from 'three';
import type { ImportedModel, ImportedPartEdit } from '@/lib/object-workshop/imported-model';

export type ObjectManipulation = 'view'|'translate'|'rotate'|'scale';
export function ImportedPartManipulator({model,selected,value,mode,onCommit,onInteraction}:{model:ImportedModel;selected:string;value:ImportedPartEdit;mode:ObjectManipulation;onCommit:(patch:ImportedPartEdit)=>boolean;onInteraction:(active:boolean)=>void}) {
  const before=useRef<Vector3|null>(null), part=model.parts.find(p=>p.id===selected);
  if(!part || mode==='view' || value.hidden)return null;
  const mesh=part.pivot??part.mesh;
  return <group userData={{renderHelper:true}}><TransformControls object={mesh} mode={mode} space={mode==='translate'?'world':'local'} size={.85} translationSnap={.001} rotationSnap={Math.PI/180} scaleSnap={.01}
    showX={mode!=='rotate'} showY showZ={mode!=='rotate'}
    onMouseDown={()=>{before.current=mesh.getWorldPosition(new Vector3());onInteraction(true);}}
    onMouseUp={()=>{
      const start=before.current;if(!start)return;before.current=null;
      let patch:ImportedPartEdit;
      if(mode==='translate') { const delta=mesh.getWorldPosition(new Vector3()).sub(start).multiplyScalar(100);patch={x:(value.x??0)+delta.x,y:(value.y??0)+delta.y,z:(value.z??0)+delta.z}; }
      else if(mode==='rotate')patch={rotation:((mesh.rotation.y-part.rotationBase.y)*180/Math.PI)%360,rotationX:((mesh.rotation.x-part.rotationBase.x)*180/Math.PI)%360,rotationZ:((mesh.rotation.z-part.rotationBase.z)*180/Math.PI)%360};
      else patch={scaleX:Math.abs(mesh.scale.x/part.scale.x)/(value.scale??1),scaleY:Math.abs(mesh.scale.y/part.scale.y)/(value.scale??1),scaleZ:Math.abs(mesh.scale.z/part.scale.z)/(value.scale??1)};
      onCommit(patch);onInteraction(false);
    }}/></group>;
}
