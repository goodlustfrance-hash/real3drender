// Vues d'un document CAD (ticket « DWG PROFESSIONNEL : DÉTECTION DES VUES / CALQUES »).
//
// Deux opérations, et une seule règle : rien n'est importé sans que l'utilisateur ait vu et validé.
//
//   GET  -> ce que le fichier contient RÉELLEMENT : une vue (le parcours reste automatique) ou
//           plusieurs, avec pour chacune un aperçu tracé depuis sa géométrie, le rôle proposé et
//           ce qui a produit la proposition.
//   POST -> les vues COCHÉES deviennent des documents logiques du MÊME projet, chacun pointant
//           vers le fichier d'origine. Le fichier, lui, reste dans le dossier comme pièce source :
//           aucune information n'est supprimée, et on peut toujours revenir en arrière.
//
// Le handler est PUR au sens du projet : toutes ses dépendances (session, projet, fichier, lecture
// CAD) sont injectées, il se teste sans serveur et n'appelle aucun service externe.
import { AuthError } from "../auth/errors.ts";
import type { AuthenticatedUser } from "../auth/users.ts";
import type { CanonicalCADDocument } from "../cad/canonical-cad.ts";
import { detectCADViews, extractCADView, type CADView } from "../cad/cad-views.ts";
import { viewPreviewDataUri } from "../cad/cad-view-preview.ts";
import { layerFilterOf } from "../cad/cad-layers.ts";
import { canonicalSummary } from "../cad/canonical-cad.ts";
import { analysableDocuments, documentSetReadiness, orderedFloorDocuments, PROJECT_DOCUMENT_TYPES, type ProjectDocument, type ProjectDocumentLevel, type ProjectDocumentType } from "./project-document.ts";
import { documentTypeOf, isPreselected, isUsefulPage, PAGE_TYPE_LABELS, type PdfPageType } from "./pdf-page-classification.ts";
import { isPdf, type PageVisual, type PdfPage } from "./pdf-pages.ts";
import { readPdfPages } from "./pdf-page-reading.ts";

export interface DocumentViewsDeps {
  requireUser: () => Promise<AuthenticatedUser>;
  getProject: (id: string, userId: string) => Promise<{ id: string; documents: ProjectDocument[] } | null>;
  getFile: (params: { userId: string; projectId: string; documentId: string }) => Promise<Buffer | null>;
  /** Lecture CAD réelle, par le registre d'adapters — jamais un adapter en particulier. */
  readCad: (input: { bytes: ArrayBuffer; filename: string; mimeType: string }) => Promise<CanonicalCADDocument>;
  isCad: (input: { filename: string; mimeType: string }) => boolean;
  saveDocuments: (id: string, userId: string, documents: ProjectDocument[]) => Promise<unknown>;
  newId: () => string;
  now: () => string;
}

/** Le rôle CAD proposé, traduit dans le vocabulaire du dossier. « detail » et « unknown » deviennent
 *  "other" : un détail technique n'est pas un plan de niveau, et l'ignorer serait aussi faux que de
 *  le faire passer pour un étage. */
const TYPE_BY_ROLE: Record<CADView["role"], ProjectDocumentType> = {
  floor_plan: "floor_plan", roof_plan: "roof_plan", site_plan: "site_plan",
  elevation: "elevation", section: "section", foundation: "other", detail: "other", unknown: "other",
};

export interface CADViewCard {
  id: string;
  name: string;
  role: CADView["role"];
  type: ProjectDocumentType;
  level: ProjectDocumentLevel;
  confidence: number;
  reason: string;
  origin: CADView["origin"];
  space: string;
  layers: string[];
  counts: CADView["counts"];
  titles: string[];
  /** PAGE d'un PDF (ticket « PDF MULTIPAGE ») : une liasse d'architecte est décomposée exactement
   *  comme une planche CAD multi-vues — mêmes cartes, même validation, même import. Absents pour
   *  une vue CAD, qui n'a pas de numéro de page. */
  page?: number;
  pageType?: PdfPageType;
  pageTypeLabel?: string;
  /** L'ouvrage nommé par la page quand ce n'est pas l'ouvrage principal (« Loge gardien »). */
  structure?: string | null;
  scale?: string | null;
  /** Ce que cette page a le droit d'apporter : c'est ce qui empêche une fondation de créer des murs
   *  ou un faux plafond de remplacer la maçonnerie. */
  contributionAllowed?: string[];
  /** Aperçu SVG en data URI, tracé depuis la géométrie de la vue. `null` si la vue n'a rien à
   *  montrer — on préfère l'absence d'aperçu à un cadre vide présenté comme un dessin. */
  preview: string | null;
  /** Pré-cochée : les vues dont le rôle est sûr et exploitable. Un détail technique ou une vue non
   *  identifiée ne s'importe pas par défaut. */
  selected: boolean;
}

