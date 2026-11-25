// Catalogue des fournisseurs et modèles RÉELLEMENT utilisables par capacité (étape "FINITION RENDU
// + CLÉS API UTILISATEURS", points 1 et 2). Règle de fond : cette liste ne décrit QUE ce que le code
// sait réellement appeler. Un fournisseur n'apparaît ici que si un fichier provider l'implémente
// vraiment — sinon l'utilisateur pourrait enregistrer une clé qui ne servirait jamais, et le
// sélecteur « Provider » du Render Studio serait une fausse fonctionnalité.
//
// État réel du code au moment de cette étape :
//   plan-analysis     -> openai (OpenAIPlanAnalysisProvider) + openrouter (OpenRouterPlanAnalysisProvider)
//   image-render      -> openrouter (OpenRouterImageRenderProvider) + google/replicate/fal
//                        (image-render-adapters.ts) — ticket « PROVIDERS IA »
//   photo-redesign    -> openrouter uniquement
//   design-suggestion -> openrouter uniquement
//   video-generation  -> openrouter uniquement
//   email             -> resend uniquement
// Ajouter un fournisseur ici SANS écrire son client revient à mentir à l'utilisateur : ne le faire
// qu'en même temps que l'implémentation.
import type { ProviderCapability } from "./provider-config-store.ts";
import { OPENAI_COMPATIBLE_PROVIDERS } from "./openai-compatible.ts";
import { openRouterImageModels, resetImageApiCatalogForTests } from './openrouter-image-catalog.ts';

export interface ProviderChoice { id: string; name: string; hint: string; keyUrl: string }

export const PROVIDER_CHOICES: Record<string, ProviderChoice> = {
  openrouter: { id: "openrouter", name: "OpenRouter", hint: "Passerelle multi-modèles. Selon l’usage : texte, image ou vidéo (Grok, Kling, Veo…). Utilisez une clé OpenRouter, puis choisissez le modèle compatible.", keyUrl: "https://openrouter.ai/keys" },
  openai: { id: "openai", name: "OpenAI", hint: "Clé OpenAI directe. Utilisée ici pour l'analyse de plan uniquement.", keyUrl: "https://platform.openai.com/api-keys" },
  resend: { id: "resend", name: "Resend", hint: "Envoi d'emails transactionnels.", keyUrl: "https://resend.com/api-keys" },
  // Ticket « PROVIDERS IA » : trois fournisseurs DIRECTS, avec un adapter serveur réel chacun (voir
  // image-render-adapters.ts). Ils n'apparaissent que pour "image-render" : c'est la seule capacité
  // pour laquelle ce code sait réellement les appeler. Les ajouter ailleurs serait mentir.
  google: { id: "google", name: "Google Gemini", hint: "Clé Google AI Studio, en direct. Modèles Gemini Image, sans passerelle.", keyUrl: "https://aistudio.google.com/apikey" },
  replicate: { id: "replicate", name: "Replicate", hint: "Jeton Replicate. Modèles d'édition d'image hébergés (Nano Banana, FLUX Kontext…).", keyUrl: "https://replicate.com/account/api-tokens" },
  fal: { id: "fal", name: "fal.ai", hint: "Clé fal.ai : modèles image et vidéo. Pour deux images, choisissez en vidéo un modèle compatible avec une image de départ et de fin.", keyUrl: "https://fal.ai/dashboard/keys" },
  // Ticket « PROVIDERS IA OUVERTS » : quatre fournisseurs compatibles API OpenAI, servis par UN
  // SEUL client (openai-compatible.ts + plan-analysis-provider.ts). Ils n'apparaissent que sur
  // "plan-analysis" : c'est la seule capacité que ce client sait exécuter — lire un document et
  // renvoyer un JSON structuré. Les inscrire sur "image-render" ou "video-generation" parce que
  // leur catalogue contient des modèles d'image serait exactement le faux choix que le ticket
  // interdit : aucun code ici ne sait appeler leurs endpoints de génération d'image.
  mistral: { id: "mistral", name: OPENAI_COMPATIBLE_PROVIDERS.mistral.name, hint: OPENAI_COMPATIBLE_PROVIDERS.mistral.hint, keyUrl: OPENAI_COMPATIBLE_PROVIDERS.mistral.keyUrl },
  nvidia: { id: "nvidia", name: OPENAI_COMPATIBLE_PROVIDERS.nvidia.name, hint: OPENAI_COMPATIBLE_PROVIDERS.nvidia.hint, keyUrl: OPENAI_COMPATIBLE_PROVIDERS.nvidia.keyUrl },
  omniroute: { id: "omniroute", name: OPENAI_COMPATIBLE_PROVIDERS.omniroute.name, hint: OPENAI_COMPATIBLE_PROVIDERS.omniroute.hint, keyUrl: OPENAI_COMPATIBLE_PROVIDERS.omniroute.keyUrl },
  custom: { id: "custom", name: OPENAI_COMPATIBLE_PROVIDERS.custom.name, hint: OPENAI_COMPATIBLE_PROVIDERS.custom.hint, keyUrl: OPENAI_COMPATIBLE_PROVIDERS.custom.keyUrl },
};

