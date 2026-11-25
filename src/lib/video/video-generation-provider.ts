import type { VideoGenerationProvider, VideoGenerationRequest, VideoGenerationResult } from "./types";
import { buildVideoInstruction } from "./video-instruction.ts";
import { platformCapabilityOverride, resolveConfiguredApiKey } from "../ai-guard/provider-config-store.ts";
import { FalVideoGenerationProvider } from "./fal-video-adapter.ts";
import { downloadOpenRouterVideo } from "./openrouter-video-download.ts";

// Résolution du fournisseur vidéo (étape "VIDEO STUDIO V1") — même principe d'activation EXPLICITE
// que describeConfiguredPhotoRedesignProvider/describeConfiguredImageRenderProvider : réutiliser une
// OPENROUTER_API_KEY déjà configurée pour une autre capacité ne doit JAMAIS suffire, à elle seule, à
// déclencher un appel payant pour la génération vidéo. Tant que VIDEO_GENERATION_PROVIDER n'est pas
// explicitement définie (jamais ajoutée au .env réel à ce stade — voir le rapport d'étape),
// describeConfiguredVideoGenerationProvider() renvoie `null` : le parcours Video Studio reste
// fonctionnel dans l'interface mais échoue proprement (VIDEO_PROVIDER_NOT_CONFIGURED, voir
// video-service.ts), jamais une vidéo simulée.
// Ticket « MULTI-PROVIDER PHOTO / IMAGINE / VIDÉO » : `provider` accepte aussi "fal" — le seul autre
// fournisseur de ce projet dont le contrat d'entrée image-vers-vidéo est vérifiable sans clé et sans
// appel payant (voir fal-video-adapter.ts). Aucun autre fournisseur n'est déclaré ici : leurs
// modèles vidéo existent, mais le nom des champs d'entrée diffère d'un modèle à l'autre et n'est pas
// vérifiable publiquement — les proposer serait exactement le faux support que le ticket interdit.
export interface ConfiguredVideoGenerationProvider { provider: string; model: string; }

// Modèle recommandé par l'audit (voir le rapport d'étape) : ByteDance Seedance 1.5 Pro via
// OpenRouter — fidélité à l'image de référence la plus forte parmi les modèles audités (déterminant
// pour la priorité "produit et avant/après" plutôt qu'une visite libre), 4-12s (couvre 5s/10s),
// 16:9/9:16/1:1 tous supportés, ~0,023 $/s avec audio (≈0,12 $ pour 5s, ≈0,23 $ pour 10s). AUCUNE
// valeur par défaut n'active la capacité elle-même : seule la présence de VIDEO_GENERATION_PROVIDER
// le fait. Slug vérifié le 2026-08-29 via GET /api/v1/videos/models (endpoint officiel de capacités
// modèle) : "bytedance/seedance-1-5-pro" (tirets), PAS "bytedance/seedance-1.5-pro" (point) —
// corrigé après audit de l'API réelle, l'ancien slug aurait fait échouer tout appel réel (modèle
// introuvable).
export const DEFAULT_OPENROUTER_VIDEO_MODEL = "bytedance/seedance-1-5-pro";

export function describeOpenRouterVideoGenerationProvider(env: NodeJS.ProcessEnv = process.env): ConfiguredVideoGenerationProvider | null {
  if (env.VIDEO_GENERATION_PROVIDER !== "openrouter") return null;
  return env.OPENROUTER_API_KEY ? { provider: "openrouter", model: env.VIDEO_GENERATION_MODEL || DEFAULT_OPENROUTER_VIDEO_MODEL } : null;
}

// Étape "PASSE PRODUIT MAJEURE", point 1A/1B : une clé configurée depuis /admin/providers prime sur
// VIDEO_GENERATION_PROVIDER/OPENROUTER_API_KEY — voir image-render-provider.ts pour le même principe.
export function describeConfiguredVideoGenerationProvider(env: NodeJS.ProcessEnv = process.env): ConfiguredVideoGenerationProvider | null {
  const override = platformCapabilityOverride("video-generation");
  if (!override.enabled) return null;
  const stored = resolveConfiguredApiKey("video-generation");
  if (stored && stored.provider === "openrouter") return { provider: "openrouter", model: override.model || stored.model || env.VIDEO_GENERATION_MODEL || DEFAULT_OPENROUTER_VIDEO_MODEL };
  // fal.ai : AUCUN modèle par défaut n'est deviné. Le catalogue vidéo de fal.ai change, et chaque
  // endpoint a ses propres durées/formats — le modèle doit avoir été choisi dans la liste réelle du
  // fournisseur (voir provider-catalog.ts, listFalVideoModels), sinon la capacité reste non
  // configurée plutôt que d'échouer au premier appel sur un identifiant inventé.
  if (stored && stored.provider === "fal") {
    const model = override.model || stored.model;
    return model ? { provider: "fal", model } : null;
  }
  const fromEnv = describeOpenRouterVideoGenerationProvider(env);
  return fromEnv && override.model ? { ...fromEnv, model: override.model } : fromEnv;
}

