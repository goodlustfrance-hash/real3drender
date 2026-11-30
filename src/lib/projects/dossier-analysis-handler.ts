import { clientAiAccessResponse } from '../ai-guard/client-ai-policy.ts';
import type { AuthenticatedUser } from '../auth/users.ts';
import { AuthError, EmailNotVerifiedError } from '../auth/errors.ts';
import type { Job, JobStore } from '../jobs/job-store.ts';
import type { SavedProject } from './project-store.ts';
import type { RateLimiter } from '../ai-guard/rate-limiter.ts';
import type { CreditGate, CreditHold } from '../credits/credit-gate.ts';
import type { CreditEstimate } from '../credits/credit-pricing.ts';
import { selectDossierPages, dossierRevision, type DossierInput, type DossierResult, type prepareDossierImages } from './dossier-analysis.ts';
import { PlanAnalysisCallError, type PlanAnalysisFailureDetails } from '../plan-analysis-call.ts';
import type { VisionProgress } from '../vision-stream.ts';

export interface DossierJobPayload { step: 'preparing' | 'reading' | 'saving'; reservationId?: string; provider?: string; model?: string; progress?: VisionProgress; failure?: PlanAnalysisFailureDetails; responseSaved?: boolean; result?: { projectId: string; counts: DossierResult['counts'] } }
export interface DossierConfiguration { provider: string; model: string; personalKey: boolean; price: CreditEstimate }
export interface DossierDeps {
  requireUser(): Promise<AuthenticatedUser>;
  getProject(id: string, userId: string): Promise<SavedProject | null>;
  getFile(input: { userId: string; projectId: string; documentId: string }): Promise<Buffer | null>;
  configuration(userId: string): DossierConfiguration | null;
  remaining(userId: string): Promise<number>;
  consume(userId: string): Promise<boolean>;
  credits: CreditGate;
  jobs: JobStore<DossierJobPayload>;
  limiter: RateLimiter;
  lock<T>(userId: string, work: () => Promise<T>): Promise<T>;
  prepare(input: DossierInput): ReturnType<typeof prepareDossierImages>;
  analyze(input: DossierInput, images: Awaited<ReturnType<typeof prepareDossierImages>>): Promise<DossierResult>;
  checkpoint?(key: { userId: string; projectId: string; jobId: string }, raw: unknown): Promise<void>;
  save(project: SavedProject, input: DossierInput, result: DossierResult): Promise<string>;
  schedule(work: () => Promise<void>): void;
}
const safe = (id: string) => /^[a-zA-Z0-9_-]{1,100}$/.test(id);
const view = (job: Job<DossierJobPayload> | null) => job && ({ id: job.id, status: job.status, createdAt: job.createdAt, updatedAt: job.updatedAt, step: job.payload.step, result: job.payload.result, errorCode: job.errorCode,
  progress: job.payload.progress && { phase: job.payload.progress.phase, updatedAt: job.payload.progress.updatedAt, receivedCharacters: job.payload.progress.receivedCharacters } });
const failure = (code: string, status: number) => Response.json({ error: code }, { status });