// Ticket « MULTI-PROVIDER PHOTO / IMAGINE / VIDÉO » : chaque ajout ci-dessous correspond à un
// adapter qui sait RÉELLEMENT exécuter la capacité, et à rien d'autre.
//   photo-redesign    : image-à-image, exactement le même appel que le rendu — un seul client
//                       partagé (render/image-edit-core.ts) sert les quatre fournisseurs, avec
//                       plusieurs images de référence.
//   design-suggestion : tâche de TEXTE structuré (aucune image envoyée ni reçue) — donc les
//                       fournisseurs compatibles API OpenAI, servis par le pipeline json_schema déjà
//                       en place. Google/Replicate/fal n'y figurent pas : leurs adapters de ce
//                       projet produisent des images, pas du JSON.
//   video-generation  : OpenRouter (API vidéo asynchrone) et fal.ai (file d'attente, contrat
//                       d'entrée vérifié sur le schéma OpenAPI public du modèle). Google, Replicate,
//                       NVIDIA, Mistral et les passerelles n'y figurent pas : soit aucun adapter
//                       vidéo n'existe ici, soit le contrat d'entrée n'est pas vérifiable sans
//                       compte payant — les afficher serait un faux choix.
export const PROVIDERS_BY_CAPABILITY: Record<ProviderCapability, string[]> = {
  "plan-analysis": ["openai", "openrouter", "mistral", "nvidia", "omniroute", "custom"],
  "image-render": ["openrouter", "google", "replicate", "fal"],
  "photo-redesign": ["openrouter", "google", "replicate", "fal"],
  "design-suggestion": ["openrouter", "mistral", "nvidia", "omniroute", "custom"],
  "video-generation": ["openrouter", "fal"],
  email: ["resend"],
};

export function providersForCapability(capability: ProviderCapability): ProviderChoice[] {
  return (PROVIDERS_BY_CAPABILITY[capability] ?? []).map((id) => PROVIDER_CHOICES[id]).filter((choice): choice is ProviderChoice => Boolean(choice));
}

export function isProviderAllowedFor(capability: ProviderCapability, provider: string): boolean {
  return (PROVIDERS_BY_CAPABILITY[capability] ?? []).includes(provider);
}

// --- Modèles image réellement compatibles -----------------------------------------------------
//
// « uniquement modèles image réellement compatibles » : la liste n'est PAS écrite à la main ici,
// elle est lue sur le catalogue public d'OpenRouter (GET /api/v1/images/models, sans authentification,
// puis /api/v1/models en repli) et
// filtrée sur les modalités déclarées par le fournisseur lui-même :
//   - output_modalities contient "image"  -> le modèle SAIT produire une image ;
//   - input_modalities  contient "image"  -> le modèle SAIT partir d'une image de référence.
// Les deux sont indispensables : le rendu photoréaliste est une tâche image-à-image (capture WebGL
// en entrée), un modèle texte-vers-image seul détruirait la géométrie de la scène — exactement ce
// que le point 3 (ARCHITECTURE LOCKED) interdit.
//
// Les alias de routage ("openrouter/auto") sont exclus : ce ne sont pas des modèles, ils délèguent
// à un modèle inconnu à l'avance — incompatible avec un choix explicite affiché à l'utilisateur.
export interface CompatibleModel { id: string; name: string }

