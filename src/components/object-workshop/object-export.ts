import { loadGraphicCanvases, updateGraphicMaterials, createGraphicDecals } from "@/lib/object-workshop/graphic-materials";
import type { ObjectDesign } from '@/lib/object-workshop/design';
import { buildObjectDesign, disposeObjectDesign } from '@/lib/object-workshop/geometry';
import { CanvasTexture, DataTexture, Mesh, MeshStandardMaterial } from 'three';

export async function exportObjectGlb(design:ObjectDesign):Promise<File> {
  const {GLTFExporter}=await import('three/addons/exporters/GLTFExporter.js');
  const model=buildObjectDesign(design);
  try {
    const canvases=await loadGraphicCanvases(design);updateGraphicMaterials(model,design,canvases);model.add(createGraphicDecals(model,design,canvases));
    // The exporter flips normal channels for meshes without tangents. It needs a drawable
    // image for that conversion, whereas the live view uses compact DataTextures.
    model.traverse(node=>{
      if(!(node instanceof Mesh)||!(node.material instanceof MeshStandardMaterial))return;
      for(const slot of ['normalMap','map'] as const) {
      const source=node.material[slot];if(!(source instanceof DataTexture))continue;
      const {width,height,data}=source.image,canvas=document.createElement('canvas');canvas.width=width;canvas.height=height;
      const context=canvas.getContext('2d');if(!context)throw Error('La préparation des matières a échoué.');
      context.putImageData(new ImageData(new Uint8ClampedArray(data as Uint8Array),width,height),0,0);
      const texture=new CanvasTexture(canvas);texture.flipY=source.flipY;texture.wrapS=source.wrapS;texture.wrapT=source.wrapT;texture.repeat.copy(source.repeat);
      texture.colorSpace=source.colorSpace;node.material[slot]=texture;source.dispose();
      }
    });
    const data=await new GLTFExporter().parseAsync(model,{binary:true});
    if(!(data instanceof ArrayBuffer))throw Error('L’export 3D n’a pas abouti.');
    return new File([data],'creation-real3drender.glb',{type:'model/gltf-binary'});
  } finally {disposeObjectDesign(model);}
}
