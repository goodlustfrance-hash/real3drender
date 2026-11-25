import type { VideoAiSelection } from "@/lib/video/video-models";
import { useCallback, useEffect, useRef, useState } from "react";
import type { VideoDuration, VideoFormat, VideoMode, VideoSource, VideoStyle } from "@/lib/video/types";
import type { VideoJob, VideoJobStatus } from "@/lib/video/video-job-store";
import { messageForVideoResponse } from "@/lib/video/video-messages";
import { newRequestId } from "@/lib/credits/request-id";

export type VideoGenerationStatus = "idle" | "queued" | "processing" | "done" | "failed";

export interface GeneratedVideo { id: string; url: string; mode: VideoMode; style: VideoStyle; duration: VideoDuration; format: VideoFormat; createdAt: string; }

// `motionId`/`viewName` (facultatifs, étape "PASSE CIBLÉE STUDIO 3D", point 5) : transmis tels
// quels au corps de la requête, validés côté serveur contre le catalogue réel de mouvements (voir
// video-handler.ts) — jamais interprétés ici.
export interface VideoGenerationParams { ai?:VideoAiSelection; confirmed?:boolean; startImage?:string; endImage?:string; endSource?:VideoSource; source: VideoSource; mode: VideoMode; style: VideoStyle; duration: VideoDuration; format: VideoFormat; prompt: string; motionId?: string; viewName?: string; }

// La clé d'idempotence du clic vit dans un module partagé : le rendu, Photo Studio et la vidéo
// envoient exactement la même chose, et le serveur applique la même règle aux trois.

export interface UseVideoGenerationApi {
  status: VideoGenerationStatus;
  /** Date de création RÉELLE du job en cours (ms), pour le chronomètre affiché. `null` hors
   *  génération. Elle vient du job persisté : après un rechargement, le temps écoulé reste juste. */
  startedAt: number | null;
  error: string;
  result: GeneratedVideo | null;
  generate: (projectId: string, params: VideoGenerationParams) => Promise<void>;
  reset: () => void;
}

const POLL_INTERVAL_MS = 3000;

function toResult(projectId: string, job: VideoJob): GeneratedVideo | null {
  if (job.status !== "completed" || !job.videoId) return null;
  // L'URL pointe vers la route qui sert les octets bruts (voir createVideoFileHandler,
  // video-handler.ts) : jamais un data URL réencodé en base64 dans la réponse de suivi de statut.
  return { id: job.videoId, url: `/api/projects/${projectId}/videos/${job.videoId}`, mode: job.mode, style: job.style, duration: job.duration, format: job.format, createdAt: job.updatedAt };
}

/** Suivi ASYNCHRONE d'une génération vidéo (étape "FINITION DU WORKFLOW CORE", point 1 : supprimer
 *  le 504) : POST /videos répond 202 immédiatement avec un jobId (voir video-handler.ts) — ce hook
 *  interroge ensuite GET .../videos/jobs jusqu'à ce que le job soit "completed"/"failed", jamais une
 *  attente synchrone de plusieurs minutes qui expirerait sur le délai du proxy Nginx. Reprend
 *  automatiquement une génération encore en cours au montage (voir l'effet ci-dessous) : quitter
 *  puis recharger la page ne fait jamais perdre le suivi, le job persiste sur disque indépendamment
 *  du navigateur (voir video-job-store.ts). Jamais de progression inventée : seuls les 4 états réels
 *  du job ("queued"/"processing"/"completed"/"failed") sont exposés, aucun pourcentage simulé. */