const MODEL_CATALOG_URL = "https://openrouter.ai/api/v1/models";
const MODEL_CATALOG_TIMEOUT_MS = 6000;
const MODEL_CATALOG_TTL_MS = 15 * 60 * 1000;

// Repli utilisé UNIQUEMENT si le catalogue public est injoignable : ces trois identifiants sont
// ceux réellement câblés comme valeurs par défaut dans le code (image-render-provider.ts,
// photo-redesign-provider.ts), donc vérifiés en production — jamais une liste inventée.
export const FALLBACK_IMAGE_MODELS: CompatibleModel[] = [
  { id: "google/gemini-3.1-flash-image", name: "google/gemini-3.1-flash-image" },
  { id: "google/gemini-3-pro-image", name: "google/gemini-3-pro-image" },
  { id: "google/gemini-2.5-flash-image", name: "google/gemini-2.5-flash-image" },
];

interface OpenRouterModelEntry { id?: unknown; name?: unknown; architecture?: { input_modalities?: unknown; output_modalities?: unknown } }

/** Filtre pur (testable sans réseau) : extrait d'une réponse brute du catalogue OpenRouter les
 *  seuls modèles capables de LIRE une image et d'en PRODUIRE une. */
export function selectImageCapableModels(payload: unknown): CompatibleModel[] {
  const entries = (payload as { data?: unknown })?.data;
  if (!Array.isArray(entries)) return [];
  const models: CompatibleModel[] = [];
  for (const raw of entries as OpenRouterModelEntry[]) {
    if (!raw || typeof raw.id !== "string") continue;
    if (raw.id.startsWith("openrouter/auto")) continue;
    const inputs = raw.architecture?.input_modalities;
    const outputs = raw.architecture?.output_modalities;
    if (!Array.isArray(inputs) || !Array.isArray(outputs)) continue;
    if (!outputs.includes("image") || !inputs.includes("image")) continue;
    models.push({ id: raw.id, name: typeof raw.name === "string" && raw.name.length > 0 ? raw.name : raw.id });
  }
  return models.sort((a, b) => a.id.localeCompare(b.id));
}

let cachedModels: { at: number; models: CompatibleModel[] } | null = null;

/** Liste réelle des modèles image compatibles. Le catalogue public est mis en cache dans le process
 *  (15 min) : jamais un appel réseau à chaque ouverture du Render Studio. En cas d'indisponibilité,
 *  repli sur FALLBACK_IMAGE_MODELS — l'interface reste utilisable, jamais un menu vide. */
export async function listImageCapableModels(fetchImpl: typeof fetch = fetch, now: () => number = Date.now): Promise<CompatibleModel[]> {
  if (cachedModels && now() - cachedModels.at < MODEL_CATALOG_TTL_MS) return cachedModels.models;
  const imageModels = await openRouterImageModels(fetchImpl, now);
  if (imageModels.length) {
    const models = imageModels.map(({ id, name }) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name));
    cachedModels = { at: now(), models };
    return models;
  }
  try {
    const response = await fetchImpl(MODEL_CATALOG_URL, { signal: AbortSignal.timeout(MODEL_CATALOG_TIMEOUT_MS) });
    if (!response.ok) return FALLBACK_IMAGE_MODELS;
    const models = selectImageCapableModels(await response.json());
    if (models.length === 0) return FALLBACK_IMAGE_MODELS;
    cachedModels = { at: now(), models };
    return models;
  } catch {
    return FALLBACK_IMAGE_MODELS;
  }
}

export function resetModelCatalogCacheForTests(): void { cachedModels = null; resetImageApiCatalogForTests(); }

