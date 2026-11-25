import { AuthError } from "../auth/errors.ts";
import type { AuthenticatedUser } from "../auth/users.ts";
import { IdeaLimitError, type ProjectIdeaStore } from "./project-idea-store.ts";
import { validIdeaInput } from "./project-ideas.ts";

export function createProjectIdeaHandler(deps: {
  requireUser: () => Promise<AuthenticatedUser>;
  projects: { getForUser: (id: string, userId: string) => Promise<unknown> };
  ideas: ProjectIdeaStore;
}) {
  return async (request: Request, context: { params: Promise<{ id: string }> }) => {
    try {
      const user = await deps.requireUser(), { id } = await context.params;
      if (!await deps.projects.getForUser(id, user.userId)) return Response.json({ error: "Projet introuvable." }, { status: 404 });
      const scope = { userId: user.userId, projectId: id };
      let ideas;
      if (request.method === "GET") ideas = await deps.ideas.list(scope);
      else {
        const raw = await request.text();
        if (raw.length > 4096) return Response.json({ error: "Demande trop longue." }, { status: 413 });
        const body = JSON.parse(raw);
        if (request.method === "POST") {
          if (!validIdeaInput(body)) return Response.json({ error: "Écrivez une idée de 1 à 600 caractères." }, { status: 400 });
          ideas = await deps.ideas.add(scope, body);
        } else if (request.method === "DELETE" && typeof body?.id === "string") ideas = await deps.ideas.remove(scope, body.id);
        else return Response.json({ error: "Demande invalide." }, { status: 400 });
      }
      return Response.json({ ideas }, { headers: { "Cache-Control": "private, no-store" } });
    } catch (error) {
      if (error instanceof AuthError) return Response.json({ error: "Connectez-vous pour retrouver vos idées." }, { status: 401 });
      if (error instanceof SyntaxError) return Response.json({ error: "Demande invalide." }, { status: 400 });
      if (error instanceof IdeaLimitError) return Response.json({ error: "Ce projet contient déjà 20 idées. Retirez-en une pour en ajouter une autre." }, { status: 409 });
      return Response.json({ error: "Impossible d’enregistrer ou de charger vos idées. Réessayez." }, { status: 500 });
    }
  };
}
