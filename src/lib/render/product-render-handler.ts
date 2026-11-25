import { clientAiAccessResponse } from '../ai-guard/client-ai-policy.ts';
import sharp from 'sharp';
import { AuthError, EmailNotVerifiedError } from '../auth/errors.ts';
import { parseAiKeySelection, isRenderSelectionError, type RenderKeySelection } from './render-key-selection.ts';
import { modelSupportsTask } from '../ai-guard/model-capabilities.ts';
import { rateLimitResponse } from '../ai-guard/http.ts';
import { creditsBusyResponse, insufficientCreditsResponse, type CreditGate, type CreditHold } from '../credits/credit-gate.ts';
import type { RateLimitParams, RateLimitDecision } from '../ai-guard/rate-limiter.ts';
import type { ImageEditClient } from './image-edit-core.ts';
import type { AiCallSink } from '../ai-guard/ai-call-log.ts';

interface Credentials {apiKey:string;model:string;source:'personal'|'platform'}
interface Dependencies {
  requireUser:()=>Promise<{userId:string}>;
  rateLimit:(params:RateLimitParams)=>RateLimitDecision;
  resolve:(selection:RenderKeySelection,userId:string)=>Credentials|{error:string};
  models:(provider:string,key:string)=>Promise<Array<{id:string}>>;
  client:(provider:string)=>ImageEditClient|null;
  credits:CreditGate;
  quota:(userId:string)=>Promise<boolean>;
  claim:(userId:string,requestId:string)=>Promise<boolean>;
  log:AiCallSink;
}
const MAX_BODY=16_000_000;
async function readBody(request:Request):Promise<Record<string,unknown>> {
  if(Number(request.headers.get('content-length'))>MAX_BODY)throw Error('INPUT');
  const reader=request.body?.getReader();if(!reader)throw Error('INPUT');
  const parts:Uint8Array[]=[];let size=0;
  try{for(;;){const result=await reader.read();if(result.done)break;size+=result.value.length;if(size>MAX_BODY){await reader.cancel();throw Error('INPUT');}parts.push(result.value);}}
  finally{reader.releaseLock();}
  const value=JSON.parse(Buffer.concat(parts).toString('utf8'));
  if(!value||typeof value!=='object'||Array.isArray(value))throw Error('INPUT');return value;
}
async function pngImage(value:unknown,maxBytes=12_000_000){
  if(typeof value!=='string'||value.length>maxBytes*1.4||!/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(value))throw Error('IMAGE');
  const bytes=Buffer.from(value.slice(value.indexOf(',')+1),'base64');
  const input=sharp(bytes,{limitInputPixels:16_777_216,failOn:'error'}),metadata=await input.metadata();
  if(!metadata.width||!metadata.height||metadata.width>4096||metadata.height>4096||(metadata.pages??1)>1)throw Error('IMAGE');
  const png=await input.png().toBuffer();if(png.length>maxBytes)throw Error('IMAGE');
  return {image:`data:image/png;base64,${png.toString('base64')}`,width:metadata.width,height:metadata.height};
}

