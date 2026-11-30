import type { AuthenticatedUser } from "../auth/users.ts";
import { describeRebuildJob, startRebuildJob, type RebuildJob, type RebuildJobPayload, type RebuildJobRunner, type RebuildJobStore } from "./rebuild-job.ts";

// Suivi HTTP de la reconstruction (ticket « CRÉER MON BÂTIMENT 3D NE FAIT RIEN »). La logique vit
// ici ; les fichiers de route ne font qu'assembler l'implémentation réelle, comme pour les vidéos.

/** Ce qu'un job montre au navigateur. Aucun pourcentage : l'étape réelle, son rang, et le compte
 *  d'étapes du pipeline — le reste (chronomètre) est calculé côté client à partir des dates. */
export interface RebuildJobView {
  id: string;
  status: "queued" | "processing" | "completed" | "failed";
  step: string | null;
  stepIndex: number;
  stepCount: number;
  label: string;
  createdAt: string;
  updatedAt: string;
  detail?: string;
  result?: { levels: number; walls: number; openings: number; failed: number; failedDocuments?: string[] };
  error?: string;
  errorCode?: string;
  cause?: RebuildJobPayload["cause"];
}

const view = (job: RebuildJob): RebuildJobView => {
  const { label, index, total } = describeRebuildJob(job);
  return {
    id: job.id, status: job.status, step: job.payload.step, stepIndex: index, stepCount: total,
    label, createdAt: job.createdAt, updatedAt: job.updatedAt,
    ...(job.payload.detail ? { detail: job.payload.detail } : {}),
    ...(job.payload.result ? { result: job.payload.result } : {}),
    ...(job.error ? { error: job.error } : {}),
    ...(job.errorCode ? { errorCode: job.errorCode } : {}),
    ...(job.payload.cause ? { cause: job.payload.cause } : {}),
  };
};

export interface RebuildJobDeps {
  requireUser: () => Promise<AuthenticatedUser>;
  jobs: RebuildJobStore;
  /** Le projet existe-t-il et appartient-il à cet utilisateur ? Vérifié AVANT de créer un job :
   *  sans cela, un identifiant inconnu produirait un job qui échouerait deux minutes plus tard. */
  projectExists: (id: string, userId: string) => Promise<boolean>;
  runner: RebuildJobRunner;
}

export function createRebuildJobStartHandler(deps: RebuildJobDeps) {
  return async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
    const user = await deps.requireUser();
    const { id } = await context.params;
    if (!(await deps.projectExists(id, user.userId))) return Response.json({ error: "Projet introuvable.", code: "PROJECT_NOT_FOUND" }, { status: 404 });
    const body = await request.json().catch(() => null) as { requestId?: unknown; allowAi?: unknown; enrichMeasured?: unknown } | null;
    const requestId = typeof body?.requestId === "string" && body.requestId.length > 0 && body.requestId.length <= 100 ? body.requestId : undefined;
    // L'ACCORD DE DÉPENSE VOYAGE AVEC LE CLIC. Absent -> true : la route garde le comportement
    // qu'elle avait avant ce ticket. Le Studio, lui, l'envoie TOUJOURS explicitement, et il vaut
    // exactement ce que la confirmation a annoncé (voir rebuild-preflight.ts).
    const allowAi = typeof body?.allowAi === "boolean" ? body.allowAi : true;
    const { job, started } = await startRebuildJob({ store: deps.jobs, user, projectId: id, runner: deps.runner, allowAi, enrichMeasured: body?.enrichMeasured === true, ...(requestId ? { requestId } : {}) });
    // 202 dans les deux cas : que le job vienne d'être créé ou qu'il tournait déjà, la réponse
    // désigne LE traitement en cours pour ce projet — jamais un second.
    return Response.json({ job: view(job), started }, { status: 202 });
  };
}

export function createRebuildJobReadHandler(deps: Pick<RebuildJobDeps, "requireUser" | "jobs">) {
  return async function GET(_request: Request, context: { params: Promise<{ id: string; jobId: string }> }) {
    const user = await deps.requireUser();
    const { id, jobId } = await context.params;
    const job = await deps.jobs.get({ userId: user.userId, projectId: id, jobId });
    if (!job) return Response.json({ error: "Reconstruction introuvable.", code: "REBUILD_JOB_NOT_FOUND" }, { status: 404 });
    return Response.json({ job: view(job) });
  };
}

/** Le job EN COURS de ce projet, s'il y en a un : c'est ce que l'interface interroge au chargement
 *  d'une page pour reprendre un suivi que le navigateur avait perdu. */
export function createRebuildJobListHandler(deps: Pick<RebuildJobDeps, "requireUser" | "jobs">) {
  return async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
    const user = await deps.requireUser();
    const { id } = await context.params;
    const jobs = await deps.jobs.list({ userId: user.userId, projectId: id });
    const active = jobs.find((job) => job.status === "queued" || job.status === "processing") ?? null;
    return Response.json({ jobs: jobs.slice(0, 10).map(view), active: active ? view(active) : null });
  };
}
