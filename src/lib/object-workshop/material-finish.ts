import { DataTexture, LinearFilter, MeshPhysicalMaterial, MeshStandardMaterial, RepeatWrapping, RGBAFormat, SRGBColorSpace } from 'three';
import type { ObjectPart } from './design.ts';
import { finishNormalMap } from './finish-texture.ts';
import { materialPreset } from './material-library.ts';

export const MATERIAL_ROUGHNESS = {fabric:.95,leather:.4,wood:.65,metal:.28,plastic:.42,stone:.82,mirror:.02,marble:.16,gold:.14,crystal:.04,diamond:.02};
function stoneNoise(u:number,v:number,period:number):number {
  const x=Math.floor(u),y=Math.floor(v),sx=u-x,sy=v-y;
  const hash=(ix:number,iy:number)=>{let n=Math.imul(((ix%period)+period)%period,374761393)^Math.imul(((iy%period)+period)%period,668265263);n=Math.imul(n^(n>>>13),1274126177);return ((n^(n>>>16))>>>0)/4294967295;};
  const a=sx*sx*(3-2*sx),b=sy*sy*(3-2*sy);
  const lower=hash(x,y)*(1-a)+hash(x+1,y)*a,upper=hash(x,y+1)*(1-a)+hash(x+1,y+1)*a;
  return lower*(1-b)+upper*b;
}
/** Grayscale tint maps keep the user's chosen color independent of the pattern. */
export function finishColorMap(part: Pick<ObjectPart,'finish'|'materialPreset'>): DataTexture | null {
  const preset=materialPreset(part.materialPreset),pattern=preset?.pattern;
  if(!pattern)return null;
  const size=256,data=new Uint8Array(size*size*4),tau=Math.PI*2,f=preset.frequency??8;
  for(let y=0;y<size;y++)for(let x=0;x<size;x++){
    const u=x/size,v=y/size,warp=Math.sin(v*tau)*.24+Math.sin((u+v)*tau*3)*.055;
    let tone=1,r=1,g=1,b=1;
    if(pattern==='veins'||pattern==='veins-gold'){
      const cloud=stoneNoise(u*4,v*4,4)*.58+stoneNoise(u*8,v*8,8)*.27+stoneNoise(u*32,v*32,32)*.15;
      const wave=Math.sin(tau*(u*f+v+cloud*1.7)),fine=Math.sin(tau*(u*(f+2)-v+cloud*2.2));
      const vein=Math.exp(-Math.pow(wave/(.035+cloud*.12),2))*.85+Math.exp(-Math.pow(fine/.035,2))*.15;
      tone=.99-.55*vein-.09*cloud;
      if(preset?.id==='nero'||preset?.id==='verde')tone=.38+.62*vein;
      r=tone;g=tone;b=tone;
      if(pattern==='veins-gold'){r+=vein*.15;g+=vein*.035;b-=vein*.12;}
    }else{
      if(pattern==='grain')tone=.8+.14*Math.sin(tau*(u*f+warp*.5))+.06*Math.sin(tau*(u*f*3+warp));
      if(pattern==='burl')tone=.72+.22*Math.sin(tau*(u*4+Math.sin(v*tau*3)*.65+Math.sin(u*tau*3)*.45));
      if(pattern==='brushed')tone=.82+.14*Math.sin(v*tau*111)+.04*Math.cos(v*tau*47);
      if(pattern==='weave')tone=.87+.13*Math.sin(u*tau*f)*Math.cos(v*tau*f);
      r=g=b=tone;
    }
    const i=(y*size+x)*4;data[i]=Math.round(Math.max(0,Math.min(1,r))*255);data[i+1]=Math.round(Math.max(0,Math.min(1,g))*255);data[i+2]=Math.round(Math.max(0,Math.min(1,b))*255);data[i+3]=255;
  }
  const texture=new DataTexture(data,size,size,RGBAFormat);texture.colorSpace=SRGBColorSpace;
  texture.wrapS=texture.wrapT=RepeatWrapping;texture.magFilter=texture.minFilter=LinearFilter;texture.name=`atelier-${preset!.id}`;texture.needsUpdate=true;return texture;
}
export function configureObjectMaterial(material:MeshStandardMaterial,part:ObjectPart) {
  const preset=materialPreset(part.materialPreset),clear=part.finish==='crystal'||part.finish==='diamond';
  material.color.set(part.color);
  material.roughness=preset?.roughness??MATERIAL_ROUGHNESS[part.finish];
  material.metalness=['metal','gold','mirror'].includes(part.finish)?1:0;
  material.normalScale.setScalar(part.finish==='fabric'?.06:.15);
  if(material.userData.finish!==part.finish){
    material.normalMap?.dispose();material.normalMap=finishNormalMap(part.finish);material.userData.finish=part.finish;material.needsUpdate=true;
  }
  if(material instanceof MeshPhysicalMaterial){
    material.transmission=clear?1:0;material.thickness=clear?Math.max(.001,Math.min(part.width,part.height,part.depth)/100):0;
    // Three's physically based IOR range stops at 2.333; diamond is a visual approximation.
    material.ior=part.finish==='diamond'?2.333:clear?1.52:1.5;
    material.dispersion=part.finish==='diamond'?.65:clear?.12:0;
    material.attenuationColor.set(part.color);material.attenuationDistance=clear?1:Infinity;
    material.clearcoat=['marble','wood','leather'].includes(part.finish)?.25:0;
    material.clearcoatRoughness=.2;material.needsUpdate=true;
  }
  material.name=`${part.name} · ${preset?.name??part.finish}`;
}
export function applyFinishMap(material:MeshStandardMaterial,part:Pick<ObjectPart,'finish'|'materialPreset'>) {
  const key=`${part.finish}:${part.materialPreset??''}`;
  if(material.userData.finishPattern===key)return;
  material.map?.dispose();material.map=finishColorMap(part);material.userData.finishPattern=key;material.needsUpdate=true;
}
export function createObjectMaterial(part:ObjectPart):MeshPhysicalMaterial {
  const material=new MeshPhysicalMaterial();configureObjectMaterial(material,part);applyFinishMap(material,part);return material;
}
