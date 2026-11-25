import { selectionImageMessages } from "./selection-inpainting.ts";
import { lockSystemFor } from "./geometry-lock.ts";
import type { ImageRenderInput, ImageRenderProvider, ImageRenderResult } from "./types";
import { buildRenderInstruction } from "./render-instruction.ts";
import { platformCapabilityOverride, resolveConfiguredApiKey, resolvePersonalProviderKey, resolvePlatformProviderKey } from "../ai-guard/provider-config-store.ts";
import type { RenderKeySelection } from "./render-key-selection.ts";
import { currentUserId } from "../auth/request-context.ts";
import { createRenderAdapter, DEFAULT_MODEL_BY_PROVIDER } from "./image-render-adapters.ts";
import { NATIVE_PHOTO_MODELS, PHOTOGRAPHIC_BRIEF, preparePhotoReference, finishPhotoOutput } from "./photographic-output.ts";
import { openRouterImageModels } from '../ai-guard/openrouter-image-catalog.ts';
import { generateOpenRouterImage } from './openrouter-image-api.ts';

// --- Sélection du provider -----------------------------------------------------------------
//
// Contrairement à describeConfiguredProvider (plan-analysis-provider.ts), qui retombe
// silencieusement sur "openai" dès que OPENAI_API_KEY est présente, cette capacité EXIGE une
// activation explicite via IMAGE_RENDER_PROVIDER : réutiliser une clé déjà configurée pour
// l'analyse de plan (OPENAI_API_KEY/OPENROUTER_API_KEY) ne doit jamais suffire, à elle seule, à
// déclencher un appel payant de génération d'image. Tant que IMAGE_RENDER_PROVIDER n'est pas
// définie, describeConfiguredImageRenderProvider() renvoie null — le bouton "Rendu réaliste"
// reste fonctionnel dans l'interface mais échoue proprement (RENDER_PROVIDER_NOT_CONFIGURED,
// voir image-render-service.ts), jamais une génération simulée.
export interface ConfiguredImageRenderProvider { provider: string; model: string; }

// Nano Banana 2 (Gemini 3.1 Flash Image, servi via OpenRouter) : voir le rapport d'étape pour la
// comparaison ayant mené à ce choix (qualité d'édition image-à-image, coût, latence, clé déjà
// disponible). Modèle et provider surchargeables sans changement de code.
export const DEFAULT_OPENROUTER_IMAGE_MODEL = "google/gemini-3.1-flash-image";

export function describeOpenRouterImageProvider(env: NodeJS.ProcessEnv = process.env): ConfiguredImageRenderProvider | null {
  if (env.IMAGE_RENDER_PROVIDER !== "openrouter") return null;
  return env.OPENROUTER_API_KEY ? { provider: "openrouter", model: env.IMAGE_RENDER_MODEL || DEFAULT_OPENROUTER_IMAGE_MODEL } : null;
}

// Étape "PASSE PRODUIT MAJEURE", point 1A/1B : une clé configurée depuis /admin/providers (voir
// provider-config-store.ts) prime sur IMAGE_RENDER_PROVIDER/OPENROUTER_API_KEY — mais ne fait
// jamais sauter l'activation explicite de la CAPACITÉ elle-même (resolveConfiguredApiKey() est
// scopé à "image-render", jamais réutilisable pour une autre capacité même avec la même clé
// stockée). En l'absence de toute configuration admin, comportement 100% inchangé (repli sur env).
export function describeConfiguredImageRenderProvider(env: NodeJS.ProcessEnv = process.env): ConfiguredImageRenderProvider | null {
  const override = platformCapabilityOverride("image-render");
  if (!override.enabled) return null;
  const stored = resolveConfiguredApiKey("image-render");
  if (stored && stored.provider === "openrouter") return { provider: "openrouter", model: override.model || stored.model || env.IMAGE_RENDER_MODEL || DEFAULT_OPENROUTER_IMAGE_MODEL };
  const fromEnv = describeOpenRouterImageProvider(env);
  return fromEnv && override.model ? { ...fromEnv, model: override.model } : fromEnv;
}