// --- Modèles par FOURNISSEUR (ticket « PROVIDERS IA ») ------------------------------------------
//
// « Les modèles doivent venir du provider ou d'une liste réellement validée, jamais d'un faux
// dropdown. » Chaque fournisseur a donc sa propre source, et aucune n'est écrite à la main :
//
//   openrouter -> catalogue public Image API, filtré sur les modalités et références (ci-dessus) ;
//   fal        -> catalogue public fal.ai/api/models?categories=image-to-image, c'est-à-dire la
//                 liste que fal.ai publie lui-même comme étant de l'image-à-image ;
//   google     -> API /v1beta/models de la clé de l'utilisateur, filtrée sur les modèles qui
//                 déclarent savoir générer une image ;
//   replicate  -> liste courte de modèles d'édition d'image, chacun VÉRIFIÉ existant via
//                 GET /v1/models/<owner>/<name> avec la clé de l'utilisateur. Replicate n'expose
//                 pas de catalogue « image-à-image » interrogeable sans jeton : plutôt qu'un menu
//                 décoratif, on ne garde que ce que l'API confirme.
//
// Sans clé, un fournisseur qui en exige une renvoie une liste VIDE — l'interface dit alors
// d'enregistrer une clé, elle n'invente pas de modèles.
const FAL_CATALOG_URL = "https://fal.ai/api/models?categories=image-to-image";
const GOOGLE_MODELS_URL = "https://generativelanguage.googleapis.com/v1beta/models?pageSize=200";

/** Identifiants Replicate soumis à vérification. Ce ne sont PAS les modèles affichés : seuls ceux
 *  que l'API confirme le sont (voir listReplicateImageModels). */
export const REPLICATE_CANDIDATE_MODELS = [
  "google/nano-banana",
  "google/nano-banana-2",
  "black-forest-labs/flux-kontext-pro",
  "black-forest-labs/flux-kontext-max",
  "qwen/qwen-image-edit",
] as const;

/** Filtre pur du catalogue public fal.ai. */
export function selectFalImageModels(payload: unknown): CompatibleModel[] {
  const items = (payload as { items?: unknown })?.items;
  if (!Array.isArray(items)) return [];
  const models: CompatibleModel[] = [];
  for (const raw of items as Array<{ id?: unknown; title?: unknown; category?: unknown }>) {
    if (!raw || typeof raw.id !== "string" || raw.category !== "image-to-image") continue;
    models.push({ id: raw.id, name: typeof raw.title === "string" && raw.title.length > 0 ? `${raw.title} — ${raw.id}` : raw.id });
  }
  return models.sort((a, b) => a.id.localeCompare(b.id));
}

/** Filtre pur de la réponse /v1beta/models de Google. Un modèle n'est retenu que s'il déclare
 *  lui-même savoir répondre en IMAGE : c'est le fournisseur qui décide, pas nous. */
