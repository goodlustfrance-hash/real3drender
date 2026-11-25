import { falInputFields, type FalInputFields } from '../render/image-edit-core.ts';
import { selectVideoModels, VIDEO_FORMATS, validVideoDuration, declaredVideoSeconds, type VideoModel } from './video-models.ts';

const cache = new Map<string, {at:number; models:VideoModel[]}>();
export function falVideoContract(fields: FalInputFields | null): { first: string; last?: string } | null {
  if (!fields) return null;
  const first = ['image_url','start_image_url','first_frame_url'].find(key=>fields.properties[key]);
  if (!first) return null;
  const last = ['end_image_url','last_frame_url','end_frame_url','tail_image_url'].find(key=>fields.properties[key]);
  return {first,...(last?{last}:{})};
}
export function falVideoModel(id: string, name: string, fields: FalInputFields | null): VideoModel {
  const contract=falVideoContract(fields),duration=fields?.properties.duration;
  const durations=(duration?.enum?.map(declaredVideoSeconds) ?? (duration?.minimum !== undefined && duration.maximum !== undefined ? Array.from({length:29},(_,i)=>i+2).filter(n=>n>=duration.minimum!&&n<=duration.maximum!) : [])).filter(validVideoDuration);
  const aspect=fields?.properties.aspect_ratio;
  const formats=aspect ? VIDEO_FORMATS.filter(f=>aspect.enum?.includes(f)) : [...VIDEO_FORMATS]; // No aspect field: the prepared first image defines its shape.
  const accepted=new Set(['prompt','duration','aspect_ratio',contract?.first,contract?.last]);
  const unknownRequired=fields?.required.filter(key=>!accepted.has(key)&&fields.properties[key]?.default===undefined) ?? [];
  return {id,name,durations,formats,firstFrame:!!contract,lastFrame:!!contract?.last,requiresLastFrame:!!contract?.last&&!!fields?.required.includes(contract.last),...(!contract||!durations.length||!formats.length||unknownRequired.length ? {unavailableReason:'Ce contrat vidéo n’est pas pris en charge par cet atelier. Aucun appel ne sera lancé.'}: {})};
}
/** Public capability checks only; this never submits a generation or uses an API key. */
export async function listVideoModels(provider: string, fetchImpl: typeof fetch = fetch): Promise<VideoModel[]> {
  if (provider!=='openrouter'&&provider!=='fal') return [];
  const hit=cache.get(provider);if(hit&&Date.now()-hit.at<5*60_000)return hit.models;
  const url=provider==='openrouter'?'https://openrouter.ai/api/v1/videos/models':'https://fal.ai/api/models?categories=image-to-video';
  const response=await fetchImpl(url,{signal:AbortSignal.timeout(8000)});
  if(!response.ok)throw Error('VIDEO_CATALOG_UNAVAILABLE');
  const payload=await response.json();let models:VideoModel[];
  if(provider==='openrouter')models=selectVideoModels(payload);
  else {
    // The public catalogue is paginated. Check every published page, not just the first 40 models.
    // Bound discovery time and concurrency: a slow schema is unavailable, never guessed.
    const deadline=AbortSignal.timeout(32_000);
    const read:typeof fetch=(input,init)=>fetchImpl(input,{...init,signal:AbortSignal.any([deadline,...(init?.signal?[init.signal]:[])])});
    const pageCount=Math.min(10,Number.isInteger(payload.pages)?Math.max(1,payload.pages):1);
    const pages=await Promise.all(Array.from({length:pageCount-1},async(_,i)=>{
      const page=await read(`${url}&page=${i+2}`,{signal:AbortSignal.timeout(8000)});
      if(!page.ok)throw Error('VIDEO_CATALOG_UNAVAILABLE');
      return page.json();
    }));
    const all=[payload,...pages].flatMap(page=>Array.isArray(page.items)?page.items:[]);
    const entries=[...new Map(all.filter((m:{id?:string;category?:string;deprecated?:boolean})=>typeof m.id==='string'&&m.category==='image-to-video'&&!m.deprecated).map((m:{id:string;title?:string})=>[m.id,m] as const)).values()];
    models=[];
    for(let i=0;i<entries.length;i+=24){
      const batch=await Promise.all(entries.slice(i,i+24).map(async(m:{id:string;title?:string})=>falVideoModel(m.id,m.title||m.id,await falInputFields(m.id,read))));models.push(...batch);
    }
  }
  cache.set(provider,{at:Date.now(),models});return models;
}
export function resetVideoModelCache(){cache.clear();}
