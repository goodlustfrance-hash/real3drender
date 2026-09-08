import { randomUUID } from "node:crypto";
import { mkdir, writeFile, readFile, readdir, rename } from "node:fs/promises";
import { join } from "node:path";

// SUIVI D'UN TRAVAIL LONG, SUR DISQUE (ticket « CRÉER MON BÂTIMENT 3D NE FAIT RIEN », point 5).
//
// Ce module ne fait qu'une chose : garder l'état d'un travail qui dure plus longtemps qu'une requête
// HTTP raisonnable. Il est la GÉNÉRALISATION du suivi déjà écrit pour la génération vidéo
// (src/lib/video/video-job-store.ts, ticket « FINITION DU WORKFLOW CORE ») — mêmes statuts, même
// disposition sur disque, même écriture atomique, même clé d'idempotence, même balayage au
// démarrage. Il est extrait ici plutôt que recopié pour que la reconstruction d'un bâtiment n'ouvre
// pas un second mécanisme parallèle ; le suivi vidéo garde pour l'instant sa propre copie, qu'il
// pourra rejoindre sans changer de contrat.
//
// CE QU'IL NE FAIT PAS, ET C'EST VOLONTAIRE : reprendre un travail interrompu. Un process qui
// démarre ne peut structurellement pas être en train de traiter un job trouvé sur disque en
// « queued » ou « processing » : le balayage le marque donc en ÉCHEC, avec sa raison. Un job perdu
// qui resterait éternellement « en cours », ou pire, qui passerait pour « terminé », serait un
// mensonge — et relancer tout seul un traitement coûteux au redémarrage en serait un autre.
export type JobStatus = "queued" | "processing" | "completed" | "failed";

export interface Job<TPayload> {
  id: string;
  userId: string;
  projectId: string;
  status: JobStatus;
  createdAt: string;
  updatedAt: string;
  /** Clé d'IDEMPOTENCE d'un clic : identifiant stable produit par le navigateur AU MOMENT DU CLIC et
   *  renvoyé à l'identique si la requête est rejouée (double clic, réseau instable, retry). Deux
   *  requêtes qui la partagent désignent le MÊME travail : la seconde retrouve ce job au lieu d'en
   *  créer un second. Jamais devinée à partir des paramètres. */
  requestId?: string;
  error?: string;
  errorCode?: string;
  payload: TPayload;
}

export type JobPatch<TPayload> = Partial<Pick<Job<TPayload>, "status" | "error" | "errorCode" | "payload">>;

export interface JobStore<TPayload> {
  create(params: { userId: string; projectId: string; payload: TPayload; requestId?: string }): Promise<Job<TPayload>>;
  update(params: { userId: string; projectId: string; jobId: string }, patch: JobPatch<TPayload>): Promise<Job<TPayload> | null>;
  get(params: { userId: string; projectId: string; jobId: string }): Promise<Job<TPayload> | null>;
  findByRequestId(params: { userId: string; projectId: string; requestId: string }): Promise<Job<TPayload> | null>;
  /** Le travail EN COURS de ce projet, s'il y en a un : c'est lui qui interdit d'en lancer un second
   *  et que l'interface suit après un rechargement de page. */
  findActive(params: { userId: string; projectId: string }): Promise<Job<TPayload> | null>;
  list(params: { userId: string; projectId: string }): Promise<Array<Job<TPayload>>>;
  /** Balaie TOUS les jobs de TOUS les utilisateurs — réservé au démarrage du serveur. */
  sweepStuck(message: string, errorCode: string): Promise<Array<Job<TPayload>>>;
}

const jobPath = (dataDir: string, userId: string, projectId: string, jobId: string) => join(dataDir, userId, projectId, `${jobId}.json`);
const isJobFile = (entry: string) => entry.endsWith(".json") && !entry.includes(".tmp");

async function writeAtomic(path: string, data: string): Promise<void> {
  const tmpPath = `${path}.${randomUUID()}.tmp`;
  await writeFile(tmpPath, data);
  await rename(tmpPath, path);
}

export function createFileJobStore<TPayload>(dataDir: string): JobStore<TPayload> {
  async function readJob(path: string): Promise<Job<TPayload> | null> {
    try { return JSON.parse(await readFile(path, "utf8")) as Job<TPayload>; } catch { return null; }
  }
  async function readAll(userId: string, projectId: string): Promise<Array<Job<TPayload>>> {
    const projectDir = join(dataDir, userId, projectId);
    let entries: string[];
    try { entries = await readdir(projectDir); } catch { return []; }
    const jobs: Array<Job<TPayload>> = [];
    for (const entry of entries) {
      if (!isJobFile(entry)) continue;
      const job = await readJob(join(projectDir, entry));
      if (job) jobs.push(job);
    }
    return jobs.sort((first, second) => second.createdAt.localeCompare(first.createdAt));
  }

  return {
    async create({ userId, projectId, payload, requestId }) {
      await mkdir(join(dataDir, userId, projectId), { recursive: true });
      const now = new Date().toISOString();
      const job: Job<TPayload> = { id: randomUUID(), userId, projectId, status: "queued", createdAt: now, updatedAt: now, payload, ...(requestId ? { requestId } : {}) };
      await writeAtomic(jobPath(dataDir, userId, projectId, job.id), JSON.stringify(job));
      return job;
    },
    async update({ userId, projectId, jobId }, patch) {
      const path = jobPath(dataDir, userId, projectId, jobId);
      const current = await readJob(path);
      if (!current) return null;
      const next: Job<TPayload> = { ...current, ...patch, updatedAt: new Date().toISOString() };
      await writeAtomic(path, JSON.stringify(next));
      return next;
    },
    get: ({ userId, projectId, jobId }) => readJob(jobPath(dataDir, userId, projectId, jobId)),
    async findByRequestId({ userId, projectId, requestId }) {
      return (await readAll(userId, projectId)).find((job) => job.requestId === requestId) ?? null;
    },
    async findActive({ userId, projectId }) {
      return (await readAll(userId, projectId)).find((job) => job.status === "queued" || job.status === "processing") ?? null;
    },
    list: ({ userId, projectId }) => readAll(userId, projectId),
    async sweepStuck(message, errorCode) {
      let userDirs: string[];
      try { userDirs = await readdir(dataDir); } catch { return []; }
      const swept: Array<Job<TPayload>> = [];
      for (const userId of userDirs) {
        let projectDirs: string[];
        try { projectDirs = await readdir(join(dataDir, userId)); } catch { continue; }
        for (const projectId of projectDirs) {
          for (const job of await readAll(userId, projectId)) {
            if (job.status !== "queued" && job.status !== "processing") continue;
            const failed: Job<TPayload> = { ...job, status: "failed", error: message, errorCode, updatedAt: new Date().toISOString() };
            await writeAtomic(jobPath(dataDir, userId, projectId, job.id), JSON.stringify(failed));
            swept.push(failed);
          }
        }
      }
      return swept;
    },
  };
}
