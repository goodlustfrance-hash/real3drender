import { projectDocumentFileStore } from "../../../../lib/projects/project-document-store.ts";
import { requireUser } from "../../../../lib/auth/session.ts";
import { createRenameProjectHandler, createDeleteProjectHandler } from "../../../../lib/projects/project-mutations-handler.ts";
import { projectStore } from "../../../../lib/projects/project-store.ts";
import { renderStore } from "../../../../lib/render/render-store.ts";
import { videoStore } from "../../../../lib/video/video-store.ts";
import { projectTrash } from "../../../../lib/projects/project-trash.ts";

// La logique elle-même vit dans project-mutations-handler.ts (testable en Node nu) : ce fichier ne
// fait qu'assembler la session cookie réelle et les stores réels, même principe que
// src/app/api/projects/route.ts.
export const PATCH = createRenameProjectHandler({ requireUser, store: projectStore });
export const DELETE = createDeleteProjectHandler({ requireUser, store: projectStore, renders: renderStore, videos: videoStore, documents: projectDocumentFileStore, trash: projectTrash });
