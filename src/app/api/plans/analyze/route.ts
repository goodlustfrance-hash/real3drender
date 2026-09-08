import { requireVerifiedUser } from "../../../../lib/auth/session.ts";
import { rateLimit } from "../../../../lib/ai-guard/rate-limiter.ts";
import { getPlanAnalysisProvider } from "../../../../lib/plan-analysis-provider.ts";
import { createAnalyzeHandler } from "../../../../lib/plan-analyze-handler.ts";
import { createAiCallLogger } from "../../../../lib/ai-guard/ai-call-log.ts";
import { projectStore } from "../../../../lib/projects/project-store.ts";
import { consumeQuota } from "../../../../lib/quota/quota-store.ts";

// La logique elle-même vit dans plan-analyze-handler.ts (testable en Node nu) : ce fichier ne
// fait qu'assembler les implémentations réelles (session cookie, limiteur en mémoire, quota
// mensuel réel, provider OpenAI, log silencieux sauf AI_CALL_LOG=1, store de projets fichier réel)
// attendues par Next.js pour une route App Router.
export const POST = createAnalyzeHandler({ requireUser: requireVerifiedUser, rateLimit, consumeQuota, providerFactory: getPlanAnalysisProvider, log: createAiCallLogger(), projects: projectStore });
