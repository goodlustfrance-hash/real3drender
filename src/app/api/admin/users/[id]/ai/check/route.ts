import { requireSuperAdmin } from '@/lib/auth/session';
import { userStore } from '@/lib/auth/user-store';
import { createSavedKeyCheckHandler } from '@/lib/ai-guard/saved-key-check';
import { resolveSavedConnection } from '@/lib/ai-guard/saved-key-resolution';
import { testProviderConnection } from '@/lib/ai-guard/provider-config-store';
import { listModelsForProviderServer } from '@/lib/ai-guard/provider-models-server';
import { rateLimit } from '@/lib/ai-guard/rate-limiter';
import { validClientId } from '@/lib/ai-guard/client-ai-policy';
import { ForbiddenError } from '@/lib/auth/errors';
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  let actorId = '';
  return createSavedKeyCheckHandler({
    user: async () => {
      actorId = (await requireSuperAdmin()).userId;
      const { id } = await context.params;
      if (!validClientId(id) || !(await userStore.getAccount(id))) throw new ForbiddenError();
      return { userId: id };
    },
    limit: () => rateLimit({ userId: actorId, key: 'saved-key-check', limit: 15, window: 60_000, maxConcurrent: 1 }),
    resolve: resolveSavedConnection, test: testProviderConnection,
    models: (key, capability) => listModelsForProviderServer(key.provider, key.apiKey, fetch, key.baseUrl, capability),
  })(request);
}
