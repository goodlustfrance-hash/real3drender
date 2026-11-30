import { join } from "node:path";
import { createFileJobStore, type Job, type JobStore } from "../jobs/job-store.ts";
import { REBUILD_STEPS, REBUILD_STEP_LABELS, type RebuildStep } from "./rebuild-steps.ts";
import type { AuthenticatedUser } from "../auth/users.ts";
import { currentUserId } from "../auth/request-context.ts";

// RECONSTRUCTION EN TÂCHE DE FOND (ticket « CRÉER MON BÂTIMENT 3D NE FAIT RIEN », points 2, 5 et 6).
//
// MESURÉ EN PRODUCTION, sur le dossier Villa Mimoun : le clic envoyait un POST synchrone qui
// répondait 201 au bout de 129,6 SECONDES. Le délai de lecture du serveur en amont est de 150 s :
// vingt secondes de marge, un dossier un peu plus lourd et la requête est coupée — et pendant plus
// de deux minutes, l'utilisateur n'avait qu'un bouton grisé.
//
// Le clic crée donc désormais un JOB PERSISTANT et rend la main tout de suite. Le traitement se
// poursuit dans le process serveur, écrit son étape réelle à chaque transition, et le navigateur
// suit l'état par de courtes requêtes. Un rechargement de page retrouve le job en cours ; un
// redémarrage PM2 le marque en échec avec sa raison (voir job-store.ts) plutôt que de le laisser
// éternellement « en cours » ou de le faire passer pour terminé.
export interface RebuildJobPayload {
  /** Dernière étape réellement franchie, et ce qu'elle a produit. */
  step: RebuildStep | null;
  detail?: string;
  /** Résumé du résultat, tel que la reconstruction l'a renvoyé — jamais reconstitué. */
  result?: { levels: number; walls: number; openings: number; failed: number; failedDocuments?: string[] };
  /** CAUSE INTERNE d'un échec (ticket « IMPORT IMAGE RASTER FIABLE ») : le message et `errorCode`
   *  restent fonctionnels (« REBUILD_LEVELS_UNREADABLE »), la raison mesurée de chaque document
   *  illisible — PROVIDER_TIMEOUT, INVALID_RESULT, PROVIDER_FAILED… — reste inspectable ici. */
  cause?: { code: string; documents: RebuildDocumentFailure[] };
}

/** Pourquoi UN document n'a pas pu être lu. Codes et mesures seulement, jamais de contenu. */
export interface RebuildDocumentFailure {
  documentId: string;
  filename?: string;
  code: string;
  phase?: string;
  attempt?: number;
  strategy?: string;
  provider?: string;
  model?: string;
  durationMs?: number;
  timeoutMs?: number;
  httpStatus?: number;
  providerCode?: string;
  imageWidth?: number;
  imageHeight?: number;
  imageBytes?: number;
}

export type RebuildJob = Job<RebuildJobPayload>;
export type RebuildJobStore = JobStore<RebuildJobPayload>;

export const REBUILD_JOB_DIR = process.env.REBUILD_JOB_DATA_DIR || join(process.cwd(), "data", "rebuild-jobs");
export const rebuildJobStore: RebuildJobStore = createFileJobStore<RebuildJobPayload>(REBUILD_JOB_DIR);

/** Ce que l'interface affiche pour un job, sans avoir à connaître le pipeline. */
export function describeRebuildJob(job: RebuildJob): { label: string; index: number; total: number } {
  const index = job.payload.step ? REBUILD_STEPS.indexOf(job.payload.step) : -1;
  const label = job.status === "failed"
    ? (job.error ?? "La reconstruction a échoué.")
    : job.status === "completed"
      ? "Bâtiment construit"
      : job.payload.step
        ? REBUILD_STEP_LABELS[job.payload.step]
        : "En file d'attente";
  return { label, index, total: REBUILD_STEPS.length };
}

export interface RebuildJobRunner {
  /** Lance la reconstruction et renvoie la réponse HTTP qu'elle aurait produite en synchrone.
   *  `allowAi` transporte l'accord EXPLICITE de l'utilisateur : à false, aucune page ne peut partir
   *  vers un modèle payant (ticket « STUDIO : RELANCER LA RECONSTRUCTION DU DOSSIER », point 5). */
  run: (params: { projectId: string; onProgress: (step: RebuildStep, detail?: string) => void; allowAi: boolean; enrichMeasured?: boolean }) => Promise<Response>;
}

/** UN CLIC = UNE RECONSTRUCTION. La clé d'idempotence retrouve le job déjà créé par un double clic
 *  ou un rejeu réseau ; à défaut, un job encore en cours sur ce projet est renvoyé tel quel. Dans
 *  les deux cas, aucun second traitement n'est lancé et aucun second ProjectPlan n'est écrit. */
