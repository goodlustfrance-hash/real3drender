import { requireAdmin } from "@/lib/auth/session";
import { billingStore } from "@/lib/billing/billing-store";
import { emailForUser } from "@/lib/billing/billing-deps";
import { createAdminPackDeleteHandler } from "@/lib/billing/billing-handler";

export const DELETE = createAdminPackDeleteHandler({ requireAdmin, billing: billingStore, emailFor: emailForUser });
