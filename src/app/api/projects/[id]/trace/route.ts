import { requireUser } from "@/lib/auth/session";
import { projectStore } from "@/lib/projects/project-store";
import { createTraceHandlers, traceStore } from "@/lib/plan-trace/trace-handler";

// Le tracé 2D d'un projet (voir lib/plan-trace) : ce fichier n'assemble que la session et les stores réels.
const handlers = createTraceHandlers({
  requireUser,
  getProject: (id, userId) => projectStore.getForUser(id, userId),
  savePlan: (id, userId, plan) => projectStore.savePlanIfOwned(id, userId, plan),
  saveEdits: (id, userId, edits) => projectStore.saveEditsIfOwned(id, userId, edits),
  traces: traceStore,
});
export const GET = handlers.GET;
export const PUT = handlers.PUT;
