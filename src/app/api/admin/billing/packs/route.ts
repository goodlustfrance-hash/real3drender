import { requireAdmin } from "@/lib/auth/session";
import { billingStore } from "@/lib/billing/billing-store";
import { emailForUser } from "@/lib/billing/billing-deps";
import { createAdminPackSaveHandler } from "@/lib/billing/billing-handler";

export const POST = createAdminPackSaveHandler({ requireAdmin, billing: billingStore, emailFor: emailForUser });
