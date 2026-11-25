import { requireUser } from "@/lib/auth/session";
import { projectStore } from "@/lib/projects/project-store";
import { projectIdeaStore } from "@/lib/projects/project-idea-store";
import { createProjectIdeaHandler } from "@/lib/projects/project-idea-handler";

const handler = createProjectIdeaHandler({ requireUser, projects: projectStore, ideas: projectIdeaStore });
export const GET = handler;
export const POST = handler;
export const DELETE = handler;
