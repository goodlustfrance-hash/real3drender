import { buildPhotoEditsInstruction, erasesPhotoEdit, parsePhotoEdits } from "./photo-edits.ts";
import { effectivePhotoZones, prepareProtectedPhoto, compositeProtectedPhoto } from "./protected-photo-zone.ts";
import sharp from "sharp";
import { prepareProductIntegration, integrateProductLayers } from "./product-glb-integration.ts";
import { capabilitiesFor } from "../ai-guard/model-capabilities.ts";
import type { PhotoFramingChange, PhotoRedesignInput, PhotoRedesignProvider, PhotoRedesignResult } from "./types";
import { PhotoRedesignError, photoImageSlots, photoProductList } from "./types.ts";
import { buildZoneMask, maskAppliesTo } from "./photo-mask.ts";
import { buildPhotoRedesignInstruction } from "./photo-redesign-instruction.ts";
import { DEFAULT_OPENROUTER_IMAGE_MODEL } from "../render/image-render-provider.ts";

/** Sous 2 %, l'écart vient de l'arrondi de dimensions entières, pas d'un recadrage. */
const MAX_FRAMING_DRIFT = 0.02;
import { DEFAULT_MODEL_BY_PROVIDER } from "../render/image-render-adapters.ts";
import { createImageEditClient } from "../render/image-edit-core.ts";
import { platformCapabilityOverride, resolveConfiguredApiKey, resolvePersonalProviderKey, resolvePlatformProviderKey } from "../ai-guard/provider-config-store.ts";
import type { RenderKeySelection } from "../render/render-key-selection.ts";
import { currentUserId } from "../auth/request-context.ts";

// Résolution du fournisseur de redesign photo — même rôle et même principe d'activation EXPLICITE
// que describeConfiguredImageRenderProvider (image-render-provider.ts) : réutiliser une
// OPENROUTER_API_KEY déjà configurée pour l'analyse de plan, le rendu 3D ou Imagine 3D ne doit
// JAMAIS suffire, à elle seule, à déclencher un appel payant pour le redesign photo — même si c'est
// TECHNIQUEMENT le même modèle/la même infrastructure OpenRouter que "Rendu réaliste" (voir le
// rapport d'étape : audit confirmé compatible image+prompt→image, modalities: ["image","text"],
// même endpoint chat/completions). Tant que PHOTO_REDESIGN_PROVIDER n'est pas explicitement
// définie, describeConfiguredPhotoRedesignProvider() renvoie `null` — le parcours Photo reste
// fonctionnel dans l'interface mais échoue proprement (PHOTO_REDESIGN_PROVIDER_NOT_CONFIGURED, voir
// photo-redesign-service.ts), jamais un redesign simulé.
// Ticket « MULTI-PROVIDER PHOTO / IMAGINE / VIDÉO » : `provider` n'est plus figé à "openrouter" —
// Photo Studio accepte désormais tout fournisseur pour lequel il existe un client d'édition d'image
// RÉEL (image-edit-core.ts : OpenRouter, Google, Replicate, fal.ai). Aucun autre : un fournisseur
// sans client ne peut pas être enregistré pour cette capacité (voir provider-catalog.ts).
export interface ConfiguredPhotoRedesignProvider { provider: string; model: string; }

// Même modèle par défaut que le rendu photoréaliste (Nano Banana 2 / Gemini 3.1 Flash Image, voir
// image-render-provider.ts) : c'est LITTÉRALEMENT la même capacité de génération d'image (une
// image de référence + un texte -> une image), seule la source de l'image de référence change
// (une vraie photo, pas une capture 3D) — aucune raison de choisir un modèle différent tant
// qu'aucun besoin spécifique ne l'exige.
export function describeOpenRouterPhotoRedesignProvider(env: NodeJS.ProcessEnv = process.env): ConfiguredPhotoRedesignProvider | null {
  if (env.PHOTO_REDESIGN_PROVIDER !== "openrouter") return null;
  return env.OPENROUTER_API_KEY ? { provider: "openrouter", model: env.PHOTO_REDESIGN_MODEL || DEFAULT_OPENROUTER_IMAGE_MODEL } : null;
}

