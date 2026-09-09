import { createHash } from 'node:crypto';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { renderPdfPage } from '../projects/pdf-pages.ts';
import { ocrDataDir } from '../projects/pdf-page-ocr.ts';
import type { PdfVectorPage } from './pdf-vector-extract.ts';
import type { VectorSegment } from './pdf-vector-walls.ts';

export interface RasterText { text:string; x:number; y:number; confidence:number; bounds:{x0:number;y0:number;x1:number;y1:number} }
export interface RasterPage extends PdfVectorPage { sourceKind:'raster'; texts:RasterText[]; raster:{scale:number;pixelWidth:number;pixelHeight:number} }

/** Straight ink runs, in page coordinates. No wall, level or dimension is inferred here.
 *  L'épaisseur de plume est NORMALISÉE : un scan compressé étale une même plume sur 0,25 / 0,75 /
 *  1 pt selon l'antialiasing, et la classe exacte — qui distingue maçonnerie et menuiserie sur un
 *  PDF vectoriel — ne sépare plus rien ici (mesuré : 851 traits à 0,25 pt, 789 à 0,75 pt pour les
 *  MÊMES murs). Les murs d'un scan se reconnaissent par l'appariement de leurs faces parallèles
 *  (pdf-vector-walls), pas par leur plume : une largeur unique, une seule famille. */
export function rasterSegments(pixels:Uint8ClampedArray,width:number,height:number,scale:number,texts:RasterText[]=[]):VectorSegment[] {
 const ink=new Uint8Array(width*height);
 for(let i=0;i<ink.length;i++) {const k=i*4,r=pixels[k],g=pixels[k+1],b=pixels[k+2];ink[i]=Math.max(r,g,b)<150&&Math.max(r,g,b)-Math.min(r,g,b)<45?1:0;}
 // Un MOT ne fait pas un dessin : une boîte OCR plus haute que 30 pt de HAUT DE PAGE n'est pas un
 // mot imprimé, c'est le moteur qui a halluciné du texte DANS le trait de maçonnerie (mesuré :
 // « LT », 291 × 99 pt, recouvrant tout un bâtiment). La blanchir effacerait le plan entier.
 for(const {bounds:b} of texts){if(b.y1-b.y0>30)continue;for(let y=Math.max(0,Math.floor(b.y0*scale)-1);y<Math.min(height,Math.ceil(b.y1*scale)+1);y++)for(let x=Math.max(0,Math.floor(b.x0*scale)-1);x<Math.min(width,Math.ceil(b.x1*scale)+1);x++)ink[y*width+x]=0;}
 const result:VectorSegment[]=[];
 for(const vertical of [false,true]) {
  const across=vertical?width:height,along=vertical?height:width;
  type Stroke={first:number;last:number;lo:number;hi:number};let active:Stroke[]=[];
  const emit=(s:Stroke)=>{const fixed=(s.first+s.last)/2/scale,lo=s.lo/scale,hi=s.hi/scale;
   // Frame borders cannot describe a building. Their separation is a page margin, not masonry.
   if(s.hi-s.lo>along*.9)return;
   result.push({ax:vertical?fixed:lo,ay:vertical?lo:fixed,bx:vertical?fixed:hi,by:vertical?hi:fixed,width:2,colour:'#000000',paint:20});};
  for(let fixed=0;fixed<across;fixed++) {
   const runs:Array<{lo:number;hi:number}>=[];let start=-1;
   for(let p=0;p<=along;p++) {const black=p<along&&ink[vertical?p*width+fixed:fixed*width+p];if(black&&start<0)start=p;if(!black&&start>=0){if(p-start>=Math.max(8,scale*4))runs.push({lo:start,hi:p-1});start=-1;}}
   const next:Stroke[]=[];
   for(const run of runs){const index=active.findIndex(s=>Math.abs(s.lo-run.lo)<=scale&&Math.abs(s.hi-run.hi)<=scale);if(index>=0){const old=active.splice(index,1)[0];next.push({...old,last:fixed,lo:Math.min(old.lo,run.lo),hi:Math.max(old.hi,run.hi)});}else next.push({first:fixed,last:fixed,...run});}
   active.forEach(emit);active=next;
  }
  active.forEach(emit);
 }
 return result;
}

/** Local full-page OCR and line extraction. The cache is content-addressed, never project-addressed. */
export async function extractPdfRasterPage(bytes:ArrayBuffer,pageNumber:number):Promise<RasterPage> {
 const key=createHash('sha256').update(new Uint8Array(bytes)).update(`:raster-v2:${pageNumber}`).digest('hex');
 const dir=process.env.PDF_PRIMITIVES_CACHE_DIR??join(process.cwd(),'data','pdf-primitives'),file=join(dir,`${key}.json`);
 try{return JSON.parse(await readFile(file,'utf8')) as RasterPage;}catch{}
 const scale=3,rendered=await renderPdfPage(bytes,pageNumber,scale);
 const [{createCanvas,loadImage},{createWorker,PSM}]=await Promise.all([import('@napi-rs/canvas'),import('tesseract.js')]);
 const image=await loadImage(Buffer.from(rendered.bytes)),canvas=createCanvas(image.width,image.height),ctx=canvas.getContext('2d');ctx.drawImage(image,0,0);
 const worker=await createWorker('fra',1,{langPath:ocrDataDir(),cachePath:ocrDataDir(),gzip:false});
 const texts:RasterText[]=[];
 try {
  await worker.setParameters({tessedit_pageseg_mode:PSM.SPARSE_TEXT});
  const {data}=await worker.recognize(Buffer.from(rendered.bytes),{},{blocks:true,text:true});
  for(const block of data.blocks??[])for(const paragraph of block.paragraphs)for(const line of paragraph.lines)for(const word of line.words){
   if(word.confidence<45||!word.text.trim())continue;const b=word.bbox;
   texts.push({text:word.text.trim(),x:b.x0/scale,y:b.y1/scale,confidence:word.confidence/100,bounds:{x0:b.x0/scale,y0:b.y0/scale,x1:b.x1/scale,y1:b.y1/scale}});
  }
 } finally {await worker.terminate();}
 const page:RasterPage={width:rendered.width/scale,height:rendered.height/scale,segments:rasterSegments(ctx.getImageData(0,0,image.width,image.height).data,image.width,image.height,scale,texts),images:1,texts,sourceKind:'raster',raster:{scale,pixelWidth:image.width,pixelHeight:image.height}};
 await mkdir(dir,{recursive:true});await writeFile(file,JSON.stringify(page));return page;
}
