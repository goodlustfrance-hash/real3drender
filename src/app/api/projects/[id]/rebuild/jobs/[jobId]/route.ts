import { requireUser } from "@/lib/auth/session";
import { rebuildJobStore } from "@/lib/projects/rebuild-job";
import { createRebuildJobReadHandler } from "@/lib/projects/rebuild-job-handler";

export const GET = createRebuildJobReadHandler({ requireUser, jobs: rebuildJobStore });