/** Product image refinement, using the same key resolver, models, quota and ledger as scene renders. */
export function createProductRenderHandler(deps:Dependencies){
  return async(request:Request):Promise<Response>=>{
    let release:(()=>void)|undefined,hold:CreditHold|undefined,userId='',settled=false;
    try{
      ({userId}=await deps.requireUser());
      const decision=deps.rateLimit({userId,key:'image-render',limit:12,window:60_000,maxConcurrent:1});
      if(!decision.allowed)return rateLimitResponse(decision);release=decision.release;
      let body:Record<string,unknown>;
      try{body=await readBody(request);}catch{return Response.json({error:'Demande invalide ou trop volumineuse.'},{status:400});}
      if(body.confirmed!==true)return Response.json({error:'Confirmez le fournisseur et le coût avant de générer.'},{status:400});
      if(typeof body.requestId!=='string'||!/^[a-zA-Z0-9-]{16,100}$/.test(body.requestId)||typeof body.prompt!=='string'||body.prompt.length>4000||!['credits','personal'].includes(String(body.source))||!body.model)return Response.json({error:'Choisissez la source, le modèle et une instruction valide.'},{status:400});
      const selection=parseAiKeySelection({...body,taskType:'render-product'},'image-render','PRODUCT_RENDER');
      if(isRenderSelectionError(selection))return Response.json({error:selection.message},{status:400});
      let base:Awaited<ReturnType<typeof pngImage>>;
      try{base=await pngImage(body.image);}catch{return Response.json({error:'Capture illisible. Préparez à nouveau votre image studio.'},{status:400});}
      const credentials=deps.resolve(selection,userId);
      if('error'in credentials)return Response.json({error:selection.source==='personal'?'Votre clé personnelle n’est pas configurée pour ce fournisseur.':'Ce fournisseur n’est pas configuré pour les rendus.'},{status:409});
      if(!modelSupportsTask(selection.provider,credentials.model,'render-product'))return Response.json({error:'Ce modèle ne peut pas modifier une image.'},{status:400});
      const models=await deps.models(selection.provider,credentials.apiKey).catch(()=>null);
      if(!models?.some(m=>m.id===credentials.model))return Response.json({error:'Ce modèle n’est pas disponible dans le catalogue du fournisseur. Actualisez la liste.'},{status:409});
      const client=deps.client(selection.provider);if(!client)return Response.json({error:'Fournisseur incompatible avec le rendu d’objet.'},{status:400});
      if(!(await deps.claim(userId,body.requestId)))return Response.json({error:'Cette demande a déjà été prise en compte. Aucun nouvel appel IA n’a été lancé.'},{status:409});
      const accessDenied=clientAiAccessResponse(userId,credentials.source);
      if(accessDenied)return accessDenied;
      hold=await deps.credits.reserve({userId,capability:'image-render',reference:`product:${body.requestId}`,personalKey:credentials.source==='personal',model:credentials.model});
      if(hold.status==='insufficient')return insufficientCreditsResponse(hold.required,hold.balance);
      if(hold.status==='busy')return creditsBusyResponse();
      if(hold.status==='skipped'&&hold.reason==='already-paid')return Response.json({error:'Cette demande a déjà été facturée. Aucun nouvel appel lancé.'},{status:409});
      if(!(await deps.quota(userId)))return Response.json({error:'Votre quota de rendus est atteint.'},{status:429});
      const started=Date.now();request.signal.throwIfAborted();
      try{
        const outcome=await client.edit({apiKey:credentials.apiKey,model:credentials.model,images:[base.image],timeoutMs:110_000,signal:request.signal,
          systemPrompt:'Create a photorealistic product photograph from the provided 3D studio image. Preserve the exact product silhouette, proportions, number of parts, colors, materials, artwork and logos. Keep the complete object visible with a margin on all sides, with the same viewpoint. Improve realistic material response, illumination and contact shadows. Do not crop, redesign or invent components. Return one image.',
          prompt:body.prompt.trim()||'Photographie de catalogue haut de gamme de cet objet, fond studio clair, meuble entier et logo conservé.'});
        const output=await pngImage(outcome.image,20_000_000);
        if(hold.status==='reserved')await deps.credits.commit({userId,reservationId:hold.reservationId,capability:'image-render',provider:selection.provider,model:credentials.model});
        settled=true;deps.log({capability:'image-render',taskType:'render-product',requestId:body.requestId,provider:selection.provider,model:credentials.model,keySource:credentials.source,durationMs:Date.now()-started,success:true,costUsd:outcome.costUsd});
        return Response.json({...output,provider:selection.provider,model:credentials.model,source:credentials.source},{headers:{'Cache-Control':'no-store'}});
      }catch{
        deps.log({capability:'image-render',taskType:'render-product',requestId:body.requestId,provider:selection.provider,model:credentials.model,keySource:credentials.source,durationMs:Date.now()-started,success:false,errorCode:'PRODUCT_RENDER_FAILED'});
        return Response.json({error:'Le fournisseur n’a pas livré d’image exploitable. Aucun autre fournisseur n’a été appelé. Vérifiez votre clé ou choisissez un autre modèle.'},{status:502});
      }
    }catch(error){
      if(error instanceof EmailNotVerifiedError)return Response.json({error:'Confirmez votre adresse e-mail avant de générer.'},{status:403});
      if(error instanceof AuthError)return Response.json({error:'Connectez-vous pour générer une image.'},{status:401});
      return Response.json({error:'Le rendu n’a pas pu être préparé. Réessayez.'},{status:500});
    }finally{try{if(!settled&&hold?.status==='reserved')await deps.credits.release({userId,reservationId:hold.reservationId,note:'Rendu produit non livré'});}finally{release?.();}}
  };
}
