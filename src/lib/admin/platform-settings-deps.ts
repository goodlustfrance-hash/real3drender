// Dépendances RÉELLES de la configuration plateforme, isolées ici pour être partagées par la route
// /api/admin/platform-settings ET par la page serveur /admin/systeme (ticket « SUPER ADMIN
// CONFIGURATION ÉDITABLE »). Une seule autorité : l'état affiché au premier rendu est calculé
// exactement comme celui des rafraîchissements, jamais par un second chemin qui pourrait diverger.
import { requireAdmin } from "../auth/session.ts";
import { createPlatformSettingsListHandler } from "./platform-settings-handler.ts";
import { getPlatformSettings, savePlatformSettings, getProviderConfigStatuses, resolvePlatformProviderKey, type ProviderCapability } from "../ai-guard/provider-config-store.ts";
import { listModelsForProviderServer } from "../ai-guard/provider-models-server.ts";
import { describeConfiguredProvider, describeOpenAI, describeOpenRouter } from "../plan-analysis-provider.ts";
import { describeConfiguredImageRenderProvider, describeOpenRouterImageProvider } from "../render/image-render-provider.ts";
import { describeConfiguredPhotoRedesignProvider, describeOpenRouterPhotoRedesignProvider } from "../photo-redesign/photo-redesign-provider.ts";
import { describeConfiguredDesignSuggestionProvider, describeOpenRouterDesignProvider } from "../design/design-suggestion-provider.ts";
import { describeConfiguredVideoGenerationProvider, describeOpenRouterVideoGenerationProvider } from "../video/video-generation-provider.ts";
// Le modèle réellement appliqué par CHAQUE capacité facturable — la même autorité que ci-dessus,
// exposée par le service de crédits pour éviter une seconde table de correspondance.
import { effectiveModelForCredit } from "../credits/credit-service.ts";

/** Le modèle AFFICHÉ est celui que le resolveur de la capacité renverrait à un appel réel effectué
 *  maintenant — jamais une reconstitution parallèle de la règle de priorité, qui pourrait diverger
 *  du code réellement exécuté. `email` n'a pas de modèle : Resend n'en expose aucun. */
function effectiveModel(capability: ProviderCapability): string | null {
  if (capability === "plan-analysis") return describeConfiguredProvider()?.model ?? null;
  if (capability === "image-render") return describeConfiguredImageRenderProvider()?.model ?? null;
  if (capability === "photo-redesign") return describeConfiguredPhotoRedesignProvider()?.model ?? null;
  if (capability === "design-suggestion") return describeConfiguredDesignSuggestionProvider()?.model ?? null;
  if (capability === "video-generation") return describeConfiguredVideoGenerationProvider()?.model ?? null;
  return null;
}

/** « Source plateforme = .env » : la capacité serait servie par les variables d'environnement seules,
 *  sans aucune clé enregistrée depuis l'UI. Chaque capacité est interrogée par SON describer .env,
 *  jamais par une lecture directe de process.env qui dupliquerait ses règles d'activation. */
function envConfigured(capability: ProviderCapability): boolean {
  if (capability === "plan-analysis") return Boolean(describeOpenAI(process.env) ?? describeOpenRouter(process.env));
  if (capability === "image-render") return Boolean(describeOpenRouterImageProvider(process.env));
  if (capability === "photo-redesign") return Boolean(describeOpenRouterPhotoRedesignProvider(process.env));
  if (capability === "design-suggestion") return Boolean(describeOpenRouterDesignProvider(process.env));
  if (capability === "video-generation") return Boolean(describeOpenRouterVideoGenerationProvider(process.env));
  return Boolean(process.env.EMAIL_PROVIDER === "resend" && process.env.RESEND_API_KEY);
}

/** Certains fournisseurs (Google, Replicate) n'exposent leur catalogue qu'avec une clé. On leur
 *  passe la clé PLATEFORME déjà enregistrée quand elle existe — jamais celle d'un utilisateur, et
 *  elle ne quitte jamais le serveur : seule la liste de modèles est renvoyée. */
async function listModels(provider: string, capability: ProviderCapability = "image-render") {
  // La base URL enregistrée suit la clé : sans elle, un fournisseur compatible OpenAI (passerelle,
  // endpoint privé) n'aurait aucun endpoint à interroger et la liste serait vide sans raison.
  const stored = (["image-render", "plan-analysis", "photo-redesign", "design-suggestion", "video-generation"] as ProviderCapability[])
    .map((capability) => resolvePlatformProviderKey(capability))
    .find((resolved) => resolved?.provider === provider) ?? null;
  return listModelsForProviderServer(provider, stored?.apiKey ?? null, fetch, stored?.baseUrl ?? null, capability);
}


export const platformSettingsDeps = { requireAdmin, getSettings: getPlatformSettings, saveSettings: savePlatformSettings, getStatuses: getProviderConfigStatuses, listModels, effectiveModel };
export const platformSettingsListHandler = createPlatformSettingsListHandler({ ...platformSettingsDeps, envConfigured, creditModel: effectiveModelForCredit });

/** État initial de /admin/systeme, obtenu via le handler lui-même. Il n'y a pas de requête HTTP ici
 *  — la page rend côté serveur — mais le handler en attend une : le contrôle de types que Next
 *  génère pour chaque route refuse un paramètre facultatif. On lui passe donc l'URL de la route
 *  qu'il sert, ce qui est exactement ce qu'il lirait d'une vraie requête. */
export async function loadPlatformSettingsPayload(): Promise<unknown> {
  const response = await platformSettingsListHandler(new Request("https://real3drender.com/api/admin/platform-settings"));
  return response.json();
}