function toCard(document: CanonicalCADDocument, view: CADView, annotations = false): CADViewCard {
  const type = TYPE_BY_ROLE[view.role];
  return {
    id: view.id, name: view.name, role: view.role, type,
    level: view.level, confidence: view.confidence, reason: view.reason,
    origin: view.origin, space: view.space, layers: view.layers, counts: view.counts, titles: view.titles,
    preview: viewPreviewDataUri(extractCADView(document, view), annotations ? {annotations:true,width:1400,height:1000,padding:35} : undefined),
    // Une copie d'un dessin déjà proposé n'est jamais cochée d'office : elle deviendrait un second
    // étage au même niveau.
    selected: type !== "other" && !view.duplicateOf,
  };
}

/** Une page de liasse, présentée avec le MÊME vocabulaire qu'une vue CAD : l'interface, la
 *  validation et l'import n'ont ainsi qu'une seule forme à connaître. `counts` et `layers` sont
 *  vides — une page de PDF n'a ni calques ni entités — et l'interface ne les affiche donc pas. */
function toPageCard(page: PdfPage, preview: string | null): CADViewCard {
  const { classification } = page;
  return {
    id: page.pageId,
    name: `p.${page.pageNumber} — ${classification.label}`,
    role: "unknown",
    type: documentTypeOf(classification.type, classification.level),
    level: classification.level,
    confidence: classification.confidence,
    reason: classification.reason,
    origin: "document",
    space: `Page ${page.pageNumber}`,
    layers: [],
    counts: { lines: 0, polylines: 0, arcs: 0, blocks: 0, texts: page.items.length, dimensions: 0 },
    titles: [],
    preview,
    selected: isPreselected(classification),
    page: page.pageNumber,
    pageType: classification.type,
    pageTypeLabel: PAGE_TYPE_LABELS[classification.type],
    structure: classification.structure,
    scale: classification.scale,
    contributionAllowed: classification.contributionAllowed,
  };
}

