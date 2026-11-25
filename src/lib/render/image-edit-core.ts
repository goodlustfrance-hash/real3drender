// Cœur commun des appels IMAGE-À-IMAGE (ticket « MULTI-PROVIDER PHOTO / IMAGINE / VIDÉO »).
//
// Jusqu'ici, chaque fournisseur direct (Google, Replicate, fal.ai) n'existait que pour le RENDU
// photoréaliste (image-render-adapters.ts), et Photo Studio ne connaissait qu'OpenRouter. Or les
// deux capacités demandent exactement la même chose au fournisseur : une ou plusieurs images de
// référence + une instruction -> une image. Ce module isole donc cet appel, une seule fois, pour
// que Photo Studio hérite des mêmes fournisseurs RÉELS sans dupliquer un seul client HTTP.
//
// Ce qui reste propre à chaque capacité, et n'entre jamais ici : l'instruction (buildRenderInstruction
// vs buildPhotoRedesignInstruction), le choix des images envoyées, et le préfixe des codes d'erreur
// métier — passé en paramètre pour que RENDER_* et PHOTO_REDESIGN_* restent distincts, comme avant.
//
// Règles inchangées : aucun fallback silencieux (une clé refusée est une erreur nommée, jamais un
// autre fournisseur), et une sortie toujours normalisée en data URI.

export interface ImageEditRequest {
  /** Instruction déjà construite par la capacité appelante. */
  prompt: string;
  systemPrompt?: string;
  /** Images de référence, en data URI. La première est l'image PRINCIPALE (capture 3D ou photo de
   *  la pièce) ; les suivantes sont des références additionnelles (produits, ambiances). */
  images: string[];
  model: string;
  apiKey: string;
  timeoutMs: number;
  /** Limite de sortie explicite de la tâche ; évite une réponse textuelle démesurée. */
  maxOutputTokens?: number;
  signal?: AbortSignal;
}

export interface ImageEditOutcome { image: string; costUsd?: number }

export interface ImageEditClient {
  readonly providerName: string;
  /** `true` si ce fournisseur sait réellement traiter PLUSIEURS images de référence. */
  readonly supportsMultipleReferences: boolean;
  edit(request: ImageEditRequest): Promise<ImageEditOutcome>;
}

/** Sépare une data URI en son type MIME et sa charge utile base64. */
export function splitDataUri(dataUri: string, errorPrefix: string): { mimeType: string; base64: string } {
  const match = /^data:([^;,]+);base64,([\s\S]+)$/.exec(dataUri);
  if (!match) throw new Error(`${errorPrefix}_REFERENCE_INVALID`);
  return { mimeType: match[1], base64: match[2] };
}

/** Convertit une URL de résultat en data URI. Replicate et fal.ai renvoient des liens temporaires :
 *  les stocker tels quels donnerait des images qui disparaissent toutes seules. */
export async function toDataUri(url: string, errorPrefix: string, fetchImpl: typeof fetch = fetch): Promise<string> {
  if (url.startsWith("data:image/")) return url;
  if (!url.startsWith("https://")) throw new Error(`${errorPrefix}_INVALID_RESULT`);
  const response = await fetchImpl(url, { signal: AbortSignal.timeout(60_000) });
  if (!response.ok) throw new Error(`${errorPrefix}_INVALID_RESULT`);
  const type = response.headers.get("content-type") ?? "image/png";
  if (!type.startsWith("image/")) throw new Error(`${errorPrefix}_INVALID_RESULT`);
  const base64 = Buffer.from(await response.arrayBuffer()).toString("base64");
  return `data:${type};base64,${base64}`;
}

// --- OpenRouter --------------------------------------------------------------------------------

interface OpenRouterImageChatResult { model?: string; choices?: Array<{ message?: { images?: Array<{ image_url?: { url?: string } }> } }>; usage?: { cost?: number } }

