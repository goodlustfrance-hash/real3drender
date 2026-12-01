import { requireUser } from "@/lib/auth/session";
import { projectStore } from "@/lib/projects/project-store";
import { createTraceHandlers, traceStore } from "@/lib/plan-trace/trace-handler";
import { projectDocumentFileStore } from "@/lib/projects/project-document-store";
import { countPdfPages } from "@/lib/projects/pdf-pages";

// Le tracé 2D d'un projet (voir lib/plan-trace) : ce fichier n'assemble que la session et les stores réels.
const handlers = createTraceHandlers({
  requireUser,
  getProject: (id, userId) => projectStore.getForUser(id, userId),
  savePlan: (id, userId, plan) => projectStore.savePlanIfOwned(id, userId, plan),
  saveEdits: (id, userId, edits) => projectStore.saveEditsIfOwned(id, userId, edits),
  traces: traceStore,
  countPages: async (userId, projectId, documentId) => {
    const bytes = await projectDocumentFileStore.get({ userId, projectId, documentId });
    return bytes ? countPdfPages(new Uint8Array(bytes).buffer as ArrayBuffer) : 1;
  },
});
export const GET = handlers.GET;
export const PUT = handlers.PUT;
export const PATCH = handlers.PATCH;
