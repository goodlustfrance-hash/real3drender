import { join } from "node:path";
import { requireUser } from "../auth/session.ts";
import { projectStore } from "./project-store.ts";
import { projectDocumentFileStore } from "./project-document-store.ts";
import { createRebuildProjectHandler } from "./project-rebuild-handler.ts";
import { PlanAnalysisService } from "../plan-analysis-service.ts";
import { describePlanAnalysisKeySource } from "../plan-analysis-provider.ts";
import { getDocumentReadingProvider } from "../architecture/section-reading-provider.ts";
import { isCADFile, readCADDocument } from "../cad/cad-registry.ts";
import { canonicalToProjectPlan } from "../cad/canonical-to-plan.ts";
import { detectCADViews } from "../cad/cad-views.ts";
import { buildingFromCadDocument, cadLevelPlan } from "../cad/cad-building.ts";
import { rasterizeCadView, type CadViewInput } from "../cad/cad-view-raster.ts";
import type { DocumentReadingInput } from "../architecture/section-reading-provider.ts";
import { readRasterImagePlan, readVectorPlanPage, VectorPlanError } from "../plan-import/pdf-vector-plan.ts";
import { createReadingPool, startNodeWorker, type ReadingPool } from "../reading-worker/pool.ts";
import { READING_OPERATIONS, reviveFailure, type PdfPageInput, type ReadingOperation } from "../reading-worker/operations.ts";
import { understandRasterPage } from "../plan-import/raster-understanding.ts";
import { readPdfPages } from "./pdf-page-reading.ts";
import { createRebuildPreflightHandler, createRebuildPreflightStartHandler, type RebuildPreflightAnswer } from "./rebuild-preflight-handler.ts";
import { createPreflightChecks, type PreflightChecks } from "./rebuild-preflight-checks.ts";
import { createPageReadingMemo, keptImagePlanReader, keptPdfPageReader, type PageReadingMemo } from "./page-reading-memo.ts";
import { enrichMeasuredPlan, ENRICHMENT_MARKER_NOTE } from "./measured-plan-enrichment.ts";
import { annotateEnrichmentImage, cadDrawingImage, pdfPageImage, pdfPageScale } from "./enrichment-image.ts";
import { renderPdfPage } from "./pdf-pages.ts";

// Reconstruction multi-étages : le pipeline d'analyse existant est appelé UNE FOIS PAR PLAN DE
// NIVEAU, puis les résultats sont recollés en un seul bâtiment (voir multi-level-plan.ts).
const service = new PlanAnalysisService();

// Les coupes et les façades contraignent le Z (ticket « COUPES / FAÇADES »). Le fournisseur est
// résolu à CHAQUE requête, jamais au chargement du module : une clé configurée depuis l'admin doit
// prendre effet sans redémarrage. Absent -> les deux dépendances restent undefined et la
// reconstruction se comporte exactement comme avant ce ticket.
// CACHE DES LECTURES IA DE COUPE/FAÇADE : un modèle de vision n'est pas déterministe — deux
// reconstructions du même dossier pouvaient lire deux hauteurs différentes (mesuré : une coupe
// lue à 4,05 m puis 3,20 m au rejeu, perdant le niveau toiture entier). Chaque lecture est
// mise en cache par SHA des octets + page + kind : le dossier relit TOUJOURS la même cote, et
// une planche déjà lue n'est jamais refacturée.
const readingCache = async <T>(kind: "section" | "elevation", input: DocumentReadingInput, read: () => Promise<T>): Promise<T> => {
  const { createHash } = await import("node:crypto");
  const { readFile, mkdir, writeFile } = await import("node:fs/promises");
  const { join } = await import("node:path");
  const key = createHash("sha256").update(new Uint8Array(input.bytes)).update(`:${kind}:${input.page ?? 1}:${input.documentId}`).digest("hex");
  const dir = process.env.PDF_PRIMITIVES_CACHE_DIR ?? join(process.cwd(), "data", "vision-understanding");
  const file = join(dir, `reading-${key}.json`);
  try { return JSON.parse(await readFile(file, "utf8")) as T; } catch { /* pas encore lue */ }
  const result = await read();
  await mkdir(dir, { recursive: true });
  await writeFile(file, JSON.stringify(result));
  return result;
};
const readSection = (input: DocumentReadingInput) => {
  const provider = getDocumentReadingProvider(input.userId);
  if (!provider) throw new Error("DOCUMENT_READING_PROVIDER_NOT_CONFIGURED");
  return readingCache("section", input, () => provider.readSection(input));
};
const readElevation = (input: DocumentReadingInput) => {
  const provider = getDocumentReadingProvider(input.userId);
  if (!provider) throw new Error("DOCUMENT_READING_PROVIDER_NOT_CONFIGURED");
  return readingCache("elevation", input, () => provider.readElevation(input));
};

