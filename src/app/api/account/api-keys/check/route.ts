import { requireUser } from '@/lib/auth/session';
import { createSavedKeyCheckHandler } from '@/lib/ai-guard/saved-key-check';
import { resolveSavedConnection } from '@/lib/ai-guard/saved-key-resolution';
import { testProviderConnection } from '@/lib/ai-guard/provider-config-store';
import { listModelsForProviderServer } from '@/lib/ai-guard/provider-models-server';
import { rateLimit } from '@/lib/ai-guard/rate-limiter';
export const POST=createSavedKeyCheckHandler({
  user:requireUser,
  limit:userId=>rateLimit({userId,key:'saved-key-check',limit:15,window:60_000,maxConcurrent:1}),
  resolve:resolveSavedConnection,test:testProviderConnection,
  models:(key,capability)=>listModelsForProviderServer(key.provider,key.apiKey,fetch,key.baseUrl,capability),
});
