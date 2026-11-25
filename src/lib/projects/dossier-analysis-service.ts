import { join } from 'node:path';
import { projectStore } from './project-store.ts';
import { projectDocumentFileStore } from './project-document-store.ts';
import { createDossierAnalysisHandler, type DossierDeps } from './dossier-analysis-handler.ts';
import { prepareDossierImages, analyzeDossierImages, describeDossierProvider } from './dossier-analysis.ts';
import { DOSSIER_JOB_DIR, dossierJobStore, dossierProposalSaver, checkpointDossierResponse } from './dossier-analysis-store.ts';
import { describePlanAnalysisKeySource } from '../plan-analysis-provider.ts';
import { aiRateLimiter } from '../ai-guard/rate-limiter.ts';
import { creditGate, estimateFor } from '../credits/credit-service.ts';
import { withAccountLock } from '../credits/account-lock.ts';
import { quotaStore, currentQuotaLimits, consumeQuota, quotaLimit } from '../quota/quota-store.ts';

export function createDossierAnalysisService(requireUser: DossierDeps['requireUser']) {
  return createDossierAnalysisHandler({
    requireUser,
    getProject: (id, userId) => projectStore.getForUser(id, userId), getFile: projectDocumentFileStore.get,
    configuration: userId => {
      const config = describeDossierProvider(userId);
      return config ? { provider: config.provider, model: config.model, personalKey: describePlanAnalysisKeySource(userId).keySource === 'personal', price: estimateFor('plan-analysis', { model: config.model }) } : null;
    },
    remaining: async userId => (await quotaStore.getUsage(userId, currentQuotaLimits(userId))).capabilities['plan-analysis'].remaining,
    consume: async userId => (await consumeQuota({ userId, capability: 'plan-analysis', limit: quotaLimit('plan-analysis', userId) })).allowed,
    credits: creditGate, jobs: dossierJobStore, limiter: aiRateLimiter,
    lock: (userId, work) => withAccountLock(join(DOSSIER_JOB_DIR, `${userId}.lock`), work),
    prepare: prepareDossierImages, analyze: analyzeDossierImages, checkpoint: checkpointDossierResponse, save: dossierProposalSaver(projectStore, projectDocumentFileStore),
    schedule: work => { void work().catch(() => { console.error('[dossier-analysis] job persistence failed'); }); },
  });
}
