import { requireUser } from "@/lib/auth/session";
import { projectStore } from "@/lib/projects/project-store";
import { projectDocumentFileStore } from "@/lib/projects/project-document-store";
import { createDeleteDocumentHandler } from "@/lib/projects/project-document-handler";
import { pageNumberOf, renderPdfPage } from "@/lib/projects/pdf-pages";

export const DELETE = createDeleteDocumentHandler({
  requireUser,
  getProject: (id, userId) => projectStore.getForUser(id, userId),
  saveDocuments: (id, userId, documents) => projectStore.saveDocumentsIfOwned(id, userId, documents),
  removeFile: projectDocumentFileStore.remove,
});

/** Le contenu d'un document, pour l'aperçu et pour l'analyse. Toujours filtré par propriétaire.
 *
 *  `?page=N` renvoie CETTE page d'une liasse PDF, rendue en PNG (ticket « PDF VECTORIEL ») : c'est
 *  le fond du viewer de contrôle 2D. Sans le paramètre, le fichier est servi tel quel — comportement
 *  historique inchangé. Un document logique issu d'une page pointe vers le fichier d'origine
 *  (`sourceDocumentId`) : c'est celui-là qu'il faut lire. */
export async function GET(request: Request, context: { params: Promise<{ id: string; documentId: string }> }) {
  const user = await requireUser().catch(() => null);
  if (!user) return Response.json({ error: "Authentification requise.", code: "UNAUTHENTICATED" }, { status: 401 });
  const { id, documentId } = await context.params;
  const project = await projectStore.getForUser(id, user.userId);
  const document = project?.documents.find((entry) => entry.id === documentId);
  if (!project || !document) return Response.json({ error: "Document introuvable.", code: "DOCUMENT_NOT_FOUND" }, { status: 404 });
  const fileId = document.sourceDocumentId ?? document.id;
  const bytes = await projectDocumentFileStore.get({ userId: user.userId, projectId: id, documentId: fileId });
  if (!bytes) return Response.json({ error: "Fichier introuvable.", code: "DOCUMENT_FILE_MISSING" }, { status: 404 });

  const requested = new URL(request.url).searchParams.get("page");
  const page = requested === null ? pageNumberOf(document.viewId) : Number(requested);
  if (page !== null && Number.isInteger(page) && page > 0 && document.mimeType === "application/pdf") {
    try {
      const rendered = await renderPdfPage(new Uint8Array(bytes).buffer as ArrayBuffer, page);
      return new Response(new Uint8Array(rendered.bytes), { headers: { "Content-Type": "image/png", "Cache-Control": "private, max-age=300" } });
    } catch {
      // Page illisible : on retombe sur le fichier entier plutôt que sur une erreur — l'aperçu
      // dégrade, il ne casse pas.
    }
  }
  return new Response(new Uint8Array(bytes), { headers: { "Content-Type": document.mimeType, "Cache-Control": "private, max-age=300" } });
}
