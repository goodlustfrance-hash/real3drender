import { requireVerifiedUser } from "../../../../../lib/auth/session.ts";
import { rateLimit } from "../../../../../lib/ai-guard/rate-limiter.ts";
import { createAiCallLogger } from "../../../../../lib/ai-guard/ai-call-log.ts";
import { getDesignSuggestionProvider } from "../../../../../lib/design/design-suggestion-provider.ts";
import { createDesignVariantsHandler } from "../../../../../lib/design/design-handler.ts";
import { projectStore } from "../../../../../lib/projects/project-store.ts";
import { consumeQuota } from "../../../../../lib/quota/quota-store.ts";

// Même principe que src/app/api/projects/[id]/renders/route.ts : la logique vit dans
// design-handler.ts (testable en Node nu), ce fichier ne fait qu'assembler les implémentations
// réelles. getDesignSuggestionProvider() renvoie toujours `null` en V1 (voir
// design-suggestion-provider.ts) : cette route reste fonctionnelle mais échoue proprement avec
// DESIGN_PROVIDER_NOT_CONFIGURED tant qu'aucun fournisseur réel n'est câblé.
export const POST = createDesignVariantsHandler({ requireUser: requireVerifiedUser, rateLimit, consumeQuota, providerFactory: getDesignSuggestionProvider, log: createAiCallLogger(), projects: projectStore });
