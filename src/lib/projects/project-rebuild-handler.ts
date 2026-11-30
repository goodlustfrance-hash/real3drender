import { placeMarkedJoinery } from "../architecture/marked-joinery.ts";
import { createHash } from "node:crypto";
import { applyFacadeFinishes, type FacadeFinishNote } from "../architecture/facade-finish-reader.ts";
import type { DocumentaryReference, FacadeElement, SurfaceFinish } from "../architecture/documented-presentation.ts";
import { elementsFromPlanWorks } from "../architecture/plan-works-elements.ts";
import { placeFacadeScreens, type FacadeScreenReading } from "../architecture/facade-screens.ts";
import { openRoofOverTerraces } from "../plan-import/terrace-works.ts";
import { preserveArchitecturalLayers } from '../architecture/persistence.ts';
import { preserveRebuiltSite, SiteRebuildRegistrationError } from '../architecture/rebuild-site.ts';
import { elementsFromDocumentaryMentions } from "../architecture/element-parser.ts";
import { buildArchitecturalCompleteness, type ArchitecturalEvidence } from "../architecture/completeness.ts";
import { validatedSectionReading } from "../architecture/validated-section-reading.ts";
import { canonicalizeArchitecture } from "../architecture/canonical-architecture.ts";
// Reconstruction MULTI-ÉTAGES à partir du dossier (ticket « PATCH PRODUIT COMPLET », points 6 et 7).
//
// C'est ici que se joue la différence exigée par le point 28 : les documents ne sont pas analysés
// « chacun dans son coin » puis abandonnés. Chaque plan de niveau est bien analysé séparément — le
// pipeline existant sait lire UN plan, et il n'y a aucune raison de le refaire — mais les résultats
// sont ensuite RECOLLÉS en un seul bâtiment par assembleMultiLevelPlan, avec empilement vertical et
// recalage horizontal.
//
// Deux refus explicites, avant tout appel payant :
//   - dossier incertain (un document dont le niveau n'est pas tranché) -> 409, on ne devine pas ;
//   - deux documents sur le même niveau -> 409, deux étages ne peuvent pas occuper la même altitude.
import { AuthError } from "../auth/errors.ts";
import type { AuthenticatedUser } from "../auth/users.ts";
import type { ProjectPlan, SitePlan } from "../../types";
import { analysableDocuments, documentSetReadiness, orderedFloorDocuments, type ProjectDocument } from "./project-document.ts";
import { CadReconstructionRejected, RegionConfirmationRequired } from "../cad/cad-building.ts";
import { assembleMultiLevelPlan, levelDisplayName, planLevelContexts, type LevelSource } from "./multi-level-plan.ts";
import { openingsAgainstElevationsFindings, withReliability } from "./plan-plausibility.ts";
import { pageNumberOf } from "./pdf-pages.ts";
import { crossCheckVerticalConstraints, type ElevationReading, type SectionReading } from "../architecture/vertical-constraints.ts";
import { buildContributions, type ArchitectureAnalysis } from "../architecture/architecture-analysis.ts";
import type { DocumentReadingInput } from "../architecture/section-reading-provider.ts";
import { DEFAULT_SLAB_M } from "../architecture/vertical-constraints.ts";
import { associateAltitudes, dossierLintel, dossierRoof, elevationLevelsOf, DETERMINISTIC_CONFIDENCE, type AltitudeMark } from "../architecture/document-marks.ts";
import { mergeSchedules, type JoineryItem, type MenuiserieScheduleReading } from "../architecture/menuiserie-schedule.ts";
import { matchJoinery, type JoineryMatch, type PlanMark } from "../architecture/joinery-matching.ts";
import type { RasterUnderstanding } from "../plan-import/raster-understanding.ts";
import { facadeRowsOf, withBuildingExtents, matchFacadeConstraints, clipToBays, type LineOpenings } from "../plan-import/semantic-constraints.ts";
import { extractPdfRasterPage } from "../plan-import/pdf-raster-extract.ts";
import { applyJoinery, applyDocumentedBayGaps, accommodateDocumentedOpenings, buildCeilingZones, checkBeforeExtrusion, openingHeightsFromLintel, type LevelEnrichment } from "../architecture/plan-enrichment.ts";
import type { PageEnrichmentRead } from "../architecture/dossier-marks-reader.ts";
import { randomUUID } from "node:crypto";
import { reconcilePdfPages, type ReconcilablePage } from "./pdf-page-reconciliation.ts";
import type { Coordinate } from "../../types";
import type { RebuildStep } from "./rebuild-steps.ts";
import type { RebuildDocumentFailure } from "./rebuild-job.ts";
import { currentUserId } from "../auth/request-context.ts";
import { countCutOpenings } from "../3d/opening-cut-count.ts";
import { NORMALIZABLE_RASTER_TYPES } from "../plan-import/raster-normalization.ts";
import { harmonisedScaleFactors, type EstimatedLevelScale } from "./image-scale-harmony.ts";
import { svgImportAdapter } from "../plan-import/svg-import-adapter.ts";
import { resolveTracedRoofs, type FlatRoofLine } from '../architecture/traced-roofs.ts';
import type { RasterEvidence } from "../plan-import/raster-wall-mass.ts";
import { assessSourceFidelity, unverifiableFidelity, withSourceFidelity } from "../plan-import/source-fidelity.ts";
export type { RebuildStep } from "./rebuild-steps.ts";

/** Champs d'une cause d'échec qui peuvent quitter le serveur : des codes et des mesures. */
const FAILURE_DETAIL_KEYS = ["phase", "attempt", "strategy", "provider", "model", "durationMs", "timeoutMs", "httpStatus", "providerCode", "imageWidth", "imageHeight", "imageBytes"] as const;

/** La cause RÉELLE d'une lecture de plan échouée. Une PlanAnalysisError porte son code métier et
 *  le détail de la requête ; une autre erreur ne donne que son code technique s'il en a la forme
 *  (« ANALYSIS_PROVIDER_FAILED_502 »), jamais un message libre qui pourrait citer le document. */
export function levelFailureCause(error: unknown): Omit<RebuildDocumentFailure, "documentId" | "filename"> {
  const coded = error && typeof error === "object" && typeof (error as { code?: unknown }).code === "string" ? error as { code: string; details?: Record<string, unknown> } : null;
  const code = coded?.code ?? (error instanceof Error && /^[A-Z0-9_]{3,60}$/.test(error.message) ? error.message : "READ_FAILED");
  const details: Record<string, unknown> = {};
  for (const key of FAILURE_DETAIL_KEYS) {
    const value = coded?.details?.[key];
    if (typeof value === "number" || typeof value === "string") details[key] = value;
  }
  return { code, ...details };
}

/** Ce qu'un code d'échec veut dire pour l'utilisateur. Phrases fixes, jamais le message brut d'un
 *  moteur ou d'un fournisseur ; un code absent d'ici n'ajoute rien au message. */
const FAILURE_REASONS: Record<string, string> = {
  FILE_MISSING: "Le fichier n'est plus disponible sur le serveur : déposez-le à nouveau.",
  ENGINE_NOT_AVAILABLE: "Aucun moteur capable de lire ce format n'est activé sur le serveur.",
  PARSE_FAILED: "Le fichier n'a pas pu être converti : enregistrez-le en DXF ou dans une version DWG antérieure, puis déposez-le à nouveau.",
  UNSUPPORTED_FORMAT: "Ce format n'est pas pris en charge.",
  EMPTY_GEOMETRY: "Le fichier ne contient aucun trait exploitable.",
  CAD_UNREADABLE: "Aucun mur n'a pu être lu dans ce fichier.",
  CAD_RECONSTRUCTION_REJECTED: "Le bâtiment reconstruit ne correspondait pas au dessin : il n'a pas été créé.",
  AI_NOT_ALLOWED: "Ce plan est une image : sa lecture demande l'analyse par IA, qui n'a pas été autorisée.",
  NO_SCALE: "L'échelle du plan n'a pas pu être mesurée.",
};

const planOpeningCount = (plan: ProjectPlan) => plan.doors.length + plan.windows.length + plan.openings.length;
// A printed scale contradicted by the page cannot associate a measured width with a schedule.
// Preserve the schedule, but do not manufacture a bay from an accidental numeric match.
const unresolvedPageScale = (plan: ProjectPlan) => plan.detectedElements.some(element => element.metadata?.kind === 'page-scale' && element.metadata?.status === 'requires_user_resolution');

/** Ce que le plan de masse a APPORTÉ, en français, pour le panneau Sources. Compté sur ce qui a été
 *  réellement construit — jamais sur ce que la page semblait promettre. */
function describeSite(site: SitePlan): string[] {
  const lines: string[] = [];
  if (site.boundary) {
    const gates = site.boundary.openings.map((opening) => `${opening.width.toFixed(2)} m`).join(" et ");
    lines.push(`Mur de clôture ${site.boundary.totalLength.toFixed(0)} m, épaisseur ${site.boundary.thickness.toFixed(2)} m${gates ? ` — ${site.boundary.openings.length} ouverture${site.boundary.openings.length > 1 ? "s" : ""} de ${gates}` : ""}${site.boundary.heightStatus === "documented" ? `, hauteur ${site.boundary.height?.toFixed(2)} m` : ", hauteur non documentée"}`);
  }
  if (site.parcel) {
    lines.push(`Terrain ${Math.round(site.parcel.areaM2)} m² délimité par l'enceinte dessinée${site.parcel.boundaryThickness !== null ? ` (mur de ${site.parcel.boundaryThickness.toFixed(2)} m)` : ""}`);
  }
  for (const pool of site.pools) {
    lines.push(`Piscine ${pool.length.toFixed(2)} × ${pool.width.toFixed(2)} m${pool.depth !== null ? `, profondeur ${pool.depth.toFixed(2)} m cotée` : ", profondeur non cotée"}`);
  }
  const byKind = new Map<string, number>();
  for (const surface of site.surfaces) byKind.set(surface.kind, (byKind.get(surface.kind) ?? 0) + 1);
  const KIND: Record<string, string> = { terrace: "terrasse", path: "cheminement", pool_deck: "plage de piscine", lawn: "jardin", steps: "emmarchement", parking: "stationnement", other: "surface extérieure" };
  for (const [kind, count] of byKind) lines.push(`${count} ${KIND[kind] ?? kind}${count > 1 ? "s" : ""}`);
  const trees = site.landscape.filter((zone) => zone.kind === "tree").length;
  const beds = site.landscape.length - trees;
  if (trees > 0 || beds > 0) lines.push(`${trees} arbre${trees > 1 ? "s" : ""} et ${beds} massif${beds > 1 ? "s" : ""} plantés`);
  if (site.pergolas.length > 0) lines.push(`${site.pergolas.length} pergola${site.pergolas.length > 1 ? "s" : ""}`);
  lines.push(`Échelle mesurée sur ${site.scaleMatches} cotes imprimées · recalé à ${(site.registration.matchRatio * 100).toFixed(0)} % sur les murs du rez-de-chaussée`);
  for (const refusal of site.refused) lines.push(`Écarté — ${refusal.label} : ${refusal.reason}`);
  return lines;
}

