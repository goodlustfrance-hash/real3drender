import sharp from "sharp";
import { AuthError } from "../auth/errors.ts";
import type { AuthenticatedUser } from "../auth/users.ts";
import { ProjectNotFoundError, ProjectPhotoConflictError, type ProjectStore } from "../projects/project-store.ts";
import { STORAGE_QUOTA_BYTES } from "../quota/quota-store.ts";

export function createPhotoSourceHandler(deps: {
  requireUser: () => Promise<AuthenticatedUser>;
  projects: Pick<ProjectStore, "getForUser" | "savePhotoSourceIfOwned">;
  getStorageBytes: (userId: string) => Promise<number>;
}) {
  return async (request: Request, context: { params: Promise<{ id: string }> }) => {
    try {
      const user = await deps.requireUser(), { id } = await context.params;
      const project = await deps.projects.getForUser(id, user.userId);
      if (!project) return Response.json({ error: "Projet introuvable." }, { status: 404 });
      if (project.sourceType !== "photo") return Response.json({ error: "Ce projet n'est pas un projet photo." }, { status: 400 });
      const body = await request.json().catch(() => null);
      const photo = typeof body?.photo === "string" ? body.photo : "";
      const match = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/]+=*)$/.exec(photo);
      if (!match || match[2].length * .75 > 20 * 1024 * 1024) return Response.json({ error: "Choisissez une photo JPG, PNG ou WebP de moins de 20 MB." }, { status: 400 });
      let normalized: string;
      try {
        const buffer = await sharp(Buffer.from(match[2], "base64"), { limitInputPixels: 40_000_000 }).rotate().resize({ width: 2048, height: 2048, fit: "inside", withoutEnlargement: true }).flatten({ background: "white" }).jpeg({ quality: 94 }).toBuffer();
        normalized = `data:image/jpeg;base64,${buffer.toString("base64")}`;
      } catch { return Response.json({ error: "Cette photo est illisible ou trop grande. Exportez-la en JPG puis réimportez-la." }, { status: 400 }); }
      if ((await deps.getStorageBytes(user.userId)) + normalized.length >= STORAGE_QUOTA_BYTES) return Response.json({ error: "Votre espace de stockage est plein. Libérez de l'espace avant d'importer cette photo." }, { status: 413 });
      const saved = await deps.projects.savePhotoSourceIfOwned(id, user.userId, normalized);
      return Response.json({ saved: true, photo: saved.photo });
    } catch (error) {
      if (error instanceof AuthError) return Response.json({ error: "Connectez-vous pour enregistrer votre photo." }, { status: 401 });
      if (error instanceof ProjectNotFoundError) return Response.json({ error: "Projet introuvable." }, { status: 404 });
      if (error instanceof ProjectPhotoConflictError) return Response.json({ error: error.message }, { status: 409 });
      return Response.json({ error: "La photo n'a pas pu être enregistrée. Réessayez l'import." }, { status: 500 });
    }
  };
}
