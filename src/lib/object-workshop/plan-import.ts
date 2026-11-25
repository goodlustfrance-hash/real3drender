import sharp from 'sharp';
import { randomUUID } from 'node:crypto';
import { MAX_PLAN_REFERENCES, validatePlanReferences, type PlanReference } from './plan-references.ts';

/** Raster references only: the user's outlines and explicit dimensions define the solid. */
export async function importObjectPlans(files:File[]):Promise<PlanReference[]> {
  if(!files.length||files.length>MAX_PLAN_REFERENCES||files.reduce((s,f)=>s+f.size,0)>30*1024*1024)throw Error('Choisissez 1 à 12 fichiers, 30 Mo au total maximum.');
  const result:PlanReference[]=[];
  async function image(bytes:Buffer,name:string){
    if(result.length>=MAX_PLAN_REFERENCES)throw Error('Le dossier dépasse 12 pages. Sélectionnez un PDF plus court.');
    const {data,info}=await sharp(bytes,{limitInputPixels:40_000_000}).rotate().resize({width:1600,height:1600,fit:'inside',withoutEnlargement:true}).flatten({background:'#ffffff'}).jpeg({quality:86}).toBuffer({resolveWithObject:true});
    result.push({id:randomUUID(),name:name.slice(0,160),view:'front',dataUrl:`data:image/jpeg;base64,${data.toString('base64')}`,width:info.width,height:info.height});
  }
  for(const file of files){
    const bytes=Buffer.from(await file.arrayBuffer());
    if(/\.pdf$/i.test(file.name)){
      if(!bytes.subarray(0,1024).includes(Buffer.from('%PDF-')))throw Error('Ce fichier ne contient pas un PDF valide.');
      const [{getDocument},{createCanvas}]=await Promise.all([import('pdfjs-dist/legacy/build/pdf.mjs'),import('@napi-rs/canvas')]);
      const task=getDocument({data:new Uint8Array(bytes),maxImageSize:40_000_000,standardFontDataUrl:`${process.cwd()}/node_modules/pdfjs-dist/standard_fonts/`});
      try{
        const pdf=await task.promise;
        if(pdf.numPages+result.length>MAX_PLAN_REFERENCES)throw Error('Le dossier dépasse 12 pages. Sélectionnez un PDF plus court.');
        for(let n=1;n<=pdf.numPages;n++){
          const page=await pdf.getPage(n),base=page.getViewport({scale:1});
          const view=page.getViewport({scale:Math.min(2,1600/Math.max(base.width,base.height))});
          const canvas=createCanvas(Math.ceil(view.width),Math.ceil(view.height));
          await page.render({canvas:null,canvasContext:canvas.getContext('2d') as never,viewport:view}).promise;
          await image(canvas.toBuffer('image/png'),`${file.name} · page ${n}`);page.cleanup();
        }
      }finally{await task.destroy();}
    }else{
      if(!/\.(png|jpe?g|webp)$/i.test(file.name))throw Error('Formats des plans : PDF, PNG, JPG ou WebP.');
      await image(bytes,file.name);
    }
  }
  return validatePlanReferences(result);
}