// Étape "PASSE PRODUIT MAJEURE", point 1A/1B : une clé configurée depuis /admin/providers prime sur
// PHOTO_REDESIGN_PROVIDER/OPENROUTER_API_KEY — voir image-render-provider.ts pour le même principe.
export function describeConfiguredPhotoRedesignProvider(env: NodeJS.ProcessEnv = process.env): ConfiguredPhotoRedesignProvider | null {
  const override = platformCapabilityOverride("photo-redesign");
  if (!override.enabled) return null;
  const stored = resolveConfiguredApiKey("photo-redesign");
  // PHOTO_REDESIGN_MODEL ne s'applique qu'à OpenRouter : un identifiant OpenRouter
  // ("google/gemini-…") n'a aucun sens pour fal.run, et inversement (même principe que le rendu).
  if (stored && createImageEditClient(stored.provider, "PHOTO_REDESIGN")) {
    const byDefault = stored.provider === "openrouter" ? (env.PHOTO_REDESIGN_MODEL || DEFAULT_OPENROUTER_IMAGE_MODEL) : (DEFAULT_MODEL_BY_PROVIDER[stored.provider] ?? DEFAULT_OPENROUTER_IMAGE_MODEL);
    return { provider: stored.provider, model: override.model || stored.model || byDefault };
  }
  const fromEnv = describeOpenRouterPhotoRedesignProvider(env);
  return fromEnv && override.model ? { ...fromEnv, model: override.model } : fromEnv;
}

function resolveApiKey(): string { return resolveConfiguredApiKey("photo-redesign")?.apiKey ?? process.env.OPENROUTER_API_KEY as string; }

// Ticket « MULTI-PROVIDER PHOTO / IMAGINE / VIDÉO » : l'appel HTTP est celui du cœur partagé avec le
// rendu photoréaliste (render/image-edit-core.ts) — même endpoint OpenRouter, même forme de corps et
// mêmes en-têtes qu'avant pour ce fournisseur, mais désormais aussi Google, Replicate et fal.ai avec
// la clé enregistrée pour CETTE capacité. Ce qui reste ici, et n'appartient qu'à Photo Studio :
// l'instruction (buildPhotoRedesignInstruction, jamais buildRenderInstruction) et l'ORDRE des images
// — la pièce d'abord, les produits ensuite, exactement l'ordre décrit dans le texte (la numérotation
// « Image 2, Image 3… » et les blocs image ne peuvent donc jamais diverger).
//
// Le nom de classe historique est conservé : c'est le point d'entrée par défaut (OpenRouter), et
// createPhotoRedesignAdapter sert les autres fournisseurs.
export class OpenRouterPhotoRedesignProvider implements PhotoRedesignProvider {
  readonly providerName: string;
  readonly model: string | undefined;
  private readonly fetchImpl: typeof fetch;
  // Identifiants RÉSOLUS explicitement en amont (ticket « CHOIX DE L'IA », point 11) : quand ils
  // sont fournis, cette instance n'interroge JAMAIS le store de clés. C'est ce qui garantit qu'un
  // fournisseur/modèle choisi par l'utilisateur est bien celui qui est appelé — sans eux, la classe
  // relisait la configuration plateforme au moment de l'envoi et pouvait donc partir sur un tout
  // autre modèle que celui affiché. Absents : comportement historique strictement inchangé.
  private readonly credentials: ResolvedPhotoCredentials | null;

  constructor(provider = "openrouter", fetchImpl: typeof fetch = ((url, init) => fetch(url, init)) as typeof fetch, credentials: ResolvedPhotoCredentials | null = null) {
    this.providerName = credentials?.provider ?? provider;
    this.fetchImpl = fetchImpl;
    this.credentials = credentials;
    this.model = credentials?.model ?? describeConfiguredPhotoRedesignProvider()?.model;
  }