// Un DXF/DWG déposé dans un dossier multi-plans suit EXACTEMENT le même parcours que les autres
// documents (classification, empilement, coupes) — seule sa lecture change : géométrie exacte lue
// localement plutôt qu'analyse d'image par un modèle.
// La vue d'une planche multi-dessins : voir cad-view-raster.ts.
const readCad = async (input: { bytes: ArrayBuffer; filename: string; mimeType: string; viewId?: string }) => {
  if (input.viewId) {
    // UNE VUE CONFIRMÉE D'UNE PLANCHE : la même conversion que la lecture du fichier entier — murs
    // et baies, plus les toits que son plan d'étage dessine et, au rez-de-chaussée, le site autour.
    const document = await readCADDocument(input);
    const views = detectCADViews(document);
    const view = views.find((candidate) => candidate.id === input.viewId);
    if (!view) return canonicalToProjectPlan(document, { filename: input.filename, mimeType: input.mimeType }).plan;
    const floors = views.filter((candidate) => candidate.role === "floor_plan" && typeof candidate.level === "number" && !candidate.duplicateOf).map((candidate) => candidate.level as number);
    const groundLevel = floors.includes(0) ? 0 : floors.length ? Math.min(...floors) : null;
    const level = typeof view.level === "number" ? view.level : null;
    return cadLevelPlan(document, view, { views, ground: groundLevel !== null && level === groundLevel, roofs: groundLevel !== null && level !== null && level > groundLevel, source: { filename: input.filename, mimeType: input.mimeType } }).plan;
  }
  // LE FICHIER ENTIER : ses dessins sont identifiés, ses copies écartées, ses niveaux empilés — ou,
  // si le rôle des plans n'est pas sûr, RegionConfirmationRequired est levée et l'utilisateur
  // confirme. Jamais toutes les lignes du fichier extrudées ensemble.
  const document = await readCADDocument(input);
  return buildingFromCadDocument(document, { filename: input.filename, mimeType: input.mimeType }).plan;
};

const rasterizeCad = (input: CadViewInput) => rasterizeCadView(input);

// LES LECTURES LOCALES D'UNE PAGE, GARDÉES LE TEMPS D'ALLER DE LA VÉRIFICATION À LA RECONSTRUCTION
// (voir page-reading-memo.ts) : la même page, avec les mêmes options, n'est lue qu'une fois. Seul
// un refus qui est un CONSTAT sur la page (VectorPlanError) est gardé ; une panne ne l'est jamais.
const readingRegistry = globalThis as { __real3dPageReadings?: PageReadingMemo };
const pageReadings = (readingRegistry.__real3dPageReadings ??= createPageReadingMemo({ keepRefusal: (error) => error instanceof VectorPlanError }));

// LIRE UN PLAN EST UN CALCUL, ET IL NE SE FAIT PAS DANS LE PROCESSUS QUI SERT LE SITE (voir
// reading-worker/pool.ts — mesuré : le site entier figé plus de 90 s pendant la lecture d'un
// dossier). Chaque lecture part dans le processus de lecture ; la même lecture, sur place, ne sert
// que s'il ne peut pas démarrer.
const READING_ENTRY = process.env.READING_WORKER_ENTRY || join(process.cwd(), "src", "lib", "reading-worker", "entry.ts");
const poolRegistry = globalThis as { __real3dReadingPool?: ReadingPool };
const readingPool = (poolRegistry.__real3dReadingPool ??= createReadingPool({ start: () => startNodeWorker(READING_ENTRY), revive: reviveFailure, log: (message) => console.warn(message) }));
const offSite = <Input, Result>(operation: ReadingOperation, read: (input: Input) => Promise<Result>) =>
  (input: Input): Promise<Result> => readingPool.run(operation, input, () => read(input));
const readImagePlanOffSite = offSite("image-plan", READING_OPERATIONS["image-plan"]);
const readImageEvidence = offSite("image-evidence", READING_OPERATIONS["image-evidence"]);
const readPageMarks = offSite("page-marks", READING_OPERATIONS["page-marks"]);
const readSitePlan = offSite("site-plan", READING_OPERATIONS["site-plan"]);
const readFacadeFinishes = offSite("facade-finishes", READING_OPERATIONS["facade-finishes"]);
const readFacadeScreens = offSite("facade-screens", READING_OPERATIONS["facade-screens"]);

const readPdfVectorPage = keptPdfPageReader(pageReadings, (input: PdfPageInput & { understand?: Parameters<typeof readVectorPlanPage>[0]["understand"] }) => {
  // La compréhension visuelle ne voyage pas : le lecteur la DEMANDE, et c'est ici — où vivent la
  // session et l'accord de l'utilisateur — qu'elle est faite.
  const { understand, ...page } = input;
  return readingPool.run("pdf-page", page, () => READING_OPERATIONS["pdf-page"](page, understand), understand);
});
const readRasterImage = keptImagePlanReader(pageReadings, (input: Parameters<typeof readRasterImagePlan>[0]) =>
  // Une image déjà décodée par l'appelant ne se confie pas à un autre processus : elle est lue ici.
  input.loaded ? readRasterImagePlan(input) : readImagePlanOffSite(input));

