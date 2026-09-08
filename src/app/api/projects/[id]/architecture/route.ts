import { requireUser } from "@/lib/auth/session";
import { projectStore } from "@/lib/projects/project-store";
import { createArchitectureSourcesHandler } from "@/lib/architecture/architecture-sources-handler";

export const GET = createArchitectureSourcesHandler({
  requireUser,
  getProject: (id, userId) => projectStore.getForUser(id, userId),
});
