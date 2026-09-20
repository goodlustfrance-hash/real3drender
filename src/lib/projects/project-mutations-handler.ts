// Logique des routes PATCH/DELETE /api/projects/[id] et POST /api/projects/[id]/duplicate (étape
// "PASSE FONCTIONNELLE UX" : renommer/dupliquer/supprimer un projet). Même principe que
// create-project-handler.ts/save-edits-handler.ts : aucune dépendance à next/headers, testable en
// Node nu ; route.ts se contente d'assembler requireUser (session cookie réelle) et les stores
// réels.
import { AuthError } from "../auth/errors.ts";
import type { AuthenticatedUser } from "../auth/users.ts";
import { ProjectNotFoundError, type SavedProject } from "./project-store.ts";
import type { ProjectTrash } from "./project-trash.ts";

const MAX_NAME_LENGTH = 120;

export interface ProjectMutationStore {
  renameIfOwned(id: string, userId: string, name: string): Promise<SavedProject>;
  duplicateIfOwned(id: string, userId: string): Promise<SavedProject>;
  deleteIfOwned(id: string, userId: string): Promise<void>;
}

// Interface minimale : un store de rendus/vidéos réel (RenderStore/VideoStore) satisfait déjà ce
// contrat sans changement, seul deleteForProject est utilisé ici.
export interface ProjectAssetDeleter {
  deleteForProject(params: { userId: string; projectId: string }): Promise<void>;
}

// userId n'est jamais renvoyé au client (même principe que create-project-handler.ts).
function serializeProject(project: SavedProject): Omit<SavedProject, "userId"> {
  return { id: project.id, name: project.name, sourceType: project.sourceType, createdAt: project.createdAt, updatedAt: project.updatedAt, plan: project.plan, edits: project.edits, photo: project.photo, photoProposals: project.photoProposals, documents: project.documents, architecture: project.architecture };
}

export interface RenameProjectRouteDependencies {
  requireUser: () => Promise<AuthenticatedUser>;
  store: Pick<ProjectMutationStore, "renameIfOwned">;
}

export function createRenameProjectHandler(deps: RenameProjectRouteDependencies): (request: Request, context: { params: Promise<{ id: string }> }) => Promise<Response> {
  return async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
    try {
      const user = await deps.requireUser();
      const { id } = await context.params;
      const body = (await request.json().catch(() => null)) as { name?: unknown } | null;
      const name = typeof body?.name === "string" ? body.name.trim() : "";
      if (!name) return Response.json({ error: "Le nom du projet est requis.", code: "MISSING_NAME" }, { status: 400 });
      if (name.length > MAX_NAME_LENGTH) return Response.json({ error: "Le nom du projet est trop long.", code: "NAME_TOO_LONG" }, { status: 400 });
      try {
        const project = await deps.store.renameIfOwned(id, user.userId, name);
        return Response.json({ project: serializeProject(project) });
      } catch {
        // Projet inexistant ou appartenant à un autre utilisateur : même réponse dans les deux cas
        // (voir project-store.ts, getForUser), pour ne jamais révéler l'existence du projet de
        // quelqu'un d'autre.
        return Response.json({ error: "Projet introuvable.", code: "PROJECT_NOT_FOUND" }, { status: 404 });
      }
    } catch (error) {
      if (error instanceof AuthError) return Response.json({ error: "Authentification requise.", code: "UNAUTHENTICATED" }, { status: 401 });
      return Response.json({ error: "Le renommage a échoué.", code: "PROJECT_RENAME_FAILED" }, { status: 500 });
    }
  };
}

export interface DuplicateProjectRouteDependencies {
  requireUser: () => Promise<AuthenticatedUser>;
  store: Pick<ProjectMutationStore, "duplicateIfOwned">;
}