export interface ProjectRebuildDeps {
  requireUser: () => Promise<AuthenticatedUser>;
  getProject: (id: string, userId: string) => Promise<{ id: string; documents: ProjectDocument[]; plan?: ProjectPlan | null; architecture?: ArchitectureAnalysis | null } | null>;
  getFile: (params: { userId: string; projectId: string; documentId: string }) => Promise<Buffer | null>;
  /** Le pipeline d'analyse EXISTANT (vision IA), un document à la fois. `page` désigne la page de
   *  la liasse PDF dont vient ce document logique (ticket « PDF MULTIPAGE ») : sans elle, c'est la
   *  page 1 — donc, sur un dossier d'architecte, la couverture. */
  /** `userId` : propriétaire du projet, dont la configuration « plan-analysis » paie l'analyse. */
  analyze: (file: File, page?: number, userId?: string) => Promise<ProjectPlan>;
  /** Lecture VECTORIELLE d'une page de PDF (ticket « PDF VECTORIEL → GÉOMÉTRIE XY MÉTRIQUE
   *  RÉELLE ») : les plans d'exécution sont des PDF vectoriels, et leurs murs sont MESURABLES. On ne
   *  demande donc pas à un modèle de vision de les redessiner à partir d'une capture — ce serait
   *  perdre une géométrie exacte, et la payer. Facultative : sans elle, le comportement est
   *  exactement celui d'avant. Un refus de lecture (page raster, échelle non vérifiable, géométrie
   *  invraisemblable) fait retomber sur l'analyse d'image, jamais sur un plan inventé. */
  readPdfVector?: (input: { bytes: ArrayBuffer; pageNumber: number; levelId: string; scaleDenominator?: number; masonryPageNumbers?: number[]; understand?: () => Promise<RasterUnderstanding | null> }) => Promise<ProjectPlan>;
  /** LECTURE D'UN PLAN IMAGE sur son dessin (ticket « FIDÉLITÉ AU PLAN SOURCE ») : murs, baies et
   *  noms de pièces mesurés localement. Elle LÈVE quand l'image n'est pas mesurable. Facultative :
   *  sans elle, une image part à l'analyse IA comme avant — mais jugée sur ses preuves. */
  readRasterImage?: (input: { bytes: ArrayBuffer; levelId: string; scaleDenominator?: number; estimate?: { factor: number; note: string } }) => Promise<ProjectPlan>;
  /** Les PREUVES d'une image (masse de murs, baies dessinées), pour juger une géométrie proposée
   *  par l'analyse IA. `null` : échelle non mesurable, rien n'est vérifiable. */
  rasterEvidence?: (input: { bytes: ArrayBuffer; scaleDenominator?: number }) => Promise<{ evidence: RasterEvidence } | null>;
  /** ENRICHISSEMENT IA d'un plan déjà mesuré : noms de pièces et nature des ouvertures, par
   *  identifiant. Il ne peut ni créer, ni déplacer, ni supprimer un mur ou une baie. */
  enrichPlan?: (input: { file: File; plan: ProjectPlan; userId?: string }) => Promise<ProjectPlan>;
  /** QUALIFIE un plan déjà MESURÉ (page PDF tracée, planche CAO) : noms des pièces sans nom, nature
   *  des ouvertures non identifiées — par repère, sans aucune coordonnée (measured-plan-enrichment.ts). */
  enrichMeasuredPlan?: (input: { plan: ProjectPlan; kind: "pdf" | "cad"; bytes: ArrayBuffer; pageNumber: number | null; userId: string }) => Promise<ProjectPlan>;
  /** COMPRÉHENSION VISUELLE d'une page scannée (mission « PIPELINE RASTER PROFESSIONNEL ») :
   *  candidats sémantiques (mobilier à ignorer, bassins, baies repérées) mesurés ensuite par le
   *  CV. Facultative : sans elle ou sans fournisseur configuré, le pipeline raster garde son
   *  comportement CV seul — aucun appel silencieux, aucun chemin d'erreur nouveau. */
  understandPage?: (input: { bytes: ArrayBuffer; pageNumber: number; userId?: string }) => Promise<RasterUnderstanding | null>;
  /** Lecture CAD DÉTERMINISTE (ticket « IMPORT CAD INDÉPENDANT ») : un DXF/DWG/IFC du dossier est
   *  lu par le registre d'adapters, jamais rasterisé puis confié à un modèle de vision — ce serait
   *  perdre une géométrie exacte pour la faire deviner, et payer un appel IA pour cela. Facultatif :
   *  sans cette dépendance, le comportement est exactement celui d'avant. */
  readCad?: (input: { bytes: ArrayBuffer; filename: string; mimeType: string; viewId?: string }) => Promise<ProjectPlan>;
  /** Rendu d'une vue CAD en image, pour que les COUPES et FAÇADES issues d'un DWG puissent
   *  alimenter le workflow de lecture déjà validé — qui lit un document, pas un binaire CAD.
   *  Facultatif : sans lui, une coupe CAD est simplement laissée de côté plutôt qu'envoyée sous une
   *  forme illisible. */
  rasterizeCad?: (input: { bytes: ArrayBuffer; filename: string; mimeType: string; viewId?: string }) => Promise<{ bytes: ArrayBuffer; mimeType: string } | null>;
  /** Ce document est-il un fichier CAD que le registre sait traiter ? Injecté pour que ce handler
   *  ne dépende d'aucun adapter en particulier. */
  isCad?: (input: { filename: string; mimeType: string }) => boolean;
  savePlan: (id: string, userId: string, plan: ProjectPlan) => Promise<unknown>;
  saveDocuments: (id: string, userId: string, documents: ProjectDocument[]) => Promise<unknown>;
  /** Lecture d'une COUPE / d'une FAÇADE (ticket « COUPES / FAÇADES »). Facultatives : sans
   *  fournisseur vision configuré, la reconstruction se comporte EXACTEMENT comme avant — plans de
   *  niveau seuls, aucune hauteur fabriquée. */
  readSection?: (input: DocumentReadingInput) => Promise<SectionReading>;
  readElevation?: (input: DocumentReadingInput) => Promise<ElevationReading>;
  /** LECTURE DÉTERMINISTE DES COTES ÉCRITES (ticket « MENUISERIES + FAÇADES + COUPES + HSP ») :
   *  repérage menuiserie, altitudes d'une façade, hauteurs sous plafond, repères portés sur un plan.
   *  Ces pages sont vectorielles et portent leur texte — les faire relire par un modèle de vision
   *  coûterait un appel par page pour un résultat moins sûr. Facultative : sans elle, le
   *  comportement est exactement celui d'avant, ouvertures génériques comprises. */
  readPageMarks?: (input: { bytes: ArrayBuffer; pageNumber: number; documentId: string; documentName: string; pageType?: ProjectDocument["pageType"] }) => Promise<PageEnrichmentRead>;
  saveArchitecture?: (id: string, userId: string, architecture: ArchitectureAnalysis) => Promise<unknown>;
  /** ÉTAPE RÉELLEMENT ATTEINTE, annoncée au fur et à mesure (ticket « CRÉER MON BÂTIMENT 3D NE FAIT
   *  RIEN », point 2 : aucun silence autorisé). Elle n'est appelée qu'aux transitions que le
   *  serveur franchit vraiment — jamais un pourcentage inventé, jamais une étape annoncée d'avance.
   *  Absente : la reconstruction se comporte exactement comme avant. */
  onProgress?: (step: RebuildStep, detail?: string) => void;
  /** LE PLAN DE MASSE (ticket « PLAN DE MASSE / AMÉNAGEMENT ») : piscine, terrasses, cheminements,
   *  plantations. Lu APRÈS l'assemblage, parce qu'il se recale sur le bâtiment déjà reconstruit — et
   *  il ne crée jamais un mur. Facultatif : sans lui, le bâtiment est exactement celui d'avant. */
  /** Les matières ÉCRITES sur une page de façade (voir architecture/facade-finish-reader.ts). */
  readFacadeFinishes?: (input: { bytes: ArrayBuffer; pageNumber: number; source: DocumentaryReference }) => Promise<FacadeFinishNote[]>;
  /** Lamelles et brise-soleil dessinés sur une page de façade (voir architecture/facade-screens.ts). */
  readFacadeScreens?: (input: { bytes: ArrayBuffer; pageNumber: number; source: DocumentaryReference }) => Promise<FacadeScreenReading>;
  readSitePlan?: (input: { bytes: ArrayBuffer; pageNumber: number; documentId: string; documentName: string; buildingWalls: Array<{ ax: number; ay: number; bx: number; by: number }> }) => Promise<{ ok: true; site: SitePlan } | { ok: false; reason: string }>;
  /** Les pages d'une liasse PDF, lues comme à l'import. Fournie, la reconstruction RATTACHE les
   *  pages utiles qui manquent au dossier avant de lire quoi que ce soit (voir
   *  pdf-page-reconciliation.ts) : une page devenue utile depuis l'import ne doit jamais obliger à
   *  réimporter le PDF à la main. Absente : le dossier est pris tel qu'il est. */
  listPdfPages?: (bytes: ArrayBuffer) => Promise<ReconcilablePage[]>;
  newId?: () => string;
  now?: () => string;
}

