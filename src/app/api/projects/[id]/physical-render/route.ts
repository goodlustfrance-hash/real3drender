import { requireVerifiedUser } from '@/lib/auth/session';
import { projectStore } from '@/lib/projects/project-store';
import { getUserStorageBytes } from '@/lib/account-usage';
import { createPhysicalRenderHandlers } from '@/lib/physical-render/handler';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const { GET, POST, DELETE } = createPhysicalRenderHandlers({ user: requireVerifiedUser, project: (id, userId) => projectStore.getForUser(id, userId), storageBytes: getUserStorageBytes });
