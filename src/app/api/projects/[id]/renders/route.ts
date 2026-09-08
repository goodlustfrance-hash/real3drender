import { requireUser, requireVerifiedUser } from "../../../../../lib/auth/session.ts";
import { rateLimit } from "../../../../../lib/ai-guard/rate-limiter.ts";
import { createAiCallLogger } from "../../../../../lib/ai-guard/ai-call-log.ts";
import { createImageRenderProviderFor } from "../../../../../lib/render/image-render-provider.ts";
import { listModelsForProvider } from "../../../../../lib/ai-guard/provider-catalog.ts";
import { resolvePersonalProviderKey, resolvePlatformProviderKey } from "../../../../../lib/ai-guard/provider-config-store.ts";
import { createRenderHandler, createRenderListHandler } from "../../../../../lib/render/render-handler.ts";
import { projectStore } from "../../../../../lib/projects/project-store.ts";
import { renderStore, renderEvidenceStore } from "../../../../../lib/render/render-store.ts";
import { consumeQuota } from "../../../../../lib/quota/quota-store.ts";
import { getUserStorageBytes } from "../../../../../lib/account-usage.ts";
import { creditGate } from "../../../../../lib/credits/credit-service.ts";

// Même principe que src/app/api/plans/analyze/route.ts : la logique vit dans render-handler.ts
// (testable en Node nu), ce fichier ne fait qu'assembler les implémentations réelles.
//
// `providerFactory` reçoit le choix « Source IA » de l'utilisateur ET son identifiant de session
// (étape "FINITION RENDU + CLÉS API UTILISATEURS", point 2) : la clé est résolue explicitement pour
// CETTE requête, jamais relue au moment de l'appel — c'est ce qui interdit structurellement un
// repli silencieux d'une clé personnelle vers la clé plateforme.
export const POST = createRenderHandler({
  requireUser: requireVerifiedUser,
  rateLimit,
  consumeQuota,
  // Ledger de crédits (ticket « CRÉDITS ») : réservation avant l'appel, débit au succès,
  // restitution à l'échec. Le quota mensuel ci-dessus reste un frein ANTI-ABUS distinct.
  credits: creditGate,
  getStorageBytes: getUserStorageBytes,
  providerFactory: (selection, userId) => createImageRenderProviderFor(selection, userId),
  // Le catalogue de Google et celui de Replicate ne répondent qu'avec une clé : on prend celle de
  // l'utilisateur si elle existe pour ce fournisseur, sinon celle de la plateforme, sinon aucune —
  // la liste revient alors vide et la vérification laisse simplement passer (le fournisseur, lui,
  // refusera un modèle inconnu ; on ne fabrique pas un refus depuis une liste qu'on n'a pas pu lire).
  // « Modifier ce rendu » : relit un rendu du MÊME projet et du MÊME utilisateur.
  readRender: (params) => renderStore.getFile(params),
  listCompatibleModels: (provider: string, userId: string) => {
    const personal = resolvePersonalProviderKey("image-render", userId);
    const platform = resolvePlatformProviderKey("image-render");
    const apiKey = personal?.provider === provider ? personal.apiKey : platform?.provider === provider ? platform.apiKey : null;
    return listModelsForProvider(provider, apiKey);
  },
  log: createAiCallLogger(),
  projects: projectStore,
  renders: renderStore,
  evidence: renderEvidenceStore,
});
// Historique des rendus (étape "FINITION DU WORKFLOW CORE", point 2) : simple lecture, aucune
// vérification d'email requise (même principe que GET .../videos).
export const GET = createRenderListHandler({ requireUser, renders: renderStore });
