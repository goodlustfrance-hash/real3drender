import { requireUser } from "@/lib/auth/session";
import { projectStore } from "@/lib/projects/project-store";
import { projectDocumentFileStore } from "@/lib/projects/project-document-store";
import { createListDocumentsHandler, createUploadDocumentsHandler, createUpdateDocumentsHandler } from "@/lib/projects/project-document-handler";
import { readPdfPages } from "@/lib/projects/pdf-page-reading";
import { randomUUID } from "node:crypto";

// Dossier de documents d'un projet (ticket « PATCH PRODUIT COMPLET », points 4 et 5). Ce fichier
// n'assemble que des implémentations réelles ; toute la logique vit dans le handler, testable sans
// serveur. L'identifiant utilisateur vient de la session, jamais de l'URL.
const deps = {
  requireUser,
  getProject: (id: string, userId: string) => projectStore.getForUser(id, userId),
  saveDocuments: (id: string, userId: string, documents: Parameters<typeof projectStore.saveDocumentsIfOwned>[2]) => projectStore.saveDocumentsIfOwned(id, userId, documents),
  putFile: projectDocumentFileStore.put,
  removeFile: projectDocumentFileStore.remove,
  newId: () => randomUUID().replace(/-/g, ""),
  now: () => new Date().toISOString(),
  // Compléter le dossier avec les pages utiles d'une liasse déjà déposée : le fichier est relu, ses
  // pages reclassées comme à l'import, et celles qui manquent sont rattachées une fois pour toutes.
  getFile: projectDocumentFileStore.get,
  // readPdfPages et non listPdfPages : une liasse SCANNÉE n'a pas de texte, et sans la lecture OCR
  // de son titre aucune de ses pages ne serait reconnue comme un plan de niveau — donc aucune ne
  // serait rattachée au dossier. Le cache par empreinte fait que ce chargement ne relit rien tant
  // que le fichier n'a pas changé.
  listPdfPages: async (bytes: ArrayBuffer) => (await readPdfPages(Buffer.from(bytes))).pages.map((page) => ({ pageId: page.pageId, pageNumber: page.pageNumber, classification: page.classification })),
};

export const GET = createListDocumentsHandler(deps);
export const POST = createUploadDocumentsHandler(deps);
export const PATCH = createUpdateDocumentsHandler(deps);
