import type { VideoModel } from './video-models.ts';

/** Labels group actual catalogue entries; they never invent a supported model. */
export function videoModelFamily(model: Pick<VideoModel, 'id' | 'name'>): string {
  const text=`${model.id} ${model.name}`.toLowerCase();
  for(const [pattern,name] of [
    [/grok|x-ai|xai/,'Grok · xAI'], [/kling/,'Kling'], [/veo/,'Veo · Google'],
    [/seedance|bytedance/,'Seedance · ByteDance'], [/flux/,'FLUX · Black Forest Labs'],
    [/wan(?:\b|\d)/,'Wan'], [/runway/,'Runway'], [/hailuo|minimax/,'Hailuo · MiniMax'],
    [/luma|ray-\d/,'Luma'], [/lightricks|ltx/,'LTX · Lightricks'], [/pika/,'Pika'],
    [/sora/,'Sora · OpenAI'], [/heygen/,'HeyGen'], [/happyhorse/,'HappyHorse'],
  ] as const) if(pattern.test(text))return name;
  return 'Autres modèles vidéo';
}
export function groupVideoModels(models: VideoModel[], search=''): Array<{name:string;models:VideoModel[]}> {
  const query=search.trim().toLocaleLowerCase(),groups=new Map<string,VideoModel[]>();
  for(const model of models){
    const name=videoModelFamily(model);
    if(query&&!`${name} ${model.name} ${model.id}`.toLocaleLowerCase().includes(query))continue;
    groups.set(name,[...(groups.get(name)??[]),model]);
  }
  return [...groups].sort(([a],[b])=>a.localeCompare(b,'fr')).map(([name,items])=>({name,models:items}));
}