function resolveOpenRouterApiKey(): string { return resolveConfiguredApiKey("image-render")?.apiKey ?? process.env.OPENROUTER_API_KEY as string; }

// `usage.cost` (coût réel en dollars pour CET appel) est renvoyé automatiquement par OpenRouter
// dans chaque réponse, sans paramètre de requête particulier (voir le rapport d'étape) — jamais
// dérivé nous-mêmes d'un tarif catalogue, qui pourrait diverger du coût réellement facturé.
interface OpenRouterImageChatResult { model?: string; choices?: Array<{ message?: { images?: Array<{ image_url?: { url?: string } }> } }>; usage?: { cost?: number }; }

// API "chat completions" d'OpenRouter avec modalities: ["image","text"] (voir le rapport d'étape
// pour la source de ce format) : même endpoint et même forme d'image d'entrée
// (content[].image_url.url en data URI) que OpenRouterPlanAnalysisProvider
// (plan-analysis-provider.ts), pour la même API OpenRouter — mais une réponse en images, pas en
// JSON structuré, d'où un client dédié plutôt qu'une réutilisation directe.
export class OpenRouterImageRenderProvider implements ImageRenderProvider {
  readonly providerName = "openrouter";
  readonly model: string | undefined;
  // Identifiants RÉSOLUS explicitement en amont (étape "FINITION RENDU + CLÉS API UTILISATEURS",
  // point 2) : quand ils sont fournis, cette instance n'interroge JAMAIS le store de clés. C'est ce
  // qui garantit qu'un rendu demandé avec « Ma clé API » ne peut pas silencieusement partir avec la
  // clé plateforme — la clé est figée avant l'appel, pas relue au moment de l'envoi. Sans eux,
  // comportement historique strictement inchangé (résolution par capacité + repli .env).
  private readonly credentials: ResolvedRenderCredentials | null;

  constructor(credentials: ResolvedRenderCredentials | null = null) {
    this.credentials = credentials;
    this.model = credentials?.model ?? describeConfiguredImageRenderProvider()?.model;
  }

