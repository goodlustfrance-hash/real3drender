import type { ArchitectureAnalysis } from "../architecture/architecture-analysis.ts";
import { NORMALIZABLE_RASTER_TYPES } from "../plan-import/raster-normalization.ts";
import { svgImportAdapter } from "../plan-import/svg-import-adapter.ts";
import { validatedSectionReading } from "../architecture/validated-section-reading.ts";
// CE QU'UNE RECONSTRUCTION VA RÉELLEMENT COÛTER, AVANT DE LA LANCER (ticket « STUDIO : RELANCER LA
// RECONSTRUCTION DU DOSSIER », point 5).
//
// MESURÉ sur le dossier Villa Mimoun : la dernière reconstruction a déclenché UN appel Gemini
// payant. Personne ne l'avait demandé et rien ne l'avait annoncé. La cause n'est pas un bug : le
// « Plan Terrasse » est la seule page dont le lecteur vectoriel refuse l'échelle, et le pipeline
// bascule alors sur l'analyse d'image — exactement ce qu'il doit faire, mais en silence.
//
// Ce module refait, SANS RIEN APPELER DE PAYANT, la seule décision qui déclenche une dépense :
//
//   plan de niveau      CAD -> gratuit ; page PDF mesurable -> gratuit ; sinon -> ANALYSE D'IMAGE
//   coupe / façade      cotes d'altitude lisibles dans le texte -> gratuit ; sinon -> LECTURE IA
//   menuiseries, HSP    texte du PDF -> toujours gratuit
//
// Il utilise les mêmes lectures que la reconstruction (readVectorPlanPage, readPageEnrichment,
// associateAltitudes) : ce n'est pas une estimation, c'est la tentative réelle. Ce qu'il annonce est
// ce qui se produira.
//
// Il ne GARANTIT cependant rien à lui seul — c'est le rôle du drapeau `allowAi` porté par le job
// (voir project-rebuild-handler.ts) : une page rattachée pendant la reconstruction elle-même n'est
// pas visible ici, et si elle réclamait une analyse d'image, la reconstruction la REFUSERAIT et le
// dirait, plutôt que de la facturer sans prévenir.
import { documentSetReadiness, orderedFloorDocuments, type ProjectDocument } from "./project-document.ts";
import { pageNumberOf } from "./pdf-pages.ts";
import { levelKeyOf, DEFAULT_SLAB_M } from "../architecture/vertical-constraints.ts";
import { associateAltitudes, elevationLevelsOf, type AltitudeMark } from "../architecture/document-marks.ts";
import type { PageEnrichmentRead } from "../architecture/dossier-marks-reader.ts";
import type { PdfPageType } from "./pdf-page-classification.ts";

/** Une page dont la lecture gratuite a ÉCHOUÉ, et qui partirait donc vers un modèle payant. */
export interface RebuildAiNeed {
  documentId: string;
  /** Le nom que l'utilisateur reconnaît : le titre de la PAGE (« p.5 — Plan de maçonnerie —
   *  terrasse ») quand la page vient d'une liasse, le nom du fichier sinon. Sur un dossier réel,
   *  le nom de fichier seul désigne une liasse de neuf pages : il ne dit pas laquelle coûte. */
  label: string;
  filename: string;
  /** Ce que la page est, en français, pour pouvoir l'annoncer sans jargon. */
  role: "plan" | "coupe" | "façade";
  /** Pourquoi la lecture locale ne suffit pas — le message du lecteur, jamais une supposition. */
  reason: string;
}