export async function startRebuildJob(params: {
  store: RebuildJobStore;
  user: AuthenticatedUser;
  projectId: string;
  requestId?: string;
  runner: RebuildJobRunner;
  /** L'utilisateur a-t-il accepté les analyses IA annoncées avant lancement ? Absent -> true, soit
   *  le comportement d'avant ce ticket. Un job retrouvé par idempotence garde SON accord : la
   *  réponse désigne le travail déjà lancé, jamais un second aux conditions différentes. */
  allowAi?: boolean;
  /** L'utilisateur a-t-il demandé, EN PLUS, de faire nommer les pièces et classer les ouvertures des
   *  plans déjà mesurés (voir measured-plan-enrichment.ts) ? Absent -> false : c'est un appel payant
   *  facultatif, jamais fait sans avoir été coché. */
  enrichMeasured?: boolean;
}): Promise<{ job: RebuildJob; started: boolean }> {
  const { store, user, projectId, requestId, runner } = params;
  const allowAi = params.allowAi !== false;
  const existing = requestId
    ? await store.findByRequestId({ userId: user.userId, projectId, requestId })
    : null;
  if (existing) return { job: existing, started: false };
  const active = await store.findActive({ userId: user.userId, projectId });
  if (active) return { job: active, started: false };

  const job = await store.create({ userId: user.userId, projectId, payload: { step: null }, ...(requestId ? { requestId } : {}) });
  const key = { userId: user.userId, projectId, jobId: job.id };
  // LES ÉCRITURES SONT SÉRIALISÉES. Une annonce d'étape part sans être attendue — c'est ce qui
  // permet à la reconstruction de ne pas ralentir pour son propre suivi. Sans cette file, une étape
  // lue AVANT l'échec et écrite APRÈS lui remettait le job en « en cours » : le navigateur
  // interrogeait alors indéfiniment un travail déjà terminé.
  let chain: Promise<unknown> = Promise.resolve();
  const enqueue = (write: () => Promise<unknown>) => { chain = chain.then(write, write); return chain; };
  void (async () => {
    try {
      await enqueue(() => store.update(key, { status: "processing" }));
      // Identité au démarrage du travail de fond : le propriétaire est connu ici, explicitement ; le
      // contexte implicite est noté à côté pour le diagnostic. Des identifiants, jamais un secret.
      console.log(JSON.stringify({ type: "rebuild_identity", stage: "job", projectId, userId: user.userId, contextUserId: currentUserId() ?? null }));
      const response = await runner.run({
        projectId,
        onProgress: (step, detail) => { void enqueue(() => store.update(key, { payload: { step, ...(detail ? { detail } : {}) } })); },
        allowAi,
        enrichMeasured: params.enrichMeasured === true,
      });
      const body = await response.json().catch(() => null) as { error?: string; code?: string; levels?: unknown[]; failed?: unknown[]; walls?: number; openings?: number; failedDocuments?: Array<{ name?: string }>; causes?: RebuildDocumentFailure[] } | null;
      if (!response.ok) {
        const causes = Array.isArray(body?.causes) ? body.causes : [];
        await enqueue(async () => {
          const current = await store.get(key);
          return store.update(key, {
            status: "failed",
            error: body?.error ?? `La reconstruction a échoué (HTTP ${response.status}).`,
            ...(body?.code ? { errorCode: body.code } : {}),
            ...(causes.length > 0 ? { payload: { ...(current?.payload ?? { step: null }), cause: { code: causes[0].code, documents: causes } } } : {}),
          });
        });
        return;
      }
      await enqueue(() => store.update(key, {
        status: "completed",
        payload: {
          step: "saving",
          result: {
            levels: Array.isArray(body?.levels) ? body.levels.length : 0,
            walls: typeof body?.walls === "number" ? body.walls : 0,
            openings: typeof body?.openings === "number" ? body.openings : 0,
            failed: Array.isArray(body?.failed) ? body.failed.length : 0,
            ...(Array.isArray(body?.failedDocuments) && body.failedDocuments.length > 0
              ? { failedDocuments: body.failedDocuments.map((document) => document.name ?? "").filter((name) => name.length > 0) }
              : {}),
          },
        },
      }));
    } catch (error) {
      // L'échec est ÉCRIT : un job qui disparaîtrait laisserait le navigateur interroger un état
      // qui n'avancera jamais.
      await enqueue(() => store.update(key, { status: "failed", error: error instanceof Error ? error.message : "La reconstruction a échoué." })).catch(() => null);
    }
  })();
  return { job, started: true };
}

export const REBUILD_SWEEP_MESSAGE = "La reconstruction a été interrompue par un redémarrage du serveur. Relancez-la : rien n'a été enregistré.";
export const REBUILD_SWEEP_CODE = "REBUILD_INTERRUPTED";

/** Au démarrage du process : un job trouvé « en file » ou « en cours » ne peut structurellement pas
 *  être traité par personne. Il est marqué en échec avec sa raison — jamais relancé tout seul. */
export async function sweepStuckRebuildJobsOnStartup(store: RebuildJobStore): Promise<number> {
  const swept = await store.sweepStuck(REBUILD_SWEEP_MESSAGE, REBUILD_SWEEP_CODE).catch(() => []);
  if (swept.length > 0) console.warn(`[rebuild] ${swept.length} reconstruction(s) interrompue(s) par un redémarrage, marquée(s) en échec.`);
  return swept.length;
}
