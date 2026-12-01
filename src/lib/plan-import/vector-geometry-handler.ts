// Handler PUR de la lecture vectorielle d'une page (ticket « PDF VECTORIEL »). Toutes ses
// dépendances sont injectées : il se teste sans serveur, sans disque et sans réseau.
import { AuthError } from "../auth/errors.ts";
import type { AuthenticatedUser } from "../auth/users.ts";
import type { ProjectDocument } from "../projects/project-document.ts";
import { pageNumberOf } from "../projects/pdf-pages.ts";
import { readVectorPlanPage, VectorPlanError, type VectorPlanReading } from "./pdf-vector-plan.ts";

export interface VectorGeometryDeps {
  requireUser: () => Promise<AuthenticatedUser>;
  getProject: (id: string, userId: string) => Promise<{ id: string; documents: ProjectDocument[] } | null>;
  getFile: (params: { userId: string; projectId: string; documentId: string }) => Promise<Buffer | null>;
  /** Injectable pour les tests : la vraie lecture ouvre un PDF, ce qui n'a pas sa place dans un test
   *  de contrat de handler. */
  read?: (input: { bytes: ArrayBuffer; pageNumber: number; levelId: string }) => Promise<VectorPlanReading>;
}

/** Ce que le viewer de contrôle 2D reçoit : la géométrie MESURÉE, l'échelle et sa vérification, et
 *  de quoi superposer le tout au dessin d'origine sans recalculer quoi que ce soit. */
export function createVectorGeometryHandler(deps: VectorGeometryDeps) {
  const read = deps.read ?? readVectorPlanPage;
  return async function GET(_request: Request, context: { params: Promise<{ id: string; documentId: string }> }) {
    try {
      const user = await deps.requireUser();
      const { id, documentId } = await context.params;
      const project = await deps.getProject(id, user.userId);
      const document = project?.documents.find((entry) => entry.id === documentId);
      if (!project || !document) return Response.json({ error: "Document introuvable.", code: "DOCUMENT_NOT_FOUND" }, { status: 404 });

      // `?page=N` : la page demandée d'une liasse encore non découpée (fond choisi dans l'éditeur de tracé).
      const asked = Number(new URL(_request.url).searchParams.get("page"));
      const pageNumber = pageNumberOf(document.viewId) ?? (Number.isInteger(asked) && asked >= 1 && asked <= 2000 ? asked : 1);
      if (document.mimeType !== "application/pdf") {
        return Response.json({ error: "Cette lecture ne s'applique qu'aux pages d'un PDF.", code: "NOT_PDF", sourceKind: "raster" }, { status: 409 });
      }
      const bytes = await deps.getFile({ userId: user.userId, projectId: id, documentId: document.sourceDocumentId ?? document.id });
      if (!bytes) return Response.json({ error: "Fichier introuvable.", code: "DOCUMENT_FILE_MISSING" }, { status: 404 });

      const levelId = typeof document.level === "number" ? `level-${document.level}` : `level-${String(document.level ?? "0")}`;
      const reading = await read({ bytes: new Uint8Array(bytes).buffer as ArrayBuffer, pageNumber, levelId });
      return Response.json({
        sourceKind: reading.sourceKind,
        page: reading.page,
        scale: { label: reading.scaleLabel, metresPerPoint: reading.scale.metresPerPoint, verified: reading.scale.ok, checks: reading.scale.checks },
        extent: reading.geometry.extent,
        totalWallLength: reading.geometry.totalWallLength,
        strokeWidth: reading.geometry.strokeWidth,
        dropped: reading.geometry.dropped,
        walls: reading.geometry.walls,
        openings: reading.geometry.openings,
        findings: reading.findings,
      });
    } catch (error) {
      if (error instanceof AuthError) return Response.json({ error: "Authentification requise.", code: "UNAUTHENTICATED" }, { status: 401 });
      // Un refus de lecture n'est PAS une panne : il porte sa raison, et l'interface doit pouvoir la
      // montrer telle quelle plutôt qu'un « une erreur est survenue ».
      if (error instanceof VectorPlanError) {
        return Response.json({ error: error.detail, code: error.code, sourceKind: error.sourceKind }, { status: 422 });
      }
      return Response.json({ error: "Lecture de la géométrie impossible.", code: "VECTOR_READ_FAILED" }, { status: 500 });
    }
  };
}
