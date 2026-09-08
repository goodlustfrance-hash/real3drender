import { requireUser } from "@/lib/auth/session";
import { billingDeps } from "@/lib/billing/billing-deps";
import { createBillingOverviewHandler } from "@/lib/billing/billing-handler";

export const GET = createBillingOverviewHandler({ requireUser, ...billingDeps });
