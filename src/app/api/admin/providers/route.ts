import { requireAdmin } from "@/lib/auth/session";
import { createProviderConfigListHandler, createProviderConfigTestHandler } from "@/lib/admin/provider-config-handler";
import { getProviderConfigStatuses, listProviderAudit, testProviderConnection } from "@/lib/ai-guard/provider-config-store";

export const GET = createProviderConfigListHandler({ requireAdmin, getStatuses: getProviderConfigStatuses, listAudit: listProviderAudit });
export const POST = createProviderConfigTestHandler({ requireAdmin, testConnection: testProviderConnection });