  async redesign(input: PhotoRedesignInput): Promise<PhotoRedesignResult> {
    const configured = this.credentials ?? describeConfiguredPhotoRedesignProvider();
    if (!configured) throw new Error("PHOTO_REDESIGN_PROVIDER_NOT_CONFIGURED");
    // Le fournisseur RÉELLEMENT configuré fait autorité : une instance construite pour un
    // fournisseur qui n'est plus celui de la clé enregistrée n'appelle jamais avec la mauvaise clé.
    const client = createImageEditClient(configured.provider, "PHOTO_REDESIGN", this.fetchImpl);
    if (!client) throw new Error("PHOTO_REDESIGN_PROVIDER_NOT_CONFIGURED");
    const startedAt = Date.now();
    input.signal?.throwIfAborted();
    const products = photoProductList(input);
    const edits = input.edits ? parsePhotoEdits(input.edits, products.length) : undefined;
    if (edits) for (const edit of edits) if (edit.referenceIndex !== undefined) products[edit.referenceIndex] = { ...products[edit.referenceIndex], zone: edit.zone };
    let targets: ReturnType<typeof effectivePhotoZones>;
    let protectedPhoto: Awaited<ReturnType<typeof prepareProtectedPhoto>> | null = null;
    try {
      targets = edits ? edits.map(e => e.zone) : effectivePhotoZones(input.zone, products);
      if (targets.length) protectedPhoto = await prepareProtectedPhoto(input.photo, targets);
    } catch (error) { throw new PhotoRedesignError("PHOTO_REDESIGN_INVALID_INPUT", error instanceof Error ? error.message : "Zone illisible."); }
    const instructionZone = targets.length === 1 ? targets[0] : input.zone;
    let integration: Awaited<ReturnType<typeof prepareProductIntegration>>;
    try { integration = await prepareProductIntegration(input.photo, products, input.zone, !!edits); }
    catch (error) { throw new PhotoRedesignError("PHOTO_REDESIGN_INVALID_INPUT", error instanceof Error ? error.message : "La référence 3D ne peut pas être préparée."); }
    // LE MASQUE PIXEL : dessiné ici, sur la photo réellement envoyée, quand l'utilisateur a tracé
    // une zone ET demandé d'y changer ou d'y supprimer quelque chose (voir photo-mask.ts). Un
    // fournisseur qui n'accepte qu'une seule image ne peut pas le recevoir — la zone reste alors
    // décrite en texte, comme avant, plutôt que de faire échouer la génération.
    const eraseTargets = edits ? edits.filter(erasesPhotoEdit).map(e => e.zone) : maskAppliesTo(input.zoneAction ?? "change") ? targets : [];
    const mask = eraseTargets.length && client.supportsMultipleReferences
      ? await buildZoneMask(input.photo, eraseTargets)
      : null;
    // Plusieurs références = plusieurs images RÉELLEMENT envoyées : un fournisseur qui n'en accepte
    // qu'une échoue en le disant (voir image-edit-core.ts), jamais un produit silencieusement ignoré.
    // L'ORDRE des images et leur NUMÉROTATION dans l'instruction viennent de la même liste
    // (photoImageSlots) : ils ne peuvent pas diverger.
    if (eraseTargets.length && client.supportsMultipleReferences && !mask) throw new PhotoRedesignError("PHOTO_REDESIGN_INVALID_INPUT", "Impossible de préparer la zone sélectionnée. Réimportez une photo lisible ; aucun appel IA n’a été lancé.");
    const slots = photoImageSlots({ photo: input.photo, mask, products });
    if (slots.length > capabilitiesFor(configured.provider, configured.model).maxReferenceImages) throw new PhotoRedesignError("PHOTO_REDESIGN_INVALID_INPUT", "Ce modèle ne peut pas recevoir toutes les références. Retirez une référence ou choisissez un modèle compatible.");
    const configuredTimeout = Number(process.env.PHOTO_REDESIGN_TIMEOUT_MS || 90_000);
    const timeout = Number.isFinite(configuredTimeout) && configuredTimeout > 0 ? Math.min(configuredTimeout, 110_000) : 90_000;
    const promptAt = Date.now();
    const prompt = (protectedPhoto ? `FORMAT IMPÉRATIF : renvoie la photo entière au ratio ${protectedPhoto.width}:${protectedPhoto.height}, même caméra que l’image 1. Les images produit ne donnent PAS le cadrage. Place le produit entièrement dans sa zone : tout pixel extérieur sera supprimé. Ne zoome pas sur le produit.\n` : "") + (edits ? buildPhotoEditsInstruction(edits, products, input.prompt, mask !== null) : buildPhotoRedesignInstruction(input.prompt, instructionZone, input.zoneAction, products, { designBrief: input.designBrief, mask: mask !== null }));
    const requestedOutputTokens = Number(process.env.PHOTO_REDESIGN_MAX_OUTPUT_TOKENS ?? 2048);
    const maxOutputTokens = Number.isInteger(requestedOutputTokens) && requestedOutputTokens >= 1280 && requestedOutputTokens <= 8192 ? requestedOutputTokens : 2048;
    const providerAt = Date.now();
    const outcome = await client.edit({
      prompt, signal: input.signal,
      images: slots.map((slot) => slot.image),
      model: configured.model,
      ...(configured.provider === "openrouter" ? { maxOutputTokens } : {}),
      apiKey: this.credentials ? this.credentials.apiKey : resolveApiKey(),
      timeoutMs: Math.max(1, Math.min(timeout, input.timeoutMs ?? 110_000) - (Date.now() - startedAt)),
    });
    const validationAt = Date.now();
    let finalImage = outcome.image, validationFailure: string | undefined;
    let resolution: string | undefined;
    let framingChanged: PhotoFramingChange | undefined;
    let resultValidationMs = 0;
    if (integration) {
      try { finalImage = await integrateProductLayers(integration, outcome.image, protectedPhoto ?? undefined); resolution = `${integration.width}x${integration.height}`; }
      catch (error) { validationFailure = error instanceof Error ? error.message : "Intégration du produit 3D impossible."; }
    }
    if (protectedPhoto && !integration) {
      try { finalImage = await compositeProtectedPhoto(protectedPhoto, outcome.image); resolution = `${protectedPhoto.width}x${protectedPhoto.height}`; }
      catch (error) { validationFailure = error instanceof Error ? error.message : "Résultat incompatible avec la sélection."; }
    }
    if (!integration && !protectedPhoto) {
      const checkAt = Date.now();
      try {
        const match = /^data:image\/(?:png|jpeg|webp);base64,([A-Za-z0-9+/]+=*)$/.exec(outcome.image);
        if (!match) throw new Error("Invalid image encoding");
        const decoded = sharp(Buffer.from(match[1], "base64"), { limitInputPixels: 16_777_216 });
        const meta = await decoded.metadata();
        await decoded.stats(); // Decode pixels: a valid header alone is not a displayable image.
        if (!meta.width || !meta.height) throw new Error("Missing image dimensions");
        resolution = `${meta.width}x${meta.height}`;
        // Le cadrage rendu est-il celui de la photo de l'utilisateur ? Quand le produit 3D est
        // composité, l'intégration repose déjà sur la photo source et la question ne se pose pas ;
        // ici, l'image du fournisseur est livrée telle quelle.
        //
        // Mesure SÉPARÉE : une photo source illisible n'est pas un défaut du résultat. Sans elle,
        // on ne peut rien affirmer sur le cadrage — alors on n'affirme rien, et le résultat reste
        // valide. C'est le seul comportement acceptable : l'absence de mesure ne doit ni inventer
        // un recadrage, ni transformer une génération réussie en échec.
        try {
          const source = await sharp(Buffer.from(input.photo.slice(input.photo.indexOf(",") + 1), "base64"), { limitInputPixels: 16_777_216 }).metadata();
          if (source.width && source.height && Math.abs(meta.width / meta.height - source.width / source.height) / (source.width / source.height) > MAX_FRAMING_DRIFT) {
            framingChanged = { source: `${source.width}x${source.height}`, result: `${meta.width}x${meta.height}` };
            validationFailure = "L’IA a modifié le cadrage de la photo. Résultat rejeté ; aucun crédit Real3DRender débité.";
          }
        } catch { /* photo source non mesurable : aucune affirmation sur le cadrage */ }
      } catch { validationFailure = "Cette IA a renvoyé une image illisible ou incomplète. Résultat rejeté."; }
      resultValidationMs = Date.now() - checkAt;
    }
    return { resolution, ...(framingChanged ? { framingChanged } : {}), referenceImageCount: slots.length, ...(integration ? { productIntegration: integration.layers.map(l => l.proof) } : {}), ...(validationFailure ? { validationFailure } : {}), timings: { preparation: promptAt - startedAt, prompt: providerAt - promptAt, provider: validationAt - providerAt, integration: integration ? Date.now() - validationAt : 0, validation: resultValidationMs }, image: finalImage, providerName: configured.provider, model: configured.model, ...(outcome.costUsd !== undefined ? { costUsd: outcome.costUsd } : {}) };
  }
}

