import { requireUser } from '@/lib/auth/session';
import { projectStore } from '@/lib/projects/project-store';
import { videoStore } from '@/lib/video/video-store';
import { videoJobStore } from '@/lib/video/video-job-store';
import { resolveVideoCredentials } from '@/lib/video/video-credentials';
import { listVideoModels } from '@/lib/video/video-model-catalog';
import { createVideoModelsHandler } from '@/lib/video/video-model-handler';
export const GET=createVideoModelsHandler({user:requireUser,project:(id,userId)=>projectStore.getForUser(id,userId),models:listVideoModels,available:(provider,source,userId)=>!('error'in resolveVideoCredentials({provider,source},userId)),videos:scope=>videoStore.list(scope),jobs:scope=>videoJobStore.list(scope)});