function resolveOpenRouterApiKey(): string { return resolveConfiguredApiKey("video-generation")?.apiKey ?? process.env.OPENROUTER_API_KEY as string; }

interface VideoSubmitResponse { id: string; polling_url?: string; status?: string; }
// États confirmés le 2026-08-29 via l'audit de l'API réelle (GET /api/v1/videos/{id}) :
// "cancelled"/"expired" existent en plus de "failed" — absents de l'implémentation précédente, qui
// les aurait fait boucler jusqu'au timeout plutôt que d'échouer immédiatement (voir la boucle de
// sondage ci-dessous).
// `usage.cost` confirmé le 2026-08-29 (doc officielle + validation réelle) : présent uniquement sur
// une réponse "completed", jamais fiable ailleurs — absent de l'implémentation précédente
// (VideoGenerationResult.costUsd n'était jamais rempli, contrairement à
// image-render-provider.ts/photo-redesign-provider.ts). Aucun champ de durée/résolution RÉELLEMENT
// générée n'existe dans cette réponse (confirmé par l'audit) : `durationSeconds` reste donc
// TOUJOURS `undefined` ici — pas un bug, l'API ne le renvoie simplement jamais.
interface VideoPollResponse { id: string; status: "pending" | "in_progress" | "completed" | "failed" | "cancelled" | "expired"; unsigned_urls?: string[]; usage?: { cost?: number; is_byok?: boolean }; }