export interface RebuildPreflight {
  /** Le dossier peut-il seulement être reconstruit ? Même règle que la reconstruction elle-même :
   *  répondre ici évite de lancer un job qui répondrait 409 deux secondes plus tard. */
  ready: boolean;
  reason?: string;
  /** Pages lues LOCALEMENT, sans aucun appel payant. */
  local: number;
  /** Pages qui exigeraient un appel payant. Vide = la reconstruction est entièrement gratuite. */
  needsAi: RebuildAiNeed[];
  /** Plans MESURÉS localement (page PDF tracée, planche CAO) que l'utilisateur PEUT, s'il le
   *  demande, faire qualifier par l'IA : noms des pièces, nature des ouvertures. Jamais fait
   *  d'office : c'est un appel payant de confort, pas une nécessité de lecture. */
  optionalAi?: RebuildAiNeed[];
}

export interface RebuildPreflightDeps {
  documents: ProjectDocument[];
  architecture?: ArchitectureAnalysis | null;
  getFile: (documentId: string) => Promise<ArrayBuffer | null>;
  /** La MÊME lecture vectorielle que la reconstruction. Elle LÈVE quand la page n'est pas
   *  mesurable : c'est son message qui devient la raison affichée. */
  readPdfVector?: (input: { bytes: ArrayBuffer; pageNumber: number; levelId: string; scaleDenominator?: number; masonryPageNumbers?: number[] }) => Promise<unknown>;
  /** La MÊME lecture de texte que la reconstruction : cotes d'altitude, repères, hauteurs. */
  readPageMarks?: (input: { bytes: ArrayBuffer; pageNumber: number; documentId: string; documentName: string; pageType?: PdfPageType }) => Promise<PageEnrichmentRead>;
  isCad?: (input: { filename: string; mimeType: string }) => boolean;
  /** La MÊME lecture d'un plan image que la reconstruction. Elle LÈVE quand l'image n'est pas mesurable. */
  readRasterImage?: (input: { bytes: ArrayBuffer; levelId: string; scaleDenominator?: number }) => Promise<unknown>;
  /** Un fournisseur de lecture de coupes/façades est-il configuré ? Sans lui, une page illisible
   *  n'est envoyée à personne : elle reste non exploitée, et ne coûte donc rien. */
  documentReadingConfigured: boolean;
  /** OÙ EN EST LA VÉRIFICATION, document par document. Appelé AVANT chaque lecture, avec le nombre de
   *  documents déjà lus et le nom de celui qui commence : c'est ce que l'écran montre pendant
   *  l'attente — jamais un pourcentage inventé. */
  onProgress?: (progress: RebuildPreflightProgress) => void;
}

/** Pause rendue au serveur entre deux documents, pour qu'il réponde aux suivis en attente. */
export const PROGRESS_YIELD_MS = 25;

export interface RebuildPreflightProgress {
  /** Documents déjà lus. */
  done: number;
  /** Documents que la vérification lit en tout. */
  total: number;
  /** Le document en cours de lecture, tel que l'utilisateur le reconnaît. */
  label: string;
}

/** La raison RÉELLE du refus. VectorPlanError porte le code dans `message` et la phrase lisible
 *  dans `detail` : c'est la phrase qu'il faut montrer, pas « SCALE_UNVERIFIED ». */
const reasonOf = (error: unknown): string => {
  const detail = (error as { detail?: unknown } | null)?.detail;
  if (typeof detail === "string" && detail.length > 0) return detail;
  return error instanceof Error && error.message.length > 0 ? error.message : "Page illisible localement.";
};

const labelOf = (document: ProjectDocument): string => document.viewName ?? document.filename;