export function createListDocumentViewsHandler(deps: DocumentViewsDeps) {
  return async function GET(_request: Request, context: { params: Promise<{ id: string; documentId: string }> }) {
    try {
      const user = await deps.requireUser();
      const { id, documentId } = await context.params;
      const project = await deps.getProject(id, user.userId);
      const document = project?.documents.find((entry) => entry.id === documentId);
      if (!project || !document) return Response.json({ error: "Document introuvable.", code: "DOCUMENT_NOT_FOUND" }, { status: 404 });
      // UNE LIASSE PDF EST UN DOSSIER, PAS UN PLAN (ticket « PDF MULTIPAGE »).
      //
      // C'est ici que se jouait le défaut : un PDF n'avait « pas de vues », donc il entrait dans le
      // pipeline comme UN document, et seule sa page 1 était analysée. Sur les trois liasses Villa
      // Mimoun, cette page 1 est une COUVERTURE VIDE — d'où « Aucun plan de niveau n'a pu être
      // analysé » alors que le RDC et l'étage étaient pages 3 et 4.
      if (isPdf(document.mimeType, document.filename)) {
        const bytes = await deps.getFile({ userId: user.userId, projectId: id, documentId });
        if (!bytes) return Response.json({ error: "Fichier introuvable.", code: "DOCUMENT_FILE_MISSING" }, { status: 404 });
        let pages: PdfPage[];
        let visuals: Map<number, PageVisual>;
        try {
          // LE FICHIER EST LU AVANT D'ÊTRE CLASSÉ, et une seule fois. Un dossier scanné ne porte
          // aucun texte : sans le rendu des pixels et la lecture OCR du titre, ses 33 pages
          // seraient toutes « page de garde ». Le résultat est mis en cache par empreinte du
          // fichier — voir pdf-page-reading.ts.
          const reading = await readPdfPages(bytes, { previews: true });
          pages = reading.pages;
          visuals = reading.visuals;
        } catch (error) {
          // PDF illisible : le parcours simple reprend la main, le document reste tel quel.
          return Response.json({ pdf: true, cad: false, multiple: false, views: [], error: error instanceof Error ? error.message : "Lecture du PDF impossible." });
        }
        const useful = pages.filter((page) => isUsefulPage(page.classification));
        // Un PDF d'une seule page utile n'a rien à faire décomposer : le parcours reste automatique.
        if (useful.length <= 1) return Response.json({ pdf: true, cad: false, multiple: false, views: [], pages: pages.length });
        const cards = useful.map((page) => toPageCard(page, visuals.get(page.pageNumber)?.preview ?? null));
        return Response.json({
          pdf: true, cad: false, multiple: true, views: cards,
          pages: pages.length,
          // Les pages écartées sont DITES : une couverture ignorée en silence ferait croire à une
          // page perdue.
          ignored: pages.filter((page) => !isUsefulPage(page.classification)).map((page) => ({ page: page.pageNumber, label: page.classification.label })),
        });
      }

      // Une photo n'a pas de vues : la question ne se pose plus que pour un fichier CAD.
      if (!deps.isCad({ filename: document.filename, mimeType: document.mimeType })) return Response.json({ cad: false, multiple: false, views: [] });

      const bytes = await deps.getFile({ userId: user.userId, projectId: id, documentId });
      if (!bytes) return Response.json({ error: "Fichier introuvable.", code: "DOCUMENT_FILE_MISSING" }, { status: 404 });
      let canonical: CanonicalCADDocument;
      try {
        canonical = await deps.readCad({ bytes: new Uint8Array(bytes).buffer as ArrayBuffer, filename: document.filename, mimeType: document.mimeType });
      } catch (error) {
        // Un fichier illisible ne doit pas bloquer le dossier : le parcours simple reprend la main.
        return Response.json({ cad: true, multiple: false, views: [], error: error instanceof Error ? error.message : "Lecture CAD impossible." });
      }
      const views = detectCADViews(canonical);
      const filter = layerFilterOf(canonical);
      const counts = canonicalSummary(canonical);
      return Response.json({
        cad: true,
        multiple: views.length > 1,
        views: views.map((view) => toCard(canonical, view, new URL(_request.url).searchParams.get("annotations") === "1")),
        layers: { kept: filter.kept, excluded: filter.excluded, prefersNamedLayers: filter.prefersNamedLayers },
        // Résumé BIM : ce que la maquette contient RÉELLEMENT, compté sur le modèle lu — affiché
        // avant la création du projet 3D (ticket IFC). Absent pour un dessin sans sémantique.
        ...(counts.semantic ? {
          bim: {
            format: canonical.sourceFormat,
            levels: counts.levels, spaces: counts.spaces, walls: counts.walls,
            doors: counts.doors, windows: counts.windows, elements: counts.elements,
            levelNames: canonical.levels.map((level) => level.name),
            ...(typeof canonical.metadata.schema === "string" && canonical.metadata.schema ? { schema: canonical.metadata.schema } : {}),
            ...(typeof canonical.metadata.project === "string" ? { project: canonical.metadata.project } : {}),
            // Ce que le fichier contient MAIS qui n'a pas pu être reconstruit (mur-rideau sans
            // géométrie propre, surface déclarée qui contredit son contour, ouverture sans mur
            // hôte…). Affiché AVANT la création du projet : l'utilisateur doit le savoir avant, pas
            // le découvrir après.
            notes: canonical.warnings.filter((warning) => /NON reconstruits|sans mur hôte|sans hauteur|Aucune unité|ne correspond pas/i.test(warning)),
          },
        } : {}),
      });
    } catch (error) {
      if (error instanceof AuthError) return Response.json({ error: "Authentification requise.", code: "UNAUTHENTICATED" }, { status: 401 });
      return Response.json({ error: "Lecture des vues impossible.", code: "VIEWS_FAILED" }, { status: 500 });
    }
  };
}

/** `selected` est OPTIONNEL et ne vaut que `false` pour dire « attachée mais non exploitée » : un
 *  client qui n'envoie que les pages cochées, comme avant, garde exactement l'ancien comportement. */
interface SelectedView { id?: unknown; type?: unknown; level?: unknown; name?: unknown; selected?: unknown }

