import { VideoGenerationError, VideoGenerationService } from "./video-service.ts";
import type { VideoGenerationProvider, VideoGenerationRequest } from "./types";
import type { VideoJobStore } from "./video-job-store.ts";
import type { VideoSaver, VideoMetadata } from "./video-store.ts";
import type { AiCallSink } from "../ai-guard/ai-call-log.ts";
import type { CreditGate } from "../credits/credit-gate.ts";

const AI_CAPABILITY = "video-generation";

export interface VideoJobProcessDeps {
  /** Seule `update()` est nécessaire ici (jamais create()/get()/list()/sweepStuck()) : le job existe
   *  déjà, créé par le handler HTTP avant l'appel à processVideoJob (voir video-handler.ts). */
  jobs: Pick<VideoJobStore, "update">;
  videos: VideoSaver;
  providerFactory: () => VideoGenerationProvider | null;
  log: AiCallSink;
  keySource?: "personal" | "platform";
  /** Jeton de concurrence (voir rate-limiter.ts, RateLimitDecision.release) : relâché UNIQUEMENT ici,
   *  à la toute fin du traitement réel — jamais juste après la réponse HTTP 202 (voir
   *  video-handler.ts), sinon une seconde génération pourrait démarrer alors que la première tourne
   *  encore et VIDEO_GENERATION_MAX_CONCURRENT perdrait tout son sens. */
  release: () => void;
  /** Crédits RETENUS pour cette génération (ticket « CRÉDITS ») : débités seulement quand la vidéo
   *  est réellement enregistrée, restitués dans TOUS les autres cas (échec fournisseur, échec
   *  d'écriture). Absent quand rien n'a été retenu — clé personnelle, tarif non configuré, ou
   *  génération déjà payée (rejeu). */
  credits?: { gate: CreditGate; reservationId: string; userId: string };
}

export type VideoJobInput = VideoGenerationRequest & { referenceImage: string; product?: VideoMetadata["product"] };

/** Traite un VideoJob déjà créé (status "queued") de façon ASYNCHRONE, sans jamais être attendu par
 *  la route HTTP qui l'a déclenché — c'est exactement ce qui supprime le 504 (voir le rapport
 *  d'étape "FINITION DU WORKFLOW CORE", point 1) : la requête d'origine se termine en quelques
 *  millisecondes (juste la création du job), la génération réelle (jusqu'à plusieurs minutes côté
 *  fournisseur) se poursuit dans ce process PM2 persistant. Renvoie la Promise du traitement : la
 *  route de production ne l'attend jamais (fire-and-forget), mais les tests peuvent l'attendre pour
 *  observer le résultat de façon déterministe. */
