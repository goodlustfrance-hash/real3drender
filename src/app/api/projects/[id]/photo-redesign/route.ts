import { requireVerifiedUser } from "../../../../../lib/auth/session.ts";
import { rateLimit } from "../../../../../lib/ai-guard/rate-limiter.ts";
import { createAiCallLogger } from "../../../../../lib/ai-guard/ai-call-log.ts";
import { createPhotoRedesignProviderFor, getPhotoRedesignProvider } from "../../../../../lib/photo-redesign/photo-redesign-provider.ts";
import { createPhotoRedesignHandler } from "../../../../../lib/photo-redesign/photo-redesign-handler.ts";
import { resolvePhotoProducts } from "../../../../../lib/photo-redesign/photo-product-resolver.ts";
import { projectStore } from "../../../../../lib/projects/project-store.ts";
import { consumeQuota } from "../../../../../lib/quota/quota-store.ts";
import { getUserStorageBytes } from "../../../../../lib/account-usage.ts";
import { creditGate } from "../../../../../lib/credits/credit-service.ts";

// Même principe que src/app/api/projects/[id]/renders/route.ts : la logique vit dans
// photo-redesign-handler.ts (testable en Node nu), ce fichier ne fait qu'assembler les
// implémentations réelles. getPhotoRedesignProvider() renvoie `null` tant que
// PHOTO_REDESIGN_PROVIDER n'est pas explicitement ajouté au .env réel (voir
// photo-redesign-provider.ts) : cette route reste fonctionnelle mais échoue proprement avec
// PHOTO_REDESIGN_PROVIDER_NOT_CONFIGURED.
export const POST = createPhotoRedesignHandler({ requireUser: requireVerifiedUser, rateLimit, consumeQuota, credits: creditGate, getStorageBytes: getUserStorageBytes, providerFactory: getPhotoRedesignProvider, providerFactoryFor: (selection, userId) => createPhotoRedesignProviderFor(selection, userId), log: createAiCallLogger(), projects: projectStore, resolveProducts: resolvePhotoProducts });
