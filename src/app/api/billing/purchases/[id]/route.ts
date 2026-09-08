import { requireUser } from "@/lib/auth/session";
import { billingDeps } from "@/lib/billing/billing-deps";
import { createPurchaseStatusHandler } from "@/lib/billing/billing-handler";

export const GET = createPurchaseStatusHandler({ requireUser, ...billingDeps });
