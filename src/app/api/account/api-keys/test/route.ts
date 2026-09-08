import { requireUser } from "../../../../../lib/auth/session.ts";
import { testProviderConnection } from "../../../../../lib/ai-guard/provider-config-store.ts";
import { createUserApiKeyTestHandler } from "../../../../../lib/account/user-api-key-handler.ts";

// « Tester » : appel réel mais en lecture seule côté fournisseur, jamais une génération payante,
// et la clé testée n'est jamais persistée par cette route.
export const POST = createUserApiKeyTestHandler({ requireUser, testConnection: testProviderConnection });
