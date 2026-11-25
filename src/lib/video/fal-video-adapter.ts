import { falVideoContract } from "./video-model-catalog.ts";
import { declaredVideoSeconds } from "./video-models.ts";
// Génération vidéo chez fal.ai (ticket « MULTI-PROVIDER PHOTO / IMAGINE / VIDÉO »).
//
// Pourquoi fal.ai, et pas « tous les fournisseurs qui ont des modèles vidéo » : le ticket exige de
// VÉRIFIER RÉELLEMENT qu'un adapter sait exécuter la capacité. fal.ai est le seul fournisseur direct
// de ce projet dont le contrat d'entrée est vérifiable SANS clé et SANS appel payant : chaque
// endpoint publie son schéma OpenAPI (voir falInputFields, image-edit-core.ts). L'adapter lit donc,
// avant d'appeler, ce que le modèle accepte vraiment — champ image, durées offertes, formats
// offerts — et REFUSE quand le modèle choisi ne sait pas faire ce que l'utilisateur a demandé,
// plutôt que de générer autre chose que ce qui a été demandé.
//
// Deux différences avec l'image, qui expliquent ce fichier séparé :
//   1. une génération vidéo dépasse largement la fenêtre synchrone : on passe par la file d'attente
//      (queue.fal.run) — soumission, puis interrogation jusqu'à COMPLETED ;
//   2. la sortie est une URL de fichier vidéo, téléchargée ici pour être stockée comme les autres
//      vidéos du produit (video-store.ts), jamais un lien temporaire qui expirerait tout seul.
import type { VideoGenerationProvider, VideoGenerationRequest, VideoGenerationResult } from "./types";
import { buildVideoInstruction } from "./video-instruction.ts";
import { falInputFields, type FalInputFields } from "../render/image-edit-core.ts";

const QUEUE_URL = "https://queue.fal.run/";
const DEFAULT_TIMEOUT_MS = 240_000;
const DEFAULT_POLL_INTERVAL_MS = 5_000;

