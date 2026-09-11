import { lockSystemFor } from "./geometry-lock.ts";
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
  private readonly fetchImpl: typeof fetch;
  constructor(provider: string, credentials: ResolvedRenderCredentials, fetchImpl: typeof fetch = fetch) {
    const client = createImageEditClient(provider, RENDER_ERROR_PREFIX, fetchImpl);
    if (!client) throw new Error("RENDER_PROVIDER_NOT_CONFIGURED");
    this.fetchImpl = fetchImpl;
    this.client = client;
    this.credentials = credentials;
    this.providerName = client.providerName;
    this.model = credentials.model;
  }
  async render(input: ImageRenderInput): Promise<ImageRenderResult> {
    if (this.providerName === "fal" && this.model === "fal-ai/flux-control-lora-depth/image-to-image") {
      if (!input.geometryGuides) throw new Error("RENDER_INVALID_INPUT");
      const response = await this.fetchImpl(`https://fal.run/${this.model}`, {
        method: "POST", headers: { Authorization: `Key ${this.credentials.apiKey}`, "Content-Type": "application/json" },
        signal: AbortSignal.timeout(renderTimeout()),
        body: JSON.stringify({ prompt: lockSystemFor(input.stagingId) + "\n" + buildRenderInstruction(input.snapshot, input.instruction, input.stagingId, input.finalPrompt), image_url: input.referenceImage,
          control_lora_image_url: input.geometryGuides.depth, control_lora_strength: 1, strength: 0.2, guidance_scale: 3.5,
          image_size: { width: input.width, height: input.height }, num_images: 1, output_format: "png", sync_mode: true }),
      });
      if (!response.ok) throw new Error("RENDER_PROVIDER_FAILED");
      const data = await response.json() as { images?: Array<{ url?: string }> };
      if (!data.images?.[0]?.url) throw new Error("RENDER_INVALID_RESULT");
      return { image: await toDataUri(data.images[0].url, this.fetchImpl), providerName: this.providerName, model: this.model, guideUsage: { sentToProvider: ["rgb", "depth"], nativeConditioning: ["depth"], validationOnly: ["normals", "segmentation"] } };
    }
    const outcome = await this.client.edit({
      systemPrompt: lockSystemFor(input.stagingId),
      prompt: lockSystemFor(input.stagingId) + "\n" + buildRenderInstruction(input.snapshot, input.instruction, input.stagingId, input.finalPrompt) + `\nRequested output ${input.width} x ${input.height}; preserve the source aspect ratio.`,
      images: [input.referenceImage],
      model: this.model,
      apiKey: this.credentials.apiKey,
      timeoutMs: Math.max(1, Math.min(renderTimeout(), input.timeoutMs ?? 110_000)),
    });
    return { image: outcome.image, providerName: this.providerName, model: this.model, guideUsage: { sentToProvider: ["rgb"], nativeConditioning: [], validationOnly: ["depth", "normals", "segmentation"] }, ...(outcome.costUsd !== undefined ? { costUsd: outcome.costUsd } : {}) };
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
