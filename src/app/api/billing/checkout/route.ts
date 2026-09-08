import { requireUser } from "@/lib/auth/session";
import { billingDeps } from "@/lib/billing/billing-deps";
import { createCheckoutHandler } from "@/lib/billing/billing-handler";

// Le montant facturé est relu dans la grille côté serveur à partir du seul `packId` reçu — voir
// createCheckoutHandler : aucun prix envoyé par le navigateur n'est jamais pris en compte.
export const POST = createCheckoutHandler({ requireUser, ...billingDeps });
