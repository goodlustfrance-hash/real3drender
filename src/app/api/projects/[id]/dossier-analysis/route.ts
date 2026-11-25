import { requireVerifiedUser } from '@/lib/auth/session';
import { createDossierAnalysisService } from '@/lib/projects/dossier-analysis-service';

export const runtime = 'nodejs';
const handler = createDossierAnalysisService(requireVerifiedUser);
export const GET = handler;
export const POST = handler;
