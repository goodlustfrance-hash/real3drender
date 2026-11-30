import { requireUser } from "@/lib/auth/session";
import { projectStore } from "@/lib/projects/project-store";
import { rebuildJobStore } from "@/lib/projects/rebuild-job";
import { createRebuildJobListHandler, createRebuildJobStartHandler } from "@/lib/projects/rebuild-job-handler";
import { rebuildProject } from "@/lib/projects/rebuild-runner";

// Le clic « Créer mon bâtiment 3D » passe par ici : création du job, réponse immédiate, traitement
// en tâche de fond. La reconstruction elle-même reste EXACTEMENT celle de ../route.ts — le job ne
// duplique aucun traitement, il l'exécute et en suit l'état.
export const POST = createRebuildJobStartHandler({
  requireUser,
  jobs: rebuildJobStore,
  projectExists: async (id, userId) => (await projectStore.getForUser(id, userId)) !== null,
  runner: {
    run: ({ projectId, onProgress, allowAi, enrichMeasured }) => rebuildProject(new Request("http://rebuild.local", { method: "POST" }), { params: Promise.resolve({ id: projectId }) }, { onProgress, allowAi, ...(enrichMeasured ? { enrichMeasured } : {}) }),
  },
});

export const GET = createRebuildJobListHandler({ requireUser, jobs: rebuildJobStore });
