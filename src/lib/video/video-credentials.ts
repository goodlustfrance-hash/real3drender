import { platformCapabilityOverride, resolvePersonalProviderKey, resolvePlatformProviderKey, type ProviderCapability } from '../ai-guard/provider-config-store.ts';
import type { RenderKeySelection } from '../render/render-key-selection';
import { DEFAULT_OPENROUTER_VIDEO_MODEL } from './video-generation-provider.ts';

export interface VideoCredentials { apiKey:string;model:string;source:'personal'|'platform' }
const capabilities:ProviderCapability[]=['video-generation','image-render','photo-redesign','design-suggestion','plan-analysis'];
/** Reuse an already integrated provider key, but never cross personal/platform billing. */
export function resolveVideoCredentials(selection:RenderKeySelection,userId:string|undefined,env:NodeJS.ProcessEnv=process.env):VideoCredentials|{error:string}{
  const override=platformCapabilityOverride('video-generation');
  if(!override.enabled||!['openrouter','fal'].includes(selection.provider))return {error:'VIDEO_PROVIDER_NOT_CONFIGURED'};
  for(const capability of capabilities){
    const key=selection.source==='personal'?resolvePersonalProviderKey(capability,userId):resolvePlatformProviderKey(capability);
    if(key?.provider===selection.provider)return {apiKey:key.apiKey,source:selection.source==='personal'?'personal':'platform',model:selection.model||(capability==='video-generation'?key.model:undefined)||(selection.provider==='openrouter'?DEFAULT_OPENROUTER_VIDEO_MODEL:'')};
  }
  if(selection.source==='personal')return {error:'VIDEO_PERSONAL_KEY_MISSING'};
  // Preserve the explicit environment activation rule. Merely having an unrelated env key does not enable video.
  if(selection.provider==='openrouter'&&env.VIDEO_GENERATION_PROVIDER==='openrouter'&&env.OPENROUTER_API_KEY)return {apiKey:env.OPENROUTER_API_KEY,source:'platform',model:selection.model||override.model||env.VIDEO_GENERATION_MODEL||DEFAULT_OPENROUTER_VIDEO_MODEL};
  return {error:'VIDEO_PROVIDER_NOT_CONFIGURED'};
}
