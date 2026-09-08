import { renderPdfPage } from "./projects/pdf-pages.ts";

// PRÉPARATION D'UN DOCUMENT POUR LECTURE (vision, DAT, coupes/façades).
//
// Une image part telle quelle ; un PDF est rendu en image. Ce qui a changé avec le ticket
// « PDF MULTIPAGE » : la page rendue n'est plus systématiquement la page 1.
//
// L'ancienne fonction s'appelait `prepareFirstPage` et c'était exactement le défaut : sur une liasse
// d'architecte, la page 1 est une page de garde. Les trois liasses Villa Mimoun en sont l'illustration
// — deux d'entre elles commencent par une couverture SANS AUCUN TEXTE, et c'est elle qui était
// envoyée à l'analyse, d'où « Aucun plan de niveau n'a pu être analysé » alors que le RDC et l'étage
// étaient pages 3 et 4 du même fichier.
//
// Désormais, le document porte SA page : un document logique issu d'une liasse sait de quelle page il
// vient (voir document-views-handler.ts, viewId « p3 »), et c'est celle-là qui est rendue. Sans page
// précisée, le comportement reste l'ancien — un PDF d'une seule page n'a rien à choisir.
export interface PlanDocument {
  bytes: ArrayBuffer;
  mimeType: string;
  filename: string;
  /** Page à rendre pour un PDF (1 par défaut). Ignorée pour une image. */
  page?: number;
}
export interface VisionDocument {
  bytes: ArrayBuffer;
  mimeType: string;
  filename: string;
  page: number;
  sourceFilename: string;
  sourceMimeType: string;
  /** `true` uniquement quand un PDF multipage a été réduit à sa page 1 FAUTE de page précisée :
   *  c'est le cas qu'il faut pouvoir signaler, pas le fait d'avoir rendu un PDF. */
  pdfFirstPageOnly: boolean;
}

export async function prepareDocumentPage(document: PlanDocument): Promise<VisionDocument> {
  if (document.mimeType !== "application/pdf") {
    return { bytes: document.bytes, mimeType: document.mimeType, filename: document.filename, page: 1, sourceFilename: document.filename, sourceMimeType: document.mimeType, pdfFirstPageOnly: false };
  }
  const requested = Number.isInteger(document.page) && (document.page as number) > 0 ? (document.page as number) : 1;
  const rendered = await renderPdfPage(document.bytes, requested);
  return {
    bytes: rendered.bytes,
    mimeType: "image/png",
    filename: `${document.filename}-page-${requested}.png`,
    page: requested,
    sourceFilename: document.filename,
    sourceMimeType: document.mimeType,
    // Une page CHOISIE n'est pas une troncature : ne l'annoncer que quand personne n'a choisi.
    pdfFirstPageOnly: document.page === undefined,
  };
}
