import { requireUser } from '@/lib/auth/session';
import { AuthError } from '@/lib/auth/errors';
import { projectStore } from '@/lib/projects/project-store';
import { confirmArchitecturalResolution } from '@/lib/architecture/user-resolution';
import { buildArchitecturalCompleteness } from '@/lib/architecture/completeness';
export async function POST(request:Request,context:{params:Promise<{id:string}>}) {
 try {
  const user=await requireUser(),{id}=await context.params;
  const project=await projectStore.getForUser(id,user.userId);
  if(!project?.plan)return Response.json({error:'Projet introuvable.'},{status:404});
  const body=await request.json();
  const plan=confirmArchitecturalResolution(project.plan,body,user.userId,new Date().toISOString());
  plan.architecturalCompleteness=buildArchitecturalCompleteness(plan,plan.architecturalCompleteness?.entries??[],plan.architecturalCompleteness?.coverage??[]);
  await projectStore.savePlanIfOwned(id,user.userId,plan);
  return Response.json({plan});
 } catch(error){return Response.json({error:error instanceof AuthError?'Authentification requise.':error instanceof Error&&['STALE_ELEMENT','INVALID_CONFIRMATION','HOST_DOES_NOT_SUPPORT_FOOTPRINT','OTHER_CONFLICT_REMAINS'].includes(error.message)?error.message:'Résolution non enregistrée.'},{status:error instanceof AuthError?401:409});}
}
