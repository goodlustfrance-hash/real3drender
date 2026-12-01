import { requireUser } from "@/lib/auth/session";
import { projectStore } from "@/lib/projects/project-store";
import { projectDocumentFileStore } from "@/lib/projects/project-document-store";
import { createDeleteDocumentHandler } from "@/lib/projects/project-document-handler";
import { pageNumberOf, renderPdfPage } from "@/lib/projects/pdf-pages";
import { isCADFile } from "@/lib/cad/cad-registry";
import { rasterizeCadView } from "@/lib/cad/cad-view-raster";
import { CAD_BACKGROUND_RASTER, readCadTrace } from "@/lib/plan-trace/cad-trace";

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

  // `?image=1` sur une planche CAO (DWG, DXF) : la vue dessinée en PNG, pour servir de fond à
  // l'éditeur de tracé. Les en-têtes disent ce que l'image représente en vrai (largeur et hauteur
  // entières, en mètres) quand les unités du fichier sont connues : le fond arrive déjà à l'échelle.
  const origin = project.documents.find((entry) => entry.id === fileId) ?? document;
  // `?murs=1` sur une planche CAO : les murs, portes et fenêtres MESURÉS dans le fichier, dans le
  // repère de l'image ci-dessous — l'éditeur de tracé les pose sur le fond (lecture locale, gratuite).
  if (new URL(request.url).searchParams.get("murs") === "1" && isCADFile({ filename: origin.filename, mimeType: origin.mimeType })) {
    try {
      const reading = await readCadTrace({ bytes: new Uint8Array(bytes).buffer as ArrayBuffer, filename: origin.filename, mimeType: origin.mimeType, ...(document.viewId ? { viewId: document.viewId } : {}) });
      if (!reading) return Response.json({ error: "Ce fichier ne permet pas de mesurer les murs (unités inconnues ou dessin vide).", code: "CAD_WALLS_UNAVAILABLE" }, { status: 422 });
      return Response.json(reading, { headers: { "Cache-Control": "private, max-age=600" } });
    } catch {
      return Response.json({ error: "Les murs de ce fichier n’ont pas pu être lus.", code: "CAD_WALLS_UNREADABLE" }, { status: 422 });
    }
  }
  if (new URL(request.url).searchParams.get("image") === "1" && isCADFile({ filename: origin.filename, mimeType: origin.mimeType })) {
    try {
      let extent: { widthM: number; heightM: number } | null = null;
      const drawn = await rasterizeCadView({ bytes: new Uint8Array(bytes).buffer as ArrayBuffer, filename: origin.filename, mimeType: origin.mimeType, ...(document.viewId ? { viewId: document.viewId } : {}) },
        { ...CAD_BACKGROUND_RASTER, onExtent: (value) => { extent = value; } });
      if (!drawn) return Response.json({ error: "Cette vue ne contient aucun trait à afficher.", code: "CAD_VIEW_EMPTY" }, { status: 422 });
      const size = extent as { widthM: number; heightM: number } | null;
      return new Response(new Uint8Array(drawn.bytes), { headers: { "Content-Type": "image/png", "Cache-Control": "private, max-age=3600",
        ...(size ? { "X-Extent-Width-M": size.widthM.toFixed(4), "X-Extent-Height-M": size.heightM.toFixed(4) } : {}) } });
    } catch {
      return Response.json({ error: "Ce fichier CAO n’a pas pu être dessiné.", code: "CAD_VIEW_UNREADABLE" }, { status: 422 });
    }
  }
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
