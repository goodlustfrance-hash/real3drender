import { requireUser } from "../../../../../lib/auth/session.ts";
import { createDuplicateProjectHandler } from "../../../../../lib/projects/project-mutations-handler.ts";
import { projectStore } from "../../../../../lib/projects/project-store.ts";

export const POST = createDuplicateProjectHandler({ requireUser, store: projectStore });
