import { requireSuperAdmin } from "@/lib/auth/session";
import { userStore } from "@/lib/auth/user-store";
import { createPremiumLicenseHandler } from "@/lib/premium/license-handler";
import { premiumLicenseStore } from "@/lib/premium/license-store";

const handler = createPremiumLicenseHandler({ requireSuperAdmin, userExists: async id => !!await userStore.getAccount(id), licenses: premiumLicenseStore });
export const GET = handler;
export const PUT = handler;
export const DELETE = handler;
