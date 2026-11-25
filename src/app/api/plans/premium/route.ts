import { consumeQuota, quotaLimit } from '@/lib/quota/quota-store';
import { requireVerifiedUser } from "@/lib/auth/session";
import { resolvePlatformProviderKey, platformCapabilityOverride } from "@/lib/ai-guard/provider-config-store";
import { createRateLimiter } from "@/lib/ai-guard/rate-limiter";
import { OpenAIPlanAnalysisProvider } from "@/lib/plan-analysis-provider";
import { PlanAnalysisService } from "@/lib/plan-analysis-service";
import { projectStore } from "@/lib/projects/project-store";
import { projectDocumentFileStore } from "@/lib/projects/project-document-store";
import { createPremiumAnalysisHandler } from "@/lib/premium/analysis-handler";
import { createPremiumAnalysisSaver } from "@/lib/premium/save-analysis";
import { premiumLicenseStore } from "@/lib/premium/license-store";
import { PREMIUM_ANALYSIS_MODEL } from "@/lib/premium/license";

export const runtime = "nodejs";
export const maxDuration = 240;
const credentials = () => {
  if (!platformCapabilityOverride("plan-analysis").enabled) return null;
  const key = resolvePlatformProviderKey("plan-analysis");
  return key?.provider === "openai" ? { apiKey: key.apiKey, model: PREMIUM_ANALYSIS_MODEL } : null;
};
const service = new PlanAnalysisService(() => {
  const key = credentials();
  return key ? new OpenAIPlanAnalysisProvider(key, { premium: true }) : null;
});
const handler = createPremiumAnalysisHandler({
  requireUser: requireVerifiedUser, licenses: premiumLicenseStore, configured: () => !!credentials(),
  analyze: input => service.analyze(input), save: createPremiumAnalysisSaver(projectStore, projectDocumentFileStore),
  limiter: createRateLimiter(),
  quota: async userId => (await consumeQuota({ userId, capability: 'plan-analysis', limit: quotaLimit('plan-analysis', userId) })).allowed,
});
export const GET = handler;
export const POST = handler;
