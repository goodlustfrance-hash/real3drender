import { roomFromDimensions } from "./room-from-dimensions.ts";
import type { ProjectPlan } from "../../types/index.ts";
// Logique de la route POST /api/projects, extraite du même principe que plan-analyze-handler.ts :
// aucune dépendance à next/headers ici, pour rester testable en Node nu. route.ts se contente
// d'assembler requireUser (session cookie réelle) et le store fichier réel.
import { AuthError } from "../auth/errors.ts";
import type { AuthenticatedUser } from "../auth/users.ts";
import type { ProjectSourceType, SavedProject } from "./project-store.ts";

const SOURCE_TYPES = new Set<ProjectSourceType>(["room", "plan-analysis", "photo", "gltf", "ifc", "sketchup", "revit", "3ds-max"]);
const MAX_NAME_LENGTH = 120;

export interface CreateProjectStore {
  create(params: { userId: string; name: string; sourceType: ProjectSourceType; plan?: ProjectPlan }): Promise<SavedProject>;
}

export interface CreateProjectRouteDependencies {
  requireUser: () => Promise<AuthenticatedUser>;
  store: CreateProjectStore;
}

// userId n'est jamais renvoyé au client : c'est un identifiant d'appartenance interne, pas une
// donnée utile à l'affichage (même principe que AuthenticatedUser côté session).
function serializeProject(project: SavedProject): Omit<SavedProject, "userId"> {
  return { id: project.id, name: project.name, sourceType: project.sourceType, createdAt: project.createdAt, updatedAt: project.updatedAt, plan: project.plan, edits: project.edits, photo: project.photo, photoProposals: project.photoProposals, documents: project.documents, architecture: project.architecture };
}

export function createCreateProjectHandler(deps: CreateProjectRouteDependencies): (request: Request) => Promise<Response> {
  return async function POST(request: Request) {
    try {
      const user = await deps.requireUser();
      const body = (await request.json().catch(() => null)) as { name?: unknown; sourceType?: unknown; roomDimensions?: unknown } | null;
      const name = typeof body?.name === "string" ? body.name.trim() : "";
      if (!name) return Response.json({ error: "Le nom du projet est requis.", code: "MISSING_NAME" }, { status: 400 });
      if (name.length > MAX_NAME_LENGTH) return Response.json({ error: "Le nom du projet est trop long.", code: "NAME_TOO_LONG" }, { status: 400 });
      const sourceType = typeof body?.sourceType === "string" && SOURCE_TYPES.has(body.sourceType as ProjectSourceType) ? (body.sourceType as ProjectSourceType) : "plan-analysis";
      let plan: ProjectPlan | undefined;
      if (sourceType === "room") {
        try { plan = roomFromDimensions(body?.roomDimensions); }
        catch { return Response.json({ code: "INVALID_ROOM_DIMENSIONS", error: "Vérifiez les dimensions : largeur et longueur 1–50 m, hauteur 2–10 m, épaisseur 0,05–1 m." }, { status: 400 }); }
      }
      const project = await deps.store.create({ userId: user.userId, name, sourceType, ...(plan ? { plan } : {}) });
      return Response.json({ project: serializeProject(project) }, { status: 201 });
    } catch (error) {
      if (error instanceof AuthError) return Response.json({ error: "Authentification requise.", code: "UNAUTHENTICATED" }, { status: 401 });
      return Response.json({ error: "La création du projet a échoué.", code: "PROJECT_CREATE_FAILED" }, { status: 500 });
    }
  };
}
