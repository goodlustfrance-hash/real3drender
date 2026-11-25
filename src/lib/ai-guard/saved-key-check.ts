import { AuthError, ForbiddenError } from '../auth/errors.ts';
import { PROVIDER_CAPABILITIES, type ProviderCapability } from './provider-capabilities.ts';
import { isProviderAllowedFor } from './provider-catalog.ts';

export interface SavedKeyChoice { capability: ProviderCapability; source: 'personal'|'credits'; provider?: string; model?: string }
export interface SavedConnection { apiKey:string; provider:string; source:'personal'|'platform'; model?:string; baseUrl?:string }
export interface KeyCheckResult { ok:boolean; message:string; checkedAt:string; provider?:string; source?:'personal'|'platform'; model?:string; modelStatus?:'listed'|'unconfirmed'|'not_requested' }
interface Dependencies {
  user:()=>Promise<{userId:string}>;
  limit:(userId:string)=>{allowed:boolean;release?:()=>void};
  resolve:(choice:SavedKeyChoice,userId:string)=>SavedConnection|null;
  test:(provider:string,key:string,baseUrl?:string)=>Promise<{ok:boolean;message:string}>;
  models:(connection:SavedConnection,capability:ProviderCapability)=>Promise<Array<{id:string}>>;
}
export function createSavedKeyCheckHandler(deps:Dependencies){return async(request:Request)=>{
  let release:(()=>void)|undefined;
  try {
    const user=await deps.user();
    const raw=await request.text();
    if(raw.length>2048)return Response.json({error:'Demande trop volumineuse.'},{status:413});
    const body=JSON.parse(raw) as SavedKeyChoice & {userId?:unknown;apiKey?:unknown};
    if(!body||body.userId!==undefined||body.apiKey!==undefined||!PROVIDER_CAPABILITIES.includes(body.capability)||body.capability==='email'||!['personal','credits'].includes(body.source)
      ||(body.provider!==undefined&&(typeof body.provider!=='string'||!isProviderAllowedFor(body.capability,body.provider)))
      ||(body.model!==undefined&&(typeof body.model!=='string'||body.model.length>180)))return Response.json({error:'Choix de clé invalide.'},{status:400});
    const limit=deps.limit(user.userId);if(!limit.allowed)return Response.json({error:'Patientez avant de tester à nouveau.'},{status:429});release=limit.release;
    const connection=deps.resolve(body,user.userId);
    if(!connection)return Response.json({ok:false,message:'Aucune clé utilisable pour ce fournisseur et cette source, ou fonctionnalité désactivée. Vérifiez vos réglages IA.',checkedAt:new Date().toISOString()},{headers:{'Cache-Control':'no-store'}});
    const result=await deps.test(connection.provider,connection.apiKey,connection.baseUrl);
    let modelStatus:KeyCheckResult['modelStatus']='not_requested';
    if(result.ok&&connection.model){
      const models=await deps.models(connection,body.capability).catch(()=>[]);
      modelStatus=models.some(model=>model.id===connection.model)?'listed':'unconfirmed';
    }
    // Explicit allow-list: never return the credential or the upstream payload.
    return Response.json({ok:result.ok,message:result.message,checkedAt:new Date().toISOString(),provider:connection.provider,source:connection.source,model:connection.model,modelStatus} satisfies KeyCheckResult,{headers:{'Cache-Control':'no-store'}});
  }catch(error){
    if(error instanceof ForbiddenError)return Response.json({error:'Accès refusé.'},{status:403});
    if(error instanceof AuthError)return Response.json({error:'Connexion requise.'},{status:401});
    if(error instanceof SyntaxError)return Response.json({error:'Demande invalide.'},{status:400});
    return Response.json({error:'Le test n’a pas pu aboutir. Réessayez.'},{status:503});
  }finally{release?.();}
};}
