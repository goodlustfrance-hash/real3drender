// Logique de la route PUT /api/projects/[id]/edits, même principe que
// plan-analyze-handler.ts/create-project-handler.ts : aucune dépendance à next/headers, testable
// en Node nu. Une édition de mobilier/mur/ouverture est produite côté client (voir
// Real3DScene/commitSceneEdit) — il n'existe pas de second appel serveur qui la produirait déjà
// validée, contrairement au ProjectPlan (issu de /api/plans/analyze). isSceneEdits() est donc la
// seule barrière avant écriture : elle réutilise exactement la même validation totale que le reste
// du moteur d'édition (jamais un second schéma dupliqué).
import { AuthError } from "../auth/errors.ts";
import type { AuthenticatedUser } from "../auth/users.ts";
import { isSceneEdits } from "../3d/scene-edits.ts";
import type { SceneEdits } from "../3d/types";
import type { ProjectEditsSaver } from "./project-store.ts";

export interface SaveEditsRouteDependencies {
  requireUser: () => Promise<AuthenticatedUser>;
  store: ProjectEditsSaver;
}

export function createSaveEditsHandler(deps: SaveEditsRouteDependencies): (request: Request, context: { params: Promise<{ id: string }> }) => Promise<Response> {
  return async function PUT(request: Request, context: { params: Promise<{ id: string }> }) {
    try {
      const user = await deps.requireUser();
      const { id } = await context.params;
      const body = (await request.json().catch(() => null)) as { edits?: unknown } | null;
      if (!isSceneEdits(body?.edits)) return Response.json({ error: "Les modifications transmises sont invalides.", code: "INVALID_EDITS" }, { status: 400 });
      const edits: SceneEdits = body!.edits as SceneEdits;
      try {
        await deps.store.saveEditsIfOwned(id, user.userId, edits);
        return Response.json({ saved: true });
      } catch {
        // Projet inexistant ou appartenant à un autre utilisateur : même réponse dans les deux cas
        // (voir project-store.ts, getForUser), pour ne jamais révéler l'existence du projet de
        // quelqu'un d'autre.
        return Response.json({ error: "Projet introuvable.", code: "PROJECT_NOT_FOUND" }, { status: 404 });
      }
    } catch (error) {
      if (error instanceof AuthError) return Response.json({ error: "Authentification requise.", code: "UNAUTHENTICATED" }, { status: 401 });
      return Response.json({ error: "La sauvegarde des modifications a échoué.", code: "SAVE_EDITS_FAILED" }, { status: 500 });
    }
  };
}
