import { requireAdmin } from "@/lib/auth/session";
import { billingStore } from "@/lib/billing/billing-store";
import { emailForUser } from "@/lib/billing/billing-deps";
import { createAdminBillingListHandler } from "@/lib/billing/billing-handler";

export const GET = createAdminBillingListHandler({ requireAdmin, billing: billingStore, emailFor: emailForUser });
