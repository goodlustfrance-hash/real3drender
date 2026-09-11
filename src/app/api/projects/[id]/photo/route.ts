import { requireUser } from "../../../../../lib/auth/session.ts";
import { projectStore } from "../../../../../lib/projects/project-store.ts";
import { getUserStorageBytes } from "../../../../../lib/account-usage.ts";
import { createPhotoSourceHandler } from "../../../../../lib/photo-redesign/photo-source-handler.ts";
export const PUT = createPhotoSourceHandler({ requireUser, projects: projectStore, getStorageBytes: getUserStorageBytes });