export function useVideoGeneration(projectId: string | undefined): UseVideoGenerationApi {
  const [status, setStatus] = useState<VideoGenerationStatus>("idle");
  const [error, setError] = useState("");
  const [result, setResult] = useState<GeneratedVideo | null>(null);
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const activeJobIdRef = useRef<string | null>(null);
  // Verrou binaire, indépendant du rendu React : `status` ne devient "queued" qu'au rendu suivant,
  // et deux clics dans la même frame (ou deux appels programmés) passeraient tous les deux la
  // garde `disabled` du bouton. Ce verrou, lui, est effectif immédiatement.
  const inFlightRef = useRef(false);

  const stopPolling = useCallback(() => { if (pollRef.current) { clearInterval(pollRef.current); pollRef.current = null; } }, []);

  const pollJob = useCallback((pid: string, jobId: string) => {
    stopPolling();
    activeJobIdRef.current = jobId;
    const tick = async () => {
      try {
        const response = await fetch(`/api/projects/${pid}/videos/jobs`);
        const payload = await response.json().catch(() => ({})) as { jobs?: VideoJob[] };
        const job = payload.jobs?.find((item) => item.id === jobId);
        // `activeJobIdRef` peut avoir changé pendant l'appel réseau (nouvelle génération lancée,
        // reset()) : un tick "en retard" sur un ancien job ne doit jamais écraser un état plus récent.
        if (!job || activeJobIdRef.current !== jobId) return;
        const created = Date.parse(job.createdAt);
        if (job.status === "queued") { setStatus("queued"); setStartedAt(Number.isFinite(created) ? created : null); return; }
        if (job.status === "processing") { setStatus("processing"); setStartedAt(Number.isFinite(created) ? created : null); return; }
        stopPolling();
        if (job.status === "completed") { setResult(toResult(pid, job)); setStatus("done"); return; }
        setError(job.error || "La génération vidéo a échoué.");
        setStatus("failed");
      } catch { /* erreur réseau ponctuelle : on retente au prochain tick, jamais un abandon du suivi */ }
    };
    void tick();
    pollRef.current = setInterval(tick, POLL_INTERVAL_MS);
  }, [stopPolling]);

  // Reprise après rechargement de page : au montage (et à chaque changement de projet), on cherche
  // un job encore "queued"/"processing" pour CE projet et on reprend son suivi — exactement comme
  // s'il venait d'être lancé dans cet onglet.
  useEffect(() => {
    if (!projectId) return;
    let cancelled = false;
    (async () => {
      try {
        const response = await fetch(`/api/projects/${projectId}/videos/jobs`);
        const payload = await response.json().catch(() => ({})) as { jobs?: VideoJob[] };
        const active = payload.jobs?.find((job) => job.status === "queued" || job.status === "processing");
        if (!cancelled && active) pollJob(projectId, active.id);
      } catch { /* pas de reprise possible : l'utilisateur repart simplement de idle */ }
    })();
    return () => { cancelled = true; stopPolling(); activeJobIdRef.current = null; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- pollJob/stopPolling sont stables (useCallback sans dépendance instable)
  }, [projectId]);

  const generate = useCallback(async (pid: string, params: VideoGenerationParams) => {
    if (inFlightRef.current) return;
    inFlightRef.current = true;
    setStatus("queued");
    setStartedAt(Date.now());
    setError("");
    setResult(null);
    const requestId = newRequestId();
    try {
      const response = await fetch(`/api/projects/${pid}/videos`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...params, requestId }) });
      const payload = await response.json().catch(() => ({})) as { job?: { id: string; status: VideoJobStatus }; code?: string; error?:string };
      if (!response.ok || !payload.job) { setError(payload.error || messageForVideoResponse(response.status, payload.code)); setStatus("failed"); return; }
      pollJob(pid, payload.job.id);
    } catch {
      setError(messageForVideoResponse(0, undefined));
      setStatus("failed");
    } finally {
      // Le verrou ne couvre que l'ENVOI : le suivi du job, lui, est gouverné par `status`
      // ("queued"/"processing" désactivent le bouton) — voir VideoCreatePanel.
      inFlightRef.current = false;
    }
  }, [pollJob]);

  const reset = useCallback(() => { stopPolling(); activeJobIdRef.current = null; setStatus("idle"); setError(""); setResult(null); setStartedAt(null); }, [stopPolling]);

  return { status, startedAt, error, result, generate, reset };
}