export function createDossierAnalysisHandler(deps: DossierDeps) {
  return async (request: Request, context: { params: Promise<{ id: string }> }): Promise<Response> => {
    try {
      const { userId } = await deps.requireUser(), { id } = await context.params;
      if (!safe(id)) return failure('NOT_FOUND', 404);
      const project = await deps.getProject(id, userId);
      if (!project) return failure('NOT_FOUND', 404);
      const key = { userId, projectId: id }, selection = selectDossierPages(project.documents), config = deps.configuration(userId);
      const revision = dossierRevision(project, selection, JSON.stringify(config));
      if (request.method === 'GET') {
        const jobId = new URL(request.url).searchParams.get('job');
        if (jobId) {
          if (!safe(jobId)) return failure('NOT_FOUND', 404);
          const job = await deps.jobs.get({ ...key, jobId });
          return job ? Response.json({ job: view(job) }, { headers: { 'Cache-Control': 'no-store' } }) : failure('NOT_FOUND', 404);
        }
        const jobs = await deps.jobs.list(key);
        return Response.json({ ...selection, config, revision, remaining: await deps.remaining(userId), job: view(jobs.find(job => ['queued', 'processing'].includes(job.status)) ?? jobs[0] ?? null) }, { headers: { 'Cache-Control': 'no-store' } });
      }
      if (request.method !== 'POST') return failure('METHOD_NOT_ALLOWED', 405);
      const body = await request.json().catch(() => null);
      if (body?.confirmed !== true) return failure('CONFIRMATION_REQUIRED', 400);
      if (typeof body.requestId !== 'string' || !/^[a-zA-Z0-9_-]{16,96}$/.test(body.requestId)) return failure('INVALID_INPUT', 400);
      return await deps.lock(userId, async () => {
        const existing = await deps.jobs.findByRequestId({ ...key, requestId: body.requestId }) ?? await deps.jobs.findActive(key);
        if (existing) return Response.json({ job: view(existing) }, { status: 202 });
        if (!config) return failure('NOT_CONFIGURED', 503);
        const accessDenied = clientAiAccessResponse(userId, config.personalKey ? 'personal' : 'platform');
        if (accessDenied) return accessDenied;
        if (selection.reason) return failure(selection.reason, 409);
        if (body.revision !== revision) return failure('DOSSIER_CHANGED', 409);
        if (await deps.remaining(userId) < 1) return failure('QUOTA_REACHED', 429);
        const decision = deps.limiter.rateLimit({ userId, key: 'plan-analysis', limit: 3, window: 600_000, maxConcurrent: 1 });
        if (!decision.allowed) return failure('BUSY', 429);
        let hold: CreditHold | undefined;
        let scheduled = false;
        try {
          hold = await deps.credits.reserve({ userId, capability: 'plan-analysis', reference: `dossier:${id}:${body.requestId}`, personalKey: config.personalKey, model: config.model });
          if (hold.status === 'insufficient') return failure('CREDITS_INSUFFICIENT', 402);
          if (hold.status === 'busy') return failure('BUSY', 429);
          if (hold.status === 'skipped' && hold.reason === 'already-paid') return failure('DUPLICATE', 409);
          // Freeze the documents that were consented to. No additional file is fetched by the model.
          const files = new Map<string, Buffer>();
          for (const page of selection.pages) if (!files.has(page.fileId)) {
            const bytes = await deps.getFile({ ...key, documentId: page.fileId });
            // Seule une page de PDF doit être un PDF : une vue de planche DWG/DXF ou une image de plan
            // sont des sources à part entière (voir DossierPage.kind). Exiger « %PDF- » de tous les
            // fichiers refusait un dossier DWG au moment de le lancer, après l'avoir accepté.
            const pdfExpected = (page.kind ?? 'pdf') === 'pdf';
            if (!bytes || bytes.length === 0 || (pdfExpected && bytes.subarray(0, 5).toString() !== '%PDF-')) return failure('DOSSIER_FILE_MISSING', 409);
            files.set(page.fileId, bytes);
          }
          if ([...files.values()].reduce((size, bytes) => size + bytes.length, 0) > 60 * 1024 * 1024) return failure('DOSSIER_TOO_LARGE', 413);
          const input = { userId, model: config.model, pages: selection.pages, files };
          const accounting = { ...(hold.status === 'reserved' ? { reservationId: hold.reservationId } : {}), provider: config.provider, model: config.model };
          const job = await deps.jobs.create({ ...key, requestId: body.requestId, payload: { ...accounting, step: 'preparing' } });
          const jobKey = { ...key, jobId: job.id }, reservation = hold;
          deps.schedule(async () => {
            let savedId: string | undefined;
            let result: DossierResult | undefined;
            let progress: VisionProgress | undefined;
            let responseSaved = false;
            let step: DossierJobPayload['step'] = 'preparing';
            try {
              await deps.jobs.update(jobKey, { status: 'processing' });
              const images = await deps.prepare(input);
              if (JSON.stringify(deps.configuration(userId)) !== JSON.stringify(config)) throw new Error('DOSSIER_CHANGED');
              if (!await deps.consume(userId)) throw new Error('QUOTA_REACHED');
              step = 'reading';
              await deps.jobs.update(jobKey, { payload: { ...accounting, step: 'reading' } });
              result = await deps.analyze({ ...input,
                onProgress: async value => { progress = value; await deps.jobs.update(jobKey, { payload: { ...accounting, step: 'reading', progress, responseSaved } }); },
                onResponse: async raw => { if (deps.checkpoint) { await deps.checkpoint(jobKey, raw); responseSaved = true; } },
              }, images);
              step = 'saving';
              await deps.jobs.update(jobKey, { payload: { ...accounting, step: 'saving', progress, responseSaved } });
              savedId = await deps.save(project, input, result);
              await deps.jobs.update(jobKey, { payload: { ...accounting, step: 'saving', progress, responseSaved, result: { projectId: savedId, counts: result.counts } } });
              if (reservation.status === 'reserved') await deps.credits.commit({ userId, reservationId: reservation.reservationId, capability: 'plan-analysis', provider: config.provider, model: config.model });
              await deps.jobs.update(jobKey, { status: 'completed', payload: { ...accounting, step: 'saving', progress, responseSaved, result: { projectId: savedId, counts: result.counts } } });
            } catch (error) {
              if (savedId && result) {
                // Never hide or regenerate a delivered model because ledger finalisation failed.
                await deps.jobs.update(jobKey, { status: 'completed', payload: { ...accounting, step: 'saving', progress, responseSaved, result: { projectId: savedId, counts: result.counts } } });
              } else {
                // LA VRAIE CAUSE SE DIT. Un échec « générique » ne permettait de rien corriger : ni à
                // l'utilisateur, ni à nous. Un CODE (majuscules et soulignés, jamais une phrase ni un
                // contenu) est rendu tel quel — « PLAN_SCHEMA_INVALID », « DWG_CONVERSION_FAILED » — et
                // l'erreur complète part au journal du serveur avec l'étape où elle est survenue.
                const declared = (error as { code?: unknown } | null)?.code, declaredCode = typeof declared === 'string' ? declared : null;
                const code = error instanceof Error && ['TimeoutError', 'AbortError'].includes(error.name) ? 'ANALYSIS_PROVIDER_TIMEOUT'
                  : error instanceof Error && /^[A-Z][A-Z0-9_]{3,60}$/.test(error.message) ? error.message
                  : declaredCode && /^[A-Z][A-Z0-9_]{3,60}$/.test(declaredCode) ? declaredCode
                  : 'DOSSIER_ANALYSIS_FAILED';
                console.error(`[dossier-analysis] échec à l'étape « ${step} » (${code})`, error);
                await deps.jobs.update(jobKey, { status: 'failed', errorCode: code, error: 'La proposition n’a pas pu être créée. Le projet d’origine est conservé.',
                  payload: { ...accounting, step, progress, responseSaved, ...(error instanceof PlanAnalysisCallError ? { failure: error.details } : {}) } });
                if (reservation.status === 'reserved') await deps.credits.release({ userId, reservationId: reservation.reservationId, note: 'Analyse de dossier échouée' });
              }
            } finally { decision.release(); }
          });
          scheduled = true;
          return Response.json({ job: view(job) }, { status: 202 });
        } finally {
          if (!scheduled) {
            try { if (hold?.status === 'reserved') await deps.credits.release({ userId, reservationId: hold.reservationId }); }
            finally { decision.release(); }
          }
        }
      });
    } catch (error) {
      if (error instanceof EmailNotVerifiedError) return failure('EMAIL_NOT_VERIFIED', 403);
      if (error instanceof AuthError) return failure('UNAUTHENTICATED', 401);
      return failure('DOSSIER_UNAVAILABLE', 503);
    }
  };
}
