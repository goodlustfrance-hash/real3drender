import { requireAdmin, requireSuperAdmin } from '@/lib/auth/session';
import { userStore } from '@/lib/auth/user-store';
import { clientAiPolicyStore } from '@/lib/ai-guard/client-ai-policy';
import { getPersonalProviderStatuses } from '@/lib/ai-guard/provider-config-store';
import { currentQuotaLimits, quotaStore } from '@/lib/quota/quota-store';
import { createClientAiHandler } from '@/lib/admin/client-ai-handler';
const handler = createClientAiHandler({
  admin: requireAdmin, superAdmin: requireSuperAdmin,
  exists: async id => !!(await userStore.getAccount(id)),
  save: clientAiPolicyStore.set,
  view: async id => ({
    policy: clientAiPolicyStore.get(id), defaults: currentQuotaLimits(),
    usage: await quotaStore.getUsage(id, currentQuotaLimits(id)),
    keys: getPersonalProviderStatuses(id).filter(item => item.capability !== 'email').map(({ capability, personal }) => ({ capability, configured: personal.configured, provider: personal.provider, model: personal.model })),
  }),
});
export const GET = handler;
export const PATCH = handler;
