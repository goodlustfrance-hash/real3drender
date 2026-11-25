import { parseAiKeySelection, isRenderSelectionError } from '../render/render-key-selection.ts';
import { resolveVideoCredentials } from './video-credentials.ts';
import { listVideoModels } from './video-model-catalog.ts';
import { videoModelProblem } from './video-models.ts';
import { OpenRouterVideoGenerationProvider } from './video-generation-provider.ts';
import { FalVideoGenerationProvider } from './fal-video-adapter.ts';
import { prepareVideoReference } from './video-reference.ts';
import type { VideoGenerationProvider, VideoGenerationRequest } from './types';
export type VideoPreparation = {provider: VideoGenerationProvider; keySource:'personal'|'platform'} | {error:string;code:string};
/** Verify capabilities and both actual images before reserving money or creating a job. */
export async function prepareVideoGeneration(raw: unknown, input: VideoGenerationRequest, userId:string):Promise<VideoPreparation>{
  if(!raw||typeof raw!=='object')return {code:'VIDEO_MODEL_REQUIRED',error:'Choisissez votre IA avant de générer.'};
  const value=raw as Record<string,unknown>;
  if(!['credits','personal'].includes(String(value.source))||!value.model)return {code:'VIDEO_MODEL_REQUIRED',error:'Choisissez la clé et le modèle à utiliser.'};
  const selection=parseAiKeySelection({source:value.source,provider:value.provider,model:value.model},'video-generation','VIDEO');
  if(isRenderSelectionError(selection))return {code:selection.code,error:selection.message};
  const credentials=resolveVideoCredentials(selection,userId);
  if('error'in credentials)return {code:credentials.error,error:'La clé choisie n’est pas disponible pour ce fournisseur. Vérifiez Paramètres → IA.'};
  const models=await listVideoModels(selection.provider).catch(()=>null);
  if(!models)return {code:'VIDEO_CATALOG_UNAVAILABLE',error:'Le catalogue vidéo est momentanément indisponible. Actualisez avant de lancer une génération.'};
  const problem=videoModelProblem(models.find(m=>m.id===credentials.model),input.duration,input.format,!!input.endImage);
  if(problem)return {code:'VIDEO_MODEL_INCOMPATIBLE',error:problem};
  try {
    await prepareVideoReference(input.referenceImage!,input.format);
    if(input.endImage)await prepareVideoReference(input.endImage,input.format);
  }catch{return {code:'VIDEO_INVALID_INPUT',error:'L’une des images est illisible. Importez une image PNG, JPEG ou WebP valide.'};}
  return {provider:selection.provider==='fal'?new FalVideoGenerationProvider(credentials):new OpenRouterVideoGenerationProvider(credentials),keySource:credentials.source};
}