export async function inspectRebuildAiUsage(deps: RebuildPreflightDeps): Promise<RebuildPreflight> {
  const readiness = documentSetReadiness(deps.documents);
  const needsAi: RebuildAiNeed[] = [];
  const optionalAi: RebuildAiNeed[] = [];
  const measured = (document: ProjectDocument) => optionalAi.push({ documentId: document.id, label: labelOf(document), filename: document.filename, role: "plan", reason: "Géométrie mesurée dans le fichier : sur demande, l'IA nomme les pièces sans nom et classe les ouvertures non identifiées, sans toucher à la géométrie." });
  let local = 0;

  // Une maquette BIM porte sa géométrie : elle est lue localement, intégralement, et court-circuite
  // le reste du dossier (voir project-rebuild-handler.ts).
  if (deps.documents.some((document) => document.type === "bim_model")) {
    return { ...readiness, local: 1, needsAi: [] };
  }

  const floors = orderedFloorDocuments(deps.documents);
  const levelKeys = floors.map((document) => levelKeyOf(document.level as Exclude<ProjectDocument["level"], null>));
  // Ce que la vérification va lire, compté d'avance : les plans de niveau, puis le texte des coupes
  // et des façades. Entre deux documents, la main est rendue au serveur — une lecture de plan
  // occupe le processeur plusieurs secondes, et le suivi de la vérification doit pouvoir répondre.
  const verticalPages = deps.readPageMarks && floors.length > 0 ? deps.documents.filter((document) => (document.type === "section" || document.type === "elevation") && document.mimeType === "application/pdf" && pageNumberOf(document.viewId) !== null) : [];
  const total = floors.length + verticalPages.length;
  let done = 0;
  const starting = async (document: ProjectDocument) => {
    deps.onProgress?.({ done, total, label: labelOf(document) });
    done += 1;
    // Le temps de répondre aux suivis en attente, AVANT la lecture qui va occuper le processeur :
    // l'écran affiche alors le document qui commence, pas celui qui vient de finir.
    if (deps.onProgress) await new Promise<void>((resolve) => setTimeout(resolve, PROGRESS_YIELD_MS));
  };

  for (const document of floors) {
    await starting(document);
    const origin = document.sourceDocumentId ? deps.documents.find(entry => entry.id === document.sourceDocumentId) ?? document : document;
    if (svgImportAdapter.supports(origin)) { local += 1; continue; }
    if (deps.isCad?.({ filename: origin.filename, mimeType: origin.mimeType })) { local += 1; measured(document); continue; }
    // UN PLAN IMAGE se lit sur son dessin, localement (ticket « FIDÉLITÉ AU PLAN SOURCE ») : l'appel
    // payant ne fait plus que nommer ses pièces et classer ses baies. S'il n'est pas mesurable,
    // l'analyse proposera une géométrie — et elle sera jugée sur le dessin, donc à confirmer.
    if (deps.readRasterImage && NORMALIZABLE_RASTER_TYPES.has(document.mimeType)) {
      const bytes = await deps.getFile(document.sourceDocumentId ?? document.id);
      if (!bytes) { local += 1; continue; }
      try {
        await deps.readRasterImage({ bytes, levelId: `level-${String(document.level)}`, ...(document.scaleDenominator ? { scaleDenominator: document.scaleDenominator } : {}) });
        local += 1;
        needsAi.push({ documentId: document.id, label: labelOf(document), filename: document.filename, role: "plan", reason: "Murs et ouvertures lus localement sur le dessin : une analyse IA nomme les pièces et classe les ouvertures, sans toucher à la géométrie." });
      } catch (error) {
        needsAi.push({ documentId: document.id, label: labelOf(document), filename: document.filename, role: "plan", reason: `${reasonOf(error)} Une analyse IA proposera une géométrie, qui restera à confirmer sur le dessin.` });
      }
      continue;
    }
    // Même règle que la reconstruction : un PDF sans découpage en pages se lit sur sa première page.
    const pageNumber = pageNumberOf(document.viewId) ?? (!document.viewId && document.mimeType === "application/pdf" ? 1 : null);
    if (!deps.readPdfVector || pageNumber === null || document.mimeType !== "application/pdf") {
      needsAi.push({ documentId: document.id, label: labelOf(document), filename: document.filename, role: "plan", reason: "Ce plan n'est pas une page PDF mesurable : seule une analyse d'image peut le lire." });
      continue;
    }
    const bytes = await deps.getFile(document.sourceDocumentId ?? document.id);
    // Fichier introuvable : la reconstruction marquera ce document en échec sans rien appeler.
    if (!bytes) { local += 1; continue; }
    try {
      // Même échelle que la reconstruction : sans cela, l'annonce refuserait une planche que la
      // reconstruction lit très bien depuis que l'utilisateur en a tranché l'échelle.
      // Et mêmes pages compagnes (repérage menuiserie du même PDF et du même niveau) : la page est
      // lue EXACTEMENT comme la reconstruction la lira — qui retrouve alors cette lecture au lieu de
      // la refaire (voir page-reading-memo.ts).
      const masonryPageNumbers = document.type === "floor_plan" ? deps.documents.filter((other) =>
        (other.sourceDocumentId ?? other.id) === (document.sourceDocumentId ?? document.id)
        && (other.pageType === "menuiserie_aluminium" || other.pageType === "menuiserie_schedule")
        && (other.level === null || other.level === document.level))
        .flatMap((other) => { const page = pageNumberOf(other.viewId); return page === null ? [] : [page]; }) : [];
      await deps.readPdfVector({ bytes, pageNumber, levelId: `level-${String(document.level)}`, ...(document.scaleDenominator ? { scaleDenominator: document.scaleDenominator } : {}), ...(masonryPageNumbers.length ? { masonryPageNumbers } : {}) });
      local += 1;
      measured(document);
    } catch (error) {
      needsAi.push({ documentId: document.id, label: labelOf(document), filename: document.filename, role: "plan", reason: reasonOf(error) });
    }
  }

  // --- Coupes et façades ---------------------------------------------------------------------
  //
  // Même ordre que la reconstruction : toutes les cotes écrites sont dépouillées D'ABORD, parce
  // qu'une altitude nommée « Niveau dalle » sur une façade qualifie la même altitude reportée sans
  // libellé sur une coupe. Sans ce report, une coupe partirait vers une lecture payante pour une
  // information déjà lue gratuitement.
  const vertical = deps.documents.filter((document) => document.type === "section" || document.type === "elevation");
  const marksByDocument = new Map<string, AltitudeMark[]>();
  if (deps.readPageMarks && floors.length > 0) {
    for (const document of vertical) {
      if (document.mimeType !== "application/pdf") continue;
      const page = pageNumberOf(document.viewId);
      if (page === null) continue;
      await starting(document);
      const bytes = await deps.getFile(document.sourceDocumentId ?? document.id);
      if (!bytes) continue;
      const read = await deps.readPageMarks({ bytes, pageNumber: page, documentId: document.id, documentName: document.filename, ...(document.pageType ? { pageType: document.pageType } : {}) }).catch(() => null);
      if (read && read.altitudes.length > 0) marksByDocument.set(document.id, read.altitudes);
    }
  }
  const knownSlabs = [...new Set([...marksByDocument.values()].flat().filter((mark) => mark.element === "slab").map((mark) => mark.altitude))];

  for (const document of vertical) {
    // Aucun niveau lisible : la reconstruction s'arrête avant les coupes, aucune n'est lue.
    if (floors.length === 0) break;
    const marks = marksByDocument.get(document.id);
    if (marks && elevationLevelsOf(associateAltitudes(marks, levelKeys, { knownSlabs }), DEFAULT_SLAB_M).length > 0) { local += 1; continue; }
    if (validatedSectionReading(deps.architecture, deps.documents, document, levelKeys)) { local += 1; continue; }
    if (!deps.documentReadingConfigured) continue;
    needsAi.push({
      documentId: document.id,
      label: labelOf(document),
      filename: document.filename,
      role: document.type === "section" ? "coupe" : "façade",
      reason: "Aucune cote d'altitude exploitable dans le texte de cette page : ses hauteurs ne peuvent être lues que par un modèle.",
    });
  }

  return { ...readiness, local, needsAi, ...(optionalAi.length > 0 ? { optionalAi } : {}) };
}