  async render(input: ImageRenderInput): Promise<ImageRenderResult> {
    const configured = this.credentials ?? describeConfiguredImageRenderProvider();
    if (!configured) throw new Error("RENDER_PROVIDER_NOT_CONFIGURED");
    const apiKey = this.credentials ? this.credentials.apiKey : resolveOpenRouterApiKey();
    const configuredTimeout = Number(process.env.IMAGE_RENDER_TIMEOUT_MS || 90_000);
    const timeout = Number.isFinite(configuredTimeout) && configuredTimeout > 0 ? Math.min(configuredTimeout, 110_000) : 90_000;
    const promptAt = Date.now();
    const prompt = buildRenderInstruction(input.snapshot, input.instruction, input.stagingId, input.finalPrompt);
    const providerAt = Date.now();
    if (!input.selectionMask && input.quality === "high" && NATIVE_PHOTO_MODELS.has(configured.model)) {
      const reference = await preparePhotoReference(input.referenceImage);
      const response = await fetch("https://openrouter.ai/api/v1/images", {
        method:"POST", headers:{Authorization:`Bearer ${apiKey}`,"Content-Type":"application/json"},
        signal:AbortSignal.timeout(Math.max(1,Math.min(timeout,input.timeoutMs??110_000))),
        body:JSON.stringify({model:configured.model,provider:{allow_fallbacks:false},n:1,resolution:"2K",aspect_ratio:reference.aspect,output_format:"png",
          prompt:lockSystemFor(input.stagingId)+"\n"+prompt+"\n"+PHOTOGRAPHIC_BRIEF+"\nIf the reference has plain padding, preserve its boundaries; it will be removed after generation.",
          input_references:[{type:"image_url",image_url:{url:reference.image}}]}),
      });
      if (!response.ok) throw new Error(`RENDER_PROVIDER_FAILED_${response.status}`);
      const result=await response.json() as {data?:Array<{b64_json?:string;media_type?:string}>;usage?:{cost?:number}};
      const output=result.data?.[0];
      if (!output?.b64_json || (output.media_type && !["image/png","image/jpeg","image/webp"].includes(output.media_type))) throw new Error("RENDER_INVALID_RESULT");
      const image=await finishPhotoOutput(output.b64_json,reference);
      return {image,providerName:this.providerName,model:configured.model,timings:{prompt:providerAt-promptAt,provider:Date.now()-providerAt},guideUsage:{sentToProvider:["rgb"],nativeConditioning:[],validationOnly:["depth","normals","segmentation"]},...(typeof result.usage?.cost==="number"?{costUsd:result.usage.cost}:{})};
    }
    const native = (await openRouterImageModels()).find(model => model.id === configured.model);
    if (native) {
      const reference = await preparePhotoReference(input.referenceImage, native.aspects);
      const images = input.selectionMask ? selectionImageMessages(input, prompt).filter(entry => entry.type === 'image_url').map(entry => (entry as { image_url: { url: string } }).image_url.url) : [reference.image];
      const result = await generateOpenRouterImage({ model: native, apiKey, prompt: `${lockSystemFor(input.stagingId)}\n${prompt}\n${PHOTOGRAPHIC_BRIEF}\nPreserve plain reference padding exactly; it is removed after generation.`, images, aspect: input.selectionMask ? undefined : reference.aspect, highQuality: input.quality === 'high', timeoutMs: Math.max(1, Math.min(timeout, input.timeoutMs ?? 110_000)), errorPrefix: 'RENDER' });
      const image = input.selectionMask ? `data:${result.mimeType};base64,${result.base64}` : await finishPhotoOutput(result.base64, reference, 512);
      return { image, providerName: this.providerName, model: configured.model, timings: { prompt: providerAt - promptAt, provider: Date.now() - providerAt }, guideUsage: { sentToProvider: input.selectionMask ? ['rgb','selection-mask'] : ['rgb'], nativeConditioning: [], validationOnly: ['depth','normals','segmentation'] }, ...(result.costUsd !== undefined ? { costUsd: result.costUsd } : {}) };
    }
    const response = await fetch("https://openrouter.ai/api/v1/chat/completions", {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      signal: AbortSignal.timeout(Math.max(1, Math.min(timeout, input.timeoutMs ?? 110_000))),
      body: JSON.stringify({
        model: configured.model,
        provider: { allow_fallbacks: false },
        modalities: ["image", "text"],
        messages: [{ role: "system", content: lockSystemFor(input.stagingId) }, { role: "user", content: selectionImageMessages(input, prompt) }]
      }),
    });
    if (!response.ok) throw new Error(`RENDER_PROVIDER_FAILED_${response.status}`);
    const result = await response.json() as OpenRouterImageChatResult;
    if (result.model && result.model !== configured.model) throw new Error("RENDER_PROVIDER_MODEL_MISMATCH");
    const image = result.choices?.[0]?.message?.images?.[0]?.image_url?.url;
    if (typeof image !== "string" || !image.startsWith("data:image/")) throw new Error("RENDER_INVALID_RESULT");
    const costUsd = typeof result.usage?.cost === "number" ? result.usage.cost : undefined;
    return { timings: { prompt: providerAt - promptAt, provider: Date.now() - providerAt }, image, providerName: this.providerName, model: configured.model, guideUsage: { sentToProvider: input.selectionMask ? ["rgb", "selection-mask"] : ["rgb"], nativeConditioning: [], validationOnly: ["depth", "normals", "segmentation"] }, ...(costUsd !== undefined ? { costUsd } : {}) };
  }
}

export function getImageRenderProvider(): ImageRenderProvider | null {
  const configured = describeConfiguredImageRenderProvider();
  if (!configured) return null;
  return new OpenRouterImageRenderProvider();
}

// --- Résolution EXPLICITE de la clé de rendu (point 2) -----------------------------------------

export interface ResolvedRenderCredentials { apiKey: string; model: string; source: "personal" | "platform" }
export type RenderCredentialsFailure = { error: "PERSONAL_KEY_MISSING" | "NOT_CONFIGURED" };

