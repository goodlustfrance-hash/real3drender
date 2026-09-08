import type { ProjectDocument } from "./project-document.ts";
import { documentTypeOf, type PdfPageClassification } from "./pdf-page-classification.ts";

// TOUTE PAGE UTILE D'UNE LIASSE RESTE ATTACHÉE AU PROJET (ticket « PAGES MENUISERIE DÉTECTÉES MAIS
// ABSENTES DU PROJET »).
//
// CE QUI S'EST RÉELLEMENT PASSÉ, mesuré sur le dossier Villa Mimoun. La décomposition d'un PDF est
// un INSTANTANÉ : elle est prise une fois, à l'import, et le résultat est gelé dans le projet. Le
// classificateur a ensuite appris à reconnaître deux familles de pages — le repérage menuiserie et
// les coupes de faux plafond. Les liasses déjà importées, elles, n'ont jamais été revues :
//
//   Maçonnerie (9 p.)    : p.2 à p.6 attachées — p.7, p.8, p.9 « Repérage menuiserie » ABSENTES
//   Façades/coupes (8 p.): p.1 à p.5 et p.7 attachées — p.6 « Repérage menuiserie » ABSENTE
//   Faux plafond (5 p.)  : p.2 et p.3 attachées — p.4, p.5 « Coupes de faux plafond » ABSENTES
//
// Toutes les pages manquantes, et elles seules, appartiennent aux deux familles apprises depuis.
// Conséquence : aucune fiche de menuiserie n'entrait dans la reconstruction, les 38 ouvertures
// restaient génériques, et les baies de façade ne pouvaient pas être confirmées.
//
// La réconciliation ci-dessous rattache ce qui manque, sans jamais rien redécomposer : les pages
// déjà présentes ne sont pas touchées (un type ou un niveau corrigé à la main le reste), les pages
// écartées volontairement le restent, et l'identifiant de page est celui du PDF — un rechargement
// ou un redémarrage retrouve donc exactement le même ensemble.
export interface ReconcilablePage {
  pageId: string;
  pageNumber: number;
  classification: PdfPageClassification;
}

export interface PageReconciliation {
  documents: ProjectDocument[];
  /** Ce qui a été rattaché, pour le dire plutôt que de le faire en silence. */
  attached: Array<{ sourceDocumentId: string; viewId: string; label: string }>;
}

/** Une liasse est une SOURCE si elle a déjà donné des pages, ou si elle est marquée comme telle. */
const isSource = (document: ProjectDocument, documents: ProjectDocument[]): boolean =>
  document.isViewSource === true || documents.some((entry) => entry.sourceDocumentId === document.id);