export function processVideoJob(job: { id: string; userId: string; projectId: string }, input: VideoJobInput, deps: VideoJobProcessDeps): Promise<void> {
  const key = { userId: job.userId, projectId: job.projectId, jobId: job.id };
  return (async () => {
    let provider: VideoGenerationProvider | null = null;
    const startedAt = Date.now();
    try {
      await deps.jobs.update(key, { status: "processing" });
      provider = deps.providerFactory();
      const result = await new VideoGenerationService(() => provider).generate(input);
      deps.log({ capability: AI_CAPABILITY, keySource:deps.keySource, provider: result.providerName, model: result.model, durationMs: Date.now() - startedAt, success: true, ...(result.costUsd !== undefined ? { costUsd: result.costUsd } : {}) });
      const metadata = await deps.videos.save({ userId: job.userId, projectId: job.projectId, video: result.video, source: input.source, mode: input.mode, style: input.style, duration: input.duration, format: input.format, prompt: input.prompt, ...(result.providerName ? { providerName: result.providerName } : {}), ...(result.model ? { model: result.model } : {}), ...(result.costUsd !== undefined ? { costUsd: result.costUsd } : {}), ...(input.product ? { product: input.product } : {}) }).catch(() => null);
      // Une génération réussie mais dont la PERSISTANCE échoue (disque indisponible) reste marquée
      // en échec ici plutôt que "completed" sans videoId : le client n'a aucun moyen de lire une
      // vidéo qui n'existe sur disque nulle part (même principe de sincérité que trySavePlan,
      // plan-analyze-handler.ts, mais appliqué à un statut plutôt qu'à une réponse HTTP synchrone).
      if (!metadata) {
        // Générée mais non enregistrée : l'utilisateur n'a rien d'exploitable, il ne paie donc rien.
        if (deps.credits) await deps.credits.gate.release({ userId: deps.credits.userId, reservationId: deps.credits.reservationId, note: "Vidéo non enregistrée — crédits restitués" });
        await deps.jobs.update(key, { status: "failed", error: "La vidéo a été générée mais n'a pas pu être enregistrée. Réessayez.", errorCode: "VIDEO_SAVE_FAILED" }); return;
      }
      // Preserve an intact provider delivery even when it differs from the order.
      // These nonconforming deliveries do not consume Real3DRender credits.
      if (deps.credits) {
        if (result.technicalCheck?.warnings?.length) await deps.credits.gate.release({ userId: deps.credits.userId, reservationId: deps.credits.reservationId, note: "Durée ou format différents — vidéo conservée, crédits restitués" });
        else await deps.credits.gate.commit({ userId: deps.credits.userId, reservationId: deps.credits.reservationId, capability: "video", provider: result.providerName, ...(result.model ? { model: result.model } : {}) });
      }
      await deps.jobs.update(key, { status: "completed", videoId: metadata.id, ...(result.providerJobId ? { providerJobId: result.providerJobId } : {}), ...(result.costUsd !== undefined ? { costUsd: result.costUsd } : {}) });
    } catch (error) {
      const errorCode = error instanceof VideoGenerationError ? error.code : "UNKNOWN_ERROR";
      const message = error instanceof VideoGenerationError ? error.message : "La génération vidéo a échoué.";
      const delivery = error instanceof VideoGenerationError ? error.delivery : undefined;
      deps.log({ capability: AI_CAPABILITY, keySource:deps.keySource, provider: provider?.providerName, model: provider?.model, durationMs: Date.now() - startedAt, success: false, errorCode, ...(delivery?.costUsd !== undefined ? { costUsd: delivery.costUsd } : {}) });
      if (deps.credits) await deps.credits.gate.release({ userId: deps.credits.userId, reservationId: deps.credits.reservationId, note: "Génération vidéo échouée — crédits restitués" });
      await deps.jobs.update(key, { status: "failed", error: message, errorCode, ...delivery });
    } finally {
      deps.release();
    }
  })();
}

export const VIDEO_INTERRUPTED_MESSAGE = "Génération interrompue par un redémarrage du serveur. Relancez la génération.";
export const VIDEO_INTERRUPTED_CODE = "VIDEO_INTERRUPTED";

/** Appelée une seule fois au démarrage du process (voir video-job-store.ts, sweepStuck) : honnête
 *  plutôt que "magique" — un job encore "queued"/"processing" au moment où CE process démarre ne
 *  peut structurellement pas être en cours de traitement (aucune Promise en mémoire ne le porte
 *  plus), il est donc marqué en échec avec un message clair plutôt que de relancer automatiquement un
 *  second appel fournisseur payant (voir la consigne : "Ne déclenche pas énormément d'appels
 *  payants") ou de rester bloqué indéfiniment sur "En file d'attente"/"Génération…". */
export function sweepStuckVideoJobsOnStartup(jobs: VideoJobStore, credits?: CreditGate): Promise<void> {
  return jobs.sweepStuck(VIDEO_INTERRUPTED_MESSAGE, VIDEO_INTERRUPTED_CODE)
    .then(async (swept) => {
      // Un job interrompu par un redémarrage n'a produit AUCUNE vidéo : ses crédits retenus
      // doivent revenir au solde. C'est précisément pour ce cas que la réservation est persistée
      // sur le job (voir VideoJob.creditReservationId) — plus aucune Promise en mémoire ne peut
      // le faire à la place.
      if (!credits) return;
      for (const job of swept) {
        if (!job.creditReservationId) continue;
        await credits.release({ userId: job.userId, reservationId: job.creditReservationId, note: "Génération interrompue par un redémarrage — crédits restitués" }).catch(() => undefined);
      }
    })
    .then(() => undefined)
    .catch(() => undefined);
}
