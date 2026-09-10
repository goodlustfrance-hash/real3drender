import type { PhotoRedesignInput, PhotoRedesignProvider, PhotoRedesignResult } from "./types";
import { photoImageSlots, photoProductList } from "./types.ts";
import { buildZoneMask, maskAppliesTo } from "./photo-mask.ts";
import { buildPhotoRedesignInstruction } from "./photo-redesign-instruction.ts";
import { DEFAULT_OPENROUTER_IMAGE_MODEL } from "../render/image-render-provider.ts";
import { DEFAULT_MODEL_BY_PROVIDER } from "../render/image-render-adapters.ts";
import { createImageEditClient } from "../render/image-edit-core.ts";
import { platformCapabilityOverride, resolveConfiguredApiKey } from "../ai-guard/provider-config-store.ts";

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

  constructor(provider = "openrouter", fetchImpl: typeof fetch = ((url, init) => fetch(url, init)) as typeof fetch) {
    this.providerName = provider;
    this.fetchImpl = fetchImpl;
    this.model = describeConfiguredPhotoRedesignProvider()?.model;
  }

  async redesign(input: PhotoRedesignInput): Promise<PhotoRedesignResult> {
    const configured = describeConfiguredPhotoRedesignProvider();
    if (!configured) throw new Error("PHOTO_REDESIGN_PROVIDER_NOT_CONFIGURED");
    // Le fournisseur RÉELLEMENT configuré fait autorité : une instance construite pour un
    // fournisseur qui n'est plus celui de la clé enregistrée n'appelle jamais avec la mauvaise clé.
    const client = createImageEditClient(configured.provider, "PHOTO_REDESIGN", this.fetchImpl);
    if (!client) throw new Error("PHOTO_REDESIGN_PROVIDER_NOT_CONFIGURED");
    const products = photoProductList(input);
    // LE MASQUE PIXEL : dessiné ici, sur la photo réellement envoyée, quand l'utilisateur a tracé
    // une zone ET demandé d'y changer ou d'y supprimer quelque chose (voir photo-mask.ts). Un
    // fournisseur qui n'accepte qu'une seule image ne peut pas le recevoir — la zone reste alors
    // décrite en texte, comme avant, plutôt que de faire échouer la génération.
    const mask = input.zone && maskAppliesTo(input.zoneAction) && client.supportsMultipleReferences
      ? await buildZoneMask(input.photo, input.zone)
      : null;
    // Plusieurs références = plusieurs images RÉELLEMENT envoyées : un fournisseur qui n'en accepte
    // qu'une échoue en le disant (voir image-edit-core.ts), jamais un produit silencieusement ignoré.
    // L'ORDRE des images et leur NUMÉROTATION dans l'instruction viennent de la même liste
    // (photoImageSlots) : ils ne peuvent pas diverger.
    const slots = photoImageSlots({ photo: input.photo, mask, products });
    const configuredTimeout = Number(process.env.PHOTO_REDESIGN_TIMEOUT_MS || 90_000);
    const timeout = Number.isFinite(configuredTimeout) && configuredTimeout > 0 ? configuredTimeout : 90_000;
    const outcome = await client.edit({
      prompt: buildPhotoRedesignInstruction(input.prompt, input.zone, input.zoneAction, products, { mask: mask !== null }),
      images: slots.map((slot) => slot.image),
      model: configured.model,
      apiKey: resolveApiKey(),
      timeoutMs: timeout,
    });
    return { image: outcome.image, providerName: configured.provider, model: configured.model, ...(outcome.costUsd !== undefined ? { costUsd: outcome.costUsd } : {}) };
  }
}

/** Adapter Photo Studio pour un fournisseur donné — `null` si aucun client d'édition d'image n'existe
 *  pour lui : la capacité ne doit alors PAS le proposer (voir provider-catalog.ts). */
export function createPhotoRedesignAdapter(provider: string, fetchImpl?: typeof fetch): PhotoRedesignProvider | null {
  if (!createImageEditClient(provider, "PHOTO_REDESIGN")) return null;
  return fetchImpl ? new OpenRouterPhotoRedesignProvider(provider, fetchImpl) : new OpenRouterPhotoRedesignProvider(provider);
}

export function getPhotoRedesignProvider(): PhotoRedesignProvider | null {
  const configured = describeConfiguredPhotoRedesignProvider();
  if (!configured) return null;
  return createPhotoRedesignAdapter(configured.provider);
}