export async function reconcilePdfPages(input: {
  documents: ProjectDocument[];
  /** Les pages d'une liasse, lues comme à l'import. */
  listPages: (documentId: string) => Promise<ReconcilablePage[] | null>;
  newId: () => string;
  now: () => string;
}): Promise<PageReconciliation> {
  const { documents, listPages, newId, now } = input;
  const attached: PageReconciliation["attached"] = [];
  const added: ProjectDocument[] = [];

  // Les liasses qui deviennent des sources À CE PASSAGE : leur fiche doit être mise à jour, comme
  // le fait l'import manuel — sinon le fichier serait analysé comme un plan EN PLUS de ses pages.
  const promoted = new Set<string>();
  /** Pages déjà au dossier auxquelles une lecture nouvelle donne enfin un rôle. */
  const upgraded = new Map<string, ReconcilablePage>();

  for (const source of documents) {
    if (source.sourceDocumentId) continue;
    const declared = isSource(source, documents);
    const pages = await listPages(source.id).catch(() => null);
    if (!pages) continue;
    // UNE LIASSE SE DÉCOMPOSE TOUTE SEULE (ticket « CLASSIFICATION LOCALE DES PAGES RASTER »).
    //
    // Auparavant il fallait un premier import manuel pour qu'un PDF soit reconnu comme source.
    // Sur un dossier scanné, cela voulait dire : lire 33 titres par OCR, les afficher… et attendre
    // un clic avant que le RDC identifié n'entre dans le dossier. Une liasse est un DOSSIER dès
    // qu'elle porte plusieurs pages exploitables — un PDF qui n'en porte qu'une reste le plan qu'il
    // est, et rien ne change pour lui.
    const usable = pages.filter((page) => page.classification.structure === null && page.classification.contributionAllowed.length > 0);
    if (!declared && usable.length < 2) continue;
    if (!declared) promoted.add(source.id);
    const existing = new Map(documents.filter((entry) => entry.sourceDocumentId === source.id).map((entry) => [entry.viewId, entry] as const));
    // Une page ÉCARTÉE VOLONTAIREMENT ne revient pas : décocher à l'import ou supprimer une page
    // est une décision, et la réconciliation n'a pas à la défaire.
    const excluded = new Set(source.excludedViewIds ?? []);
    for (const page of pages) {
      if (excluded.has(page.pageId)) continue;
      const already = existing.get(page.pageId);
      if (already) {
        // UNE PAGE DÉJÀ LÀ N'EST JAMAIS RECLASSÉE À LA PLACE DE QUELQU'UN — sauf pour lui donner un
        // rôle qu'elle n'avait pas. Le dossier Villa Oasis a été décomposé AVANT que la lecture OCR
        // n'existe : 26 de ses 33 pages étaient rangées « rôle à préciser » faute de savoir lire
        // leur titre. Les laisser ainsi obligerait à tout re-déposer pour bénéficier du correctif.
        //
        // CE QUI EST PROTÉGÉ, EXACTEMENT. Pas `confirmedByUser` : une page attachée comme référence
        // le porte aussi, non parce qu'on lui a choisi un rôle mais pour ne plus la remettre dans la
        // pile « à confirmer ». Le marqueur d'une VRAIE correction, dans tout ce code, est
        // `confidence: 1` — posé uniquement quand l'utilisateur a lui-même désigné le rôle ou le
        // niveau (voir document-views-handler.ts). Et une page dont le rôle est « other » n'a de
        // toute façon aucune décision à protéger : « à préciser » est l'absence de choix, pas un
        // choix. On complète donc ce qui est vide, jamais ce qui a été tranché.
        const undecided = already.confidence < 1 && already.type === "other"
          && (already.pageType === undefined || already.pageType === "other");
        const found = page.classification.type !== "other" && page.classification.type !== "cover";
        if (undecided && found) upgraded.set(already.id, page);
        continue;
      }
      // Une page d'un AUTRE ouvrage n'est pas rattachée d'office : l'importer fusionnerait deux
      // bâtiments. Elle reste proposée à l'écran, jamais décidée à la place de l'utilisateur.
      if (page.classification.structure !== null) continue;
      // CE QUE LA PAGE APPORTE décide, et rien d'autre. C'est exactement la règle du ticket :
      // « annexe » ne veut jamais dire « non importée » — un repérage menuiserie ne crée aucun mur
      // et doit pourtant rejoindre le dossier, parce qu'il apporte `openings_detail`. À l'inverse une
      // couverture et une page dont le rôle n'a pas été reconnu n'apportent rien du tout (voir la
      // table CONTRIBUTIONS) : les rattacher n'ajouterait que du bruit à décider.
      if (page.classification.contributionAllowed.length === 0) continue;
      const { classification } = page;
      added.push({
        id: newId(),
        projectId: source.projectId,
        filename: `${source.filename} — p.${page.pageNumber} ${classification.label}`,
        mimeType: source.mimeType,
        byteSize: source.byteSize,
        type: documentTypeOf(classification.type, classification.level),
        level: classification.level,
        confirmedByUser: false,
        confidence: classification.confidence,
        source: "ai",
        order: documents.length + added.length,
        analysisStatus: "pending",
        createdAt: now(),
        sourceDocumentId: source.id,
        viewId: page.pageId,
        viewName: `p.${page.pageNumber} — ${classification.label}`,
        pageType: classification.type,
        viewProvenance: {
          space: `Page ${page.pageNumber}`,
          origin: classification.sourceKind,
          layers: [classification.type, ...(classification.scale ? [classification.scale] : []), ...classification.contributionAllowed],
        },
      });
      attached.push({ sourceDocumentId: source.id, viewId: page.pageId, label: `p.${page.pageNumber} — ${classification.label}` });
    }
  }
  const applyUpgrade = (document: ProjectDocument): ProjectDocument => {
    const page = upgraded.get(document.id);
    if (!page) return document;
    const { classification } = page;
    attached.push({ sourceDocumentId: document.sourceDocumentId!, viewId: page.pageId, label: `p.${page.pageNumber} — ${classification.label}` });
    return {
      ...document,
      type: documentTypeOf(classification.type, classification.level),
      level: classification.level,
      confidence: classification.confidence,
      pageType: classification.type,
      viewName: `p.${page.pageNumber} — ${classification.label}`,
      filename: `${document.filename.split(" — p.")[0]} — p.${page.pageNumber} ${classification.label}`,
      viewProvenance: {
        space: `Page ${page.pageNumber}`,
        origin: classification.sourceKind,
        layers: [classification.type, ...(classification.scale ? [classification.scale] : []), ...classification.contributionAllowed],
      },
    };
  };

  if (added.length === 0 && upgraded.size === 0) return { documents, attached };
  // Le fichier d'origine RESTE dans le dossier — c'est la pièce réelle — mais il cesse d'être jugé
  // comme un plan : ce sont ses pages qui le sont désormais. Exactement ce que fait l'import manuel.
  const rebased = documents.map((document) => (promoted.has(document.id)
    ? { ...document, type: "other" as ProjectDocument["type"], level: null, confirmedByUser: true, analysisStatus: "skipped" as const, isViewSource: true }
    : applyUpgrade(document)));
  return { documents: added.length > 0 ? [...rebased, ...added] : rebased, attached };
}