class OpenRouterImageEditClient implements ImageEditClient {
  readonly providerName = "openrouter";
  readonly supportsMultipleReferences = true;
  private readonly errorPrefix: string;
  private readonly fetchImpl: typeof fetch;
  constructor(errorPrefix: string, fetchImpl: typeof fetch) { this.errorPrefix = errorPrefix; this.fetchImpl = fetchImpl; }
  async edit(request: ImageEditRequest): Promise<ImageEditOutcome> {
    const { openRouterImageModels } = await import('../ai-guard/openrouter-image-catalog.ts');
    const native = (await openRouterImageModels(this.fetchImpl)).find(model => model.id === request.model);
    if (native) {
      const { generateOpenRouterImage } = await import('./openrouter-image-api.ts');
      const result = await generateOpenRouterImage({ model: native, apiKey: request.apiKey, prompt: [request.systemPrompt, request.prompt].filter(Boolean).join('\n'), images: request.images, highQuality: true, timeoutMs: request.timeoutMs, errorPrefix: this.errorPrefix, fetchImpl: this.fetchImpl });
      return { image: `data:${result.mimeType};base64,${result.base64}`, ...(result.costUsd !== undefined ? { costUsd: result.costUsd } : {}) };
    }
    const response = await this.fetchImpl("https://openrouter.ai/api/v1/chat/completions", {
      method: "POST",
      headers: { Authorization: `Bearer ${request.apiKey}`, "Content-Type": "application/json" },
      signal: AbortSignal.timeout(request.timeoutMs),
      body: JSON.stringify({
        model: request.model,
        ...(request.maxOutputTokens ? { max_tokens: request.maxOutputTokens } : {}),
        provider: { allow_fallbacks: false },
        modalities: ["image", "text"],
        messages: [...(request.systemPrompt ? [{ role: "system", content: request.systemPrompt }] : []), { role: "user", content: [
          { type: "text", text: request.prompt },
          ...request.images.map((image) => ({ type: "image_url", image_url: { url: image } })),
        ] }],
      }),
    });
    if (!response.ok) throw new Error(`${this.errorPrefix}_PROVIDER_FAILED_${response.status}`);
    const result = await response.json() as OpenRouterImageChatResult;
    if (result.model && result.model !== request.model) throw new Error(`${this.errorPrefix}_PROVIDER_MODEL_MISMATCH`);
    const image = result.choices?.[0]?.message?.images?.[0]?.image_url?.url;
    if (typeof image !== "string" || !image.startsWith("data:image/")) throw new Error(`${this.errorPrefix}_INVALID_RESULT`);
    const costUsd = typeof result.usage?.cost === "number" ? result.usage.cost : undefined;
    return { image, ...(costUsd !== undefined ? { costUsd } : {}) };
  }
}

// --- Google Gemini, en direct ------------------------------------------------------------------
//
// La clé passe en en-tête x-goog-api-key plutôt qu'en paramètre d'URL : une clé dans une URL finit
// dans les journaux d'accès. Plusieurs images = plusieurs `inlineData` dans le même message, forme
// native de l'API : aucune contorsion pour le multi-références de Photo Studio.
interface GeminiPart { text?: unknown; inlineData?: { mimeType?: unknown; data?: unknown } }
interface GeminiResponse { candidates?: Array<{ content?: { parts?: GeminiPart[] } }>; promptFeedback?: { blockReason?: unknown } }