export function selectGoogleImageModels(payload: unknown): CompatibleModel[] {
  const entries = (payload as { models?: unknown })?.models;
  if (!Array.isArray(entries)) return [];
  const models: CompatibleModel[] = [];
  for (const raw of entries as Array<{ name?: unknown; displayName?: unknown; supportedGenerationMethods?: unknown }>) {
    if (!raw || typeof raw.name !== "string") continue;
    const methods = raw.supportedGenerationMethods;
    if (!Array.isArray(methods) || !methods.includes("generateContent")) continue;
    const id = raw.name.replace(/^models\//, "");
    // Les modèles d'image de Google portent "image" dans leur identifiant ; les modèles de texte
    // pur répondraient 400 à une demande responseModalities:["IMAGE"].
    if (!/image/i.test(id)) continue;
    models.push({ id, name: typeof raw.displayName === "string" && raw.displayName.length > 0 ? `${raw.displayName} — ${id}` : id });
  }
  return models.sort((a, b) => a.id.localeCompare(b.id));
}

export async function listFalImageModels(fetchImpl: typeof fetch = fetch): Promise<CompatibleModel[]> {
  try {
    const response = await fetchImpl(FAL_CATALOG_URL, { signal: AbortSignal.timeout(MODEL_CATALOG_TIMEOUT_MS) });
    if (!response.ok) return [];
    return selectFalImageModels(await response.json());
  } catch { return []; }
}

export async function listGoogleImageModels(apiKey: string | null, fetchImpl: typeof fetch = fetch): Promise<CompatibleModel[]> {
  if (!apiKey) return [];
  try {
    const response = await fetchImpl(GOOGLE_MODELS_URL, { headers: { "x-goog-api-key": apiKey }, signal: AbortSignal.timeout(MODEL_CATALOG_TIMEOUT_MS) });
    if (!response.ok) return [];
    return selectGoogleImageModels(await response.json());
  } catch { return []; }
}

export async function listReplicateImageModels(apiKey: string | null, fetchImpl: typeof fetch = fetch): Promise<CompatibleModel[]> {
  if (!apiKey) return [];
  const checks = await Promise.all(REPLICATE_CANDIDATE_MODELS.map(async (id) => {
    try {
      const response = await fetchImpl(`https://api.replicate.com/v1/models/${id}`, { headers: { Authorization: `Bearer ${apiKey}` }, signal: AbortSignal.timeout(MODEL_CATALOG_TIMEOUT_MS) });
      if (!response.ok) return null;
      const model = await response.json() as { description?: unknown };
      return { id: id as string, name: typeof model.description === "string" && model.description.length > 0 ? `${id} — ${model.description.slice(0, 70)}` : id };
    } catch { return null; }
  }));
  return checks.filter((model): model is { id: string; name: string } => model !== null);
}

// --- Modèles VIDÉO et TEXTE (ticket « MULTI-PROVIDER PHOTO / IMAGINE / VIDÉO ») ------------------
//
// La liste de modèles dépend de la CAPACITÉ, pas seulement du fournisseur : proposer un modèle
// d'édition d'image sous « Vidéo » serait un menu décorateur qui échouerait au premier appel.
// Aucune de ces listes n'est écrite à la main :
//   openrouter/vidéo -> GET /api/v1/videos/models (catalogue vidéo officiel, public) ;
//   fal/vidéo        -> catalogue public fal.ai, catégorie image-to-video déclarée par fal lui-même ;
//   openrouter/texte -> catalogue public /api/v1/models, filtré sur les modalités TEXTE déclarées.
const OPENROUTER_VIDEO_CATALOG_URL = "https://openrouter.ai/api/v1/videos/models";
const FAL_VIDEO_CATALOG_URL = "https://fal.ai/api/models?categories=image-to-video";

/** Filtre pur du catalogue vidéo OpenRouter. */
export function selectOpenRouterVideoModels(payload: unknown): CompatibleModel[] {
  const entries = (payload as { data?: unknown })?.data;
  if (!Array.isArray(entries)) return [];
  const models: CompatibleModel[] = [];
  for (const raw of entries as Array<{ id?: unknown; name?: unknown }>) {
    if (!raw || typeof raw.id !== "string") continue;
    models.push({ id: raw.id, name: typeof raw.name === "string" && raw.name.length > 0 ? `${raw.name} — ${raw.id}` : raw.id });
  }
  return models.sort((a, b) => a.id.localeCompare(b.id));
}

/** Filtre pur du catalogue public fal.ai, catégorie image-to-video. Le contrat d'entrée RÉEL de
 *  chaque modèle (champ image, durées, formats) est vérifié plus tard, au moment de l'appel, sur le
 *  schéma OpenAPI publié par fal.ai (voir video/fal-video-adapter.ts). */
export function selectFalVideoModels(payload: unknown): CompatibleModel[] {
  const items = (payload as { items?: unknown })?.items;
  if (!Array.isArray(items)) return [];
  const models: CompatibleModel[] = [];
  for (const raw of items as Array<{ id?: unknown; title?: unknown; category?: unknown }>) {
    if (!raw || typeof raw.id !== "string" || raw.category !== "image-to-video") continue;
    models.push({ id: raw.id, name: typeof raw.title === "string" && raw.title.length > 0 ? `${raw.title} — ${raw.id}` : raw.id });
  }
  return models.sort((a, b) => a.id.localeCompare(b.id));
}

/** Filtre pur : modèles sachant lire ET écrire du TEXTE (Imagine n'échange aucune image). */
export function selectTextCapableModels(payload: unknown): CompatibleModel[] {
  const entries = (payload as { data?: unknown })?.data;
  if (!Array.isArray(entries)) return [];
  const models: CompatibleModel[] = [];
  for (const raw of entries as OpenRouterModelEntry[]) {
    if (!raw || typeof raw.id !== "string") continue;
    if (raw.id.startsWith("openrouter/auto")) continue;
    const inputs = raw.architecture?.input_modalities;
    const outputs = raw.architecture?.output_modalities;
    if (!Array.isArray(inputs) || !Array.isArray(outputs)) continue;
    if (!outputs.includes("text") || !inputs.includes("text")) continue;
    models.push({ id: raw.id, name: typeof raw.name === "string" && raw.name.length > 0 ? raw.name : raw.id });
  }
  return models.sort((a, b) => a.id.localeCompare(b.id));
}

async function listPublicCatalog(url: string, select: (payload: unknown) => CompatibleModel[], fetchImpl: typeof fetch): Promise<CompatibleModel[]> {
  try {
    const response = await fetchImpl(url, { signal: AbortSignal.timeout(MODEL_CATALOG_TIMEOUT_MS) });
    if (!response.ok) return [];
    return select(await response.json());
  } catch { return []; }
}

export async function listOpenRouterVideoModels(fetchImpl: typeof fetch = fetch): Promise<CompatibleModel[]> {
  return listPublicCatalog(OPENROUTER_VIDEO_CATALOG_URL, selectOpenRouterVideoModels, fetchImpl);
}

export async function listFalVideoModels(fetchImpl: typeof fetch = fetch): Promise<CompatibleModel[]> {
  return listPublicCatalog(FAL_VIDEO_CATALOG_URL, selectFalVideoModels, fetchImpl);
}

export async function listOpenRouterTextModels(fetchImpl: typeof fetch = fetch): Promise<CompatibleModel[]> {
  return listPublicCatalog(MODEL_CATALOG_URL, selectTextCapableModels, fetchImpl);
}

/** Liste des modèles réellement utilisables pour CE fournisseur ET CETTE capacité. `apiKey` est la
 *  clé déjà résolue de l'appelant (personnelle ou plateforme) : ce module ne lit jamais le store
 *  lui-même. Un couple (capacité, fournisseur) sans adapter renvoie une liste VIDE. */
export async function listModelsForProvider(provider: string, apiKey: string | null = null, fetchImpl: typeof fetch = fetch, capability: ProviderCapability = "image-render"): Promise<CompatibleModel[]> {
  if (!isProviderAllowedFor(capability, provider)) return [];
  if (capability === "video-generation") {
    if (provider === "openrouter") return listOpenRouterVideoModels(fetchImpl);
    if (provider === "fal") return listFalVideoModels(fetchImpl);
    return [];
  }
  if (capability === "design-suggestion") {
    if (provider === "openrouter") return listOpenRouterTextModels(fetchImpl);
    return [];
  }
  if (provider === "openrouter") return listImageCapableModels(fetchImpl);
  if (provider === "fal") return listFalImageModels(fetchImpl);
  if (provider === "google") return listGoogleImageModels(apiKey, fetchImpl);
  if (provider === "replicate") return listReplicateImageModels(apiKey, fetchImpl);
  // Fournisseurs compatibles OpenAI : leur liste vient de LEUR API, donc d'un appel réseau avec
  // résolution DNS anti-SSRF — code strictement serveur. Il vit dans provider-models-server.ts,
  // pour que ce catalogue reste importable depuis un composant client (voir RenderPanel).
  return [];
}
