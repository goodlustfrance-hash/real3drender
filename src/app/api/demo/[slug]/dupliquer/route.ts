import { requireUser } from "../../../../../lib/auth/session.ts";
import { createAdoptSampleHandler } from "../../../../../lib/demo/adopt-sample-handler.ts";
import { projectStore } from "../../../../../lib/projects/project-store.ts";

export const POST = createAdoptSampleHandler({ requireUser, store: projectStore });
