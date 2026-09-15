import { AuthError } from '../auth/errors.ts';
import type { AuthenticatedUser } from '../auth/users.ts';
import type { RenderFileReader, RenderReviewWriter } from './render-store.ts';
import type { RenderEvidenceStore } from './render-evidence-store.ts';
import { RENDER_REVIEW_CHECKS, type RenderReview } from './render-review.ts';
export function createRenderReviewHandler(deps:{requireUser:()=>Promise<AuthenticatedUser>;renders:RenderFileReader&RenderReviewWriter;evidence:Pick<RenderEvidenceStore,'read'>}) {
 return async function PATCH(request:Request,context:{params:Promise<{id:string;renderId:string}>}) {
  try {
   const user=await deps.requireUser(),{id,renderId}=await context.params;
   if(![id,renderId].every(v=>/^[a-zA-Z0-9_-]{1,100}$/.test(v)))return Response.json({error:'Identifiant invalide'},{status:400});
   const item=await deps.renders.getFile({userId:user.userId,projectId:id,renderId});if(!item)return Response.json({error:'Rendu introuvable'},{status:404});
   const body=await request.json().catch(()=>null);
   if(!body||!['accepted','rejected'].includes(body.status)||typeof body.reason!=='string'||body.reason.trim().length<3||body.reason.length>2000)return Response.json({error:'Choisissez une décision et indiquez sa raison.'},{status:400});
   const checks=Array.isArray(body.checks)?body.checks.filter((v:unknown)=>typeof v==='string'&&RENDER_REVIEW_CHECKS.includes(v as typeof RENDER_REVIEW_CHECKS[number])):[];
   let sourceHash:string|undefined;
   if(body.status==='accepted') {
    if(item.metadata.architectureValidation?.potentialVerdict==='REJECTED'||item.metadata.architectureValidation?.status==='unavailable')return Response.json({error:'Le contrôle architectural empêche cette validation.'},{status:409});
    if(!RENDER_REVIEW_CHECKS.every(c=>checks.includes(c)))return Response.json({error:'Comparez et vérifiez chaque critère avant de valider.'},{status:400});
    if(!item.metadata.renderJobId)return Response.json({error:'Capture source absente : validation impossible.'},{status:409});
    const evidence=await deps.evidence.read({userId:user.userId,projectId:id,jobId:item.metadata.renderJobId});
    if(evidence.sourceHash!==item.metadata.sourceHash||body.sourceHash!==evidence.sourceHash||!evidence.source.sourceRgb)return Response.json({error:'La comparaison ne correspond pas à la capture source.'},{status:409});
    sourceHash=evidence.sourceHash;
   }
   const review:RenderReview={status:body.status,reason:body.reason.trim(),checks,sourceHash,decidedAt:new Date().toISOString()};
   const metadata=await deps.renders.setReview({userId:user.userId,projectId:id,renderId,review});
   if(!metadata)return Response.json({error:'Décision non enregistrée.'},{status:409});
   return Response.json({render:metadata},{headers:{'Cache-Control':'private, no-store'}});
  } catch(error) {
   if(error instanceof AuthError)return Response.json({error:'Authentification requise'},{status:401});
   return Response.json({error:'Comparaison indisponible. Aucune validation enregistrée.'},{status:409});
  }
 };
}
