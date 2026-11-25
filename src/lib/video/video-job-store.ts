import { randomUUID } from "node:crypto";
import { mkdir, writeFile, readFile, readdir, rename } from "node:fs/promises";
import { join } from "node:path";
import type { VideoDuration, VideoFormat, VideoMode, VideoSource, VideoStyle } from "./types";
import type { VideoValidationReason } from "./video-validation";

// Suivi asynchrone d'une génération vidéo (étape "FINITION DU WORKFLOW CORE", point 1 : supprimer
// le 504 en repassant sur un vrai workflow asynchrone) : POST /videos crée un VideoJob et répond
// IMMÉDIATEMENT (202, voir video-handler.ts) — la génération réelle (potentiellement plusieurs
// minutes côté fournisseur) se poursuit dans le process PM2 persistant (voir video-job-processor.ts),
// le client suit sa progression en interrogeant GET .../videos/jobs. Un VideoJob reste
// volontairement LÉGER : ni `referenceImage` ni `prompt` n'y sont jamais persistés (contrairement à
// video-store.ts, qui persiste la vidéo générée elle-même) — l'image résolue peut être volumineuse
// et son URL de données n'a aucune raison de transiter par une réponse JSON de suivi de statut,
// interrogée en boucle par le client. Conséquence assumée (voir sweepStuck ci-dessous) : un
// redémarrage serveur (déploiement, crash PM2) ne peut donc jamais "reprendre" un job interrompu —
// seulement le marquer honnêtement en échec avec un message clair, jamais relancer silencieusement
// un second appel fournisseur PAYANT au redémarrage.
export type VideoJobStatus = "queued" | "processing" | "completed" | "failed";

export interface VideoJob {
  id: string;
  projectId: string;
  userId: string;
  status: VideoJobStatus;
  createdAt: string;
  updatedAt: string;
  mode: VideoMode;
  style: VideoStyle;
  duration: VideoDuration;
  format: VideoFormat;
  source: VideoSource;
  videoId?: string;
  providerName?: string;
  model?: string;
  keySource?: "personal" | "platform";
  error?: string;
  errorCode?: string;
  /** Provider receipt retained even if its delivered media fails local validation. No key or URL. */
  providerJobId?: string;
  costUsd?: number;
  validationReason?: VideoValidationReason;
  /** Clé d'IDEMPOTENCE d'un clic (ticket « FINITION PRODUIT — BUG VIDÉO EN DOUBLE ») : identifiant
   *  stable produit par le navigateur AU MOMENT DU CLIC et renvoyé à l'identique si la requête est
   *  rejouée (réseau instable, double soumission, retry). Deux requêtes qui la partagent désignent
   *  la MÊME génération : la seconde retrouve ce job au lieu d'en créer un second — donc un seul
   *  appel fournisseur, un seul débit, une seule vidéo. Absent sur les jobs créés avant ce ticket
   *  et sur tout appel qui n'en fournit pas : la déduplication est alors simplement inactive,
   *  jamais devinée à partir des paramètres (deux vidéos volontairement identiques restent deux
   *  vidéos). */
  requestId?: string;
  /** Réservation de CRÉDITS associée (ticket « CRÉDITS »), quand il y en a une. Persistée sur le
   *  job pour une seule raison, mais décisive : si le serveur redémarre pendant la génération, le
   *  balayage de démarrage (sweepStuck) marque le job en échec — et doit pouvoir RESTITUER les
   *  crédits retenus, ce qu'aucune valeur gardée en mémoire ne permettrait plus. */
  creditReservationId?: string;
}

export interface VideoJobCreateParams { userId: string; projectId: string; mode: VideoMode; style: VideoStyle; duration: VideoDuration; format: VideoFormat; source: VideoSource; providerName?: string; model?: string; keySource?: "personal" | "platform"; requestId?: string; creditReservationId?: string; }
export type VideoJobPatch = Partial<Pick<VideoJob, "status" | "videoId" | "error" | "errorCode" | "providerJobId" | "costUsd" | "validationReason">>;

export interface VideoJobStore {
  create(params: VideoJobCreateParams): Promise<VideoJob>;
  update(params: { userId: string; projectId: string; jobId: string }, patch: VideoJobPatch): Promise<VideoJob | null>;
  get(params: { userId: string; projectId: string; jobId: string }): Promise<VideoJob | null>;
  /** Le job DÉJÀ créé pour cette clé d'idempotence, ou `null`. C'est la seule façon correcte de
   *  reconnaître une requête rejouée : par identifiant stable, jamais par comparaison de titre,
   *  d'URL ou de paramètres (voir VideoJob.requestId). */
  findByRequestId(params: { userId: string; projectId: string; requestId: string }): Promise<VideoJob | null>;
  list(params: { userId: string; projectId: string }): Promise<VideoJob[]>;
  /** Balaie TOUS les jobs de TOUS les utilisateurs — réservé au démarrage du serveur (voir
   *  video-job-processor.ts, sweepStuckVideoJobs) : marque en échec, avec un message clair, tout job
   *  encore "queued"/"processing" trouvé sur disque — un process qui démarre ne peut structurellement
   *  pas être en train de les traiter (voir le commentaire de VideoJob ci-dessus). */
  sweepStuck(message: string, errorCode: string): Promise<VideoJob[]>;
}