export function isRenderCredentialsFailure(value: ResolvedRenderCredentials | RenderCredentialsFailure): value is RenderCredentialsFailure {
  return "error" in value;
}

/** Traduit un choix « Source IA » en identifiants réels, SANS jamais franchir la frontière entre
 *  les deux sources :
 *
 *  - "personal" : uniquement la clé personnelle de l'utilisateur pour la capacité "image-render".
 *    Absente, illisible, ou enregistrée pour un autre fournisseur que celui demandé -> échec
 *    PERSONAL_KEY_MISSING. JAMAIS de repli sur la clé plateforme ni sur .env : c'est l'exigence
 *    explicite du point 2 (« ne jamais basculer silencieusement sur la clé plateforme »). Un échec
 *    survenant PLUS TARD, pendant l'appel au fournisseur, remonte lui aussi tel quel — le handler
 *    ne relance jamais la génération avec une autre clé.
 *
 *  - "credits" : clé plateforme configurée depuis /admin/providers, sinon repli historique sur
 *    IMAGE_RENDER_PROVIDER/OPENROUTER_API_KEY. Ne regarde jamais les clés personnelles.
 *
 *  Le modèle appliqué suit la même priorité explicite : modèle demandé pour CE rendu > modèle
 *  enregistré avec la clé > IMAGE_RENDER_MODEL > défaut du code. */
export function resolveImageRenderCredentials(selection: RenderKeySelection, userId: string | undefined, env: NodeJS.ProcessEnv = process.env): ResolvedRenderCredentials | RenderCredentialsFailure {
  // Ticket « PROVIDERS IA » : le modèle par défaut dépend désormais du FOURNISSEUR — un identifiant
  // OpenRouter ("google/gemini-…") n'a aucun sens pour fal.run, et inversement. IMAGE_RENDER_MODEL
  // ne s'applique donc qu'au fournisseur configuré par l'environnement, jamais aux autres.
  const byDefault = DEFAULT_MODEL_BY_PROVIDER[selection.provider] ?? DEFAULT_OPENROUTER_IMAGE_MODEL;
  if (selection.source === "personal") {
    const personal = resolvePersonalProviderKey("image-render", userId);
    if (!personal || personal.provider !== selection.provider) return { error: "PERSONAL_KEY_MISSING" };
    return { apiKey: personal.apiKey, model: selection.model ?? personal.model ?? byDefault, source: "personal" };
  }
  const platform = resolvePlatformProviderKey("image-render");
  if (platform && platform.provider === selection.provider) {
    return { apiKey: platform.apiKey, model: selection.model ?? platform.model ?? byDefault, source: "platform" };
  }
  const fromEnv = describeOpenRouterImageProvider(env);
  if (!fromEnv || fromEnv.provider !== selection.provider) return { error: "NOT_CONFIGURED" };
  return { apiKey: env.OPENROUTER_API_KEY as string, model: selection.model ?? fromEnv.model, source: "platform" };
}

/** Fabrique le provider pour UNE requête de rendu précise, avec des identifiants déjà résolus.
 *  Utilisée par la route POST .../renders (voir render-handler.ts). */
export function createImageRenderProviderFor(selection: RenderKeySelection, userId: string | undefined = currentUserId()): { provider: ImageRenderProvider; source: "personal" | "platform" } | RenderCredentialsFailure {
  const credentials = resolveImageRenderCredentials(selection, userId);
  if (isRenderCredentialsFailure(credentials)) return credentials;
  // Un adapter direct (Google, Replicate, fal.ai) quand il en existe un ; OpenRouter sinon.
  // `createRenderAdapter` renvoie null pour tout fournisseur sans implémentation : on refuse alors
  // l'appel plutôt que de le rediriger vers OpenRouter avec une clé qui n'est pas la sienne — ce
  // serait précisément le fallback silencieux interdit.
  const adapter = createRenderAdapter(selection.provider, credentials);
  if (adapter) return { provider: adapter, source: credentials.source };
  if (selection.provider !== "openrouter") return { error: "NOT_CONFIGURED" };
  return { provider: new OpenRouterImageRenderProvider(credentials), source: credentials.source };
}