export function createDuplicateProjectHandler(deps: DuplicateProjectRouteDependencies): (request: Request, context: { params: Promise<{ id: string }> }) => Promise<Response> {
  return async function POST(_request: Request, context: { params: Promise<{ id: string }> }) {
    try {
      const user = await deps.requireUser();
      const { id } = await context.params;
      try {
        const project = await deps.store.duplicateIfOwned(id, user.userId);
        return Response.json({ project: serializeProject(project) }, { status: 201 });
      } catch (error) {
        if (!(error instanceof ProjectNotFoundError)) throw error;
        return Response.json({ error: "Projet introuvable.", code: "PROJECT_NOT_FOUND" }, { status: 404 });
      }
    } catch (error) {
      if (error instanceof AuthError) return Response.json({ error: "Authentification requise.", code: "UNAUTHENTICATED" }, { status: 401 });
      return Response.json({ error: "La duplication a échoué. Vérifiez que les documents et panoramas du projet source sont accessibles, puis réessayez.", code: "PROJECT_DUPLICATE_FAILED" }, { status: 500 });
    }
  };
}

export interface DeleteProjectRouteDependencies {
  requireUser: () => Promise<AuthenticatedUser>;
  store: Pick<ProjectMutationStore, "deleteIfOwned">;
  renders: ProjectAssetDeleter;
  videos: ProjectAssetDeleter;
  documents?: { removeProject(params: { userId: string; projectId: string }): Promise<void> };
  /** Corbeille serveur (voir project-trash.ts). Câblée en production : la suppression DÉPLACE alors
   *  le projet et ses fichiers au lieu de les détruire, et l'inscrit au journal des suppressions. */
  trash?: Pick<ProjectTrash, "moveProject">;
}

function requestOrigin(request: Request): { ip: string | null; userAgent: string | null } {
  const headers = request?.headers;
  if (!headers) return { ip: null, userAgent: null };
  const forwarded = headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return { ip: forwarded || headers.get("x-real-ip") || null, userAgent: headers.get("user-agent")?.slice(0, 300) ?? null };
}

export function createDeleteProjectHandler(deps: DeleteProjectRouteDependencies): (request: Request, context: { params: Promise<{ id: string }> }) => Promise<Response> {
  return async function DELETE(request: Request, context: { params: Promise<{ id: string }> }) {
    try {
      const user = await deps.requireUser();
      const { id } = await context.params;
      if (deps.trash) {
        // Propriété relue sur le disque DANS moveProject, au moment du déplacement : un projet
        // d'un autre compte et un projet inexistant donnent la même réponse, et rien ne bouge.
        const receipt = await deps.trash.moveProject({ projectId: id, ownerId: user.userId, actorId: user.userId, origin: { via: "project-delete", ...requestOrigin(request) } });
        if (!receipt) return Response.json({ error: "Projet introuvable.", code: "PROJECT_NOT_FOUND" }, { status: 404 });
        return Response.json({ deleted: true });
      }
      try {
        // Ownership vérifié DANS deleteIfOwned, AVANT toute suppression (même principe que
        // getForUser) : un projet d'un autre utilisateur ne peut structurellement pas être atteint.
        await deps.store.deleteIfOwned(id, user.userId);
      } catch {
        return Response.json({ error: "Projet introuvable.", code: "PROJECT_NOT_FOUND" }, { status: 404 });
      }
      // Le projet lui-même est déjà supprimé avec succès à ce stade : un échec du nettoyage des
      // rendus/vidéos associés (improbable, même disque) ne doit jamais faire croire à l'utilisateur
      // que la suppression a échoué — best-effort, jamais bloquant pour la réponse.
      await Promise.allSettled([
        deps.renders.deleteForProject({ userId: user.userId, projectId: id }),
        deps.videos.deleteForProject({ userId: user.userId, projectId: id }),
        deps.documents?.removeProject({ userId: user.userId, projectId: id }),
      ]);
      return Response.json({ deleted: true });
    } catch (error) {
      if (error instanceof AuthError) return Response.json({ error: "Authentification requise.", code: "UNAUTHENTICATED" }, { status: 401 });
      return Response.json({ error: "La suppression a échoué.", code: "PROJECT_DELETE_FAILED" }, { status: 500 });
    }
  };
}