function resolvePositiveInt(raw: string | undefined, fallback: number): number {
  const value = Number(raw);
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

function queueAddress(value:string):string {
  const address=new URL(value);
  if(address.origin!=="https://queue.fal.run"||address.username||address.password)throw Error("VIDEO_INVALID_RESULT");
  return address.href;
}
function sleep(ms: number): Promise<void> { return new Promise((resolve) => setTimeout(resolve, ms)); }

/** Traduit une valeur demandée par l'utilisateur (durée, format) en la valeur que CE modèle déclare
 *  accepter. `undefined` = le modèle ne l'offre pas : l'appelant refuse alors la génération, il ne
 *  choisit jamais une autre valeur à la place. Les schémas fal.ai déclarent ces champs tantôt en
 *  chaîne ("6", "16:9"), tantôt en nombre (6) — les deux formes sont reconnues. */
export function matchDeclaredValue(field: { type?: string; enum?: string[] } | undefined, requested: string): string | number | undefined {
  if (!field) return undefined;
  const asNumber = Number(requested);
  if (field.enum && field.enum.length > 0) {
    const found = field.enum.find((value) => String(value) === requested || (/^\d+$/.test(requested) && declaredVideoSeconds(value) === asNumber));
    if (found === undefined) return undefined;
    return field.type === "integer" || field.type === "number" ? Number(found) : found;
  }
  if (field.type === "integer" || field.type === "number") return Number.isFinite(asNumber) ? asNumber : undefined;
  return requested;
}

/** Corps de requête RÉELLEMENT accepté par ce modèle, ou une erreur nommée. Fonction pure : c'est
 *  elle qui porte la règle « aucun faux support » et elle se teste sans réseau. */
export function buildFalVideoBody(fields: FalInputFields | null, params: { prompt: string; image: string; endImage?: string; duration: number; format: string }): Record<string, unknown> {
  // Schéma indisponible : on ne devine pas le contrat d'un modèle vidéo (les noms de champs varient
  // réellement d'un modèle à l'autre) — mieux vaut échouer en le disant.
  if (!fields) throw new Error("VIDEO_MODEL_UNVERIFIED");
  const contract = falVideoContract(fields);
  if (!contract) throw new Error("VIDEO_MODEL_NOT_IMAGE_TO_VIDEO");
  if (params.endImage && !contract.last) throw new Error("VIDEO_MODEL_END_FRAME_UNSUPPORTED");
  if (!params.endImage && contract.last && fields.required.includes(contract.last)) throw new Error("VIDEO_MODEL_END_FRAME_REQUIRED");
  const body: Record<string, unknown> = { prompt: params.prompt, [contract.first]: params.image, ...(params.endImage && contract.last ? {[contract.last]: params.endImage} : {}) };
  const duration = matchDeclaredValue(fields.properties.duration, String(params.duration));
  if (duration === undefined) throw new Error("VIDEO_MODEL_DURATION_UNSUPPORTED");
  body.duration = duration;
  const format = matchDeclaredValue(fields.properties.aspect_ratio, params.format);
  if (fields.properties.aspect_ratio && format === undefined) throw new Error("VIDEO_MODEL_FORMAT_UNSUPPORTED");
  if (format !== undefined) body.aspect_ratio = format;
  return body;
}

interface FalQueueSubmit { request_id?: unknown; status_url?: unknown; response_url?: unknown }
interface FalQueueStatus { status?: unknown; response_url?: unknown }
interface FalVideoOutput { video?: { url?: unknown } }

export class FalVideoGenerationProvider implements VideoGenerationProvider {
  readonly providerName = "fal";
  readonly model: string;
  private readonly apiKey: string;
  private readonly fetchImpl: typeof fetch;

  constructor(credentials: { apiKey: string; model: string }, fetchImpl: typeof fetch = fetch) {
    this.apiKey = credentials.apiKey;
    this.model = credentials.model;
    this.fetchImpl = fetchImpl;
  }

  async generate(input: VideoGenerationRequest): Promise<VideoGenerationResult> {
    if (!input.referenceImage) throw new Error("VIDEO_INVALID_INPUT");
    const timeout = resolvePositiveInt(process.env.VIDEO_GENERATION_TIMEOUT_MS, DEFAULT_TIMEOUT_MS);
    const pollInterval = resolvePositiveInt(process.env.VIDEO_GENERATION_POLL_INTERVAL_MS, DEFAULT_POLL_INTERVAL_MS);
    const deadline = Date.now() + timeout;
    const headers = { Authorization: `Key ${this.apiKey}`, "Content-Type": "application/json" };

    const body = buildFalVideoBody(await falInputFields(this.model, this.fetchImpl), {
      prompt: buildVideoInstruction(input.mode, input.style, input.prompt, { motionId: input.motionId, viewName: input.viewName, hasEndImage: !!input.endImage }),
      image: input.referenceImage, endImage: input.endImage,
      duration: input.duration,
      format: input.format,
    });

    const submitResponse = await this.fetchImpl(`${QUEUE_URL}${this.model}`, { method: "POST", headers, signal: AbortSignal.timeout(Math.min(timeout, 60_000)), body: JSON.stringify(body) });
    if (!submitResponse.ok) throw new Error(`VIDEO_PROVIDER_FAILED_${submitResponse.status}`);
    const submitted = await submitResponse.json() as FalQueueSubmit;
    const requestId = typeof submitted.request_id === "string" ? submitted.request_id : null;
    const statusUrl = typeof submitted.status_url === "string" ? submitted.status_url : requestId ? `${QUEUE_URL}${this.model}/requests/${requestId}/status` : null;
    let responseUrl = typeof submitted.response_url === "string" ? submitted.response_url : requestId ? `${QUEUE_URL}${this.model}/requests/${requestId}` : null;
    if (!statusUrl || !responseUrl) throw new Error("VIDEO_INVALID_RESULT");

    let completed = false;
    while (Date.now() < deadline) {
      await sleep(pollInterval);
      const remaining = deadline - Date.now();
      if (remaining <= 0) break;
      const pollResponse = await this.fetchImpl(queueAddress(statusUrl), { headers, redirect: "error", signal: AbortSignal.timeout(Math.max(1000, Math.min(remaining, 30_000))) });
      if (!pollResponse.ok) throw new Error(`VIDEO_PROVIDER_FAILED_${pollResponse.status}`);
      const status = await pollResponse.json() as FalQueueStatus;
      if (status.status === "COMPLETED") {
        if (typeof status.response_url === "string") responseUrl = status.response_url;
        completed = true;
        break;
      }
      // IN_QUEUE / IN_PROGRESS sont les deux seuls autres états de la file d'attente : tout le reste
      // est un échec, dit comme tel plutôt qu'attendu jusqu'au délai maximal.
      if (status.status !== "IN_QUEUE" && status.status !== "IN_PROGRESS") throw new Error("VIDEO_PROVIDER_FAILED_GENERATION");
    }
    if (!completed) throw new Error("VIDEO_PROVIDER_TIMEOUT");

    const resultResponse = await this.fetchImpl(queueAddress(responseUrl), { headers, redirect: "error", signal: AbortSignal.timeout(60_000) });
    if (!resultResponse.ok) throw new Error(`VIDEO_PROVIDER_FAILED_${resultResponse.status}`);
    const output = await resultResponse.json() as FalVideoOutput;
    const url = output.video?.url;
    if (typeof url !== "string" || !url.startsWith("https://")) throw new Error("VIDEO_INVALID_RESULT");
    const fileResponse = await this.fetchImpl(url, { signal: AbortSignal.timeout(120_000) });
    if (!fileResponse.ok) throw new Error("VIDEO_INVALID_RESULT");
    const bytes = Buffer.from(await fileResponse.arrayBuffer());
    if (bytes.length === 0) throw new Error("VIDEO_INVALID_RESULT");
    // Même contrat de sortie que le fournisseur OpenRouter : une data URI, décodée ensuite par
    // video-store.ts — le reste du produit ne sait pas de quel fournisseur la vidéo vient.
    return { video: `data:video/mp4;base64,${bytes.toString("base64")}`, providerName: this.providerName, model: this.model };
  }
}