class GoogleImageEditClient implements ImageEditClient {
  readonly providerName = "google";
  readonly supportsMultipleReferences = true;
  private readonly errorPrefix: string;
  private readonly fetchImpl: typeof fetch;
  constructor(errorPrefix: string, fetchImpl: typeof fetch) { this.errorPrefix = errorPrefix; this.fetchImpl = fetchImpl; }
  async edit(request: ImageEditRequest): Promise<ImageEditOutcome> {
    const parts = request.images.map((image) => {
      const reference = splitDataUri(image, this.errorPrefix);
      return { inlineData: { mimeType: reference.mimeType, data: reference.base64 } };
    });
    const response = await this.fetchImpl(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(request.model)}:generateContent`, {
      method: "POST",
      headers: { "x-goog-api-key": request.apiKey, "Content-Type": "application/json" },
      signal: AbortSignal.timeout(request.timeoutMs),
      body: JSON.stringify({
        ...(request.systemPrompt ? { systemInstruction: { parts: [{ text: request.systemPrompt }] } } : {}),
        contents: [{ role: "user", parts: [{ text: request.prompt }, ...parts] }],
        generationConfig: { responseModalities: ["IMAGE"] },
      }),
    });
    if (!response.ok) throw new Error(`${this.errorPrefix}_PROVIDER_FAILED_${response.status}`);
    const result = await response.json() as GeminiResponse;
    // Un blocage de sécurité renvoie 200 avec zéro candidat : sans ce contrôle, l'erreur
    // ressemblerait à un bug de lecture plutôt qu'à un refus du fournisseur.
    if (result.promptFeedback?.blockReason) throw new Error(`${this.errorPrefix}_PROVIDER_REFUSED`);
    for (const part of result.candidates?.[0]?.content?.parts ?? []) {
      const data = part.inlineData;
      if (data && typeof data.data === "string" && typeof data.mimeType === "string" && data.mimeType.startsWith("image/")) {
        return { image: `data:${data.mimeType};base64,${data.data}` };
      }
    }
    throw new Error(`${this.errorPrefix}_INVALID_RESULT`);
  }
}

// --- Replicate ---------------------------------------------------------------------------------
//
// `Prefer: wait` demande une réponse SYNCHRONE. `image_input` est un TABLEAU : le multi-références
// est natif ici aussi (les modèles d'édition d'image de Replicate déclarent ce champ en liste).
interface ReplicatePrediction { output?: unknown; status?: unknown; error?: unknown }

class ReplicateImageEditClient implements ImageEditClient {
  readonly providerName = "replicate";
  readonly supportsMultipleReferences = true;
  private readonly errorPrefix: string;
  private readonly fetchImpl: typeof fetch;
  constructor(errorPrefix: string, fetchImpl: typeof fetch) { this.errorPrefix = errorPrefix; this.fetchImpl = fetchImpl; }
  async edit(request: ImageEditRequest): Promise<ImageEditOutcome> {
    const response = await this.fetchImpl(`https://api.replicate.com/v1/models/${request.model}/predictions`, {
      method: "POST",
      headers: { Authorization: `Bearer ${request.apiKey}`, "Content-Type": "application/json", Prefer: "wait" },
      signal: AbortSignal.timeout(request.timeoutMs),
      body: JSON.stringify({ input: { prompt: request.prompt, image_input: request.images } }),
    });
    if (!response.ok) throw new Error(`${this.errorPrefix}_PROVIDER_FAILED_${response.status}`);
    const prediction = await response.json() as ReplicatePrediction;
    if (prediction.status === "failed" || prediction.status === "canceled") throw new Error(`${this.errorPrefix}_PROVIDER_REFUSED`);
    // Toujours en cours malgré `Prefer: wait` : le modèle dépasse la fenêtre synchrone de
    // Replicate. On le dit, plutôt que de lancer une boucle d'attente non budgétée.
    if (prediction.status === "starting" || prediction.status === "processing") throw new Error(`${this.errorPrefix}_PROVIDER_TIMEOUT`);
    const output = prediction.output;
    const url = typeof output === "string" ? output : Array.isArray(output) && typeof output[0] === "string" ? output[0] : null;
    if (!url) throw new Error(`${this.errorPrefix}_INVALID_RESULT`);
    return { image: await toDataUri(url, this.errorPrefix, this.fetchImpl) };
  }
}

