import { prepareVideoGeneration } from "@/lib/video/video-preflight";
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

// La prévalidation fige la clé et le modèle choisis, vérifie les images et les capacités,
// puis le job s’exécute dans le process PM2 après la réponse 202.
export const POST = createVideoGenerationHandler({ requireUser: requireVerifiedUser, rateLimit, consumeQuota, credits: creditGate, getStorageBytes: getUserStorageBytes, providerFactory: getVideoGenerationProvider, prepare: prepareVideoGeneration, log: createAiCallLogger(), projects: projectStore, renders: renderStore, videos: videoStore, jobs: videoJobStore, processJob: processVideoJob });
export const GET = createVideoListHandler({ requireUser, videos: videoStore });
