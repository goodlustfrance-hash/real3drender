// Logique de la route POST /api/plans/import-geometry (SVG/DXF, étape "LAST FUNCTIONAL GAP",
// point 4) — même principe que plan-analyze-handler.ts (module pur, testable en Node nu ;
// route.ts assemble requireUser réel). Aucun rate-limit/quota IA ici : ce chemin ne déclenche
// JAMAIS de fournisseur IA (conversion géométrique déterministe), donc aucun coût à limiter.
import { ArchitectureImportError } from "./architecture-import-adapter.ts";
import { svgImportAdapter } from "./svg-import-adapter.ts";
import { cadImportAdapter } from "./cad-architecture-adapter.ts";
import { AuthError, EmailNotVerifiedError } from "../auth/errors.ts";
import type { AuthenticatedUser } from "../auth/users.ts";
import type { ProjectPlanSaver } from "../projects/project-store.ts";
import type { ProjectPlan } from "../../types";

export const IMPORT_MAX_BYTES = 10 * 1024 * 1024;
// Un seul adapter CAD (ticket « IMPORT CAD INDÉPENDANT ») : DXF, DWG et tout format futur passent
// par le registre, qui choisit le moteur réellement disponible en privilégiant le traitement local.
// Le SVG reste à part — ce n'est pas un format CAD, c'est du dessin vectoriel web.
const ADAPTERS = [svgImportAdapter, cadImportAdapter];
const statuses = { MISSING_FILE: 400, UNSUPPORTED_FORMAT: 415, FILE_TOO_LARGE: 413, PARSE_FAILED: 422, EMPTY_GEOMETRY: 422 } as const;

export interface ImportGeometryRouteDependencies {
  requireUser: () => Promise<AuthenticatedUser>;
  projects?: ProjectPlanSaver;
}

/** Le plan tel qu'ENREGISTRÉ (reconstruit en bâtiment par le store), ou `null` si la sauvegarde a
 *  échoué : la réponse montre exactement ce qui sera relu. */
async function trySavePlan(projects: ProjectPlanSaver, projectId: string, userId: string, plan: ProjectPlan): Promise<ProjectPlan | null> {
  try { const saved = await projects.savePlanIfOwned(projectId, userId, plan); return saved?.plan ?? plan; }
  catch { return null; }
}

export function createImportGeometryHandler(deps: ImportGeometryRouteDependencies): (request: Request) => Promise<Response> {
  return async function POST(request: Request) {
    try {
      const user = await deps.requireUser();
      const form = await request.formData();
      const file = form.get("file");
      const projectIdField = form.get("projectId");
      const projectId = typeof projectIdField === "string" && projectIdField.trim() ? projectIdField.trim() : null;
      if (!(file instanceof File)) return Response.json({ error: "Fichier manquant.", code: "MISSING_FILE" }, { status: statuses.MISSING_FILE });
      if (file.size === 0 || file.size > IMPORT_MAX_BYTES) return Response.json({ error: "Le fichier doit peser moins de 10 MB.", code: "FILE_TOO_LARGE" }, { status: statuses.FILE_TOO_LARGE });
      const adapter = ADAPTERS.find((candidate) => candidate.supports({ mimeType: file.type, filename: file.name }));
      if (!adapter) return Response.json({ error: "Format non pris en charge par l'import géométrique (SVG, DXF ou DWG attendu).", code: "UNSUPPORTED_FORMAT" }, { status: statuses.UNSUPPORTED_FORMAT });
      try {
        const bytes = await file.arrayBuffer();
        const result = await adapter.convert({ bytes, filename: file.name });
        const savedPlan = projectId !== null && deps.projects !== undefined ? await trySavePlan(deps.projects, projectId, user.userId, result.plan) : null;
        return Response.json({ plan: savedPlan ?? result.plan, warnings: result.warnings, saved: savedPlan !== null });
      } catch (error) {
        if (error instanceof ArchitectureImportError) return Response.json({ error: error.message, code: error.code }, { status: statuses[error.code] });
        return Response.json({ error: "L'import a échoué.", code: "PARSE_FAILED" }, { status: 422 });
      }
    } catch (error) {
      if (error instanceof EmailNotVerifiedError) return Response.json({ error: "Adresse email non vérifiée.", code: "EMAIL_NOT_VERIFIED" }, { status: 403 });
      if (error instanceof AuthError) return Response.json({ error: "Authentification requise.", code: "UNAUTHENTICATED" }, { status: 401 });
      return Response.json({ error: "L'import a échoué.", code: "IMPORT_FAILED" }, { status: 500 });
    }
  };
}
