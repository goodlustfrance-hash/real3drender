import { requireUser } from "../../../../lib/auth/session.ts";
import { getPersonalProviderStatuses, platformCapabilityOverride, resolvePersonalProviderKey, resolvePlatformProviderKey } from "../../../../lib/ai-guard/provider-config-store.ts";
import { resolvePhotoRedesignCredentials } from "../../../../lib/photo-redesign/photo-redesign-provider.ts";
import { describeConfiguredImageRenderProvider, resolveImageRenderCredentials } from "../../../../lib/render/image-render-provider.ts";
import { listModelsForProviderServer } from "../../../../lib/ai-guard/provider-models-server.ts";
import { createUserApiKeyListHandler, USER_CONFIGURABLE_CAPABILITIES } from "../../../../lib/account/user-api-key-handler.ts";
import { resolveVideoCredentials } from "../../../../lib/video/video-credentials.ts";

// Clés API personnelles, ouvertes à TOUT compte authentifié (étape "FINITION RENDU + CLÉS API
// UTILISATEURS", point 1) : la logique vit dans user-api-key-handler.ts, ce fichier n'assemble que
// les implémentations réelles. Aucun userId n'est accepté en paramètre — il vient de la session.
// Google et Replicate ne publient pas de catalogue anonyme : leur liste de modèles n'existe qu'avec
// une clé. On utilise celle de l'utilisateur pour CE fournisseur, sinon celle de la plateforme,
// sinon aucune — la liste est alors vide et l'interface invite à enregistrer une clé plutôt que
// d'afficher des modèles inventés.
export const GET = createUserApiKeyListHandler({
  requireUser,
  getPersonalStatuses: getPersonalProviderStatuses,
  providerAvailability: (capability, provider, userId) => {
    if (capability === "video-generation") return {
      credits: !("error" in resolveVideoCredentials({provider, source:"credits"}, userId)),
      personal: !("error" in resolveVideoCredentials({provider, source:"personal"}, userId)),
    };
    if (capability !== "image-render" && capability !== "photo-redesign") return undefined;
    if (!platformCapabilityOverride(capability).enabled) return { credits: false, personal: false };
    const resolve = capability === "photo-redesign" ? resolvePhotoRedesignCredentials : resolveImageRenderCredentials;
    // Les mêmes résolveurs que la génération, y compris la configuration .env.
    // Seuls deux booléens sortent ; aucune clé ni fragment de clé n'est sérialisé ici.
    return { credits: !("error" in resolve({ provider, source: "credits" }, userId)), personal: !("error" in resolve({ provider, source: "personal" }, userId)) };
  },
  // Le modèle réellement appelé par défaut pour le rendu (admin > IMAGE_RENDER_MODEL > défaut du code),
  // uniquement pour le fournisseur qui le porte : un identifiant OpenRouter n'a aucun sens ailleurs.
  configuredModel: (capability, provider) => {
    if (capability !== "image-render") return null;
    const configured = describeConfiguredImageRenderProvider();
    return configured?.provider === provider ? configured.model : null;
  },
  // La clé ET la base URL sont cherchées sur TOUTES les capacités configurables : un utilisateur
  // qui a enregistré Mistral pour l'analyse de plan doit voir ses modèles sans avoir à ressaisir sa
  // clé ailleurs. Aucune clé ne sort d'ici — elle ne sert qu'à interroger le catalogue du
  // fournisseur, côté serveur.
  listModels: (provider, userId, capability) => {
    // La liste dépend de la CAPACITÉ demandée (un modèle vidéo n'a rien à faire sous Photo Studio),
    // mais la clé peut venir de n'importe quelle capacité où ce fournisseur est déjà enregistré.
    for (const stored of USER_CONFIGURABLE_CAPABILITIES) {
      const personal = resolvePersonalProviderKey(stored, userId);
      if (personal?.provider === provider) return listModelsForProviderServer(provider, personal.apiKey, fetch, personal.baseUrl ?? null, capability);
      const platform = resolvePlatformProviderKey(stored);
      if (platform?.provider === provider) return listModelsForProviderServer(provider, platform.apiKey, fetch, platform.baseUrl ?? null, capability);
    }
    return listModelsForProviderServer(provider, null, fetch, null, capability);
  },
});
