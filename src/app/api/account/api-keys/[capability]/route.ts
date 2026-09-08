import { requireUser } from "../../../../../lib/auth/session.ts";
import { clearPersonalProviderConfig, setPersonalProviderConfig } from "../../../../../lib/ai-guard/provider-config-store.ts";
import { createUserApiKeyClearHandler, createUserApiKeySetHandler } from "../../../../../lib/account/user-api-key-handler.ts";

export const PUT = createUserApiKeySetHandler({ requireUser, setPersonal: setPersonalProviderConfig });
export const DELETE = createUserApiKeyClearHandler({ requireUser, clearPersonal: clearPersonalProviderConfig });
