import { AuthError } from '../auth/errors.ts';
import type { VideoModel } from './video-models';
import type { VideoMetadata } from './video-store';
import type { VideoJob } from './video-job-store';

export interface VideoModelHistory { successes:number; failures:number; lastSuccess?:string; lastFailure?:string }
export interface VideoModelsPayload {provider:string;models:VideoModel[];providers:Array<{id:'openrouter'|'fal';name:string;credits:boolean;personal:boolean}>;evidence:Record<string,VideoModelHistory>;checkedAt:string}
export function modelHistory(provider:string,videos:VideoMetadata[],jobs:VideoJob[]):Record<string,VideoModelHistory>{
  const result:Record<string,VideoModelHistory>={};
  for(const video of videos){if(video.providerName!==provider||!video.model)continue;const item=result[video.model]??={successes:0,failures:0};item.successes++;if(!item.lastSuccess||item.lastSuccess<video.createdAt)item.lastSuccess=video.createdAt;}
  for(const job of jobs){if(job.providerName!==provider||!job.model||job.status!=='failed')continue;const item=result[job.model]??={successes:0,failures:0};item.failures++;if(!item.lastFailure||item.lastFailure<job.updatedAt)item.lastFailure=job.updatedAt;}
  return result;
}
interface Deps{
  user:()=>Promise<{userId:string}>;
  project:(id:string,userId:string)=>Promise<unknown>;
  models:(provider:string)=>Promise<VideoModel[]>;
  available:(provider:string,source:'credits'|'personal',userId:string)=>boolean;
  videos:(scope:{userId:string;projectId:string})=>Promise<VideoMetadata[]>;
  jobs:(scope:{userId:string;projectId:string})=>Promise<VideoJob[]>;
}
export function createVideoModelsHandler(deps:Deps){return async(request:Request,context:{params:Promise<{id:string}>})=>{
  try{
    const user=await deps.user(),{id}=await context.params;
    if(!await deps.project(id,user.userId))return Response.json({error:'Projet introuvable.'},{status:404});
    const provider=new URL(request.url).searchParams.get('provider')||'openrouter';
    if(!['openrouter','fal'].includes(provider))return Response.json({error:'Fournisseur vidéo non pris en charge.'},{status:400});
    const scope={userId:user.userId,projectId:id};
    const [models,videos,jobs]=await Promise.all([deps.models(provider),deps.videos(scope),deps.jobs(scope)]);
    const payload:VideoModelsPayload={provider,models,providers:([{id:'openrouter',name:'OpenRouter'},{id:'fal',name:'fal.ai'}] as const).map(p=>({...p,credits:deps.available(p.id,'credits',user.userId),personal:deps.available(p.id,'personal',user.userId)})),evidence:modelHistory(provider,videos,jobs),checkedAt:new Date().toISOString()};
    return Response.json(payload,{headers:{'Cache-Control':'private, no-store'}});
  }catch(error){return Response.json({error:error instanceof AuthError?'Connectez-vous pour choisir votre IA.':'La liste des IA n’a pas pu être vérifiée. Réessayez.'},{status:error instanceof AuthError?401:503});}
};}