/** Adapter Photo Studio pour un fournisseur donné — `null` si aucun client d'édition d'image n'existe
 *  pour lui : la capacité ne doit alors PAS le proposer (voir provider-catalog.ts). */
export function createPhotoRedesignAdapter(provider: string, fetchImpl?: typeof fetch): PhotoRedesignProvider | null {
  if (!createImageEditClient(provider, "PHOTO_REDESIGN")) return null;
  return fetchImpl ? new OpenRouterPhotoRedesignProvider(provider, fetchImpl) : new OpenRouterPhotoRedesignProvider(provider);
}

// --- Résolution EXPLICITE de la clé Photo Studio (ticket « CHOIX DE L'IA », points 11 et 14) ------

export interface ResolvedPhotoCredentials { provider: string; apiKey: string; model: string; source: "personal" | "platform" }
export type PhotoCredentialsFailure = { error: "PERSONAL_KEY_MISSING" | "NOT_CONFIGURED" };

export function isPhotoCredentialsFailure(value: ResolvedPhotoCredentials | PhotoCredentialsFailure): value is PhotoCredentialsFailure {
  return "error" in value;
}

/** Même contrat, mot pour mot, que resolveImageRenderCredentials (image-render-provider.ts) — et
 *  pour la même raison : « Si l'utilisateur choisit Provider X / Model Y, le backend doit réellement
 *  utiliser Provider X / Model Y » (point 11). Il n'existe donc AUCUN chemin de repli d'une source
 *  vers l'autre : une clé personnelle absente échoue en le disant, elle ne retombe jamais sur la clé
 *  plateforme. Le modèle suit la même priorité explicite : demandé > enregistré avec la clé >
 *  défaut du fournisseur. */
