// Liste des modèles, côté SERVEUR uniquement (ticket « PROVIDERS IA OUVERTS »).
//
// provider-catalog.ts doit rester importable depuis un composant client (le Render Studio y lit le
// catalogue des fournisseurs) : il ne peut donc contenir aucun code qui importe node:dns. La
// branche « fournisseur compatible API OpenAI », qui résout l'hôte avant d'appeler /models, vit
// donc ici — appelée par les deux seules routes qui en ont besoin.
import { isProviderAllowedFor, listModelsForProvider, type CompatibleModel } from "./provider-catalog.ts";
import type { ProviderCapability } from "./provider-config-store.ts";
import { OPENAI_COMPATIBLE_PROVIDERS, resolveBaseUrl } from "./openai-compatible.ts";
import { listOpenAICompatibleModels } from "./openai-compatible-net.ts";
import { listVideoModels } from '../video/video-model-catalog.ts';
import { usableVideoModels } from '../video/video-models.ts';

export async function listModelsForProviderServer(provider: string, apiKey: string | null = null, fetchImpl: typeof fetch = fetch, baseUrl: string | null = null, capability: ProviderCapability = "image-render"): Promise<CompatibleModel[]> {
  // Un fournisseur qui n'est pas déclaré pour cette capacité n'a AUCUN modèle à proposer ici :
  // afficher les siens sous une autre capacité serait un faux menu.
  if (!isProviderAllowedFor(capability, provider)) return [];
  if(capability==='video-generation')return usableVideoModels(await listVideoModels(provider,fetchImpl)).map(model=>({id:model.id,name:`${model.name} · ${model.lastFrame?'Départ + fin':'Départ seul'}`}));
  if (OPENAI_COMPATIBLE_PROVIDERS[provider]) {
    // Imagine (design-suggestion) est une tâche de texte : le filtre vision, indispensable pour
    // l'analyse de plan, y écarterait à tort des modèles parfaitement adaptés.
    const requireVision = capability !== "design-suggestion";
    const models = await listOpenAICompatibleModels(resolveBaseUrl(provider, baseUrl ?? undefined), apiKey, fetchImpl, process.env, requireVision);
    // Un modèle dont le fournisseur ne déclare pas la modalité est proposé, mais DIT comme non
    // confirmé — ni filtre inventé, ni promesse de compatibilité.
    if (!requireVision) return models.map((model) => ({ id: model.id, name: model.name }));
    return models.map((model) => ({ id: model.id, name: model.visionConfirmed ? `${model.name} — vision confirmée` : `${model.name} — compatibilité non déclarée par l'API` }));
  }
  return listModelsForProvider(provider, apiKey, fetchImpl, capability);
}