// --- fal.ai ------------------------------------------------------------------------------------
//
// L'endpoint fal.run est l'appel synchrone. L'en-tête d'authentification est `Key <clé>`, pas
// `Bearer` — une source d'erreur classique.
//
// Le nom du champ d'entrée DÉPEND DU MODÈLE : "fal-ai/nano-banana/edit" attend `image_urls` (un
// tableau), "fal-ai/flux-pro/kontext" attend `image_url` (une seule image). Envoyer l'un pour
// l'autre échoue en 422. On lit donc le schéma OpenAPI PUBLIC du modèle (gratuit, sans clé, voir
// falInputFields) avant d'appeler : c'est le fournisseur lui-même qui dit ce qu'il accepte, jamais
// une supposition de notre part — et un modèle qui n'accepte aucune image de référence est refusé
// plutôt qu'appelé en texte-vers-image, ce qui détruirait la pièce ou la géométrie.
interface FalResponse { images?: Array<{ url?: unknown }>; image?: { url?: unknown } }

const FAL_SCHEMA_URL = "https://fal.ai/api/openapi/queue/openapi.json?endpoint_id=";
const FAL_SCHEMA_TTL_MS = 60 * 60 * 1000;
const falSchemaCache = new Map<string, { at: number; fields: FalInputFields | null }>();

export interface FalInputFields { properties: Record<string, { type?: string; enum?: string[]; minimum?: number; maximum?: number; default?: unknown }>; required: string[] }

/** Champs d'entrée RÉELS d'un endpoint fal.ai, lus sur son schéma OpenAPI public. `null` = schéma
 *  indisponible (réseau, modèle inconnu) : l'appelant décide alors s'il peut continuer. */
export async function falInputFields(model: string, fetchImpl: typeof fetch = fetch, now: () => number = Date.now): Promise<FalInputFields | null> {
  const cached = falSchemaCache.get(model);
  if (cached && now() - cached.at < FAL_SCHEMA_TTL_MS) return cached.fields;
  let fields: FalInputFields | null = null;
  try {
    const response = await fetchImpl(`${FAL_SCHEMA_URL}${encodeURIComponent(model)}`, { signal: AbortSignal.timeout(8000) });
    if (response.ok) fields = selectFalInputFields(await response.json());
  } catch { fields = null; }
  falSchemaCache.set(model, { at: now(), fields });
  return fields;
}

/** Filtre pur du schéma OpenAPI d'un endpoint fal.ai : le schéma d'ENTRÉE est celui dont le nom se
 *  termine par "Input" (les autres décrivent la file d'attente et la sortie). */
export function selectFalInputFields(payload: unknown): FalInputFields | null {
  const schemas = (payload as { components?: { schemas?: Record<string, unknown> } })?.components?.schemas;
  if (!schemas) return null;
  for (const [name, schema] of Object.entries(schemas)) {
    if (!name.endsWith("Input")) continue;
    const typed = schema as { properties?: Record<string, { type?: string; enum?: string[]; minimum?: number; maximum?: number; default?: unknown; anyOf?: Array<{ type?: string; enum?: string[]; minimum?: number; maximum?: number; default?: unknown }> }>; required?: unknown };
    const properties: Record<string, { type?: string; enum?: string[]; minimum?: number; maximum?: number; default?: unknown }> = {};
    for (const [field, definition] of Object.entries(typed.properties ?? {})) {
      // `anyOf: [{...}, {type:"null"}]` est la forme habituelle d'un champ facultatif : le type
      // utile est la première branche non nulle.
      const branch = definition.anyOf?.find((entry) => entry.type !== "null");
      properties[field] = { ...((definition.minimum ?? branch?.minimum) !== undefined ? {minimum: definition.minimum ?? branch?.minimum} : {}), ...((definition.maximum ?? branch?.maximum) !== undefined ? {maximum: definition.maximum ?? branch?.maximum} : {}), ...((definition.default ?? branch?.default) !== undefined ? {default: definition.default ?? branch?.default} : {}), ...(definition.type ?? branch?.type ? { type: definition.type ?? branch?.type } : {}), ...(definition.enum ?? branch?.enum ? { enum: definition.enum ?? branch?.enum } : {}) };
    }
    return { properties, required: Array.isArray(typed.required) ? typed.required.filter((entry): entry is string => typeof entry === "string") : [] };
  }
  return null;
}

export function resetFalSchemaCacheForTests(): void { falSchemaCache.clear(); }

