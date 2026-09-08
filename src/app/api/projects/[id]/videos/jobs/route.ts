import { requireUser } from "../../../../../../lib/auth/session.ts";
import { createVideoJobListHandler } from "../../../../../../lib/video/video-handler.ts";
import { videoJobStore } from "../../../../../../lib/video/video-job-store.ts";

// Suivi asynchrone des générations vidéo (étape "FINITION DU WORKFLOW CORE", point 1) — la logique
// vit dans video-handler.ts, ce fichier ne fait qu'assembler l'implémentation réelle.
export const GET = createVideoJobListHandler({ requireUser, jobs: videoJobStore });