function levelOf(value: unknown, fallback: ProjectDocumentLevel): ProjectDocumentLevel {
  if (value === null || typeof value === "number" || value === "roof" || value === "roof_terrace") return value as ProjectDocumentLevel;
  return fallback;
}

export function createCreateDocumentViewsHandler(deps: DocumentViewsDeps) {
  return async function POST(request: Request, context: { params: Promise<{ id: string; documentId: string }> }) {
    try {
      const user = await deps.requireUser();
      const { id, documentId } = await context.params;
      const project = await deps.getProject(id, user.userId);
      const document = project?.documents.find((entry) => entry.id === documentId);
      if (!project || !document) return Response.json({ error: "Document introuvable.", code: "DOCUMENT_NOT_FOUND" }, { status: 404 });

      const body = await request.json().catch(() => null) as { views?: SelectedView[] } | null;
      const selected = Array.isArray(body?.views) ? body!.views! : [];
      if (selected.length === 0) return Response.json({ error: "Aucune vue sélectionnée.", code: "NO_VIEW_SELECTED" }, { status: 400 });

      const bytes = await deps.getFile({ userId: user.userId, projectId: id, documentId });
      if (!bytes) return Response.json({ error: "Fichier introuvable.", code: "DOCUMENT_FILE_MISSING" }, { status: 404 });

      // LIASSE PDF : chaque page retenue devient un document LOGIQUE du même projet, qui pointe vers
      // le fichier d'origine et vers son numéro de page. Le PDF n'est jamais recopié : c'est le même
      // mécanisme que les vues d'une planche CAD (sourceDocumentId + viewId), et rien en aval n'a
      // besoin de savoir d'où vient le document.
      if (isPdf(document.mimeType, document.filename)) {
        // Même lecture que l'écran de vérification — le cache est chaud, aucun pixel n'est rendu :
        // une page ne peut donc pas être classée autrement à l'import qu'à l'affichage.
        const pages = new Map((await readPdfPages(bytes)).pages.map((page) => [page.pageId, page] as const));
        // Le NOM que l'utilisateur a réellement vu sur la carte. La lecture visuelle qui l'a produit
        // (« Dessin technique », « Image / rendu ») a coûté un rendu complet du PDF au GET : la
        // refaire ici doublerait l'attente sur une liasse de 33 pages scannées, pour retrouver un
        // libellé que le client vient de recevoir. Il est repris tel quel — borné et nettoyé, comme
        // le nom d'une vue CAD — et il ne décide de rien : le rôle et le niveau, eux, sont validés.
        const cardName = new Map(selected.flatMap((choice) => (typeof choice.id === "string" && typeof choice.name === "string" && choice.name.trim()
          ? [[choice.id, choice.name.trim().slice(0, 120)] as const] : [])));
        const exploited = selected.filter((choice) => choice.selected !== false);
        const createdPages: ProjectDocument[] = [];
        for (const choice of exploited) {
          const page = typeof choice.id === "string" ? pages.get(choice.id) : undefined;
          if (!page) continue;
          const { classification } = page;
          const proposed = documentTypeOf(classification.type, classification.level);
          const type = typeof choice.type === "string" && PROJECT_DOCUMENT_TYPES.includes(choice.type as ProjectDocumentType) ? (choice.type as ProjectDocumentType) : proposed;
          const level = levelOf(choice.level, classification.level);
          const corrected = type !== proposed || level !== classification.level;
          createdPages.push({
            id: deps.newId(),
            projectId: id,
            filename: `${document.filename} — ${cardName.get(page.pageId) ?? `p.${page.pageNumber} ${classification.label}`}`,
            mimeType: document.mimeType,
            byteSize: document.byteSize,
            type,
            level,
            confirmedByUser: true,
            confidence: corrected ? 1 : classification.confidence,
            source: corrected ? "user" : "ai",
            order: project.documents.length + createdPages.length,
            analysisStatus: "pending",
            createdAt: deps.now(),
            sourceDocumentId: documentId,
            viewId: page.pageId,
            viewName: cardName.get(page.pageId) ?? `p.${page.pageNumber} — ${classification.label}`,
            // Le RÔLE de la page voyage avec elle : l'enrichissement architectural (menuiseries,
            // façades, hauteurs sous plafond) doit savoir à quelle page demander quoi, et le type de
            // document ne le dit pas — un repérage, un faux plafond et un détail constructif sont
            // tous « other ».
            pageType: classification.type,
            // Provenance conservée telle qu'elle a été LUE : le cartouche qui a décidé, l'ouvrage
            // nommé, l'échelle. Aucune information de classement n'est perdue.
            viewProvenance: {
              space: `Page ${page.pageNumber}`,
              origin: classification.sourceKind,
              layers: [classification.type, ...(classification.structure ? [classification.structure] : []), ...(classification.scale ? [classification.scale] : []), ...classification.contributionAllowed],
            },
          });
        }
        // UNE PAGE NON COCHÉE N'EST PAS UNE PAGE JETÉE (ticket « PDF MULTIPAGE RASTER », §6).
        //
        // Auparavant elle partait dans `excludedViewIds` : le dossier n'en gardait aucune trace, et
        // un détail de piscine, une nomenclature de menuiserie ou un rendu disparaissaient du projet
        // sans que rien ne le dise. Elles rejoignent désormais le dossier comme les autres, avec une
        // seule différence — elles n'alimentent pas la géométrie : `analysisStatus: "skipped"`.
        // Décocher redevient ce que le mot veut dire : « ne t'en sers pas », pas « oublie-la ».
        const chosen = new Set(createdPages.map((entry) => entry.viewId));
        const attachedPages: ProjectDocument[] = [...pages.values()]
          .filter((page) => !chosen.has(page.pageId))
          .map((page, index) => ({
            id: deps.newId(),
            projectId: id,
            filename: `${document.filename} — ${cardName.get(page.pageId) ?? `p.${page.pageNumber} ${page.classification.label}`}`,
            mimeType: document.mimeType,
            byteSize: document.byteSize,
            type: "other" as ProjectDocumentType,
            level: null,
            // La décision est prise : ne pas la reposer à chaque chargement sous forme de
            // « document à confirmer », ce qui bloquerait la reconstruction sur 30 pages annexes.
            confirmedByUser: true,
            confidence: page.classification.confidence,
            source: "user" as const,
            order: project.documents.length + createdPages.length + index,
            analysisStatus: "skipped" as const,
            createdAt: deps.now(),
            sourceDocumentId: documentId,
            viewId: page.pageId,
            viewName: cardName.get(page.pageId) ?? `p.${page.pageNumber} — ${page.classification.label}`,
            pageType: page.classification.type,
            viewProvenance: { space: `Page ${page.pageNumber}`, origin: page.classification.sourceKind, layers: [page.classification.type, "non exploitée"] },
          }));
        if (createdPages.length === 0 && attachedPages.length === 0) return Response.json({ error: "Aucune page reconnue dans cette sélection.", code: "NO_VIEW_MATCHED" }, { status: 400 });
        const kept = project.documents
          .filter((entry) => entry.sourceDocumentId !== documentId)
          .map((entry) => (entry.id === documentId
            ? { ...entry, type: "other" as ProjectDocumentType, level: null, confirmedByUser: true, analysisStatus: "skipped" as const, isViewSource: true }
            : entry));
        const all = [...kept, ...createdPages, ...attachedPages];
        await deps.saveDocuments(id, user.userId, all);
        return Response.json({ documents: all, readiness: documentSetReadiness(all), created: createdPages.length });
      }

      const canonical = await deps.readCad({ bytes: new Uint8Array(bytes).buffer as ArrayBuffer, filename: document.filename, mimeType: document.mimeType });
      const views = new Map(detectCADViews(canonical).map((view) => [view.id, view] as const));

      // Une vue DÉCOCHÉE n'est pas une vue jetée (même règle que les pages d'une liasse PDF) :
      // elle reste attachée au dossier comme référence, sans alimenter la géométrie. C'est ce qui
      // empêche une COPIE de plan cochée malgré tout — ou envoyée par un client qui l'ignore —
      // de devenir un second niveau identique (mesuré : le morceau détaché d'un rez-de-chaussée
      // importé au même niveau 0 bloquait la reconstruction).
      const exploited = selected.filter((choice) => choice.selected !== false);
      const created: ProjectDocument[] = [];
      for (const choice of exploited) {
        const view = typeof choice.id === "string" ? views.get(choice.id) : undefined;
        if (!view) continue;
        const proposed = TYPE_BY_ROLE[view.role];
        const type = typeof choice.type === "string" && PROJECT_DOCUMENT_TYPES.includes(choice.type as ProjectDocumentType) ? (choice.type as ProjectDocumentType) : proposed;
        // Un rôle corrigé par l'utilisateur est un rôle CONFIRMÉ : la devinette ne le réécrit plus,
        // et la reconstruction ne redemandera pas ce qu'il vient de trancher.
        const corrected = type !== proposed || (choice.level !== undefined && levelOf(choice.level, view.level) !== view.level);
        created.push({
          id: deps.newId(),
          projectId: id,
          filename: `${document.filename} — ${typeof choice.name === "string" && choice.name.trim() ? choice.name.trim().slice(0, 120) : view.name}`,
          mimeType: document.mimeType,
          byteSize: document.byteSize,
          type,
          level: levelOf(choice.level, view.level),
          confirmedByUser: true,
          confidence: corrected ? 1 : view.confidence,
          source: corrected ? "user" : "ai",
          order: project.documents.length + created.length,
          analysisStatus: "pending",
          createdAt: deps.now(),
          sourceDocumentId: documentId,
          viewId: view.id,
          viewName: view.name,
          viewProvenance: { space: view.space, origin: view.origin, layers: view.layers },
        });
      }
      if (created.length === 0) return Response.json({ error: "Aucune vue reconnue dans cette sélection.", code: "NO_VIEW_MATCHED" }, { status: 400 });
      // UN NIVEAU DÉJÀ PORTÉ PAR LE DOSSIER N'EST PAS REPRIS. Une planche ajoutée à un projet qui a
      // déjà son rez-de-chaussée ne doit pas en poser un second : la reconstruction serait refusée
      // (« deux documents désignent le même niveau ») sans que l'utilisateur ait rien demandé. Le
      // dessin reste attaché au dossier comme référence ; son rôle se change ensuite à la main.
      const taken = new Set(orderedFloorDocuments(analysableDocuments(project.documents.filter((entry) => entry.sourceDocumentId !== documentId && entry.id !== documentId))).map((entry) => String(entry.level)));
      for (const entry of created) {
        if ((entry.type !== "floor_plan" && entry.type !== "roof_plan") || entry.level === null) continue;
        const key = String(entry.level);
        if (taken.has(key)) { entry.type = "other"; entry.level = null; entry.analysisStatus = "skipped"; }
        else taken.add(key);
      }
      const chosenIds = new Set(created.map((entry) => entry.viewId));
      const attached: ProjectDocument[] = [...views.values()]
        .filter((view) => !chosenIds.has(view.id))
        .map((view, index) => ({
          id: deps.newId(),
          projectId: id,
          filename: `${document.filename} — ${view.name}`,
          mimeType: document.mimeType,
          byteSize: document.byteSize,
          type: "other" as ProjectDocumentType,
          level: null,
          // La décision est prise : ne pas la reposer à chaque chargement sous forme de document
          // à confirmer, ce qui bloquerait la reconstruction sur des annexes.
          confirmedByUser: true,
          confidence: view.confidence,
          source: "user" as const,
          order: project.documents.length + created.length + index,
          analysisStatus: "skipped" as const,
          createdAt: deps.now(),
          sourceDocumentId: documentId,
          viewId: view.id,
          viewName: view.name,
          viewProvenance: { space: view.space, origin: view.origin, layers: [...view.layers.slice(0, 3), "non exploitée"] },
        }));

      // Le fichier d'origine reste dans le dossier — c'est la pièce réelle, et sa suppression
      // emporterait les vues avec elle. Il n'est simplement plus analysé comme un plan.
      const documents = project.documents
        .filter((entry) => entry.sourceDocumentId !== documentId)
        .map((entry) => (entry.id === documentId
          ? { ...entry, type: "other" as ProjectDocumentType, level: null, confirmedByUser: true, analysisStatus: "skipped" as const, isViewSource: true }
          : entry));
      const next = [...documents, ...created, ...attached];
      await deps.saveDocuments(id, user.userId, next);
      // Même charge utile que la liste des documents : l'interface applique une seule forme de
      // réponse, quelle que soit l'opération qui l'a produite.
      return Response.json({ documents: next, readiness: documentSetReadiness(next), created: created.length });
    } catch (error) {
      if (error instanceof AuthError) return Response.json({ error: "Authentification requise.", code: "UNAUTHENTICATED" }, { status: 401 });
      return Response.json({ error: "Création des vues impossible.", code: "VIEWS_CREATE_FAILED" }, { status: 500 });
    }
  };
}
