import { requireUser } from "@/lib/auth/session";
import { projectStore } from "@/lib/projects/project-store";
import { createTourPanoramaHandlers, tourPanoramaStorage } from "@/lib/3d/tour-panorama-handler";
export const GET = createTourPanoramaHandlers({ requireUser, projects: projectStore, storage: tourPanoramaStorage }).GET;
