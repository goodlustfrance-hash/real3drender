import { requireUser } from "../../../../../../lib/auth/session.ts";
import { createVideoFileHandler } from "../../../../../../lib/video/video-handler.ts";
import { videoStore } from "../../../../../../lib/video/video-store.ts";

// Sert les octets bruts d'une vidéo déjà générée (lecture/téléchargement) — même principe que
// .../renders/[renderId]/route.ts.
export const GET = createVideoFileHandler({ requireUser, videos: videoStore });