class FalImageEditClient implements ImageEditClient {
  readonly providerName = "fal";
  readonly supportsMultipleReferences = true;
  private readonly errorPrefix: string;
  private readonly fetchImpl: typeof fetch;
  constructor(errorPrefix: string, fetchImpl: typeof fetch) { this.errorPrefix = errorPrefix; this.fetchImpl = fetchImpl; }
  async edit(request: ImageEditRequest): Promise<ImageEditOutcome> {
    const fields = await falInputFields(request.model, this.fetchImpl);
    const body: Record<string, unknown> = { prompt: request.prompt, num_images: 1 };
    if (fields?.properties.image_urls) body.image_urls = request.images;
    else if (fields?.properties.image_url) {
      // Un seul champ image : envoyer plusieurs références serait une promesse non tenue.
      if (request.images.length > 1) throw new Error(`${this.errorPrefix}_MODEL_SINGLE_REFERENCE`);
      body.image_url = request.images[0];
    } else if (fields) {
      throw new Error(`${this.errorPrefix}_MODEL_NOT_IMAGE_TO_IMAGE`);
    } else {
      // Schéma injoignable : on conserve la convention historique de fal.ai (`image_urls`), mais
      // uniquement pour une référence unique — deviner pour un multi-références serait un faux
      // support.
      if (request.images.length > 1) throw new Error(`${this.errorPrefix}_MODEL_UNVERIFIED`);
      body.image_urls = request.images;
    }
    const response = await this.fetchImpl(`https://fal.run/${request.model}`, {
      method: "POST",
      headers: { Authorization: `Key ${request.apiKey}`, "Content-Type": "application/json" },
      signal: AbortSignal.timeout(request.timeoutMs),
      body: JSON.stringify(body),
    });
    if (!response.ok) throw new Error(`${this.errorPrefix}_PROVIDER_FAILED_${response.status}`);
    const result = await response.json() as FalResponse;
    const url = result.images?.[0]?.url ?? result.image?.url;
    if (typeof url !== "string") throw new Error(`${this.errorPrefix}_INVALID_RESULT`);
    return { image: await toDataUri(url, this.errorPrefix, this.fetchImpl) };
  }
}

/** Fournisseurs sachant RÉELLEMENT exécuter une édition d'image (image + instruction -> image).
 *  Cette liste est l'autorité unique : provider-catalog.ts n'annonce une capacité image-à-image que
 *  pour ces fournisseurs. */
export const IMAGE_EDIT_PROVIDERS = ["openrouter", "google", "replicate", "fal"] as const;

export function createImageEditClient(provider: string, errorPrefix: string, fetchImpl: typeof fetch = fetch): ImageEditClient | null {
  const factory = provider === "openrouter" ? OpenRouterImageEditClient : provider === "google" ? GoogleImageEditClient : provider === "replicate" ? ReplicateImageEditClient : provider === "fal" ? FalImageEditClient : null;
  if (!factory) return null;
  return {
    providerName: provider,
    supportsMultipleReferences: provider !== "replicate",
    async edit(request) {
      const timeout = Math.min(Number.isFinite(request.timeoutMs) && request.timeoutMs > 0 ? request.timeoutMs : 90_000, 110_000);
      const controller = new AbortController();
      const signal = request.signal ? AbortSignal.any([controller.signal, request.signal]) : controller.signal;
      signal.throwIfAborted();
      let abort: () => void = () => {};
      const cancelled = new Promise<never>((_, reject) => {
        abort = () => reject(signal.reason);
        signal.addEventListener("abort", abort, { once: true });
      });
      const timer = setTimeout(() => controller.abort(new DOMException("Délai de génération dépassé", "TimeoutError")), timeout);
      const boundedFetch: typeof fetch = (url, init) => fetchImpl(url, { ...init, signal: init?.signal ? AbortSignal.any([signal, init.signal]) : signal });
      try { return await Promise.race([new factory(errorPrefix, boundedFetch).edit({ ...request, timeoutMs: timeout }), cancelled]); }
      finally { clearTimeout(timer); signal.removeEventListener("abort", abort); }
    },
  };
}