export function resolvePhotoRedesignCredentials(selection: RenderKeySelection, userId: string | undefined, env: NodeJS.ProcessEnv = process.env): ResolvedPhotoCredentials | PhotoCredentialsFailure {
  if (!createImageEditClient(selection.provider, "PHOTO_REDESIGN")) return { error: "NOT_CONFIGURED" };
  const byDefault = selection.provider === "openrouter"
    ? (env.PHOTO_REDESIGN_MODEL || DEFAULT_OPENROUTER_IMAGE_MODEL)
    : (DEFAULT_MODEL_BY_PROVIDER[selection.provider] ?? DEFAULT_OPENROUTER_IMAGE_MODEL);
  if (selection.source === "personal") {
    const personal = resolvePersonalProviderKey("photo-redesign", userId);
    if (!personal || personal.provider !== selection.provider) return { error: "PERSONAL_KEY_MISSING" };
    return { provider: selection.provider, apiKey: personal.apiKey, model: selection.model ?? personal.model ?? byDefault, source: "personal" };
  }
  const platform = resolvePlatformProviderKey("photo-redesign");
  if (platform && platform.provider === selection.provider) {
    return { provider: selection.provider, apiKey: platform.apiKey, model: selection.model ?? platform.model ?? byDefault, source: "platform" };
  }
  const fromEnv = describeOpenRouterPhotoRedesignProvider(env);
  if (!fromEnv || fromEnv.provider !== selection.provider) return { error: "NOT_CONFIGURED" };
  return { provider: selection.provider, apiKey: env.OPENROUTER_API_KEY as string, model: selection.model ?? fromEnv.model, source: "platform" };
}

/** Fabrique le fournisseur pour UNE génération photo précise, avec des identifiants déjà résolus.
 *  Utilisée par la route POST .../photo-redesign (voir photo-redesign-handler.ts). */
export function createPhotoRedesignProviderFor(selection: RenderKeySelection, userId: string | undefined = currentUserId(), fetchImpl?: typeof fetch): { provider: PhotoRedesignProvider; source: "personal" | "platform" } | PhotoCredentialsFailure {
  // La capacité doit rester ACTIVABLE depuis /admin/providers : un super-admin qui coupe Photo
  // Studio le coupe pour tout le monde, choix de modèle ou pas.
  if (!platformCapabilityOverride("photo-redesign").enabled) return { error: "NOT_CONFIGURED" };
  const credentials = resolvePhotoRedesignCredentials(selection, userId);
  if (isPhotoCredentialsFailure(credentials)) return credentials;
  const provider = new OpenRouterPhotoRedesignProvider(credentials.provider, fetchImpl ?? (((url, init) => fetch(url, init)) as typeof fetch), credentials);
  return { provider, source: credentials.source };
}

export function getPhotoRedesignProvider(): PhotoRedesignProvider | null {
  const configured = describeConfiguredPhotoRedesignProvider();
  if (!configured) return null;
  return createPhotoRedesignAdapter(configured.provider);
}
