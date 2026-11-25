import { DataTexture, LinearFilter, RepeatWrapping, RGBAFormat } from 'three';
import type { ObjectFinish } from './design.ts';

/** Small deterministic relief maps, embedded in the exported GLB. Colour stays independent. */
export function finishNormalMap(finish:ObjectFinish):DataTexture|null {
  if(!['fabric','leather','wood','stone'].includes(finish))return null;
  const size=128,data=new Uint8Array(size*size*4),tau=Math.PI*2;
  const height=(x:number,y:number)=>{
    const u=x/size,v=y/size;
    if(finish==='leather')return .14*Math.sin(u*tau*31+Math.sin(v*tau*23))*Math.sin(v*tau*29+Math.sin(u*tau*17));
    if(finish==='fabric')return .25*Math.sin(u*tau*16)*Math.cos(v*tau*16);
    if(finish==='wood')return .35*Math.sin(u*tau*8+Math.sin(v*tau)*1.5)+.1*Math.sin(u*tau*25);
    return .12*(Math.sin(u*tau*13+Math.cos(v*tau*7))+Math.cos(v*tau*19+Math.sin(u*tau*5)));
  };
  for(let y=0;y<size;y++)for(let x=0;x<size;x++){
    const dx=(height(x-1,y)-height(x+1,y))*.8,dy=(height(x,y-1)-height(x,y+1))*.8;
    const norm=Math.hypot(dx,dy,1),i=(y*size+x)*4;
    data[i]=Math.round((dx/norm*.5+.5)*255);data[i+1]=Math.round((dy/norm*.5+.5)*255);data[i+2]=Math.round((1/norm*.5+.5)*255);data[i+3]=255;
  }
  const texture=new DataTexture(data,size,size,RGBAFormat);texture.name=`relief-${finish}`;
  texture.wrapS=texture.wrapT=RepeatWrapping;texture.magFilter=texture.minFilter=LinearFilter;
  texture.repeat.set(finish==='fabric'?3:1,finish==='fabric'?3:1);texture.needsUpdate=true;return texture;
}