function jobPath(dataDir: string, userId: string, projectId: string, jobId: string): string { return join(dataDir, userId, projectId, `${jobId}.json`); }

async function writeAtomic(path: string, data: string): Promise<void> {
  const tmpPath = `${path}.${randomUUID()}.tmp`;
  await writeFile(tmpPath, data);
  await rename(tmpPath, path);
}

export function createFileVideoJobStore(dataDir: string): VideoJobStore {
  async function readJob(path: string): Promise<VideoJob | null> {
    try { return JSON.parse(await readFile(path, "utf8")) as VideoJob; } catch { return null; }
  }

  return {
    async create({ userId, projectId, mode, style, duration, format, source, providerName, model, keySource, requestId, creditReservationId }) {
      const projectDir = join(dataDir, userId, projectId);
      await mkdir(projectDir, { recursive: true });
      const now = new Date().toISOString();
      const job: VideoJob = { id: randomUUID(), projectId, userId, status: "queued", createdAt: now, updatedAt: now, mode, style, duration, format, source, ...(providerName?{providerName}:{}), ...(model?{model}:{}), ...(keySource?{keySource}:{}), ...(requestId ? { requestId } : {}), ...(creditReservationId ? { creditReservationId } : {}) };
      await writeAtomic(jobPath(dataDir, userId, projectId, job.id), JSON.stringify(job));
      return job;
    },
    async update({ userId, projectId, jobId }, patch) {
      const path = jobPath(dataDir, userId, projectId, jobId);
      const current = await readJob(path);
      if (!current) return null;
      const next: VideoJob = { ...current, ...patch, updatedAt: new Date().toISOString() };
      await writeAtomic(path, JSON.stringify(next));
      return next;
    },
    async get({ userId, projectId, jobId }) {
      return readJob(jobPath(dataDir, userId, projectId, jobId));
    },
    // Lecture du répertoire du projet : quelques fichiers JSON très courts, exactement ce que fait
    // déjà list() — inutile de tenir un second index sur disque pour une poignée d'entrées.
    async findByRequestId({ userId, projectId, requestId }) {
      const projectDir = join(dataDir, userId, projectId);
      let entries: string[];
      try { entries = await readdir(projectDir); } catch { return null; }
      for (const entry of entries) {
        if (!entry.endsWith(".json") || entry.includes(".tmp")) continue;
        const job = await readJob(join(projectDir, entry));
        if (job?.requestId === requestId) return job;
      }
      return null;
    },
    async list({ userId, projectId }) {
      const projectDir = join(dataDir, userId, projectId);
      let entries: string[];
      try { entries = await readdir(projectDir); } catch { return []; }
      const jobs: VideoJob[] = [];
      for (const entry of entries) {
        if (!entry.endsWith(".json") || entry.includes(".tmp")) continue;
        const job = await readJob(join(projectDir, entry));
        if (job) jobs.push(job);
      }
      return jobs.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    },
    async sweepStuck(message, errorCode) {
      let userDirs: string[];
      try { userDirs = await readdir(dataDir); } catch { return []; }
      const swept: VideoJob[] = [];
      for (const userId of userDirs) {
        let projectDirs: string[];
        try { projectDirs = await readdir(join(dataDir, userId)); } catch { continue; }
        for (const projectId of projectDirs) {
          let files: string[];
          try { files = await readdir(join(dataDir, userId, projectId)); } catch { continue; }
          for (const file of files) {
            if (!file.endsWith(".json") || file.includes(".tmp")) continue;
            const path = join(dataDir, userId, projectId, file);
            const job = await readJob(path);
            if (!job || (job.status !== "queued" && job.status !== "processing")) continue;
            const next: VideoJob = { ...job, status: "failed", error: message, errorCode, updatedAt: new Date().toISOString() };
            await writeAtomic(path, JSON.stringify(next));
            swept.push(next);
          }
        }
      }
      return swept;
    },
  };
}

function resolveVideoJobsDataDir(): string {
  return process.env.VIDEO_JOBS_DATA_DIR || join(process.cwd(), "data", "video-jobs");
}

// Instance réelle utilisée par les routes. Les tests construisent leur propre store via
// createFileVideoJobStore(tmpDir) pour rester isolés du disque de développement (même principe que
// video-store.ts/render-store.ts).
export const videoJobStore: VideoJobStore = createFileVideoJobStore(resolveVideoJobsDataDir());
