import { createHash } from 'node:crypto';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { renderPdfPage } from '../projects/pdf-pages.ts';
import { ocrDataDir } from '../projects/pdf-page-ocr.ts';
import { binarizeAdaptive, estimateSkew, vectorizeRasterPlan } from './raster-vectorize.ts';
import type { PdfVectorPage } from './pdf-vector-extract.ts';
import type { VectorSegment } from './pdf-vector-walls.ts';
import { withoutTableRules } from './raster-table-ocr.ts';
import { detectDrawingBounds, drawingPixels, type DrawingBounds } from './raster-sheet-layout.ts';
import { readRasterColourJoinery, type RasterColourJoinery } from './raster-colour-joinery.ts';

export interface RasterText { text:string; x:number; y:number; confidence:number; bounds:{x0:number;y0:number;x1:number;y1:number} }
/** `verticalWords` : les mots lus sur l'image TOURNÉE d'un quart de tour (texte écrit de bas en
 *  haut), en points de la page. Ils ne nomment rien et ne mesurent rien : ils servent seulement à
 *  reconnaître qu'un trait épais est une ligne de texte, pas un mur (voir raster-wall-mass.ts). */
export interface RasterPage extends PdfVectorPage { sourceKind:'raster'; texts:RasterText[]; verticalWords?:Array<{text:string;confidence:number;bounds:{x0:number;y0:number;x1:number;y1:number}}>; raster:{scale:number;pixelWidth:number;pixelHeight:number;deskewDegrees?:number}; waterZones?:RasterWaterZone[]; drawingBounds?:DrawingBounds }

/** Read coloured symbols from the original pixels, independently of the cached monochrome
 * vectors. The existing OCR cache and masonry extraction remain unchanged. */
export async function extractPdfColourJoinery(bytes:ArrayBuffer,pageNumber:number,page:RasterPage):Promise<RasterColourJoinery[]> {
 if(Math.abs(page.raster.deskewDegrees??0)>.05)return []; // coordinates would need the same deskew transform
 const key=createHash('sha256').update(new Uint8Array(bytes)).update(`:colour-joinery-v2:${pageNumber}`).digest('hex');
 const dir=process.env.PDF_PRIMITIVES_CACHE_DIR??join(process.cwd(),'data','pdf-primitives'),file=join(dir,`${key}.json`);
 try{return JSON.parse(await readFile(file,'utf8')) as RasterColourJoinery[];}catch{}
 const scale=page.raster.scale,rendered=await renderPdfPage(bytes,pageNumber,scale);
 const {createCanvas,loadImage}=await import('@napi-rs/canvas');
 const image=await loadImage(Buffer.from(rendered.bytes)),canvas=createCanvas(image.width,image.height),ctx=canvas.getContext('2d');ctx.drawImage(image,0,0);
 const pixels=drawingPixels(ctx.getImageData(0,0,image.width,image.height).data,image.width,image.height,scale,page.drawingBounds);
 const symbols=readRasterColourJoinery(pixels,image.width,image.height,scale);
 await mkdir(dir,{recursive:true});await writeFile(file,JSON.stringify(symbols));return symbols;
}

/** Straight ink runs, in page coordinates. No wall, level or dimension is inferred here.
 *  L'épaisseur de plume est NORMALISÉE : un scan compressé étale une même plume sur 0,25 / 0,75 /
 *  1 pt selon l'antialiasing, et la classe exacte — qui distingue maçonnerie et menuiserie sur un
 *  PDF vectoriel — ne sépare plus rien ici (mesuré : 851 traits à 0,25 pt, 789 à 0,75 pt pour les
 *  MÊMES murs). Les murs d'un scan se reconnaissent par l'appariement de leurs faces parallèles
 *  (pdf-vector-walls), pas par leur plume : une largeur unique, une seule famille. */
export function rasterSegments(pixels:Uint8ClampedArray,width:number,height:number,scale:number,texts:RasterText[]=[]):VectorSegment[] {
 const ink=new Uint8Array(width*height);
 for(let i=0;i<ink.length;i++) {const k=i*4,r=pixels[k],g=pixels[k+1],b=pixels[k+2];ink[i]=Math.max(r,g,b)<150&&Math.max(r,g,b)-Math.min(r,g,b)<45?1:0;}
 return segmentsFromMask(ink,width,height,scale,texts);
}

