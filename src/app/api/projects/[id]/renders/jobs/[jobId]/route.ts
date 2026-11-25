import { requireUser } from "../../../../../../../lib/auth/session.ts";
import { AuthError } from "../../../../../../../lib/auth/errors.ts";
import { projectStore } from "../../../../../../../lib/projects/project-store.ts";
import { renderEvidenceStore } from "../../../../../../../lib/render/render-store.ts";

/** Authenticated source/output/metrics download for shadow observation. */
export async function GET(_request: Request, context: { params: Promise<{ id: string; jobId: string }> }) {
  try {
    const user = await requireUser();
    const { id, jobId } = await context.params;
    if (!await projectStore.getForUser(id, user.userId)) return Response.json({ error: "Projet introuvable." }, { status: 404 });
    const evidence = await renderEvidenceStore.read({ userId: user.userId, projectId: id, jobId });
    return Response.json(evidence, { headers: { "Cache-Control": "private, no-store", "Content-Disposition": 'attachment; filename="render-real3drender-evidence.json"' } });
  } catch (error) {
    if (error instanceof AuthError) return Response.json({ error: "Authentification requise." }, { status: 401 });
    return Response.json({ error: "Preuve de rendu indisponible." }, { status: 404 });
  }
}
