import { requireAdmin } from "@/lib/auth/session";
import { creditStore } from "@/lib/credits/credit-store";
import { createAdminCreditsListHandler, createAdminCreditsSetHandler } from "@/lib/credits/credit-handler";
import { userStore } from "@/lib/auth/user-store";

// requireAdmin() est INJECTÉE dans chaque fabrique et appelée en tout premier par le handler (voir
// credit-handler.ts), qui mappe ForbiddenError -> 403 : masquer l'écran dans l'interface ne protège
// rien, c'est cette vérification serveur qui protège. Les dépendances sont écrites en clair dans
// chaque appel — c'est la forme que reconnaît la garde structurelle de tests/admin-auth.test.ts.
const emailFor = async (userId: string) => (await userStore.getAccount(userId))?.email ?? null;

export const GET = createAdminCreditsListHandler({ requireAdmin, credits: creditStore, emailFor });
export const POST = createAdminCreditsSetHandler({ requireAdmin, credits: creditStore, emailFor });
