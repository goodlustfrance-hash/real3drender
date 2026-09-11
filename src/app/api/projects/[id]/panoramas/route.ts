import { getUserStorageBytes } from "@/lib/account-usage";
import { requireUser } from "@/lib/auth/session";
import { projectStore } from "@/lib/projects/project-store";
import { createTourPanoramaHandlers, tourPanoramaStorage } from "@/lib/3d/tour-panorama-handler";
export const POST = createTourPanoramaHandlers({ requireUser, projects: projectStore, storage: tourPanoramaStorage, getStorageBytes: getUserStorageBytes }).POST;