/** Même extraction, sur un MASQUE BINAIRE déjà nettoyé (binarisation adaptative, deskew,
 *  textes effacés) : c'est le chemin de la vectorisation architecturale. */
export function segmentsFromMask(ink:Uint8Array,width:number,height:number,scale:number,texts:RasterText[]=[]):VectorSegment[] {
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

/** Deuxième passe OCR, CIBLÉE sur une bande de la page rendue à plus haute résolution. Les petits
 *  chiffres d'un tableau scanné (largeurs, quantités) sont illisibles à l'échelle de rendu d'une
 *  page entière ; la même bande, seule et grossie, se lit. Les mots reviennent dans le MÊME repère
 *  de page que la première passe — ils se fusionnent, ils ne la remplacent pas. */
export async function ocrRasterZone(bytes:ArrayBuffer,pageNumber:number,y0:number,y1:number,options:{tableRules?:boolean}={}):Promise<RasterText[]> {
 const scale=6,rendered=await renderPdfPage(bytes,pageNumber,scale);
 const [{createCanvas,loadImage},{createWorker,PSM}]=await Promise.all([import('@napi-rs/canvas'),import('tesseract.js')]);
 const image=await loadImage(Buffer.from(rendered.bytes)),canvas=createCanvas(image.width,Math.max(1,Math.round((y1-y0)*scale)));
 canvas.getContext('2d').drawImage(image,0,Math.round(y0*scale),image.width,canvas.height,0,0,image.width,canvas.height);
 if(options.tableRules){
  const ctx=canvas.getContext('2d'),data=ctx.getImageData(0,0,canvas.width,canvas.height);
  data.data.set(withoutTableRules(data.data,canvas.width,canvas.height));ctx.putImageData(data,0,0);
 }
 const worker=await createWorker('fra',1,{langPath:ocrDataDir(),cachePath:ocrDataDir(),gzip:false});
 const texts:RasterText[]=[];
 try {
  await worker.setParameters({tessedit_pageseg_mode:PSM.SPARSE_TEXT});
  const {data}=await worker.recognize(canvas.toBuffer('image/png'),{},{blocks:true,text:true});
  for(const block of data.blocks??[])for(const paragraph of block.paragraphs)for(const line of paragraph.lines)for(const word of line.words){
   if(word.confidence<40||!word.text.trim())continue;const b=word.bbox;
   texts.push({text:word.text.trim(),x:b.x0/scale,y:b.y1/scale+y0,confidence:word.confidence/100,bounds:{x0:b.x0/scale,y0:b.y0/scale+y0,x1:b.x1/scale,y1:b.y1/scale+y0}});
  }
 } finally {await worker.terminate();}
 return texts;
}
/** Une zone d'EAU d'un plan scanné : l'emprise du hachuris. L'eau s'y dessine en traits parallèles
 *  OBLIQUES — une texture qu'aucun extracteur orthogonal ne voit, et qui pourtant désigne la
 *  piscine mieux qu'un contour : le bassin est exactement là où l'architecte a hachuré. */
export interface RasterWaterZone { polygon:Array<{x:number;y:number}>; areaPt2:number; confidence:number }

/** Marque d'eau par cellule : l'eau d'un plan scanné est un HACHURIS OBLIQUE — des traits fins à
 *  45° que l'extracteur orthogonal ignore, mais dont la texture est sans équivalent ailleurs sur la
 *  planche : chaque pixel marqué y poursuit la DIAGONALE, jamais les axes (une ligne de mur fait
 *  l'inverse). Le masque d'entrée est celui de la vectorisation (binarisation adaptative) : le
 *  hachuris pâle d'un scan compressé y est redevenu de l'encre. Le pochè de maçonnerie partage la
 *  signature : il s'en sépare par son ÉTENDUE (une bande de 20 cm, pas un bassin de plusieurs m²)
 *  et par sa position DANS le bâtiment — jugée par l'appelant, qui connaît les murs. Contour tracé
 *  sur la grille de cellules : une forme libre y garde sa forme. */
export function detectWaterZones(pixels:Uint8ClampedArray,markedMask:Uint8Array,width:number,height:number,scale:number):RasterWaterZone[] {
 const CELL=8,cols=Math.floor(width/CELL),rows=Math.floor(height/CELL);
 // Deux signatures d'eau, et il en faut une : le HACHURIS OBLIQUE (traits que l'extracteur
 // orthogonal ignore) sur le masque binarisé, ou l'APLAT GRIS UNIFORME sur les pixels crus —
 // l'adaptatif rejette à dessein un fond uniforme, et l'eau d'un plan compressé est souvent
 // exactement cela : un gris pâle plein (mesuré : bande à 192/256).
 const markedAt=(x:number,y:number):boolean=>{
  if(x<0||y<0||x>=width||y>=height)return false;
  if(markedMask[y*width+x]===1)return true;
  const k=(y*width+x)*4,r=pixels[k],g=pixels[k+1],b=pixels[k+2],max=Math.max(r,g,b);
  return max>=150&&max<224&&max-Math.min(r,g,b)<24;
 };
 const cells=new Uint8Array(cols*rows);
 for(let cy=0;cy<rows;cy++)for(let cx=0;cx<cols;cx++){
  let marked=0,diag=0,sampled=0;
  for(let py=cy*CELL+1;py<(cy+1)*CELL-1;py+=2)for(let px=cx*CELL+1;px<(cx+1)*CELL-1;px+=2){
   sampled+=1;
   if(!markedAt(px,py))continue;
   marked+=1;
   if((markedAt(px+2,py+2)&&markedAt(px-2,py-2))||(markedAt(px+2,py-2)&&markedAt(px-2,py+2)))diag+=1;
  }
  const fraction=marked/sampled;
  // EAU : hachuris diagonal net (l'encre y poursuit la diagonale), ou remplissage gris dominant.
  // Calé sur le dossier réel : le bassin marque 9-80 % de ses cellules avec un tiers de diagonale.
  if((fraction>=0.09&&fraction<=0.8&&diag>=Math.max(2,marked*0.35))||fraction>0.8)cells[cy*cols+cx]=1;
 }
 // DILATATION ×2 : le hachuris d'un scan compressé s'interrompt par plaques — une cellule sur
 // deux échoue au test de texture alors qu'elle est dans le bassin. Deux passes 8-voisines
 // referment ces trous internes avant de chercher les composantes (les lettres isolées, elles,
 // ne se touchent pas et restent des îlots).
 let source=cells;
 for(let pass=0;pass<2;pass+=1){
  const dilated=new Uint8Array(source.length);
  for(let cy=0;cy<rows;cy++)for(let cx=0;cx<cols;cx++){
   if(source[cy*cols+cx]){dilated[cy*cols+cx]=1;continue;}
   for(let dy=-1;dy<=1&&!dilated[cy*cols+cx];dy+=1)for(let dx=-1;dx<=1;dx+=1){
    const nx=cx+dx,ny=cy+dy;
    if(nx>=0&&ny>=0&&nx<cols&&ny<rows&&source[ny*cols+nx]){dilated[cy*cols+cx]=1;break;}
   }
  }
  source=dilated;
 }
 const dilated=source;
 // composantes connexes 4-voisines ; la taille se juge en MÈTRES par l'appelant, qui connaît
 // l'échelle — ici, chaque zone garde son étendue en points carrés.
 const zones:RasterWaterZone[]=[];const seen=new Uint8Array(cols*rows);
 for(let start=0;start<cells.length;start+=1){
  if(!dilated[start]||seen[start])continue;
  const queue=[start];seen[start]=1;const members:number[]=[];
  while(queue.length>0){
   const at=queue.pop()!;members.push(at);
   const cx=at%cols,cy=(at-cx)/cols;
   for(const[dx,dy]of[[1,0],[-1,0],[0,1],[0,-1]]as const){
    const nx=cx+dx,ny=cy+dy;if(nx<0||ny<0||nx>=cols||ny>=rows)continue;
    const ni=ny*cols+nx;if(dilated[ni]&&!seen[ni]){seen[ni]=1;queue.push(ni);}
   }
  }
  // LA MESURE REVIENT AUX CELLULES RÉELLES : la dilatation referme les trous internes d'un
  // hachuris de scan compressé, mais un contour tracé sur les cellules dilatées mesure le bassin
  // PLUS sa marge de dilatation (mesuré : 6,30 m lus pour 6,00 m dessinés). La composante est
  // trouvée sur le dilaté — robuste —, ses dimensions lues sur les cellules sources — exactes.
  const core=members.filter((at)=>cells[at]===1);
  const measured=core.length>0?core:members;
  // Le SEUIL juge la zone détectée (dilatée) : c'est elle qui existe sur la planche. La MESURE
  // seule revient aux cellules sources.
  const areaPt2=members.length*CELL*CELL/(scale*scale);
  // Un bassin comme un pochè de mur font plusieurs milliers de points carrés ; les lettres et les
  // symboles, quelques centaines. Ce qui n'est pas un bassin se sépare ensuite à la POSITION —
  // le pochè est DANS le bâtiment, jugé par l'appelant qui connaît les murs.
  if(areaPt2<5000)continue;
  const member=new Set(measured);
  const edges:Array<[[number,number],[number,number]]>=[];
  for(const at of measured){
   const cx=at%cols,cy=(at-cx)/cols;
   if(!member.has((cy-1)*cols+cx))edges.push([[cx,cy],[cx+1,cy]]);
   if(!member.has((cy+1)*cols+cx))edges.push([[cx+1,cy+1],[cx,cy+1]]);
   if(!member.has(cy*cols+cx-1))edges.push([[cx,cy+1],[cx,cy]]);
   if(!member.has(cy*cols+cx+1))edges.push([[cx+1,cy],[cx+1,cy+1]]);
  }
  const byStart=new Map<string,Array<[[number,number],[number,number]]>>();
  for(const edge of edges){const key=`${edge[0][0]},${edge[0][1]}`;if(!byStart.has(key))byStart.set(key,[]);byStart.get(key)!.push(edge);}
  const loops:Array<Array<{x:number;y:number}>>=[];
  for(let guard=0;guard<edges.length&&edges.length>0;guard+=1){
   const edge=edges.pop()!;const loop:Array<{x:number;y:number}>=[{x:edge[0][0],y:edge[0][1]}];
   let cursor=edge[1];
   for(let step=0;step<edges.length+2;step+=1){
    loop.push({x:cursor[0],y:cursor[1]});
    const key=`${cursor[0]},${cursor[1]}`;
    const next=byStart.get(key)?.find((candidate)=>edges.includes(candidate));
    if(!next)break;
    edges.splice(edges.indexOf(next),1);
    cursor=next[1];
   }
   if(loop.length>3)loops.push(loop);
  }
  const contour=loops.sort((a,b)=>b.length-a.length)[0];
  if(!contour)continue;
  const corners=contour.filter((point,index)=>{const previous=contour[(index-1+contour.length)%contour.length],next=contour[(index+1)%contour.length];return (previous.x-point.x)!==(point.x-next.x)||(previous.y-point.y)!==(point.y-next.y);});
  zones.push({polygon:corners.map((point)=>({x:point.x*CELL/scale,y:point.y*CELL/scale})),areaPt2:Math.round(measured.length*CELL*CELL/(scale*scale)),confidence:0.6});
 }
 return zones;
}
/** UNE IMAGE N'A PAS DE TAILLE PHYSIQUE. Une page PDF mesure ses traits en points ; un PNG ne porte
 *  que des pixels, et son « 1/75 » imprimé décrit une feuille que personne ne connaît. L'image est
 *  donc posée sur une PAGE VIRTUELLE dont le grand côté vaut celui d'un A3 : les seuils du pipeline
 *  (écart d'une cote à sa ligne, hauteur d'un mot, pas d'un bucket de traits), calés en points sur
 *  des planches réelles, gardent leur sens. Cette page ne donne AUCUNE échelle métrique — celle-ci
 *  est mesurée ensuite sur les cotes imprimées (voir readRasterImagePlan). */
export const IMAGE_PAGE_LONG_EDGE_PT=1190.55;
/** Résolution de travail : sous 2 400 px le trait fin d'une cote disparaît, au-delà de 4 800 px
 *  l'OCR et la binarisation coûtent sans rien lire de plus. */
const IMAGE_MIN_EDGE_PX=2400,IMAGE_MAX_EDGE_PX=4800;
/** Penchement maximal redressé sur une image (photo, scan de travers), et luminance moyenne sous
 *  laquelle une feuille est en négatif. */
const IMAGE_MAX_SKEW_DEG=10,DARK_SHEET_MEAN=95;
/** L'OCR lit mal un chiffre de moins de ~25 px de haut : l'image est relue agrandie pour le texte
 *  seul, les positions revenant au repère de la page virtuelle. */
const IMAGE_OCR_MIN_SCALE=5;

/** L'IMAGE DE TRAVAIL d'un plan image, la même pour toutes les lectures (texte, traits, masse de
 *  murs) : orientation EXIF appliquée, transparence posée sur blanc, résolution bornée, et
 *  PENCHEMENT CORRIGÉ par une vraie rotation — un scan tenu de travers d'un degré fragmente chaque
 *  mur en escalier. Toutes les coordonnées en aval sont celles de cette image. */
export interface PlanImage { png:Buffer; pixels:Uint8ClampedArray; width:number; height:number; scale:number; deskewDegrees:number }
export async function loadPlanImage(bytes:ArrayBuffer):Promise<PlanImage> {
 const {default:sharp}=await import('sharp');
 let oriented=await sharp(Buffer.from(bytes),{failOn:'none'}).rotate().flatten({background:'#ffffff'}).png().toBuffer();
 // UN PLAN EN NÉGATIF — traits clairs sur fond sombre, « bleu d'architecte », capture en mode
 // sombre. Tout le lecteur suppose de l'encre sombre sur papier clair : sur un tel plan, c'est le
 // fond qui passait pour de l'encre, et rien n'était lu. Une image dont la moyenne est sombre est
 // remise en positif (niveaux de gris inversés, puis étirés pour que le fond redevienne blanc).
 const tone=await sharp(oriented).greyscale().stats();
 if((tone.channels[0]?.mean??255)<DARK_SHEET_MEAN)oriented=await sharp(oriented).greyscale().negate({alpha:false}).normalise().toColourspace('srgb').png().toBuffer();
 const metadata=await sharp(oriented).metadata();
 const long0=Math.max(metadata.width??0,metadata.height??0);
 if(!long0)throw new Error('IMAGE_UNREADABLE');
 const factor=Math.min(IMAGE_MAX_EDGE_PX,Math.max(IMAGE_MIN_EDGE_PX,long0))/long0;
 let png=factor===1?oriented:await sharp(oriented).resize(Math.round((metadata.width??0)*factor),Math.round((metadata.height??0)*factor),{kernel:'lanczos3'}).png().toBuffer();
 const decode=async(buffer:Buffer)=>{const {data,info}=await sharp(buffer).ensureAlpha().raw().toBuffer({resolveWithObject:true});return {pixels:new Uint8ClampedArray(data.buffer,data.byteOffset,data.byteLength),width:info.width,height:info.height};};
 let decoded=await decode(png);
 const skew=estimateSkew(binarizeAdaptive(decoded.pixels,decoded.width,decoded.height,decoded.width/IMAGE_PAGE_LONG_EDGE_PT),decoded.width,decoded.height,IMAGE_MAX_SKEW_DEG);
 if(skew!==0){
  // estimateSkew rend l'angle dont il faut CISAILLER pour redresser : les lignes horizontales du
  // dessin descendent de tan(skew) par pixel. Tourner l'image de -skew les remet à plat.
  png=await sharp(png).rotate(-skew,{background:'#ffffff'}).flatten({background:'#ffffff'}).png().toBuffer();
  decoded=await decode(png);
 }
 return {png,pixels:decoded.pixels,width:decoded.width,height:decoded.height,scale:Math.max(decoded.width,decoded.height)/IMAGE_PAGE_LONG_EDGE_PT,deskewDegrees:skew};
}

/** Un plan IMAGE (PNG, JPEG, WEBP) devient la même RasterPage qu'une page PDF scannée : mêmes
 *  traits, même OCR positionné, mêmes zones d'eau — donc le même pipeline canonique ensuite. */
export async function extractImageRasterPage(bytes:ArrayBuffer,loaded?:PlanImage):Promise<RasterPage> {
 const key=createHash('sha256').update(new Uint8Array(bytes)).update(':image-raster-v6').digest('hex');
 const dir=process.env.PDF_PRIMITIVES_CACHE_DIR??join(process.cwd(),'data','pdf-primitives'),file=join(dir,`${key}.json`);
 try{return JSON.parse(await readFile(file,'utf8')) as RasterPage;}catch{}
 const {default:sharp}=await import('sharp');
 const image=loaded??await loadPlanImage(bytes);
 const {pixels,width,height,scale}=image;
 const ocrFactor=Math.max(1,Math.min(2,IMAGE_OCR_MIN_SCALE/scale));
 const ocrScale=scale*ocrFactor;
 const ocrImage=ocrFactor===1?image.png:await sharp(image.png).resize(Math.round(width*ocrFactor),Math.round(height*ocrFactor),{kernel:'lanczos3'}).png().toBuffer();
 const {createWorker,PSM}=await import('tesseract.js');
 const worker=await createWorker('fra',1,{langPath:ocrDataDir(),cachePath:ocrDataDir(),gzip:false});
 const texts:RasterText[]=[];
 const verticalWords:NonNullable<RasterPage['verticalWords']>=[];
 try {
  await worker.setParameters({tessedit_pageseg_mode:PSM.SPARSE_TEXT});
  const {data}=await worker.recognize(ocrImage,{},{blocks:true,text:true});
  for(const block of data.blocks??[])for(const paragraph of block.paragraphs)for(const line of paragraph.lines)for(const word of line.words){
   if(word.confidence<45||!word.text.trim())continue;const b=word.bbox;
   texts.push({text:word.text.trim(),x:b.x0/ocrScale,y:b.y1/ocrScale,confidence:word.confidence/100,bounds:{x0:b.x0/ocrScale,y0:b.y0/ocrScale,x1:b.x1/ocrScale,y1:b.y1/ocrScale}});
  }
  // UNE SECONDE LECTURE, À L'ÉCHELLE DE L'IMAGE. La reconnaissance de caractères dépend de la taille
  // des lettres : agrandie deux fois pour ses petites cotes, l'image perd des mots écrits GRAND, que
  // le moteur lit à leur taille d'origine (mesuré : « Cuisine », seul au milieu de sa pièce, ignoré
  // à ×2 et lu avec 95 % d'assurance à ×1 — la pièce restait sans nom). Les mots des deux lectures
  // sont réunis ; quand les deux lisent au même endroit, le plus assuré est gardé.
  if(ocrFactor>1.2){
   const {data:plain}=await worker.recognize(image.png,{},{blocks:true,text:true});
   for(const block of plain.blocks??[])for(const paragraph of block.paragraphs)for(const line of paragraph.lines)for(const word of line.words){
    if(word.confidence<45||!word.text.trim())continue;const b=word.bbox;
    const read:RasterText={text:word.text.trim(),x:b.x0/scale,y:b.y1/scale,confidence:word.confidence/100,bounds:{x0:b.x0/scale,y0:b.y0/scale,x1:b.x1/scale,y1:b.y1/scale}};
    const cx=(read.bounds.x0+read.bounds.x1)/2,cy=(read.bounds.y0+read.bounds.y1)/2;
    const same=texts.findIndex((other)=>{const ox=(other.bounds.x0+other.bounds.x1)/2,oy=(other.bounds.y0+other.bounds.y1)/2;return (cx>=other.bounds.x0&&cx<=other.bounds.x1&&cy>=other.bounds.y0&&cy<=other.bounds.y1)||(ox>=read.bounds.x0&&ox<=read.bounds.x1&&oy>=read.bounds.y0&&oy<=read.bounds.y1);});
    if(same===-1)texts.push(read);else if(read.confidence>texts[same].confidence)texts[same]=read;
   }
  }
  // LE TEXTE ÉCRIT DE BAS EN HAUT. Une mention le long d'un couloir, d'une limite, d'une façade se
  // lit en tournant la feuille d'un quart de tour : l'image est relue ainsi. Dans l'image tournée
  // (x', y'), un point de l'image d'origine (x, y) est en x' = H − y, y' = x.
  const ocrHeight=Math.round(height*ocrFactor);
  const turned=await sharp(ocrImage).rotate(90).png().toBuffer();
  const {data:side}=await worker.recognize(turned,{},{blocks:true,text:true});
  for(const block of side.blocks??[])for(const paragraph of block.paragraphs)for(const line of paragraph.lines)for(const word of line.words){
   const text=word.text.trim();
   if(word.confidence<60||!/\p{L}{3,}/u.test(text))continue;const b=word.bbox;
   verticalWords.push({text,confidence:word.confidence/100,bounds:{x0:b.y0/ocrScale,y0:(ocrHeight-b.x1)/ocrScale,x1:b.y1/ocrScale,y1:(ocrHeight-b.x0)/ocrScale}});
  }
 } finally {await worker.terminate();}
 const drawingBounds=detectDrawingBounds(pixels,width,height,scale,texts);
 const geometryPixels=drawingPixels(pixels,width,height,scale,drawingBounds);
 const vectorized=vectorizeRasterPlan(geometryPixels,width,height,scale,texts);
 const page:RasterPage={width:width/scale,height:height/scale,segments:vectorized.segments,images:1,texts,verticalWords,sourceKind:'raster',raster:{scale,pixelWidth:width,pixelHeight:height,deskewDegrees:image.deskewDegrees+vectorized.deskewDegrees},waterZones:detectWaterZones(geometryPixels,vectorized.textured,width,height,scale),drawingBounds};
 await mkdir(dir,{recursive:true});await writeFile(file,JSON.stringify(page));return page;
}

export async function extractPdfRasterPage(bytes:ArrayBuffer,pageNumber:number):Promise<RasterPage> {
 const key=createHash('sha256').update(new Uint8Array(bytes)).update(`:raster-v7:${pageNumber}`).digest('hex');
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
 // LE CARTOUCHE RÉSISTE À LA PAGE ENTIÈRE : une texture dense (hachuris d'eau, pochè) dérègle la
 // segmentation du moteur et le titre/échelle disparaît de la lecture — alors qu'il est imprimé
 // dans une bande homogène du bas de planche. Si rien ne ressemble à une échelle, la bande du
 // cartouche est relue seule : c'est la même planche, sans la texture qui l'étouffait.
 if(!/\b1\s*[/:]\s*\d{1,4}\b/.test(texts.map((entry)=>entry.text).join(" "))){
  const pageHeight=rendered.height/scale;
  const bands=await Promise.all([
   ocrRasterZone(bytes,pageNumber,0,pageHeight*0.2).catch(()=>[] as RasterText[]),
   ocrRasterZone(bytes,pageNumber,pageHeight*0.8,pageHeight).catch(()=>[] as RasterText[]),
  ]);
  texts.push(...bands.flat());
 }
 const pixels=ctx.getImageData(0,0,image.width,image.height).data;
 // LA VECTORISATION ARCHITECTURALE : binarisation adaptative, redressement du penchement,
 // effacement des textes — puis traits. Le masque NET sert aux MURS ; les TEXTURES (eau) se
 // lisent sur le masque d'avant effacement, où le hachuris n'a pas été raturé avec les mots.
 const drawingBounds=detectDrawingBounds(pixels,image.width,image.height,scale,texts);
 const geometryPixels=drawingPixels(pixels,image.width,image.height,scale,drawingBounds);
 const vectorized=vectorizeRasterPlan(geometryPixels,image.width,image.height,scale,texts);
 const page:RasterPage={width:rendered.width/scale,height:rendered.height/scale,segments:vectorized.segments,images:1,texts,sourceKind:'raster',raster:{scale,pixelWidth:image.width,pixelHeight:image.height,deskewDegrees:vectorized.deskewDegrees},waterZones:detectWaterZones(geometryPixels,vectorized.textured,image.width,image.height,scale),drawingBounds};
 await mkdir(dir,{recursive:true});await writeFile(file,JSON.stringify(page));return page;
}