export function createRebuildProjectHandler(deps: ProjectRebuildDeps) {
  // `options.onProgress` permet à la reconstruction lancée EN TÂCHE DE FOND d'annoncer ses étapes
  // sans que la route synchrone change de comportement (voir rebuild-job.ts).
  // `options.allowAi` est la GARANTIE demandée par le ticket « STUDIO : RELANCER LA RECONSTRUCTION
  // DU DOSSIER » (point 5) : à false, aucune page ne peut partir vers un modèle payant, même si la
  // vérification préalable ne l'avait pas prévue. Absent -> true, c'est-à-dire exactement le
  // comportement d'avant ce ticket pour la route synchrone historique.
  return async function POST(_request: Request, context: { params: Promise<{ id: string }> }, options: { onProgress?: ProjectRebuildDeps["onProgress"]; allowAi?: boolean; enrichMeasured?: boolean } = {}) {
    const allowAi = options.allowAi !== false;
    // Facultatif et payant : uniquement si l'utilisateur l'a coché (voir measured-plan-enrichment.ts).
    const enrichMeasured = options.enrichMeasured === true;
    try {
      const user = await deps.requireUser();
      const { id } = await context.params;
      // Identité de la reconstruction : le propriétaire, explicitement, et l'état du contexte implicite
      // à côté — c'est ce qui localise une clé personnelle introuvable. Identifiants seulement.
      console.log(JSON.stringify({ type: "rebuild_identity", stage: "rebuild", projectId: id, userId: user.userId, contextUserId: currentUserId() ?? null }));
      let project = await deps.getProject(id, user.userId);
      if (!project) return Response.json({ error: "Projet introuvable.", code: "PROJECT_NOT_FOUND" }, { status: 404 });

      const readiness = documentSetReadiness(project.documents);
      if (!readiness.ready) {
        // Point 7 : on ne lance jamais une reconstruction sur un dossier dont le classement n'est
        // pas tranché — cela produirait un bâtiment faux, silencieusement.
        return Response.json({ error: readiness.reason, code: "DOCUMENTS_NOT_READY", pending: readiness.pending }, { status: 409 });
      }

      // --- Maquette BIM : le bâtiment ENTIER dans un seul document -------------------------------
      //
      // Un IFC porte déjà ses étages, ses murs, ses ouvertures et ses pièces, avec leurs altitudes
      // réelles. Il n'y a donc rien à empiler ni à recaler : le plan lu EST le bâtiment. Le faire
      // passer par l'assemblage multi-niveaux l'écraserait sur un seul étage.
      // Un fichier dont les vues ont été confirmées une à une n'est plus lu d'un bloc : ce sont ses
      // vues, documents de niveau à part entière, qui passent par le parcours multi-plans.
      const bimDocument = analysableDocuments(project.documents).find((document) => document.type === "bim_model");
      if (bimDocument && deps.readCad) {
        const bytes = await deps.getFile({ userId: user.userId, projectId: id, documentId: bimDocument.sourceDocumentId ?? bimDocument.id });
        if (!bytes) return Response.json({ error: "Fichier de la maquette introuvable.", code: "DOCUMENT_FILE_MISSING" }, { status: 404 });
        let plan: ProjectPlan;
        try {
          plan = await deps.readCad({ bytes: new Uint8Array(bytes).buffer as ArrayBuffer, filename: bimDocument.filename, mimeType: bimDocument.mimeType });
        } catch (error) {
          // PLUSIEURS PLANS, RÔLES INCERTAINS : ce n'est pas un échec de lecture, c'est une étape de
          // l'import. Rien n'est construit ; l'utilisateur confirme le rôle de chaque dessin.
          if (error instanceof RegionConfirmationRequired) {
            return Response.json({ error: error.message, code: "REGIONS_NEED_CONFIRMATION", documentId: bimDocument.id, ambiguities: error.decision.ambiguities, regions: error.decision.proposals }, { status: 409 });
          }
          // LE DESSIN LU NE DONNE PAS SON BÂTIMENT : refus motivé, rien n'est enregistré à la place de
          // la maquette — l'utilisateur sait pourquoi, au lieu de découvrir une villa fausse.
          if (error instanceof CadReconstructionRejected) {
            await deps.saveDocuments(id, user.userId, project.documents.map((document) => (document.id === bimDocument.id ? { ...document, analysisStatus: "failed" as const } : document)));
            return Response.json({ error: error.message, code: "CAD_RECONSTRUCTION_REJECTED", documentId: bimDocument.id, reasons: error.reasons }, { status: 422 });
          }
          await deps.saveDocuments(id, user.userId, project.documents.map((document) => (document.id === bimDocument.id ? { ...document, analysisStatus: "failed" as const } : document)));
          return Response.json({ error: `Lecture de la maquette impossible : ${error instanceof Error ? error.message : "fichier illisible"}`, code: "BIM_READ_FAILED" }, { status: 422 });
        }
        await deps.savePlan(id, user.userId, plan);
        await deps.saveDocuments(id, user.userId, project.documents.map((document) => ({
          ...document,
          analysisStatus: document.id === bimDocument.id ? ("analyzed" as const) : ("skipped" as const),
        })));
        return Response.json({
          levels: plan.levels.map((level) => ({ id: level.id, name: level.name, elevationZ: level.elevationZ, height: level.height, heightStatus: level.heightStatus })),
          alignment: [], analyzed: 1, vertical: [], sectionsRead: 0, elevationsRead: 0, inconsistencies: [], failed: [],
          // Ce que la maquette a réellement apporté : compté sur le plan produit, jamais annoncé
          // d'avance.
          bim: { walls: plan.walls.length, doors: plan.doors.length, windows: plan.windows.length, rooms: plan.rooms.length, stairs: plan.stairs.length, objects: plan.detectedElements.length },
        }, { status: 201 });
      }

      const progress = (step: RebuildStep, detail?: string) => (options.onProgress ?? deps.onProgress)?.(step, detail);
      progress("documents", `${project.documents.length} document${project.documents.length > 1 ? "s" : ""} du dossier`);

      // TOUTE PAGE UTILE D'UNE LIASSE EST RATTACHÉE AVANT LECTURE. Sur le dossier réel, les trois
      // pages de repérage menuiserie du PDF de maçonnerie n'étaient pas dans le projet : elles ont
      // été classées après son import, et la décomposition n'est jamais revue. Résultat : aucune
      // fiche ne rentrait, les 38 ouvertures restaient génériques. On complète ici, à chaque
      // reconstruction, sans jamais toucher aux pages déjà présentes ni aux pages écartées.
      const listPages = deps.listPdfPages;
      if (listPages) {
        const reconciled = await reconcilePdfPages({
          documents: project.documents,
          listPages: async (documentId) => {
            const source = project!.documents.find((entry) => entry.id === documentId);
            if (!source || source.mimeType !== "application/pdf") return null;
            const bytes = await deps.getFile({ userId: user.userId, projectId: id, documentId });
            return bytes ? listPages(new Uint8Array(bytes).buffer as ArrayBuffer) : null;
          },
          newId: deps.newId ?? (() => randomUUID().replace(/-/g, "")),
          now: deps.now ?? (() => new Date().toISOString()),
        });
        if (reconciled.attached.length > 0) {
          project = { ...project, documents: reconciled.documents };
          await deps.saveDocuments(id, user.userId, reconciled.documents);
          progress("documents", `${reconciled.attached.length} page(s) rattachée(s) : ${reconciled.attached.map((entry) => entry.label).join(", ")}`);
        }
      }
      const floors = orderedFloorDocuments(project.documents);
      const sources: LevelSource[] = [];
      const architecturalEvidence: ArchitecturalEvidence[] = [];
      /** Identifiant du DOCUMENT dont vient chaque source, dans le même ordre : un plan illisible
       *  est absent de `sources`, les deux listes ne peuvent donc pas être indexées l'une par
       *  l'autre — d'où cette liste tenue en parallèle plutôt qu'un index partagé. */
      const sourceDocumentIds: string[] = [];
      /** Ce que la PAGE du plan portait en plus de sa géométrie, par index de niveau. */
      const planPages = new Map<number, { documentId: string; page: number; marks: PlanMark[]; voids: PageEnrichmentRead["voids"] }>();
      const measuredSources = new Map<number, { kind: "pdf" | "cad"; bytes: ArrayBuffer; pageNumber: number | null; documentId: string }>();
      const statuses = new Map<string, ProjectDocument["analysisStatus"]>();
      /** POURQUOI un plan de niveau n'a pas pu être lu (ticket « IMPORT IMAGE RASTER FIABLE ») :
       *  l'erreur réelle n'est plus avalée, elle est gardée par document et renvoyée avec l'échec. */
      const failures = new Map<string, RebuildDocumentFailure>();
      const fail = (document: ProjectDocument, cause: Omit<RebuildDocumentFailure, "documentId" | "filename">) => {
        statuses.set(document.id, "failed");
        const failure: RebuildDocumentFailure = { documentId: document.id, filename: document.filename, ...cause };
        failures.set(document.id, failure);
        console.log(JSON.stringify({ type: "rebuild_level_failed", projectId: id, ...failure, filename: undefined }));
      };
      // LES IMAGES SANS COTES D'UN MÊME BÂTIMENT SONT LUES ENSEMBLE AVANT D'ÊTRE ASSEMBLÉES. Chacune
      // reçoit une échelle estimée ; c'est ici, où le dossier entier est connu, qu'elles sont
      // accordées entre elles (voir image-scale-harmony.ts). La lecture faite est gardée : un
      // niveau dont l'échelle ne change pas n'est pas relu.
      const imageReads = new Map<string, ProjectPlan>();
      const imageEstimates = new Map<string, { factor: number; note: string }>();
      if (deps.readRasterImage) {
        const estimated: EstimatedLevelScale[] = [];
        const candidates = floors.filter((document) => typeof document.level === "number" && !document.sourceDocumentId
          && NORMALIZABLE_RASTER_TYPES.has(document.mimeType) && !deps.isCad?.({ filename: document.filename, mimeType: document.mimeType }) && !svgImportAdapter.supports(document));
        if (candidates.length >= 2 && candidates.some((document) => !document.scaleDenominator)) {
          for (const document of candidates) {
            progress("levels", document.viewName ?? document.filename);
            const bytes = await deps.getFile({ userId: user.userId, projectId: id, documentId: document.id });
            if (!bytes) continue;
            const plan = await deps.readRasterImage({ bytes: new Uint8Array(bytes).buffer as ArrayBuffer, levelId: `level-${String(document.level)}`, ...(document.scaleDenominator ? { scaleDenominator: document.scaleDenominator } : {}) }).catch(() => null);
            // Une échelle estimée, ou confirmée par l'utilisateur : les deux se comparent à l'estimation
            // sur les murs. Une échelle mesurée sur des cotes n'a rien à accorder.
            const scale = plan?.detectedElements.find((element) => element.metadata?.kind === "page-scale" && (element.metadata?.estimated === 1 || element.metadata?.status === "confirmed"))?.metadata;
            if (!plan || !scale) continue;
            imageReads.set(document.id, plan);
            estimated.push({
              key: document.id, level: document.level as number, name: levelDisplayName(document.level as number),
              basis: scale.status === "confirmed" ? "confirmed" : scale.scaleBasis === "doors" ? "doors" : "walls", factor: typeof scale.scaleFactor === "number" && scale.scaleFactor > 0 ? scale.scaleFactor : 1,
              doorCount: typeof scale.doorLeafCount === "number" ? scale.doorLeafCount : 0,
              stairs: plan.stairs.map((stair) => ({ kind: stair.steps?.some((step) => step.kind === "winder") ? "fan" as const : "straight" as const, stepCount: stair.stepCount ?? 0, ...(stair.tread ? { tread: stair.tread } : {}), ...(stair.width ? { width: stair.width } : {}), ...(stair.dimensions ? { boxWidth: stair.dimensions.width, boxHeight: stair.dimensions.height } : {}) })),
            });
          }
          for (const [key, estimate] of harmonisedScaleFactors(estimated)) imageEstimates.set(key, estimate);
          if (imageEstimates.size > 0) console.log(JSON.stringify({ type: "image_scales_harmonised", projectId: id, levels: [...imageEstimates].map(([documentId, estimate]) => ({ documentId, factor: estimate.factor })) }));
        }
      }
      for (const document of floors) {
        // L'étape annoncée est celle EN COURS, et elle nomme le plan qu'on est en train de lire :
        // c'est la phase la plus longue de la reconstruction, et la seule qui puisse durer une
        // minute sur un dossier réel. Annoncer « Préparation du dossier » pendant tout ce temps
        // était vrai à la seconde près et faux le reste du temps.
        progress("levels", document.viewName ?? document.filename);
        // Une VUE extraite d'une planche n'a pas de fichier à elle : elle pointe vers le fichier
        // d'origine et n'en lit que sa partie (voir cad-views.ts). Aucune duplication d'octets.
        const bytes = await deps.getFile({ userId: user.userId, projectId: id, documentId: document.sourceDocumentId ?? document.id });
        if (!bytes) { fail(document, { code: "FILE_MISSING" }); continue; }
        try {
          // Le NOM D'UNE VUE est un libellé (« plan.dwg — 首层平面图 »), pas un nom de fichier :
          // c'est le fichier D'ORIGINE — celui dont les octets sont réellement lus — qui dit le
          // format. Sans lui, une vue de planche DWG n'avait plus d'extension ni de type MIME
          // reconnaissables, et le registre CAD la refusait comme « format non pris en charge ».
          const origin = document.sourceDocumentId ? project.documents.find((entry) => entry.id === document.sourceDocumentId) ?? document : document;
          const cad = deps.readCad && deps.isCad?.({ filename: origin.filename, mimeType: origin.mimeType });
          const svg = svgImportAdapter.supports(origin);
          // UN PDF DÉPOSÉ SANS DÉCOUPAGE EN PAGES SE LIT SUR SA PREMIÈRE PAGE — celle que l'analyse par
          // IA regarde déjà (voir PlanSource.pdfFirstPageOnly). Sans numéro de page, il n'était lu
          // par aucune lecture locale et partait d'office vers l'appel payant.
          const pageNumber = pageNumberOf(document.viewId) ?? (!document.viewId && document.mimeType === "application/pdf" ? 1 : null);
          const masonryPageNumbers = document.type === 'floor_plan' ? project.documents.filter(other =>
            (other.sourceDocumentId ?? other.id) === (document.sourceDocumentId ?? document.id)
            && (other.pageType === 'menuiserie_aluminium' || other.pageType === 'menuiserie_schedule')
            && (other.level === null || other.level === document.level))
            .flatMap(other => { const page = pageNumberOf(other.viewId); return page === null ? [] : [page]; }) : [];
          // ORDRE DE PRÉFÉRENCE : géométrie exacte d'abord, devinette ensuite.
          //   1. CAD  -> le fichier PORTE sa géométrie ;
          //   2. page PDF vectorielle -> ses traits sont mesurables ;
          //   3. analyse d'image -> uniquement quand il n'y a rien à mesurer.
          // LA COMPRÉHENSION VISUELLE est un appel PAYANT comme l'analyse d'image : elle n'a lieu
          // que sous la même garantie allowAi, et — c'est la closure qui le garantit — que si la
          // page s'avère RASTER au moment de sa lecture. Son échec ou son absence ne change RIEN
          // au pipeline : le CV mesure seul, comme avant.
          const understand = allowAi && deps.understandPage && pageNumber !== null && document.mimeType === "application/pdf"
            ? () => deps.understandPage!({ bytes: new Uint8Array(bytes).buffer as ArrayBuffer, pageNumber, userId: user.userId })
            : undefined;
          const vector = !cad && !svg && deps.readPdfVector && pageNumber !== null && document.mimeType === "application/pdf"
            // L'ÉCHELLE TRANCHÉE PAR L'UTILISATEUR passe avant le cartouche, et seulement si elle
            // existe : c'est la réponse au point de résolution ouvert par une planche qui contredit
            // sa propre échelle (voir ProjectDocument.scaleDenominator).
            ? await deps.readPdfVector({ bytes: new Uint8Array(bytes).buffer as ArrayBuffer, pageNumber, levelId: `level-${String(document.level)}`, ...(document.scaleDenominator ? { scaleDenominator: document.scaleDenominator } : {}), ...(masonryPageNumbers.length ? { masonryPageNumbers } : {}), understand }).catch(() => null)
            : null;
          // UN PLAN IMAGE SE LIT SUR SON DESSIN (ticket « FIDÉLITÉ AU PLAN SOURCE ») : murs, baies et
          // noms écrits sont MESURÉS localement, sans appel payant. Le refus de cette lecture
          // (échelle illisible, aucun mur dessiné) est gardé : c'est la cause à dire.
          const image = !cad && !svg && NORMALIZABLE_RASTER_TYPES.has(document.mimeType);
          const imageBytes = () => new Uint8Array(bytes).buffer as ArrayBuffer;
          const imageFile = () => new File([new Uint8Array(bytes)], document.filename, { type: document.mimeType });
          let imageRefusal: unknown = null;
          const estimate = imageEstimates.get(document.id);
          const alreadyRead = estimate ? undefined : imageReads.get(document.id);
          const imagePlan = image && deps.readRasterImage
            ? await (alreadyRead ? Promise.resolve(alreadyRead) : deps.readRasterImage({ bytes: imageBytes(), levelId: `level-${String(document.level)}`, ...(document.scaleDenominator ? { scaleDenominator: document.scaleDenominator } : {}), ...(estimate ? { estimate } : {}) }))
              .then((read) => ({ ...read, source: { filename: document.filename, mimeType: document.mimeType, page: 1, pdfFirstPageOnly: false } }))
              .catch((error: unknown) => { imageRefusal = error; return null; })
            : null;
          // Le SVG possède déjà son lecteur vectoriel local. Il suit le même assemblage que
          // les plans CAD ; un fichier invalide échoue sans basculer vers une analyse payante.
          const plan = svg
            ? (await svgImportAdapter.convert({ bytes: new Uint8Array(bytes).buffer as ArrayBuffer, filename: origin.filename })).plan
            : cad
            ? await deps.readCad!({ bytes: new Uint8Array(bytes).buffer as ArrayBuffer, filename: origin.filename, mimeType: origin.mimeType, ...(document.viewId ? { viewId: document.viewId } : {}) })
            : vector
              ? vector
              : imagePlan
                // L'IA N'ENRICHIT QU'APRÈS LA MESURE : noms de pièces et nature des baies, par
                // identifiant, sans aucune coordonnée. Son échec ne retire rien à ce qui a été lu.
                ? allowAi && deps.enrichPlan
                  ? await deps.enrichPlan({ file: imageFile(), plan: imagePlan, userId: user.userId }).catch((error: unknown) => {
                    console.log(JSON.stringify({ type: "image_plan_enrichment_failed", projectId: id, documentId: document.id, ...levelFailureCause(error) }));
                    return imagePlan;
                  })
                  : imagePlan
                // L'ANALYSE D'IMAGE EST UN APPEL PAYANT. Elle n'a lieu que si l'utilisateur l'a
                // explicitement acceptée après l'avoir vue annoncée (voir rebuild-preflight.ts). Le
                // refus n'invente rien : le niveau est marqué illisible, et il est NOMMÉ dans la
                // réponse — jamais un bâtiment amputé qui passerait pour complet.
                : allowAi
                  ? await deps.analyze(imageFile(), pageNumber ?? undefined, user.userId).then(async (analyzed) => {
                    if (!image) return analyzed;
                    // UNE GÉOMÉTRIE PROPOSÉE PAR UN MODÈLE EST JUGÉE SUR LE DESSIN. Sans preuve
                    // lisible, elle n'est pas vérifiable : à confirmer, jamais présentée comme lue.
                    const read = deps.rasterEvidence ? await deps.rasterEvidence({ bytes: imageBytes(), ...(document.scaleDenominator ? { scaleDenominator: document.scaleDenominator } : {}) }).catch(() => null) : null;
                    const fidelity = read
                      ? assessSourceFidelity(analyzed, read.evidence, { registration: "fit", scaleKnown: true })
                      : unverifiableFidelity(`géométrie non vérifiable sur le dessin : ${levelFailureCause(imageRefusal).code === "NO_SCALE" ? "échelle de l'image non mesurable" : "aucune masse de murs lisible"}`);
                    return withSourceFidelity(analyzed, fidelity, "géométrie proposée par l'analyse IA, non retrouvée dans le dessin");
                  })
                  : null;
          if (!plan) { fail(document, image && imageRefusal ? levelFailureCause(imageRefusal) : { code: cad ? "CAD_UNREADABLE" : !allowAi ? "AI_NOT_ALLOWED" : "NO_PLAN" }); continue; }
          // Un plan MESURÉ (planche CAO, page PDF tracée) pourra être qualifié par l'IA plus bas, une
          // fois ses menuiseries rapprochées de leur nomenclature : on retient d'où il vient.
          if ((cad || vector) && !svg) measuredSources.set(sources.length, { kind: cad ? "cad" : "pdf", bytes: new Uint8Array(bytes).buffer as ArrayBuffer, pageNumber, documentId: document.id });
          // UN POINT DE RÉSOLUTION DOIT SAVOIR SUR QUOI IL PORTE. La lecture d'une page ne connaît
          // pas le dossier : elle relève qu'une échelle est contredite, sans pouvoir dire QUEL
          // document la porte. C'est ici, et seulement ici, que les deux se rencontrent — sans ce
          // rattachement, l'avertissement affiché ne peut proposer aucune action.
          for (const element of plan.detectedElements) {
            if (element.metadata?.kind === "page-scale") element.metadata = { ...element.metadata, documentId: document.id };
          }
          sources.push({ level: document.level as Exclude<ProjectDocument["level"], null>, name: levelDisplayName(document.level as Exclude<ProjectDocument["level"], null>), plan });
          sourceDocumentIds.push(document.id);
          statuses.set(document.id, "analyzed");
          // LES REPÈRES ÉCRITS SUR LE PLAN (« P-7 », « B-1 ») : c'est le seul lien entre un trou
          // mesuré dans un mur et sa fiche du repérage menuiserie. Lus sur la même page, à la même
          // échelle — donc directement comparables aux ouvertures qui viennent d'en sortir.
          if (deps.readPageMarks && pageNumber !== null && document.mimeType === "application/pdf") {
            const marks = await deps.readPageMarks({ bytes: new Uint8Array(bytes).buffer as ArrayBuffer, pageNumber, documentId: document.id, documentName: document.filename, pageType: document.pageType }).catch(() => null);
            if (marks) architecturalEvidence.push(...(marks.architecturalEvidence ?? []));
            if (marks) planPages.set(sources.length - 1, { documentId: document.id, page: pageNumber, marks: marks.planMarks, voids: marks.voids });
          }
        } catch (error) {
          // Un plan illisible n'annule pas le dossier : les autres niveaux restent exploitables, et
          // l'état du document dit lequel a échoué plutôt que de laisser un trou inexpliqué.
          // Sa CAUSE est gardée : code métier de l'analyse (PROVIDER_TIMEOUT, INVALID_RESULT…) et
          // mesures de la requête — liste blanche, jamais un message de fournisseur.
          //
          // UNE PLANCHE À PLUSIEURS DESSINS N'EST PAS UN FICHIER ILLISIBLE : elle attend que le rôle
          // de ses dessins soit confirmé. Avalée ici, cette demande devenait « le plan n'a pas pu
          // être lu », sans rien que l'utilisateur puisse corriger. Même réponse que pour une
          // maquette lue d'un bloc.
          if (error instanceof RegionConfirmationRequired) {
            return Response.json({ error: `${document.filename} contient plusieurs dessins. Ouvrez les documents du projet et choisissez ceux à importer (rez-de-chaussée, étages, sous-sol).`, code: "REGIONS_NEED_CONFIRMATION", documentId: document.id, ambiguities: error.decision.ambiguities, regions: error.decision.proposals }, { status: 409 });
          }
          if (error instanceof CadReconstructionRejected) {
            fail(document, { code: "CAD_RECONSTRUCTION_REJECTED" });
            continue;
          }
          fail(document, levelFailureCause(error));
        }
      }
      // --- Coupes et façades : le Z ---------------------------------------------------------
      //
      // Elles sont lues APRÈS les plans, et uniquement s'il reste au moins un niveau exploitable :
      // les niveaux existants sont le contexte transmis à la lecture, et une coupe ne peut
      // contraindre que des niveaux qui existent déjà (règle « une coupe ne crée jamais un niveau »).
      const levelContexts = planLevelContexts(sources);
      const levelsForReading = levelContexts.map((level) => ({ key: level.level, name: level.name }));
      const sections: SectionReading[] = [];
      const elevations: ElevationReading[] = [];
      /** Toutes les cotes d'altitude LUES, avec l'élément que le dessin leur associe. Conservées
       *  telles quelles : un garde-corps à +5.65 est une donnée du dossier, même s'il ne contraint
       *  aucun niveau. */
      const altitudeMarks: AltitudeMark[] = [];
      // --- RYTHMES DE FAÇADE (mission « sémantique → contraintes → canonique ») --------------------
      //
      // La compréhension d'une planche de FAÇADE donne sa SÉQUENCE horizontale : ouvertures
      // dessinées séparées par des trumeaux. Séquence qui CONTRAINT le canonique — une ouverture
      // du plan qui recouvre un trumeau projeté avait fusionné des baies distinctes. L'appel est
      // PAYANT (allowAi) et CACHÉ par page : cette planche comprise n'est jamais refacturée.
      const facadeSequences: Array<ReturnType<typeof facadeRowsOf>> = [];
      // GARDE ÉCONOMIQUE ET DE NON-RÉGRESSION : le rythme de façade ne contraint que le chemin
      // RASTER — un dossier vectoriel porte sa géométrie exacte (Mimoun : zéro appel, zéro
      // scission, exactement le comportement d'avant).
      const rasterDriven = sources.some((source) => source.plan.provenance?.provider === "pdf-raster");
      if (allowAi && rasterDriven && deps.understandPage) {
        for (const document of project.documents) {
          if (!document.pageType || !String(document.pageType).startsWith("facade_")) continue;
          const pageNumber = pageNumberOf(document.viewId);
          const bytes = await deps.getFile({ userId: user.userId, projectId: id, documentId: document.sourceDocumentId ?? document.id });
          if (!bytes || pageNumber === null || document.mimeType !== "application/pdf") continue;
          const understood = await deps.understandPage({ bytes: new Uint8Array(bytes).buffer as ArrayBuffer, pageNumber, userId: user.userId }).catch(() => null);
          if (understood && understood.openings.length > 0) {
            // LE CADRE ARCHITECTURAL UTILE : les limites réelles du bâtiment de chaque élévation
            // sont LUES PAR LE CV (ligne de base), pas supposées depuis les ouvertures ni la page.
            const rasterPage = await extractPdfRasterPage(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer, pageNumber).catch(() => null);
            const rows = facadeRowsOf(understood.openings);
            facadeSequences.push(rasterPage ? withBuildingExtents(rows, rasterPage.segments, rasterPage.width, rasterPage.height) : rows);
          }
        }
      }
      // --- Repérages menuiserie et plans de faux plafond ----------------------------------------
      //
      // Ces pages ne portent AUCUNE géométrie : elles qualifient ce que les plans ont mesuré. Elles
      // sont donc lues à part, et leur échec n'empêche jamais la reconstruction — il la laisse
      // simplement générique, ce qui est dit.
      progress("joinery");
      const scheduleReadings: MenuiserieScheduleReading[] = [];
      const ceilingReads: Array<{ levelKey: string; marks: PageEnrichmentRead["ceilings"]; bounds: PageEnrichmentRead["wallBounds"]; voids: PageEnrichmentRead["voids"] }> = [];
      if (deps.readPageMarks && sources.length > 0) {
        for (const document of project.documents) {
          // Un repérage ALUMINIUM porte les MÊMES fiches qu'un repérage menuiserie : il est lu
          // comme lui (nomenclatures = source primaire du dossier).
          if (document.pageType !== "menuiserie_schedule" && document.pageType !== "menuiserie_aluminium" && document.pageType !== "plan_faux_plafond") continue;
          const bytes = await deps.getFile({ userId: user.userId, projectId: id, documentId: document.sourceDocumentId ?? document.id });
          if (!bytes) { statuses.set(document.id, "failed"); continue; }
          const read = await deps.readPageMarks({ bytes: new Uint8Array(bytes).buffer as ArrayBuffer, pageNumber: pageNumberOf(document.viewId) ?? 1, documentId: document.id, documentName: document.filename, pageType: document.pageType }).catch(() => null);
          if (!read) { statuses.set(document.id, "failed"); continue; }
          architecturalEvidence.push(...(read.architecturalEvidence ?? []));
          if (read.schedule) scheduleReadings.push(read.schedule);
          if (read.ceilings.length > 0) ceilingReads.push({ levelKey: String(document.level ?? "0"), marks: read.ceilings, bounds: read.wallBounds, voids: read.voids });
          statuses.set(document.id, read.schedule || read.ceilings.length > 0 ? "analyzed" : "skipped");
        }
      }
      // Le dossier peut nommer plusieurs OUVRAGES (« Loge Gardien ») dans le même tableau. Seul
      // l'ouvrage principal enrichit ce bâtiment : mélanger les deux poserait sur la villa des
      // menuiseries de 2,20 m qui appartiennent à une autre construction.
      const allJoinery = mergeSchedules(scheduleReadings);
      const joineryForBuilding = allJoinery.filter((item) => item.structure === null);

      // --- LES PAGES DE DÉTAIL : leurs mentions enrichissent, leur géométrie non ----------------
      //
      // « DÉTAIL PISCINE » sur une planche ne dessine ni mur ni niveau — mais la preuve qu'une
      // piscine existe est ÉCRITE, et doit rejoindre la couche documentaire au lieu de rester une
      // annotation inutilisée. Sa reconstruction reste distincte : non prouvée = non dessinée.
      if (deps.readPageMarks && sources.length > 0) {
        for (const document of project.documents) {
          if (document.pageType !== "structural_detail") continue;
          const bytes = await deps.getFile({ userId: user.userId, projectId: id, documentId: document.sourceDocumentId ?? document.id });
          if (!bytes) continue;
          const read = await deps.readPageMarks({ bytes: new Uint8Array(bytes).buffer as ArrayBuffer, pageNumber: pageNumberOf(document.viewId) ?? 1, documentId: document.id, documentName: document.filename, pageType: document.pageType }).catch(() => null);
          const mentions = read?.architecturalEvidence ?? [];
          if (mentions.length > 0) {
            architecturalEvidence.push(...mentions);
            statuses.set(document.id, "analyzed");
          }
        }
      }

      /** Pourquoi le plan de masse n'a pas été exploité, quand il ne l'a pas été. Dit, jamais tu. */
      let siteRefusal: string | null = null;
      const readable = project.documents.filter((document) => (document.type === "section" && deps.readSection) || (document.type === "elevation" && deps.readElevation) || (deps.readPageMarks && (document.type === "section" || document.type === "elevation")));

      // --- PRÉ-LECTURE DES COTES D'ALTITUDE ------------------------------------------------------
      //
      // Toutes les façades et toutes les coupes sont dépouillées AVANT d'attribuer quoi que ce soit.
      // Raison : ce sont les façades qui écrivent « Niveau dalle », les coupes se contentant de
      // reporter les mêmes altitudes. En les lisant séparément, une coupe ne pouvait rien qualifier
      // et repartait vers une lecture par vision — un appel payant pour une information déjà lue,
      // et assez lent pour faire dépasser la reconstruction du délai du serveur.
      progress("vertical", `${readable.length} coupe(s) et façade(s) à dépouiller`);
      const marksByDocument = new Map<string, AltitudeMark[]>();
      const flatRoofLines: FlatRoofLine[] = [];
      if (deps.readPageMarks && sources.length > 0) {
        for (const document of readable) {
          if (document.mimeType !== "application/pdf") continue;
          const page = pageNumberOf(document.viewId);
          if (page === null) continue;
          const bytes = await deps.getFile({ userId: user.userId, projectId: id, documentId: document.sourceDocumentId ?? document.id });
          if (!bytes) continue;
          const read = await deps.readPageMarks({ bytes: new Uint8Array(bytes).buffer as ArrayBuffer, pageNumber: page, documentId: document.id, documentName: document.filename, pageType: document.pageType }).catch(() => null);
          if (read) architecturalEvidence.push(...(read.architecturalEvidence ?? []));
          if (read) flatRoofLines.push(...(read.flatRoofLines ?? []));
          if (read && read.altitudes.length > 0) marksByDocument.set(document.id, read.altitudes);
        }
      }
      const knownSlabs = [...new Set([...marksByDocument.values()].flat().filter((mark) => mark.element === "slab").map((mark) => mark.altitude))];
      for (const document of readable) {
        if (sources.length === 0) break;
        const bytes = await deps.getFile({ userId: user.userId, projectId: id, documentId: document.sourceDocumentId ?? document.id });
        if (!bytes) { statuses.set(document.id, "failed"); continue; }
        // Une coupe/façade CAD est RENDUE en image avant lecture : le fournisseur de lecture attend
        // un document lisible, et lui envoyer un DWG binaire serait un appel perdu — payant, en
        // plus. Sans moteur de rendu disponible, le document est marqué non exploité, jamais
        // remplacé par une valeur inventée.
        let payload: { bytes: ArrayBuffer; mimeType: string } = { bytes: new Uint8Array(bytes).buffer as ArrayBuffer, mimeType: document.mimeType };
        if (deps.isCad?.({ filename: document.filename, mimeType: document.mimeType })) {
          const rendered = deps.rasterizeCad ? await deps.rasterizeCad({ bytes: payload.bytes, filename: document.filename, mimeType: document.mimeType, ...(document.viewId ? { viewId: document.viewId } : {}) }).catch(() => null) : null;
          if (!rendered) { statuses.set(document.id, "skipped"); continue; }
          payload = rendered;
        }
        const page = pageNumberOf(document.viewId);

        // --- LES COTES ÉCRITES D'ABORD ------------------------------------------------------
        //
        // Une façade d'exécution porte ses repères d'altitude en toutes lettres (« Niveau dalle
        // +4.65m »). Les lire est exact, gratuit et instantané ; les faire deviner par un modèle de
        // vision est approximatif, payant, et expose le bâtiment à une hauteur hallucinée. La
        // lecture par vision reste le repli quand la page ne porte pas ses cotes.
        let readDirectly = false;
        const marks = marksByDocument.get(document.id);
        // UNE COTE LUE EST UNE COTE ACQUISE, même quand la façade ne suffit pas à empiler les
        // NIVEAUX. Ce sont deux services distincts : établir les planchers demande des altitudes de
        // DALLE, tandis que le linteau, la sablière et le faîtage servent ailleurs — la hauteur des
        // baies est une soustraction linteau − allège, et la toiture se pose sur la sablière et le
        // faîtage. Les jeter parce qu'aucune dalle n'est cotée revenait à perdre les cotes que la
        // planche écrit noir sur blanc : mesuré sur un dossier réel, une façade qui cote « Linteau
        // 2.15 », « Sablière 2.73 » et « Faîtage 4.37 » sans jamais coter sa dalle laissait les
        // quinze ouvertures du RDC refusées faute de hauteur, et la maison sans toit.
        if (marks) altitudeMarks.push(...marks);
        if (marks) {
          const model = associateAltitudes(marks, levelsForReading.map((level) => level.key), { knownSlabs });
          const levels = elevationLevelsOf(model, DEFAULT_SLAB_M);
          if (levels.length > 0) {
            const base = { documentId: document.id, documentName: document.filename, deterministic: true, levels, openings: [], confidence: DETERMINISTIC_CONFIDENCE, ...(model.highest !== null ? { totalHeight: model.highest } : {}) };
            if (document.type === "section") sections.push({ ...base, ...(model.acroterium !== null ? { acroteriumHeight: model.acroterium } : {}) });
            else elevations.push({ ...base, orientation: "inconnue" });
            readDirectly = true;
            statuses.set(document.id, "analyzed");
          }
        }
        if (readDirectly) continue;
        const reused = validatedSectionReading(project.architecture, project.documents, document, levelsForReading.map(level => level.key));
        if (reused) {
          sections.push(reused);
          statuses.set(document.id, "analyzed");
          continue;
        }

        if (document.type === "section" ? !deps.readSection : !deps.readElevation) { statuses.set(document.id, "skipped"); continue; }
        // Même règle que pour les plans : la lecture par vision est payante, elle ne part pas sans
        // accord explicite. Les hauteurs retombent alors sur ce que les plans disaient déjà.
        if (!allowAi) { statuses.set(document.id, "failed"); continue; }
        const input: DocumentReadingInput = { bytes: payload.bytes, mimeType: payload.mimeType, filename: document.filename, documentId: document.id, documentName: document.filename, levels: levelsForReading, ...(page !== null ? { page } : {}), userId: user.userId };
        try {
          if (document.type === "section" && deps.readSection) sections.push(await deps.readSection(input));
          else if (document.type === "elevation" && deps.readElevation) elevations.push(await deps.readElevation(input));
          statuses.set(document.id, "analyzed");
        } catch {
          // Une coupe illisible ne compromet pas le bâtiment : les plans restent la géométrie, et le
          // document est marqué en échec plutôt que d'être silencieusement compté comme exploité.
          statuses.set(document.id, "failed");
        }
      }

      // Les documents qui ne sont ni des niveaux ni des coupes/façades lues (plan masse, références)
      // ne sont pas analysés ici : ils servent de contexte, pas de géométrie. On le dit au lieu de
      // les laisser en « en attente » pour toujours.
      for (const document of project.documents) {
        if (!statuses.has(document.id)) statuses.set(document.id, floors.includes(document) ? "pending" : "skipped");
      }
      await deps.saveDocuments(id, user.userId, project.documents.map((document) => ({ ...document, analysisStatus: statuses.get(document.id) ?? document.analysisStatus })));

      if (sources.length === 0) {
        // DEUX SITUATIONS TRÈS DIFFÉRENTES, longtemps confondues sous le même message (ticket
        // « PDF MULTIPAGE ») : « le dossier ne contient aucun plan de niveau » et « les plans de
        // niveau du dossier n'ont pas pu être lus ». Le second cas se produisait dès qu'une liasse
        // PDF était analysée par sa page de garde ; annoncer alors qu'aucun plan n'existe était
        // faux, et laissait l'utilisateur sans rien à corriger.
        if (floors.length === 0) {
          return Response.json({ error: "Aucun plan de niveau dans ce dossier : indiquez la page qui porte le plan du RDC ou d'un étage.", code: "REBUILD_NO_LEVEL" }, { status: 409 });
        }
        // LA RAISON EST DITE quand elle est connue et que l'utilisateur peut agir dessus : un message
        // qui ne nomme que le fichier ne lui laisse rien à corriger.
        const reasons = [...new Set(floors.map((document) => FAILURE_REASONS[failures.get(document.id)?.code ?? ""]).filter(Boolean))];
        return Response.json({
          error: `${floors.length === 1 ? "Le plan de niveau du dossier n'a pas pu être lu" : `Les ${floors.length} plans de niveau du dossier n'ont pas pu être lus`} : ${floors.map((document) => document.filename).join(", ")}.${reasons.length > 0 ? ` ${reasons.join(" ")}` : ""}`,
          code: "REBUILD_LEVELS_UNREADABLE",
          failed: floors.map((document) => document.id),
          // La cause interne de chaque plan illisible : le message reste fonctionnel, la raison
          // (PROVIDER_TIMEOUT, INVALID_RESULT…) reste inspectable jusque dans le job.
          causes: floors.map((document) => failures.get(document.id) ?? { documentId: document.id, filename: document.filename, code: "READ_FAILED" }),
        }, { status: 502 });
      }
      // --- RAPPROCHEMENT PLAN ↔ REPÉRAGE MENUISERIE (point 3) -----------------------------------
      //
      // Fait AVANT l'assemblage, et c'est essentiel : les repères ont été lus dans le repère de leur
      // page, et l'assemblage recale ensuite chaque niveau sur l'emprise du rez-de-chaussée. Après
      // recalage, un repère et son ouverture ne seraient plus dans le même système de coordonnées.
      const matchesByLevel: Array<{ levelIndex: number; levelId: string; items: JoineryItem[]; matches: JoineryMatch[] }> = [];
      const unmatchedJoinery: Array<{ levelId: string; reference: string; reason: string }> = [];
      const orphanMarks: Array<{ levelId: string; reference: string; reason: string }> = [];
      /** Les BAIES DOCUMENTÉES d'un plan scanné : deux murs colinéaires interrompus + une fiche de
       *  cette largeur. Comptées à part — elles sont une lecture croisée plan × nomenclature, pas
       *  une ouverture mesurée seule. */
      const documentedBays: Array<{ levelId: string; reference: string; width: number }> = [];
      sources.forEach((source, index) => {
        // LA BAIE DOCUMENTÉE précède le rapprochement : elle CRÉE l'ouverture que la fiche viendra
        // enrichir. Uniquement pour les plans scannés — le chemin vectoriel isole ses baies à la
        // plume, et lui en ajouterait de doublons.
        if (source.plan.provenance?.provider === "pdf-raster" && !source.plan.pdfEvidence?.filledMasonry && joineryForBuilding.length > 0 && !unresolvedPageScale(source.plan)) {
          const levelId = `level-${index}`;
          const bays = applyDocumentedBayGaps({ walls: source.plan.walls, openings: source.plan.openings, items: joineryForBuilding.filter((item) => item.level === null || item.level === String(source.level)), levelId });
          sources[index] = { ...source, plan: { ...source.plan, walls: bays.walls, openings: bays.openings } };
          for (const applied of bays.applied) documentedBays.push({ levelId, reference: applied.reference, width: applied.width });
        }
      });
      /** Les TRAVÉES DE FAÇADE confirmées : des baies vitrées qui tiennent lieu de façade là où le
       *  plan ne dessine aucune maçonnerie (ticket « BAIES DE FAÇADE SANS MUR MAÇONNÉ »). */
      const facadeSpansByLevel: Array<{ levelId: string; reference: string; width: number; printedWidth?: number; height?: number; sillHeight?: number }> = [];
      sources.forEach((source, index) => {
        const page = planPages.get(index);
        const levelKey = String(source.level);
        const levelId = `level-${index}`;
        // Une fiche SANS niveau nommé (nomenclature qui ne porte qu'une seule planche de niveau)
        // peut enrichir n'importe quel niveau : c'est sa largeur et, quand il existe, son repère
        // écrit qui la rattachent — jamais son absence d'information.
        const items = joineryForBuilding.filter((item) => item.level === null || item.level === levelKey);
        if (unresolvedPageScale(source.plan) || source.plan.pdfEvidence?.filledMasonry) {
          matchesByLevel.push({ levelIndex: index, levelId, items, matches: [] });
          const reason = source.plan.pdfEvidence?.filledMasonry
            ? 'Repères de menuiserie à réconcilier entre les planches : une égalité de largeur ne suffit pas à attribuer une fiche.'
            : 'Échelle du plan non résolue : le rapprochement avec les dimensions de la nomenclature reste à établir.';
          for (const item of items) unmatchedJoinery.push({ levelId, reference: item.reference, reason });
          return;
        }
        if (!page || items.length === 0) { matchesByLevel.push({ levelIndex: index, levelId, items, matches: [] }); return; }
        const result = matchJoinery({ openings: source.plan.openings, marks: page.marks, items, documentId: page.documentId, page: page.page });
        matchesByLevel.push({ levelIndex: index, levelId, items, matches: result.matches });
        for (const entry of result.unmatchedMarks) orphanMarks.push({ levelId, ...entry });
        // La fiche complète l'ouverture MESURÉE ; elle ne la déplace pas et ne la redimensionne pas.
        const enriched = applyJoinery(source.plan, [{ levelId, items, matches: result.matches, ceilings: [], voidDeclared: page.voids.length > 0, documentId: page.documentId }]);
        // Une fiche dont le trou n'a pas été mesuré, mais dont le repère est écrit sur le plan : la
        // menuiserie est posée au droit de son repère (voir marked-joinery.ts).
        const marked = placeMarkedJoinery(enriched, { levelId, marks: page.marks, items, documentId: page.documentId, page: page.page });
        sources[index] = { ...source, plan: marked.plan };
        const placedByMark = new Set(marked.placed);
        // Une fiche devenue TRAVÉE DE FAÇADE n'est pas une fiche « non rattachée » : elle a bien été
        // appliquée, à une baie qui ne perce aucun mur parce qu'il n'y en a pas. L'annoncer comme un
        // échec ferait chercher un problème là où la lecture a réussi.
        const spans = new Set((enriched.facadeSpans ?? []).map((span) => span.reference));
        for (const entry of result.unmatchedItems) if (!spans.has(entry.reference) && !placedByMark.has(entry.reference)) unmatchedJoinery.push({ levelId, ...entry });
        for (const span of enriched.facadeSpans ?? []) facadeSpansByLevel.push({ levelId, reference: span.reference, width: Math.round(Math.hypot(span.end.x - span.start.x, span.end.y - span.start.y) * 1000) / 1000, printedWidth: span.printedWidth, height: span.height, sillHeight: span.sillHeight });
      });

      // --- L'IA QUALIFIE CE QUI A ÉTÉ MESURÉ, si l'utilisateur l'a demandé --------------------------
      //
      // APRÈS le rapprochement des menuiseries : ce que la nomenclature a déjà identifié n'est pas
      // redemandé (ni payé). Le modèle ne reçoit que les pièces sans nom et les ouvertures restées
      // sans nature, par repère posé sur le dessin ; il ne rend aucune coordonnée. Son échec — ou
      // son absence — ne retire rien au plan lu dans le fichier.
      if (enrichMeasured && deps.enrichMeasuredPlan) {
        for (const [index, origin] of measuredSources) {
          const source = sources[index];
          if (!source) continue;
          progress("joinery", `Qualification IA — ${source.name}`);
          const qualified = await deps.enrichMeasuredPlan({ plan: source.plan, kind: origin.kind, bytes: origin.bytes, pageNumber: origin.pageNumber, userId: user.userId }).catch((error: unknown) => {
            console.log(JSON.stringify({ type: "measured_plan_enrichment_failed", projectId: id, documentId: origin.documentId, ...levelFailureCause(error) }));
            return source.plan;
          });
          sources[index] = { ...source, plan: qualified };
        }
      }

      // --- LA SÉQUENCE DE FAÇADE CONTRAINT LES OUVERTURES DU PLAN --------------------------------
      //
      // Une fenêtre du plan qui recouvre un TRUMEAU projeté de sa façade a fusionné des baies
      // distinctes : elle est scindée aux trumeaux, chaque morceau gardant hôte, hauteur et fiche.
      // La scission est une DONNÉE du document (positions relatives des trumeaux), pas un seuil.
      let facadeSplitCount = 0;
      let facadeSolidConflicts = 0;
      const facadeReport: Array<{ reference: string; sourceInterval: [number, number]; projected: [number, number]; solidOverlap: number }> = [];
      if (facadeSequences.length > 0 && rasterDriven) {
        const rows = facadeSequences.flat();
        if (rows.length > 0) {
          sources.forEach((source, index) => {
            const wallById = new Map(source.plan.walls.map((wall) => [wall.id, wall] as const));
            const linesByKey = new Map<string, { line: LineOpenings; hostIds: Set<string>; horizontal: boolean }>();
            for (const window of source.plan.windows) {
              const host = window.hostWallId ? wallById.get(window.hostWallId) : undefined;
              if (!host || window.width === undefined) continue;
              const horizontal = Math.abs(host.end.y - host.start.y) <= Math.abs(host.end.x - host.start.x);
              const fixed = horizontal ? (host.start.y + host.end.y) / 2 : (host.start.x + host.end.x) / 2;
              const key = `${horizontal ? "h" : "v"}${fixed.toFixed(1)}`;
              const along = (point: { x: number; y: number }) => horizontal ? point.x : point.y;
              const entry = linesByKey.get(key) ?? { line: { lineKey: key, lineLo: Infinity, lineHi: -Infinity, windows: [] }, hostIds: new Set<string>(), horizontal };
              const lo = Math.min(along(host.start), along(host.end)), hi = Math.max(along(host.start), along(host.end));
              entry.line.lineLo = Math.min(entry.line.lineLo, lo);
              entry.line.lineHi = Math.max(entry.line.lineHi, hi);
              entry.hostIds.add(host.id);
              entry.line.windows.push({ id: window.id, lo: along(window.position) - window.width / 2, hi: along(window.position) + window.width / 2 });
              linesByKey.set(key, entry);
            }
            const matched = matchFacadeConstraints(rows, [...linesByKey.values()].map((entry) => entry.line));
            if (matched.length === 0) return;
            let windows = [...source.plan.windows];
            for (const constraint of matched) {
              const entry = linesByKey.get(constraint.lineKey);
              if (!entry) continue;
              const rebuilt: typeof windows = [];
              for (const window of windows) {
                const host = window.hostWallId ? wallById.get(window.hostWallId) : undefined;
                if (!host || !window.hostWallId || !entry.hostIds.has(window.hostWallId) || window.width === undefined) { rebuilt.push(window); continue; }
                const along = (point: { x: number; y: number }) => entry.horizontal ? point.x : point.y;
                const windowLo = along(window.position) - window.width / 2, windowHi = along(window.position) + window.width / 2;
                // CHAQUE ouverture vit DANS les intervalles OPENING de la façade source : les
                // morceaux sont l'intersection avec les baies projetées — jamais plus larges,
                // jamais sur un SOLID. Contrôle enregistré pour chaque ouverture (règle
                // bloquante : aucun chevauchement d'un plein prouvé).
                // Le plan portait l'ouverture : sa largeur MESURÉE reste une donnée ; la façade
                // borne ce qui est VITRÉ. Un morceau plus étroit qu'un tiers de baie source
                // n'est pas une baie (médiane des baies de la rangée — relatif au document).
                const bayWidths = constraint.bays.map((bay) => bay[1] - bay[0]).sort((first, second) => first - second);
                const bayMedian = bayWidths[bayWidths.length >> 1] || 1;
                const spans = clipToBays({ lo: windowLo, hi: windowHi }, constraint.bays).filter(([p0, p1]) => p1 - p0 >= bayMedian / 3);
                const hostLo = Math.min(along(host.start), along(host.end)), hostSpan = Math.max(along(host.start), along(host.end)) - hostLo;
                if (spans.length === 0) {
                  // La façade dessine PLEIN là où le plan a lu une ouverture : contradiction
                  // plan↔façade — ouverture conservée en résolution utilisateur, NON découpée
                  // (aucun vitrage sur un plein prouvé), et DITE.
                  rebuilt.push({ ...window, height: undefined, heightStatus: undefined, joinery: window.joinery ? { ...window.joinery, warnings: [...(window.joinery.warnings ?? []), "Façade source dessinant un plein à cet emplacement : découpe suspendue — résolution utilisateur requise."] } : window.joinery });
                  facadeSolidConflicts += 1;
                  continue;
                }
                spans.forEach(([p0, p1], pieceIndex) => {
                  const centre = (p0 + p1) / 2;
                  const sourceBay = constraint.bays.find(([b0, b1]) => b0 <= p0 + 0.01 && p1 <= b1 + 0.01) ?? [p0, p1];
                  // CONTRÔLE BLOQUANT, recalculé INDEPENDAMMENT du clip : le morceau final ne
                  // doit recouvrir AUCUN intervalle SOLID de la façade (trumeaux ni hors-baies).
                  const glazed = constraint.bays.reduce((total, [b0, b1]) => total + Math.max(0, Math.min(p1, b1) - Math.max(p0, b0)), 0);
                  const finalSolidOverlap = Math.round(((p1 - p0) - glazed) * 1000) / 1000;
                  facadeReport.push({ reference: window.joinery?.reference ?? window.id, sourceInterval: [Math.round(sourceBay[0] * 100) / 100, Math.round(sourceBay[1] * 100) / 100], projected: [Math.round(p0 * 100) / 100, Math.round(p1 * 100) / 100], solidOverlap: finalSolidOverlap });
                  void pieceIndex;
                  rebuilt.push({
                    ...window,
                    id: spans.length > 1 ? `${window.id}-bay${pieceIndex}` : window.id,
                    width: Math.round((p1 - p0) * 1000) / 1000,
                    position: entry.horizontal ? { x: Math.round(centre * 1000) / 1000, y: window.position.y } : { x: window.position.x, y: Math.round(centre * 1000) / 1000 },
                    positionOnWall: hostSpan > 0 ? Math.min(1, Math.max(0, (centre - hostLo) / hostSpan)) : window.positionOnWall,
                    joinery: window.joinery ? { ...window.joinery, warnings: [...(window.joinery.warnings ?? []), ...(spans.length > 1 || Math.abs((windowHi - windowLo) - spans.reduce((total, [p0, p1]) => total + (p1 - p0), 0)) > 0.01 ? ["Baie bornée aux intervalles vitrés de la façade source (planche d'élévation) ; largeur nominale de la fiche conservée en référence."] : [])] } : window.joinery,
                  });
                });
                facadeSplitCount += spans.length - 1;
              }
              windows = rebuilt;
            }
            sources[index] = { ...source, plan: { ...source.plan, windows } };
          });
        }
      }
      const constraints = crossCheckVerticalConstraints({ levels: levelContexts, sections, elevations });
      progress("assembly");
      const assembled = assembleMultiLevelPlan(sources, { constraints });

      // --- HAUTEURS SOUS PLAFOND (point 6) ------------------------------------------------------
      //
      // Une HSP est une hauteur LOCALE, accrochée sous la dalle : elle ne remplace jamais la hauteur
      // structurelle du niveau. Le plan de faux plafond est par ailleurs une planche SÉPARÉE, dont
      // l'origine n'est pas celle du plan de maçonnerie : ses cotes sont recalées sur l'emprise des
      // murs, exactement comme un étage est recalé sur le rez-de-chaussée.
      // Les vides annoncés dans TOUT le dossier, rangés sous le niveau qu'ils traversent.
      const declaredVoids = new Set<string>();
      for (const entry of [...planPages.values(), ...ceilingReads]) {
        for (const mention of entry.voids) if (mention.level !== null) declaredVoids.add(mention.level);
      }
      const ceilingEnrichments: LevelEnrichment[] = [];
      for (const entry of matchesByLevel) {
        const levelKey = String(sources[entry.levelIndex].level);
        const reads = ceilingReads.filter((read) => read.levelKey === levelKey);
        if (reads.length === 0) continue;
        const offset = alignmentFor(sources[entry.levelIndex].plan, reads[0].bounds, assembled.alignment[entry.levelIndex]?.offset);
        ceilingEnrichments.push({
          levelId: entry.levelId,
          items: [],
          matches: [],
          ceilings: reads.flatMap((read) => read.marks.map((mark) => ({ ...mark, x: mark.x + offset.x, y: mark.y + offset.y }))),
          // « Vide sur RDC » est imprimé sur le plan de l'ÉTAGE mais décrit le rez-de-chaussée : c'est
          // le niveau CITÉ qui compte, jamais celui du plan qui porte la mention.
          voidDeclared: declaredVoids.has(levelKey),
        });
      }
      const ceilings = buildCeilingZones(assembled.levels, ceilingEnrichments);
      // L'épaisseur de dalle RÉELLEMENT appliquée descend sur le niveau : sans elle, le contrôle
      // « altitude du niveau + hauteur + dalle = altitude du niveau suivant » n'aurait rien à
      // comparer.
      const levelsWithSlab = assembled.levels.map((level) => {
        const vertical = assembled.verticalSources.find((entry) => entry.levelId === level.id);
        return vertical ? { ...level, slabThickness: vertical.slab } : level;
      });
      // CROISEMENT PLAN ↔ FAÇADE sur les ouvertures (points 4, 7 et 8). C'est le seul endroit qui
      // connaisse À LA FOIS la géométrie assemblée et ce que les façades ont réellement lu :
      // l'assemblage, lui, ne voit que les plans. Quand quatre façades montrent des baies et que la
      // géométrie n'en contient aucune, le dossier ne peut pas être annoncé comme reconstruit.
      const enriched: ProjectPlan = { ...assembled.plan, levels: levelsWithSlab, ...(ceilings.zones.length > 0 ? { ceilingZones: ceilings.zones } : {}) };
      // LA HAUTEUR ÉCRITE D'UNE MENUISERIE EST UN PLANCHER : avant tout contrôle d'extrusion, les
      // niveaux montent à la hauteur que leurs baies documentées exigent — sinon le renderer
      // refuse leurs découpes et une fiche lue partout devient invisible nulle part.
      // LA HAUTEUR D'UNE BAIE, QUAND LE DOSSIER NE LA DONNE QUE PAR MORCEAUX : le plan écrit
      // l'allège, la façade cote le linteau, et leur différence est la hauteur de l'ouverture.
      // C'est ce qui manquait à des ouvertures pourtant mesurées pour être réellement percées.
      const withLintel = openingHeightsFromLintel(enriched, dossierLintel(altitudeMarks));
      // LA COUVERTURE COTÉE PAR LES FAÇADES suit le plan : c'est une MESURE du dossier, au même
      // titre qu'une hauteur de baie. Elle ne pose aucun toit — la toiture reste une décision de
      // l'utilisateur —, mais quand il la crée, elle prend la sablière et le faîtage écrits plutôt
      // qu'un faîtage d'aperçu (voir defaultRoofForLevel).
      const documentedRoof = dossierRoof(altitudeMarks);
      if (documentedRoof) withLintel.documentedRoof = documentedRoof;
      // The trace is still in source coordinates. This reader currently accepts one level only;
      // the registration offset is applied before matching it with the assembled wall geometry.
      const sourceTrace = sources.length === 1 ? sources[0].plan.pdfEvidence?.roofTrace : undefined;
      const offset = assembled.alignment[0]?.offset ?? { x: 0, y: 0 };
      const shiftRoofPoint = (p: { x: number; y: number }) => ({ x: p.x + offset.x, y: p.y + offset.y });
      const trace = sourceTrace ? { ...sourceTrace, outline: sourceTrace.outline.map(shiftRoofPoint), panes: sourceTrace.panes.map(p => p.map(shiftRoofPoint)), ridge: sourceTrace.ridge.map(shiftRoofPoint) as [{ x: number; y: number }, { x: number; y: number }] } : undefined;
      const accommodated = accommodateDocumentedOpenings(resolveTracedRoofs(withLintel, trace, altitudeMarks, flatRoofLines));
      // L'ACROTÈRE N'EST PAS UN ÉTAGE (bug production « gros volume supérieur ») : un niveau
      // TOITURE dont la hauteur n'est pas cotée recevait la hauteur d'aperçu (2,70 m) et ses
      // murs d'acrotère devenaient un volume plein qui écrasait la façade. Sa hauteur est celle
      // que le dossier DOCUMENTE : l'acrotère lu sur la coupe, sinon l'altitude la plus haute
      // écrite sur les façades au-dessus de sa dalle. Sans preuve, la hauteur d'aperçu reste —
      // mais elle est bornée par ce qu'un acrotère peut mesurer, jamais un étage.
      {
        const roofLevels = accommodated.levels.filter((level) => /toiture|roof|terrasse/i.test(level.name));
        if (roofLevels.length > 0) {
          const documentedAcroterium = constraints.roof.acroteriumHeight?.value ?? null;
          const highestAltitude = altitudeMarks.length > 0 ? Math.max(...altitudeMarks.map((mark) => mark.altitude)) : null;
          for (const level of roofLevels) {
            if (level.heightStatus === "known") continue;
            const fromAltitude = highestAltitude !== null ? highestAltitude - level.elevationZ : null;
            const parapet = documentedAcroterium ?? (fromAltitude !== null && fromAltitude >= 0.05 && fromAltitude <= 3 ? fromAltitude : null);
            // Sans preuve : une APERTE d'acrotère (1,00 m), même statut d'aperçu que la hauteur
            // d'étage qu'elle remplace — jamais une cote, jamais un étage plein.
            const PREVIEW_PARAPET_M = 1.0;
            const height = parapet ?? PREVIEW_PARAPET_M;
            level.height = Math.round(height * 100) / 100;
            accommodated.walls.forEach((wall) => {
              if (wall.levelId === level.id && wall.heightStatus !== "known" && wall.height > level.height) wall.height = level.height;
            });
          }
        }
      }
      const plan = withReliability(accommodated, [
        ...(assembled.plan.reliability?.findings ?? []),
        ...openingsAgainstElevationsFindings(accommodated, elevations),
      ]);
      // --- CONTRÔLE CROISÉ AVANT EXTRUSION (point 7) --------------------------------------------
      // Aucune correction ici : un constat. Ce qui est contradictoire est nommé avec ses DEUX
      // sources, et la scène n'est présentée comme fidèle que si rien de bloquant ne subsiste.
      const extrusion = checkBeforeExtrusion(plan, {
        unmatched: unmatchedJoinery,
        voids: ceilingEnrichments.map((entry) => ({ levelId: entry.levelId, declared: entry.voidDeclared })),
        // Les niveaux qui abritent réellement des pièces : ce sont les plans NUMÉROTÉS. Une terrasse
        // de toiture n'a ni ouverture ni hauteur cotée, et l'exiger d'elle bloquerait l'extrusion.
        habitable: sources.flatMap((source, index) => (typeof source.level === "number" ? [`level-${index}`] : [])),
      });
      // --- AMÉNAGEMENT EXTÉRIEUR (ticket « PLAN DE MASSE / AMÉNAGEMENT ») ----------------------
      //
      // Lu EN DERNIER, et pour une raison de fond : le plan de masse n'a pas de repère propre. Il se
      // recale sur le bâtiment, donc le bâtiment doit déjà exister. Ce qui en sort — piscine,
      // terrasses, plantations — vit dans `plan.site` et NULLE PART AILLEURS : ni un mur, ni une
      // ouverture, ni un niveau n'est touché par cette lecture.
      let site: SitePlan | null = null;
      const siteDocument = project.documents.find((document) => document.pageType === "plan_masse")
        ?? project.documents.find((document) => document.type === "site_plan");
      if (deps.readSitePlan && siteDocument && plan.levels.length > 0) {
        const groundId = plan.levels[0].id;
        const groundWalls = plan.walls.filter((wall) => wall.levelId === groundId).map((wall) => ({ ax: wall.start.x, ay: wall.start.y, bx: wall.end.x, by: wall.end.y }));
        const bytes = await deps.getFile({ userId: user.userId, projectId: id, documentId: siteDocument.sourceDocumentId ?? siteDocument.id });
        if (bytes && groundWalls.length > 0) {
          const read = await deps.readSitePlan({
            bytes: new Uint8Array(bytes).buffer as ArrayBuffer,
            pageNumber: pageNumberOf(siteDocument.viewId) ?? 1,
            documentId: siteDocument.id,
            documentName: siteDocument.filename,
            buildingWalls: groundWalls,
          }).catch(() => null);
          if (read?.ok) { site = read.site; statuses.set(siteDocument.id, "analyzed"); }
          else if (read) siteRefusal = read.reason;
        }
      }
      // UN SITE LU SUR LA PAGE D'UN NIVEAU : la piscine hachurée d'un plan scanné vit DANS la page
      // du plan, pas sur une planche de masse que le dossier ne possède pas. Elle est reprise telle
      // quelle — recale du même décalage que son niveau pour rester devant ses murs.
      // LE SITE LU SUR UNE PLANCHE CAD (cad-site.ts) est déjà posé dans le repère du bâtiment par
      // l'assemblage, avec ses terrasses et ses jardins : il est repris tel quel.
      if (!site && plan.site) site = plan.site;
      if (!site) {
        const rasterSiteIndex = sources.findIndex((source) => source.plan.site);
        if (rasterSiteIndex >= 0) {
          const offset = assembled.alignment[rasterSiteIndex]?.offset ?? { x: 0, y: 0 };
          const rasterSite = sources[rasterSiteIndex].plan.site!;
          site = offset.x === 0 && offset.y === 0 ? rasterSite : {
            ...rasterSite,
            pools: rasterSite.pools.map((pool) => ({ ...pool, polygon: pool.polygon.map((point) => ({ x: point.x + offset.x, y: point.y + offset.y })) })),
          };
        }
      }
      let finalPlan = canonicalizeArchitecture(site ? { ...plan, site } : plan, sources.map((source, index) => ({
        levelId: assembled.levels[index].id, offset: assembled.alignment[index].offset, plan: source.plan,
      })));
      finalPlan.canonicalArchitecture = { version: 1, elements: elementsFromDocumentaryMentions(architecturalEvidence) };
      // LES MATIÈRES ÉCRITES SUR LES FAÇADES. Lues en dernier, sur le bâtiment fini : elles ne
      // changent aucun mur, elles disent de quoi il est fait. Une page illisible n'empêche rien.
      // LA TOITURE NE COUVRE PAS UNE TERRASSE DU DESSOUS (voir terrace-works.ts) : à faire ici, une
      // fois les niveaux empilés dans le même repère, et avant d'habiller les murs.
      finalPlan = openRoofOverTerraces(finalPlan);
      let glassGuardrails = false;
      const screenReadings: FacadeScreenReading[] = [];
      if (deps.readFacadeFinishes) {
        const notes: FacadeFinishNote[] = [];
        for (const document of project.documents) {
          const page = pageNumberOf(document.viewId);
          if (document.type !== "elevation" || document.mimeType !== "application/pdf" || page === null) continue;
          const bytes = await deps.getFile({ userId: user.userId, projectId: id, documentId: document.sourceDocumentId ?? document.id });
          if (!bytes) continue;
          const source = { documentId: document.id, page, label: document.viewName ?? document.filename, sha256: createHash("sha256").update(bytes).digest("hex") };
          notes.push(...await deps.readFacadeFinishes({ bytes: new Uint8Array(bytes).buffer as ArrayBuffer, pageNumber: page, source }).catch(() => []));
          const screens = deps.readFacadeScreens ? await deps.readFacadeScreens({ bytes: new Uint8Array(bytes).buffer as ArrayBuffer, pageNumber: page, source }).catch(() => null) : null;
          if (screens && screens.screens.length > 0) screenReadings.push(screens);
        }
        const finishes = applyFacadeFinishes(finalPlan, notes);
        if (finishes.length > 0) finalPlan.surfaceFinishes = [...(finalPlan.surfaceFinishes ?? []).filter((finish) => !finish.id.startsWith("facade-finish:")), ...finishes];
        glassGuardrails = notes.some((note) => note.kind === "glass-guardrail");
      }
      // LES OUVRAGES LUS SUR LES PLANS D'ÉTAGE : garde-corps de terrasse, pergola, bassin d'agrément
      // (voir terrace-works.ts). Ramenés dans le repère du bâtiment, à l'altitude de leur niveau.
      {
        const elements: FacadeElement[] = [], workFinishes: SurfaceFinish[] = [];
        const seenTubs: Array<{ x: number; y: number }> = [];
        for (let index = 0; index < sources.length; index++) {
          const works = sources[index].plan.pdfEvidence?.works, page = planPages.get(index);
          const level = finalPlan.levels.find((candidate) => candidate.id === assembled.levels[index]?.id);
          if (!works || !page || !level) continue;
          const document = project.documents.find((entry) => entry.id === page.documentId);
          const bytes = document ? await deps.getFile({ userId: user.userId, projectId: id, documentId: document.sourceDocumentId ?? document.id }) : null;
          if (!bytes) continue;
          const offset = assembled.alignment[index]?.offset ?? { x: 0, y: 0 };
          // Un même bassin redessiné sur le plan du niveau supérieur (vu d'en haut) n'en fait pas deux.
          const tubs = works.tubs.filter((tub) => { const centre = { x: (tub.minX + tub.maxX) / 2 + offset.x, y: (tub.minY + tub.maxY) / 2 + offset.y }; if (seenTubs.some((seen) => Math.hypot(seen.x - centre.x, seen.y - centre.y) < 1.5)) return false; seenTubs.push(centre); return true; });
          const built = elementsFromPlanWorks({ works: { ...works, tubs }, level, offset, glassGuardrails,
            source: { documentId: page.documentId, page: page.page, label: document?.viewName ?? document?.filename ?? "plan", sha256: createHash("sha256").update(bytes).digest("hex") } });
          elements.push(...built.elements); workFinishes.push(...built.finishes);
        }
        // LAMELLES ET BRISE-SOLEIL : chaque façade est recalée sur le plan, ou ne pose rien.
        for (const reading of screenReadings) { const placed = placeFacadeScreens(finalPlan, reading); elements.push(...placed.elements); workFinishes.push(...placed.finishes); }
        if (elements.length > 0) {
          finalPlan.facadeElements = [...(finalPlan.facadeElements ?? []).filter((element) => !element.id.startsWith("works:") && !element.id.startsWith("screens:")), ...elements];
          finalPlan.surfaceFinishes = [...(finalPlan.surfaceFinishes ?? []).filter((finish) => !finish.id.startsWith("finish:works:") && !finish.id.startsWith("finish:screens:")), ...workFinishes];
        }
      }
      finalPlan.architecturalCompleteness = buildArchitecturalCompleteness(finalPlan, architecturalEvidence);
      finalPlan = preserveArchitecturalLayers(project.plan??null, preserveRebuiltSite(project.plan??null, finalPlan));
      site = finalPlan.site ?? site;
      progress("saving", `${finalPlan.walls.length} murs, ${planOpeningCount(finalPlan)} ouvertures`);
      await deps.savePlan(id, user.userId, finalPlan);

      // Traçabilité (point 4 du ticket) : quel document a servi à quelle géométrie, avec quelle
      // confiance, et quelles contradictions restent à trancher. Écrite même quand le dossier ne
      // contient aucune coupe : la liste des contributions reste vraie et utile.
      // Les statuts des documents ont pu changer à la lecture du plan de masse : on les réécrit.
      if (site || siteRefusal) await deps.saveDocuments(id, user.userId, project.documents.map((document) => ({ ...document, analysisStatus: statuses.get(document.id) ?? document.analysisStatus })));
      const failedIds = new Set([...statuses.entries()].filter(([, status]) => status === "failed").map(([documentId]) => documentId));
      const levelIds = new Set(sourceDocumentIds);
      const architecture: ArchitectureAnalysis = {
        generatedAt: new Date().toISOString(),
        sections,
        elevations,
        constraints,
        contributions: buildContributions({
          documents: project.documents,
          levelDocumentIds: levelIds,
          failedDocumentIds: failedIds,
          sections,
          elevations,
          constraints,
          levelNameOf: (document) => (document.level === null ? null : levelDisplayName(document.level)),
          // Ce que le plan de masse a réellement produit, compté sur le résultat — jamais annoncé.
          site: site && siteDocument
            ? { documentId: siteDocument.id, contributed: describeSite(site) }
            : siteDocument && siteRefusal
              ? { documentId: siteDocument.id, contributed: [`Non exploité — ${siteRefusal}`] }
              : null,
        }),
        ...(allJoinery.length > 0 || altitudeMarks.length > 0 || ceilings.zones.length > 0
          ? {
            enrichment: {
              joinery: allJoinery,
              matches: matchesByLevel.flatMap((entry) => entry.matches.map((match) => ({ ...match, levelId: entry.levelId }))),
              unmatchedItems: unmatchedJoinery,
              unmatchedMarks: orphanMarks,
              facadeSpans: facadeSpansByLevel,
              altitudes: altitudeMarks,
              ceilingZones: ceilings.zones,
              rejectedCeilings: ceilings.rejected,
              extrusion,
            },
          }
          : {}),
      };
      if (deps.saveArchitecture) await deps.saveArchitecture(id, user.userId, architecture);

      return Response.json({
        levels: assembled.levels.map((level) => ({ id: level.id, name: level.name, elevationZ: level.elevationZ, height: level.height, heightStatus: level.heightStatus })),
        alignment: assembled.alignment,
        analyzed: sources.length,
        // Ce que le bâtiment CONTIENT réellement, compté sur le plan enregistré : c'est ce que le
        // suivi de reconstruction affiche à l'arrivée, plutôt qu'un « terminé » sans contenu.
        walls: finalPlan.walls.length,
        openings: planOpeningCount(finalPlan),
        // CE QUE LA SCÈNE DÉCOUPERA RÉELLEMENT : une ouverture mesurée mais sans hauteur documentée
        // n'est pas percée (aucune hauteur inventée) — annoncer 12 découpes quand le renderer en
        // fera 0 est exactement le mensonge que le dossier scanné réel a exposé.
        cuts: countCutOpenings(finalPlan),
        // Ce que les coupes/façades ont réellement changé, et ce qui reste à confirmer : jamais un
        // simple « analyse croisée effectuée » qui ne dirait pas ce qui a été appliqué.
        vertical: assembled.verticalSources,
        sectionsRead: sections.length,
        elevationsRead: elevations.length,
        inconsistencies: constraints.inconsistencies,
        // Ce que la géométrie produite a d'architecturalement impossible, avec les mesures qui
        // l'établissent. Vide quand rien n'a été relevé : ce champ ne pénalise jamais un dossier
        // correct.
        reliability: plan.reliability,
        // CE QUE L'ENRICHISSEMENT A RÉELLEMENT APPLIQUÉ, et ce qu'il n'a pas pu appliquer. Compté
        // sur le plan produit, jamais annoncé d'avance.
        joinery: {
          read: allJoinery.length,
          applied: matchesByLevel.reduce((total, entry) => total + entry.matches.length, 0),
          unmatched: unmatchedJoinery.length,
          orphanMarks: orphanMarks.length,
          otherStructures: allJoinery.length - joineryForBuilding.length,
          facadeSpans: facadeSpansByLevel.length,
          // Baies nées du croisement plan scanné × nomenclature (intervalle entre murs colinéaires
          // + fiche de cette largeur) : comptées séparément des ouvertures mesurées seules.
          documentedBays: documentedBays.length,
          facadeSplits: facadeSplitCount,
          facadeSolidConflicts,
          facadeMaxSolidOverlap: facadeReport.length > 0 ? Math.max(...facadeReport.map((entry) => entry.solidOverlap)) : 0,
        },
        // CE QUE LE PLAN DE MASSE A DONNÉ, ou pourquoi il n'a rien donné.
        site: site
          ? { pools: site.pools.length, surfaces: site.surfaces.length, landscape: site.landscape.length, pergolas: site.pergolas.length, refused: site.refused.length, matchRatio: site.registration.matchRatio }
          : siteRefusal ? { refusedReason: siteRefusal } : null,
        ceilings: { zones: ceilings.zones.length, doubleHeights: ceilings.zones.filter((zone) => zone.kind === "double-height").length, rejected: ceilings.rejected.length },
        altitudes: altitudeMarks.length,
        extrusion,
        // Un niveau demandé mais illisible doit être VISIBLE : sans cela, un bâtiment amputé
        // passerait pour un succès complet.
        failed: [...statuses.entries()].filter(([, status]) => status === "failed").map(([documentId]) => documentId),
        // CE QUI N'A PAS PU ÊTRE LU, NOMMÉ. Un « 1 plan illisible » qui ne dit pas lequel laisse
        // croire à un incident passager alors qu'il manque un niveau entier au bâtiment.
        failedDocuments: [...statuses.entries()]
          .filter(([, status]) => status === "failed")
          .map(([documentId]) => project.documents.find((document) => document.id === documentId))
          .filter((document): document is ProjectDocument => document !== undefined)
          .map((document) => ({ id: document.id, name: document.filename, ...(failures.has(document.id) ? { cause: failures.get(document.id)!.code } : {}) })),
      }, { status: 201 });
    } catch (error) {
      if (error instanceof AuthError) return Response.json({ error: "Authentification requise.", code: "UNAUTHENTICATED" }, { status: 401 });
      if (error instanceof SiteRebuildRegistrationError) return Response.json({
        error: "Le nouveau plan n’a pas pu être recalé avec les aménagements extérieurs existants. Le bâtiment et la piscine sont conservés ; aucune nouvelle maquette n’a été enregistrée.",
        code: "SITE_FRAME_CHANGED_RECONCILIATION_REQUIRED",
      }, { status: 409 });
      // La cause réelle part dans les journaux du serveur : un 500 muet ne se diagnostique pas.
      console.error("[rebuild] échec", error);
      return Response.json({ error: "Reconstruction impossible.", code: "REBUILD_FAILED" }, { status: 500 });
    }
  };
}


/** Décalage à appliquer aux cotes d'une planche annexe (plan de faux plafond) pour les poser sur le
 *  bâtiment assemblé : on superpose l'emprise des murs des deux dessins, puis on ajoute le recalage
 *  que l'assemblage a lui-même appliqué à ce niveau. Sans emprise exploitable, aucun décalage n'est
 *  inventé — les hauteurs restent lisibles, seule leur position devient approximative. */
function alignmentFor(plan: ProjectPlan, bounds: PageEnrichmentRead["wallBounds"], levelOffset: Coordinate | undefined): Coordinate {
  const shift = levelOffset ?? { x: 0, y: 0 };
  if (!bounds || plan.walls.length === 0) return shift;
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const wall of plan.walls) {
    for (const point of [wall.start, wall.end]) {
      minX = Math.min(minX, point.x); minY = Math.min(minY, point.y);
      maxX = Math.max(maxX, point.x); maxY = Math.max(maxY, point.y);
    }
  }
  return {
    x: shift.x + (minX + maxX) / 2 - (bounds.minX + bounds.maxX) / 2,
    y: shift.y + (minY + maxY) / 2 - (bounds.minY + bounds.maxY) / 2,
  };
}
