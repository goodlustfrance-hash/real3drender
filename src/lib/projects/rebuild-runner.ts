import { requireUser } from "../auth/session.ts";
import { projectStore } from "./project-store.ts";
import { projectDocumentFileStore } from "./project-document-store.ts";
import { createRebuildProjectHandler } from "./project-rebuild-handler.ts";
import { PlanAnalysisService } from "../plan-analysis-service.ts";
import { getDocumentReadingProvider } from "../architecture/section-reading-provider.ts";
import { isCADFile, readCADDocument } from "../cad/cad-registry.ts";
import { canonicalToProjectPlan } from "../cad/canonical-to-plan.ts";
import { detectCADViews, extractCADView } from "../cad/cad-views.ts";
import { rasterizeCanonicalDocument } from "../cad/cad-raster.ts";
import type { DocumentReadingInput } from "../architecture/section-reading-provider.ts";
import { readVectorPlanPage } from "../plan-import/pdf-vector-plan.ts";
import { understandRasterPage } from "../plan-import/raster-understanding.ts";
import { readSitePlanPage } from "../plan-import/pdf-site-reader.ts";
import { readPageEnrichment } from "../architecture/dossier-marks-reader.ts";
import { readPdfPages } from "./pdf-page-reading.ts";
import { createRebuildPreflightHandler } from "./rebuild-preflight-handler.ts";

// Reconstruction multi-étages : le pipeline d'analyse existant est appelé UNE FOIS PAR PLAN DE
// NIVEAU, puis les résultats sont recollés en un seul bâtiment (voir multi-level-plan.ts).
const service = new PlanAnalysisService();

// Les coupes et les façades contraignent le Z (ticket « COUPES / FAÇADES »). Le fournisseur est
// résolu à CHAQUE requête, jamais au chargement du module : une clé configurée depuis l'admin doit
// prendre effet sans redémarrage. Absent -> les deux dépendances restent undefined et la
// reconstruction se comporte exactement comme avant ce ticket.
const readSection = (input: DocumentReadingInput) => {
  const provider = getDocumentReadingProvider();
  if (!provider) throw new Error("DOCUMENT_READING_PROVIDER_NOT_CONFIGURED");
  return provider.readSection(input);
};
const readElevation = (input: DocumentReadingInput) => {
  const provider = getDocumentReadingProvider();
  if (!provider) throw new Error("DOCUMENT_READING_PROVIDER_NOT_CONFIGURED");
  return provider.readElevation(input);
};

// Un DXF/DWG déposé dans un dossier multi-plans suit EXACTEMENT le même parcours que les autres
// documents (classification, empilement, coupes) — seule sa lecture change : géométrie exacte lue
// localement plutôt qu'analyse d'image par un modèle.
// Quand le document est une VUE d'une planche multi-dessins, seule cette vue est convertie : c'est
// ce qui empêche un DWG portant RDC + étage + façade de devenir un seul plan mélangé.
const canonicalFor = async (input: { bytes: ArrayBuffer; filename: string; mimeType: string; viewId?: string }) => {
  const document = await readCADDocument(input);
  if (!input.viewId) return document;
  const view = detectCADViews(document).find((candidate) => candidate.id === input.viewId);
  // Vue introuvable (fichier remplacé depuis la sélection) : on préfère la planche entière à un
  // échec silencieux, et l'avertissement de conversion dira ce qui a été lu.
  return view ? extractCADView(document, view) : document;
};

const readCad = async (input: { bytes: ArrayBuffer; filename: string; mimeType: string; viewId?: string }) => {
  const document = await canonicalFor(input);
  return canonicalToProjectPlan(document, { filename: input.filename, mimeType: input.mimeType }).plan;
};

const rasterizeCad = async (input: { bytes: ArrayBuffer; filename: string; mimeType: string; viewId?: string }) => {
  const document = await canonicalFor(input);
  const png = await rasterizeCanonicalDocument(document);
  return png === null ? null : { bytes: png, mimeType: "image/png" };
};

// LE CÂBLAGE VIT ICI, PAS DANS LA ROUTE (ticket « CRÉER MON BÂTIMENT 3D NE FAIT RIEN »). La même
// reconstruction est appelée par DEUX chemins : la route synchrone historique, et le job de fond qui
// rend la main tout de suite. Importer un fichier de route depuis un autre fichier de route faisait
// entrer le bundler dans un chemin de résolution différent et cassait la compilation sur les modules
// natifs (@napi-rs/canvas) ; le traitement est donc défini une seule fois, ici, en dehors de app/.
export const rebuildProject = createRebuildProjectHandler({
  requireUser,
  getProject: (id, userId) => projectStore.getForUser(id, userId),
  getFile: projectDocumentFileStore.get,
  analyze: (file, page) => service.analyze({ file, ...(page ? { page } : {}) }),
  readPdfVector: async (input) => (await readVectorPlanPage(input)).plan,
  // Compréhension visuelle des pages scannées : candidats sémantiques mesurés par le CV. Sans
  // fournisseur configuré, understandRasterPage renvoie null et le pipeline reste CV seul.
  understandPage: (input) => understandRasterPage(input),
  // Repérages menuiserie, altitudes de façade, hauteurs sous plafond : lus dans le texte du PDF,
  // sans aucun appel payant (ticket « MENUISERIES + FAÇADES + COUPES + HSP »).
  readPageMarks: readPageEnrichment,
  // Le plan de masse : piscine, terrasses, cheminements, plantations. Page vectorielle, lue
  // localement, sans aucun appel payant (ticket « PLAN DE MASSE / AMÉNAGEMENT »).
  readSitePlan: readSitePlanPage,
  // Les pages d'une liasse, lues comme à l'import : c'est ce qui permet de RATTACHER une page utile
  // absente du dossier plutôt que de demander de réimporter le PDF (ticket « PAGES MENUISERIE
  // DÉTECTÉES MAIS ABSENTES DU PROJET »).
  listPdfPages: async (bytes) => (await readPdfPages(Buffer.from(bytes))).pages.map((page) => ({ pageId: page.pageId, pageNumber: page.pageNumber, classification: page.classification })),
  savePlan: (id, userId, plan) => projectStore.savePlanIfOwned(id, userId, plan),
  saveDocuments: (id, userId, documents) => projectStore.saveDocumentsIfOwned(id, userId, documents),
  readCad,
  rasterizeCad,
  isCad: isCADFile,
  readSection,
  readElevation,
  saveArchitecture: (id, userId, architecture) => projectStore.saveArchitectureIfOwned(id, userId, architecture),
});

// CE QUE LE CLIC VA COÛTER, AVANT LE CLIC (ticket « STUDIO : RELANCER LA RECONSTRUCTION DU
// DOSSIER », point 5). Mêmes lectures locales que la reconstruction, câblées ici pour la même
// raison qu'elle : un fichier de route ne doit pas en importer un autre.
export const rebuildPreflight = createRebuildPreflightHandler({
  requireUser,
  getProject: (id, userId) => projectStore.getForUser(id, userId),
  getFile: projectDocumentFileStore.get,
  // La lecture vectorielle LÈVE quand la page n'est pas mesurable : c'est ce message — « Aucune
  // échelle lisible », « Échelle non confirmée » — qui devient la raison affichée à l'utilisateur.
  readPdfVector: (input) => readVectorPlanPage(input),
  readPageMarks: readPageEnrichment,
  isCad: isCADFile,
  documentReadingConfigured: () => getDocumentReadingProvider() !== null,
});
