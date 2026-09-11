import { requireUser } from "@/lib/auth/session";
import { createAccountCreditsHandler } from "@/lib/credits/credit-handler";
import { creditSnapshot } from "@/lib/credits/credit-service";

// Solde + historique + coût estimé de chaque capacité, pour le compte connecté. Aucune donnée d'un
// autre compte n'est atteignable : le userId vient de la session, jamais de la requête.
export const GET = createAccountCreditsHandler({ requireUser, snapshot: (userId, selection) => creditSnapshot(userId, 50, selection) });
