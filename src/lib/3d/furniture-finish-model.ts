import { Mesh, MeshStandardMaterial, type Material, type Object3D } from 'three';
import type { FurnitureFinish } from './types';

/** Own only the changed materials; shared GLB geometry, textures and other instances stay intact. */
export function cloneFurnitureWithFinish(source:Object3D,finish?:FurnitureFinish,replacement?:Material,cabinetColor?:string) {
  const model=source.clone(true),owned=new Set<Material>();
  model.traverse(node=>{
    if(!(node instanceof Mesh))return;
    node.castShadow=true;node.receiveShadow=true;
    const recolor=(original:Material)=>{
      if(replacement){const copy=replacement.clone();owned.add(copy);return copy;}
      const color=finish?.color??(original.name==='#c8d0c5'?cabinetColor:undefined);
      if(!color&&finish?.roughness===undefined)return original;
      const copy=original instanceof MeshStandardMaterial?original.clone():new MeshStandardMaterial({side:original.side,transparent:original.transparent,opacity:original.opacity});owned.add(copy);
      if(color){copy.color.set(color);if(finish?.color)copy.map=null;}
      if(finish?.roughness!==undefined)copy.roughness=finish.roughness;
      return copy;
    };
    node.material=Array.isArray(node.material)?node.material.map(recolor):recolor(node.material);
  });
  return {model,dispose:()=>owned.forEach(m=>m.dispose())};
}