function resolvePositiveInt(raw: string | undefined, fallback: number): number {
  const value = Number(raw);
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

function sleep(ms: number): Promise<void> { return new Promise((resolve) => setTimeout(resolve, ms)); }

// Une génération vidéo est nettement plus lente qu'une génération d'image (audit : 30s à 3min pour
// un clip 5-10s, voir le rapport d'étape) — délai par défaut volontairement plus généreux que
// PHOTO_REDESIGN_TIMEOUT_MS/IMAGE_RENDER_TIMEOUT_MS.
const DEFAULT_TIMEOUT_MS = 240_000;
const DEFAULT_POLL_INTERVAL_MS = 5_000;

// Implémentation RÉELLE, activée UNIQUEMENT si describeConfiguredVideoGenerationProvider() renvoie
// une configuration (jamais par défaut). Audit confirmé (voir le rapport d'étape) : l'API vidéo
// OpenRouter (POST /api/v1/videos) est ASYNCHRONE — soumission puis interrogation (polling) jusqu'à
// complétion, contrairement aux providers image/texte déjà en place dans ce projet (une seule
// requête/réponse) — cette classe encapsule entièrement ce cycle pour que VideoGenerationProvider
// reste un simple generate() -> Promise<VideoGenerationResult>, sans changer l'interface auditée
// (video/types.ts). `frame_images` (image de référence pour l'image-to-video) : forme extrapolée de
// la documentation publique consultée lors de l'audit — À VÉRIFIER contre la documentation réelle
// avant toute activation en production ; aucun appel réel n'est jamais déclenché tant que
// VIDEO_GENERATION_PROVIDER reste absent du .env réel.
export class OpenRouterVideoGenerationProvider implements VideoGenerationProvider {
  readonly providerName = "openrouter";
  readonly model: string | undefined;
  private readonly credentials?: {apiKey: string; model: string};
  constructor(credentials?: {apiKey: string; model: string}) { this.credentials=credentials; this.model = credentials?.model ?? describeConfiguredVideoGenerationProvider()?.model; }

  async generate(input: VideoGenerationRequest): Promise<VideoGenerationResult> {
    const configured = this.credentials ?? describeConfiguredVideoGenerationProvider();
    if (!configured) throw new Error("VIDEO_PROVIDER_NOT_CONFIGURED");
    // Le provider a besoin d'une image RÉSOLUE (voir video-handler.ts, resolveVideoSource) : il ne
    // sait rien interpréter d'un VideoSource brut (identifiants seuls, jamais une image, voir
    // video/types.ts) — l'absence de `referenceImage` à ce stade est une erreur d'assemblage du
    // handler, jamais une entrée utilisateur normale.
    if (!input.referenceImage) throw new Error("VIDEO_INVALID_INPUT");

    const apiKey = this.credentials?.apiKey ?? resolveOpenRouterApiKey();
    const timeout = resolvePositiveInt(process.env.VIDEO_GENERATION_TIMEOUT_MS, DEFAULT_TIMEOUT_MS);
    const pollInterval = resolvePositiveInt(process.env.VIDEO_GENERATION_POLL_INTERVAL_MS, DEFAULT_POLL_INTERVAL_MS);
    const deadline = Date.now() + timeout;
    const headers = { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" };

    const submitResponse = await fetch("https://openrouter.ai/api/v1/videos", {
      method: "POST",
      headers,
      signal: AbortSignal.timeout(timeout),
      body: JSON.stringify({
        model: configured.model,
        prompt: buildVideoInstruction(input.mode, input.style, input.prompt, { motionId: input.motionId, viewName: input.viewName, hasEndImage: !!input.endImage }),
        duration: input.duration,
        aspect_ratio: input.format,
        // Forme corrigée après audit du 2026-08-29 (GET /api/v1/videos/models + doc officielle) :
        // chaque entrée est { type: "image_url", image_url: { url }, frame_type: "first_frame" |
        // "last_frame" } — le champ discriminant est `frame_type`, jamais `role` (l'implémentation
        // précédente utilisait `role`, absent de l'API réelle ; la génération image-to-video aurait
        // donc probablement été ignorée ou rejetée par le fournisseur).
        frame_images: [{ type: "image_url", image_url: { url: input.referenceImage }, frame_type: "first_frame" }, ...(input.endImage ? [{ type: "image_url", image_url: { url: input.endImage }, frame_type: "last_frame" }] : [])],
        ...(input.generateAudio !== undefined ? { generate_audio: input.generateAudio } : {}),
      }),
    });
    if (!submitResponse.ok) throw new Error(`VIDEO_PROVIDER_FAILED_${submitResponse.status}`);
    const submitted = await submitResponse.json() as VideoSubmitResponse;
    if (typeof submitted.id !== "string" || !submitted.id) throw new Error("VIDEO_INVALID_RESULT");
    const pollingUrl = submitted.polling_url ?? `https://openrouter.ai/api/v1/videos/${encodeURIComponent(submitted.id)}`;
    const pollingAddress = new URL(pollingUrl);
    if (pollingAddress.origin !== "https://openrouter.ai" || !pollingAddress.pathname.startsWith("/api/v1/videos/")) throw new Error("VIDEO_INVALID_RESULT");

    let completed: VideoPollResponse | null = null;
    while (Date.now() < deadline) {
      await sleep(pollInterval);
      const remaining = deadline - Date.now();
      if (remaining <= 0) break;
      const pollResponse = await fetch(pollingUrl, { headers, redirect: "error", signal: AbortSignal.timeout(Math.max(1000, remaining)) });
      if (!pollResponse.ok) throw new Error(`VIDEO_PROVIDER_FAILED_${pollResponse.status}`);
      const status = await pollResponse.json() as VideoPollResponse;
      if (status.status === "completed") { completed = status; break; }
      if (status.status === "failed" || status.status === "cancelled" || status.status === "expired") throw new Error("VIDEO_PROVIDER_FAILED_GENERATION");
    }
    if (!completed) throw new Error("VIDEO_PROVIDER_TIMEOUT");

    const bytes = await downloadOpenRouterVideo(submitted.id, completed.unsigned_urls?.[0], apiKey, deadline);
    // Round-trip base64 volontaire (voir video/types.ts, VideoGenerationResult.video) : garde le
    // contrat existant `video: string` inchangé plutôt que de le remanier pour ce provider
    // particulier — video-store.ts décode ensuite exactement comme un data URI classique.
    const costUsd = typeof completed.usage?.cost === "number" ? completed.usage.cost : undefined;
    return { video: `data:video/mp4;base64,${bytes.toString("base64")}`, providerName: this.providerName, model: configured.model, providerJobId: submitted.id, ...(costUsd !== undefined ? { costUsd } : {}) };
  }
}

export function getVideoGenerationProvider(): VideoGenerationProvider | null {
  const configured = describeConfiguredVideoGenerationProvider();
  if (!configured) return null;
  if (configured.provider === "fal") {
    const stored = resolveConfiguredApiKey("video-generation");
    if (!stored) return null;
    return new FalVideoGenerationProvider({ apiKey: stored.apiKey, model: configured.model });
  }
  return new OpenRouterVideoGenerationProvider();
}