// LE CÂBLAGE VIT ICI, PAS DANS LA ROUTE (ticket « CRÉER MON BÂTIMENT 3D NE FAIT RIEN »). La même
// reconstruction est appelée par DEUX chemins : la route synchrone historique, et le job de fond qui
// rend la main tout de suite. Importer un fichier de route depuis un autre fichier de route faisait
// entrer le bundler dans un chemin de résolution différent et cassait la compilation sur les modules
// natifs (@napi-rs/canvas) ; le traitement est donc défini une seule fois, ici, en dehors de app/.
export const rebuildProject = createRebuildProjectHandler({
  requireUser,
  getProject: (id, userId) => projectStore.getForUser(id, userId),
  getFile: projectDocumentFileStore.get,
  analyze: (file, page, userId) => service.analyze({ file, ...(page ? { page } : {}), ...(userId ? { userId } : {}) }),
  // Un plan IMAGE : géométrie lue sur le dessin, IA limitée à nommer et classer (ticket « FIDÉLITÉ
  // AU PLAN SOURCE »). Les preuves de l'image jugent aussi une géométrie proposée par l'analyse.
  readRasterImage: async (input) => (await readRasterImage(input)).plan,
  rasterEvidence: readImageEvidence,
  enrichPlan: ({ file, plan, userId }) => service.enrich({ file, plan, ...(userId ? { userId } : {}) }),
  // Une page qui ne se lit pas comme un PDF (pas d'échelle, scan sans traits) est lue comme une image.
  readPdfVector: async (input) => (await readPdfVectorPage(input)).plan,
  // Compréhension visuelle des pages scannées : candidats sémantiques mesurés par le CV. Sans
  // fournisseur configuré, understandRasterPage renvoie null et le pipeline reste CV seul.
  understandPage: (input) => understandRasterPage(input),
  // Repérages menuiserie, altitudes de façade, hauteurs sous plafond : lus dans le texte du PDF,
  // sans aucun appel payant (ticket « MENUISERIES + FAÇADES + COUPES + HSP »).
  readPageMarks,
  // Le plan de masse : piscine, terrasses, cheminements, plantations. Page vectorielle, lue
  // localement, sans aucun appel payant (ticket « PLAN DE MASSE / AMÉNAGEMENT »).
  readSitePlan,
  // Les matières écrites sur les façades : couleur, bois, pierre — lues localement, sans appel payant.
  readFacadeFinishes,
  readFacadeScreens,
  // L'IA QUALIFIE, ELLE NE MESURE PAS : sur demande explicite, elle nomme les pièces sans nom et
  // classe les ouvertures non identifiées d'un plan déjà mesuré, par repère posé sur le dessin.
  enrichMeasuredPlan: async ({ plan, kind, bytes, pageNumber, userId }) => {
    const image = kind === "cad"
      ? await cadDrawingImage(plan)
      : pageNumber === null ? null : pdfPageImage(plan, await renderPdfPage(bytes, pageNumber, pdfPageScale(plan)));
    if (!image) return plan;
    const result = await enrichMeasuredPlan({
      plan, image, annotate: annotateEnrichmentImage,
      enrich: ({ png, plan: proxy }) => service.enrich({ file: new File([new Uint8Array(png)], "plan.png", { type: "image/png" }), plan: proxy, userId, markerNote: ENRICHMENT_MARKER_NOTE }),
    });
    console.log(JSON.stringify({ type: "measured_plan_enrichment", kind, asked: result.asked, named: result.named, classified: result.classified }));
    return result.plan;
  },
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
// LES VÉRIFICATIONS EN COURS vivent dans le processus serveur, une seule fois : le registre est
// accroché à `globalThis` pour que les deux verbes de la route (démarrer, suivre) le partagent même
// si le bundler instancie ce module plus d'une fois.
const preflightRegistry = globalThis as { __real3dPreflightChecks?: PreflightChecks<RebuildPreflightAnswer> };
const preflightChecks = (preflightRegistry.__real3dPreflightChecks ??= createPreflightChecks<RebuildPreflightAnswer>({ onFailure: (error) => console.error("[preflight] échec", error) }));

const preflightDeps: Parameters<typeof createRebuildPreflightStartHandler>[0] = {
  requireUser,
  getProject: (id, userId) => projectStore.getForUser(id, userId),
  getFile: projectDocumentFileStore.get,
  // La lecture vectorielle LÈVE quand la page n'est pas mesurable : c'est ce message — « Aucune
  // échelle lisible », « Échelle non confirmée » — qui devient la raison affichée à l'utilisateur.
  readPdfVector: (input) => readPdfVectorPage(input),
  readPageMarks,
  isCad: isCADFile,
  readRasterImage: (input) => readRasterImage(input),
  documentReadingConfigured: (userId) => getDocumentReadingProvider(userId) !== null,
  // Diagnostic sans secret : la MÊME résolution que l'analyse lancée par le job, pour ce propriétaire.
  analysisProvider: (userId) => describePlanAnalysisKeySource(userId),
  checks: preflightChecks,
};

/** Suivi d'une vérification démarrée (`?check=…`), ou vérification directe sans ce paramètre. */
export const rebuildPreflight = createRebuildPreflightHandler(preflightDeps);
/** Démarre la vérification en tâche de fond et rend la main tout de suite. */
export const rebuildPreflightStart = createRebuildPreflightStartHandler(preflightDeps);
