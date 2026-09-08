import { requireAdmin } from "@/lib/auth/session";
import { createProviderConfigSetHandler, createProviderConfigClearHandler } from "@/lib/admin/provider-config-handler";
import { setPlatformProviderConfig, clearPlatformProviderConfig, setPersonalProviderConfig, clearPersonalProviderConfig } from "@/lib/ai-guard/provider-config-store";

export const PUT = createProviderConfigSetHandler({ requireAdmin, setPlatform: setPlatformProviderConfig, setPersonal: setPersonalProviderConfig });
export const DELETE = createProviderConfigClearHandler({ requireAdmin, clearPlatform: clearPlatformProviderConfig, clearPersonal: clearPersonalProviderConfig });
