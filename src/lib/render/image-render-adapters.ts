// Adapters de RENDU PHOTORÉALISTE pour les fournisseurs directs (ticket « PROVIDERS IA »).
//
// Depuis le ticket « MULTI-PROVIDER PHOTO / IMAGINE / VIDÉO », l'appel HTTP lui-même ne vit plus
// ici : il est partagé avec Photo Studio dans image-edit-core.ts, parce que les deux capacités
// demandent LITTÉRALEMENT la même chose au fournisseur (images de référence + instruction -> image).
// Ce fichier ne garde donc que ce qui est propre au rendu 3D : l'instruction ARCHITECTURE LOCKED
// (buildRenderInstruction), l'image de référence (la capture WebGL de la scène) et les codes
// d'erreur RENDER_* — inchangés.
//
// Règles inchangées : aucun fallback silencieux, sortie toujours en data URI, entrée toujours
// image-à-image (un modèle texte-vers-image seul détruirait la géométrie du bâtiment).
import type { ImageRenderInput, ImageRenderProvider, ImageRenderResult } from "./types";
import { buildRenderInstruction } from "./render-instruction.ts";
import type { ResolvedRenderCredentials } from "./image-render-provider.ts";
import { createImageEditClient, splitDataUri as splitCore, toDataUri as toDataUriCore, type ImageEditClient } from "./image-edit-core.ts";

export const RENDER_ERROR_PREFIX = "RENDER";

export const DEFAULT_MODEL_BY_PROVIDER: Record<string, string> = {
  openrouter: "google/gemini-3.1-flash-image",
  google: "gemini-3-pro-image-preview",
  replicate: "google/nano-banana",
  fal: "fal-ai/nano-banana/edit",
};

function renderTimeout(env: NodeJS.ProcessEnv = process.env): number {
  const configured = Number(env.IMAGE_RENDER_TIMEOUT_MS || 90_000);
  return Number.isFinite(configured) && configured > 0 ? configured : 90_000;
}

/** Conservés pour les appelants existants — la mise en œuvre est celle du cœur partagé. */
export function splitDataUri(dataUri: string): { mimeType: string; base64: string } { return splitCore(dataUri, RENDER_ERROR_PREFIX); }
export async function toDataUri(url: string, fetchImpl: typeof fetch = fetch): Promise<string> { return toDataUriCore(url, RENDER_ERROR_PREFIX, fetchImpl); }

/** Un fournisseur de rendu = le client d'édition d'image du cœur + l'instruction du rendu 3D. */
class RenderAdapter implements ImageRenderProvider {
  readonly providerName: string;
  readonly model: string;
  private readonly client: ImageEditClient;
  private readonly credentials: ResolvedRenderCredentials;
  constructor(provider: string, credentials: ResolvedRenderCredentials, fetchImpl: typeof fetch = fetch) {
    const client = createImageEditClient(provider, RENDER_ERROR_PREFIX, fetchImpl);
    if (!client) throw new Error("RENDER_PROVIDER_NOT_CONFIGURED");
    this.client = client;
    this.credentials = credentials;
    this.providerName = client.providerName;
    this.model = credentials.model;
  }
  async render(input: ImageRenderInput): Promise<ImageRenderResult> {
    const outcome = await this.client.edit({
      prompt: buildRenderInstruction(input.snapshot, input.instruction, input.stagingId),
      images: [input.referenceImage],
      model: this.model,
      apiKey: this.credentials.apiKey,
      timeoutMs: renderTimeout(),
    });
    return { image: outcome.image, providerName: this.providerName, model: this.model, ...(outcome.costUsd !== undefined ? { costUsd: outcome.costUsd } : {}) };
  }
}

// Noms historiques conservés : ils restent les points d'entrée utilisés par createRenderAdapter et
// par les tests ciblés du ticket « PROVIDERS IA ».
export class GoogleImageRenderProvider extends RenderAdapter { constructor(credentials: ResolvedRenderCredentials, fetchImpl: typeof fetch = fetch) { super("google", credentials, fetchImpl); } }
export class ReplicateImageRenderProvider extends RenderAdapter { constructor(credentials: ResolvedRenderCredentials, fetchImpl: typeof fetch = fetch) { super("replicate", credentials, fetchImpl); } }
export class FalImageRenderProvider extends RenderAdapter { constructor(credentials: ResolvedRenderCredentials, fetchImpl: typeof fetch = fetch) { super("fal", credentials, fetchImpl); } }

/** Fabrique l'adapter correspondant au fournisseur demandé. `null` = aucun adapter n'existe : la
 *  capacité ne doit alors PAS proposer ce fournisseur (voir provider-catalog.ts). OpenRouter reste
 *  servi par sa propre classe historique (image-render-provider.ts). */
export function createRenderAdapter(provider: string, credentials: ResolvedRenderCredentials, fetchImpl: typeof fetch = fetch): ImageRenderProvider | null {
  if (provider !== "google" && provider !== "replicate" && provider !== "fal") return null;
  return new RenderAdapter(provider, credentials, fetchImpl);
}
