import { platformCapabilityOverride, resolvePersonalProviderKey, resolvePlatformProviderKey } from './provider-config-store.ts';
import { resolveImageRenderCredentials, describeOpenRouterImageProvider } from '../render/image-render-provider.ts';
import { resolvePhotoRedesignCredentials, describeOpenRouterPhotoRedesignProvider } from '../photo-redesign/photo-redesign-provider.ts';
import { resolveVideoCredentials } from '../video/video-credentials.ts';
import { describeOpenRouterVideoGenerationProvider } from '../video/video-generation-provider.ts';
import { resolvePlanAnalysis } from '../plan-analysis-provider.ts';
import { describeOpenRouterDesignProvider } from '../design/design-suggestion-provider.ts';
import type { SavedKeyChoice, SavedConnection } from './saved-key-check';

/** Same key resolution as production. The secret stays inside this server module. */
export function resolveSavedConnection(choice:SavedKeyChoice,userId:string):SavedConnection|null{
  const {capability,source}=choice;
  if(!platformCapabilityOverride(capability).enabled)return null;
  const stored=source==='personal'?resolvePersonalProviderKey(capability,userId):resolvePlatformProviderKey(capability);
  const fallback=source==='credits'?(capability==='image-render'?describeOpenRouterImageProvider():capability==='photo-redesign'?describeOpenRouterPhotoRedesignProvider():capability==='video-generation'?describeOpenRouterVideoGenerationProvider():capability==='design-suggestion'?describeOpenRouterDesignProvider():null):null;
  let provider=choice.provider||stored?.provider||fallback?.provider;
  if(capability==='video-generation'){
    // Video may reuse an existing key from another workshop, with the same billing scope.
    provider=provider||(['openrouter','fal'].find(id=>!('error' in resolveVideoCredentials({source,provider:id},userId))));
    if(!provider)return null;
    const key=resolveVideoCredentials({source,provider,model:choice.model||undefined},userId);
    return 'error'in key?null:{...key,provider};
  }
  if(capability==='image-render'||capability==='photo-redesign'){
    if(!provider)return null;
    const key=(capability==='image-render'?resolveImageRenderCredentials:resolvePhotoRedesignCredentials)({source,provider,model:choice.model||undefined},userId);
    return 'error'in key?null:{...key,provider};
  }
  if(stored&&(!provider||stored.provider===provider))return {...stored,model:choice.model||stored.model};
  if(source==='personal')return null;
  if(capability==='plan-analysis'){
    const resolved=resolvePlanAnalysis(undefined);
    if(!resolved.configured||!resolved.apiKey||(provider&&resolved.configured.provider!==provider))return null;
    return {apiKey:resolved.apiKey,provider:resolved.configured.provider,source:'platform',model:choice.model||resolved.configured.model,baseUrl:resolved.configured.baseUrl};
  }
  if(capability==='design-suggestion'&&fallback&&(!provider||provider===fallback.provider)&&process.env.OPENROUTER_API_KEY)return {apiKey:process.env.OPENROUTER_API_KEY,source:'platform',provider:fallback.provider,model:choice.model||fallback.model};
  return null;
}
