import type { ArchitectureAnalysis } from "../architecture/architecture-analysis.ts";
import { AuthError } from "../auth/errors.ts";
import type { AuthenticatedUser } from "../auth/users.ts";
import type { ProjectDocument } from "./project-document.ts";
import { inspectRebuildAiUsage, type RebuildPreflight, type RebuildPreflightDeps } from "./rebuild-preflight.ts";

// « Le bâtiment sera recalculé à partir des documents du dossier » : cette route est ce que le
// Studio interroge AVANT d'afficher cette phrase, pour que la confirmation dise la vérité sur ce
// que le clic va déclencher — y compris une éventuelle dépense (ticket « STUDIO : RELANCER LA
// RECONSTRUCTION DU DOSSIER », points 4 et 5).
//
// Lecture seule : rien n'est enregistré, aucun plan n'est touché, aucun appel payant n'est fait.

export interface RebuildPreflightHandlerDeps extends Omit<RebuildPreflightDeps, "documents" | "getFile" | "documentReadingConfigured"> {
  requireUser: () => Promise<AuthenticatedUser>;
  getProject: (id: string, userId: string) => Promise<{ id: string; documents: ProjectDocument[]; architecture?: ArchitectureAnalysis | null } | null>;
  getFile: (params: { userId: string; projectId: string; documentId: string }) => Promise<Buffer | null>;
  /** Résolu à CHAQUE requête, jamais au chargement du module : une clé configurée depuis l'admin
   *  change la réponse sans redémarrage. Pour le propriétaire du projet, comme la reconstruction. */
  documentReadingConfigured: (userId: string) => boolean;
  /** DIAGNOSTIC SÉCURISÉ de la configuration d'analyse que la reconstruction utilisera pour ce
   *  propriétaire : fournisseur, capacité, provenance de la clé — jamais la clé, ni un fragment. */
  analysisProvider?: (userId: string) => { capability: "plan-analysis"; provider: string | null; keySource: "personal" | "platform" | "none" };
}

export function createRebuildPreflightHandler(deps: RebuildPreflightHandlerDeps) {
  return async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
    try {
      const user = await deps.requireUser();
      const { id } = await context.params;
      const project = await deps.getProject(id, user.userId);
      if (!project) return Response.json({ error: "Projet introuvable.", code: "PROJECT_NOT_FOUND" }, { status: 404 });
      const preflight: RebuildPreflight = await inspectRebuildAiUsage({
        documents: project.documents,
        architecture: project.architecture,
        getFile: async (documentId) => {
          const bytes = await deps.getFile({ userId: user.userId, projectId: id, documentId });
          return bytes ? (new Uint8Array(bytes).buffer as ArrayBuffer) : null;
        },
        ...(deps.readPdfVector ? { readPdfVector: deps.readPdfVector } : {}),
        ...(deps.readPageMarks ? { readPageMarks: deps.readPageMarks } : {}),
        ...(deps.isCad ? { isCad: deps.isCad } : {}),
        ...(deps.readRasterImage ? { readRasterImage: deps.readRasterImage } : {}),
        documentReadingConfigured: deps.documentReadingConfigured(user.userId),
      });
      return Response.json({ ...preflight, ...(deps.analysisProvider ? { analysisProvider: deps.analysisProvider(user.userId) } : {}) });
    } catch (error) {
      if (error instanceof AuthError) return Response.json({ error: "Authentification requise.", code: "UNAUTHENTICATED" }, { status: 401 });
      return Response.json({ error: "Vérification du dossier impossible.", code: "PREFLIGHT_FAILED" }, { status: 500 });
    }
  };
}
