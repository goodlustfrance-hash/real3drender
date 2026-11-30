import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { mkdir, writeFile, rename } from 'node:fs/promises';
import { createFileJobStore } from '../jobs/job-store.ts';
import type { DossierJobPayload } from './dossier-analysis-handler.ts';
import type { ProjectStore, SavedProject } from './project-store.ts';
import type { ProjectDocumentFileStore } from './project-document-store.ts';
import type { DossierInput, DossierResult } from './dossier-analysis.ts';
import { createSceneEdits } from '../3d/scene-edits.ts';
import type { CreditGate } from '../credits/credit-gate.ts';
import type { JobStore } from '../jobs/job-store.ts';

export const DOSSIER_JOB_DIR = process.env.DOSSIER_JOB_DATA_DIR || join(process.cwd(), 'data', 'dossier-analysis-jobs');
export const dossierJobStore = createFileJobStore<DossierJobPayload>(DOSSIER_JOB_DIR);

/** Private diagnostic artifact; not a job, not served by any API, never automatically applied. */
export async function checkpointDossierResponse(key: { userId: string; projectId: string; jobId: string }, raw: unknown) {
  if (![key.userId, key.projectId, key.jobId].every(id => /^[a-zA-Z0-9_-]{1,100}$/.test(id))) throw new Error('DOSSIER_SAVE_FAILED');
  const dir = join(DOSSIER_JOB_DIR, key.userId, key.projectId, 'responses');
  await mkdir(dir, { recursive: true, mode: 0o700 });
  const path = join(dir, `${key.jobId}.json`), temporary = `${path}.${randomUUID()}.tmp`;
  await writeFile(temporary, JSON.stringify({ receivedAt: new Date().toISOString(), raw }), { mode: 0o600 });
  await rename(temporary, path);
}

export async function recoverDossierJobs(jobs: JobStore<DossierJobPayload>, credits: CreditGate) {
  const interrupted = await jobs.sweepStuck('Analyse interrompue par un redémarrage. Le projet source est conservé.', 'DOSSIER_INTERRUPTED');
  for (const job of interrupted) {
    const { reservationId, provider, model, result } = job.payload;
    const key = { userId: job.userId, projectId: job.projectId, jobId: job.id };
    if (result) {
      if (reservationId) await credits.commit({ userId: job.userId, reservationId, capability: 'plan-analysis', provider, model }).catch(() => undefined);
      await jobs.update(key, { status: 'completed', error: undefined, errorCode: undefined });
    } else if (reservationId) {
      await credits.release({ userId: job.userId, reservationId, note: 'Analyse de dossier interrompue' }).catch(() => undefined);
    }
  }
}

export function dossierProposalSaver(projects: ProjectStore, files: ProjectDocumentFileStore) {
  return async (original: SavedProject, input: DossierInput, result: DossierResult) => {
    const project = await projects.create({ userId: input.userId, name: `${original.name} — Proposition IA`.slice(0, 120), sourceType: 'plan-analysis', plan: result.plan });
    try {
      const kept = original.documents.filter(doc => input.files.has(doc.sourceDocumentId ?? doc.id));
      const ids = new Map(kept.map(doc => [doc.id, randomUUID()]));
      for (const [id, bytes] of input.files) {
        if (!ids.has(id)) throw new Error('DOSSIER_FILE_MISSING');
        await files.put({ userId: input.userId, projectId: project.id, documentId: ids.get(id)!, bytes });
      }
      await projects.saveDocumentsIfOwned(project.id, input.userId, kept.map(doc => ({ ...doc, id: ids.get(doc.id)!, projectId: project.id,
        ...(doc.sourceDocumentId ? { sourceDocumentId: ids.get(doc.sourceDocumentId)! } : {}),
        analysisStatus: input.pages.some(page => page.documentId === doc.id) ? 'analyzed' : 'pending',
      })));
      // Le mobilier lu sur les plans est une couche de modifications de scène, pas du bâtiment.
      if (result.furniture?.length) await projects.saveEditsIfOwned(project.id, input.userId, { ...createSceneEdits(), addedFurniture: result.furniture });
      return project.id;
    } catch {
      await files.removeProject({ userId: input.userId, projectId: project.id });
      await projects.deleteIfOwned(project.id, input.userId);
      throw new Error('DOSSIER_SAVE_FAILED');
    }
  };
}
