import { requireUser, requireVerifiedUser } from "../../../../../lib/auth/session.ts";
import { rateLimit } from "../../../../../lib/ai-guard/rate-limiter.ts";
import { createAiCallLogger } from "../../../../../lib/ai-guard/ai-call-log.ts";
import { getVideoGenerationProvider } from "../../../../../lib/video/video-generation-provider.ts";
import { createVideoGenerationHandler, createVideoListHandler } from "../../../../../lib/video/video-handler.ts";
import { processVideoJob } from "../../../../../lib/video/video-job-processor.ts";
import { projectStore } from "../../../../../lib/projects/project-store.ts";
import { renderStore } from "../../../../../lib/render/render-store.ts";
import { videoStore } from "../../../../../lib/video/video-store.ts";
import { videoJobStore } from "../../../../../lib/video/video-job-store.ts";
import { consumeQuota } from "../../../../../lib/quota/quota-store.ts";
import { getUserStorageBytes } from "../../../../../lib/account-usage.ts";
import { creditGate } from "../../../../../lib/credits/credit-service.ts";

// Même principe que .../renders/route.ts : la logique vit dans video-handler.ts (testable en Node
// nu), ce fichier ne fait qu'assembler les implémentations réelles. getVideoGenerationProvider()
// renvoie `null` tant que VIDEO_GENERATION_PROVIDER n'est pas explicitement ajoutée au .env réel
// (voir video-generation-provider.ts) : cette route reste fonctionnelle mais échoue proprement avec
// VIDEO_PROVIDER_NOT_CONFIGURED. POST répond désormais 202 immédiatement (voir video-job-store.ts,
// video-job-processor.ts) : la génération réelle se poursuit en arrière-plan dans ce process PM2,
// jamais attendue par la requête HTTP d'origine — c'est ce qui supprime le 504 constaté en
// production sur une génération longue.
export const POST = createVideoGenerationHandler({ requireUser: requireVerifiedUser, rateLimit, consumeQuota, credits: creditGate, getStorageBytes: getUserStorageBytes, providerFactory: getVideoGenerationProvider, log: createAiCallLogger(), projects: projectStore, renders: renderStore, videos: videoStore, jobs: videoJobStore, processJob: processVideoJob });
export const GET = createVideoListHandler({ requireUser, videos: videoStore });
