import { requireUser } from "@/lib/auth/session";
import { projectStore } from "@/lib/projects/project-store";
import { projectDocumentFileStore } from "@/lib/projects/project-document-store";
import { createListDocumentViewsHandler, createCreateDocumentViewsHandler } from "@/lib/projects/document-views-handler";
import { isCADFile, readCADDocument } from "@/lib/cad/cad-registry";
import { randomUUID } from "node:crypto";

// Vues d'un fichier CAD multi-dessins. Ce fichier n'assemble que des implémentations réelles : la
// lecture passe par le REGISTRE d'adapters (aucun moteur n'est nommé ici), la détection et les
// aperçus vivent dans des modules purs, et l'identifiant utilisateur vient toujours de la session.
const deps = {
  requireUser,
  getProject: (id: string, userId: string) => projectStore.getForUser(id, userId),
  getFile: projectDocumentFileStore.get,
  readCad: (input: { bytes: ArrayBuffer; filename: string; mimeType: string }) => readCADDocument(input),
  isCad: isCADFile,
  saveDocuments: (id: string, userId: string, documents: Parameters<typeof projectStore.saveDocumentsIfOwned>[2]) => projectStore.saveDocumentsIfOwned(id, userId, documents),
  newId: () => randomUUID().replace(/-/g, ""),
  now: () => new Date().toISOString(),
};

export const GET = createListDocumentViewsHandler(deps);
export const POST = createCreateDocumentViewsHandler(deps);
