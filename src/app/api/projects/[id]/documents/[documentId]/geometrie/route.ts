import { requireUser } from "@/lib/auth/session";
import { projectStore } from "@/lib/projects/project-store";
import { projectDocumentFileStore } from "@/lib/projects/project-document-store";
import { createVectorGeometryHandler } from "@/lib/plan-import/vector-geometry-handler";

// Géométrie XY MESURÉE d'une page de plan vectorielle (ticket « PDF VECTORIEL »). Aucune analyse
// d'image, aucun appel payant : la lecture est déterministe et locale.
export const GET = createVectorGeometryHandler({
  requireUser,
  getProject: (id, userId) => projectStore.getForUser(id, userId),
  getFile: projectDocumentFileStore.get,
});
