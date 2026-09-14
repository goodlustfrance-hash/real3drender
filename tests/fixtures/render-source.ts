import sharp from "sharp";
import { PerspectiveCamera } from "three";
import type { ImageRenderInput } from "../../src/lib/render/types.ts";
export async function renderSourceFixture(shift = 0, hiddenIds: number[] = []): Promise<ImageRenderInput> {
 const encode=async(labels:boolean)=>{
  const rects=Array.from({length:9},(_,i)=>!labels && hiddenIds.includes(i+1) ? "" : `<rect x="${10+i%3*60+shift}" y="${10+Math.floor(i/3)*60}" width="28" height="28" fill="${labels?`#${(i+1).toString(16).padStart(2,"0")}0000`:"#777777"}"/>`).join("");
  return `data:image/png;base64,${(await sharp(Buffer.from(`<svg width="192" height="192"><rect width="192" height="192" fill="${labels?"black":"white"}"/>${rects}</svg>`)).png().toBuffer()).toString("base64")}`;
 };
 const rgb=await encode(false),labels=await encode(true),camera=new PerspectiveCamera(45,1,.1,100);
 camera.position.set(4,3,5);camera.lookAt(0,0,0);camera.updateMatrixWorld(true);
 return {referenceImage:rgb,quality:"preview",width:192,height:192,snapshot:{projectId:"p",camera:{id:"current",name:"Actual frame",position:{x:4,y:3,z:5},target:{x:0,y:0,z:0},fov:45},levels:[],environment:null,lighting:null,season:null,visibleWalls:[],furnitureAssets:[],materials:{},roomMaterials:{},roof:null,exterior:[]},geometryGuides:{version:1,width:192,height:192,depth:rgb,normal:rgb,segmentation:labels,camera:{projection:camera.projectionMatrix.toArray(),world:camera.matrixWorld.toArray(),near:.1,far:100}}};
}
