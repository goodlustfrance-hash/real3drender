// Routes du dossier de documents (ticket « PATCH PRODUIT COMPLET », points 4, 5 et 7).
// Logique pure, sans next/headers — même découpage que les autres handlers.
//
// Règle de propriété : le userId vient TOUJOURS de la session, jamais du corps ni de l'URL. Un
// document n'est lisible, modifiable ou supprimable que par le propriétaire de son projet.
import { AuthError } from "../auth/errors.ts";
import type { AuthenticatedUser } from "../auth/users.ts";
import { guessDocumentRole, documentSetReadiness, PROJECT_DOCUMENT_TYPES, type ProjectDocument, type ProjectDocumentType } from "./project-document.ts";
import { MAX_DOCUMENT_BYTES, MAX_DOCUMENTS_PER_PROJECT } from "./project-document-store.ts";
import { reconcilePdfPages, type ReconcilablePage } from "./pdf-page-reconciliation.ts";
import { MAX_SCALE_DENOMINATOR, MIN_SCALE_DENOMINATOR } from "../plan-import/pdf-vector-walls.ts";

export interface ProjectDocumentDeps {
  requireUser: () => Promise<AuthenticatedUser>;
  getProject: (id: string, userId: string) => Promise<{ id: string; documents: ProjectDocument[] } | null>;
  saveDocuments: (id: string, userId: string, documents: ProjectDocument[]) => Promise<{ documents: ProjectDocument[] }>;
  putFile: (params: { userId: string; projectId: string; documentId: string; bytes: Buffer }) => Promise<void>;
  removeFile: (params: { userId: string; projectId: string; documentId: string }) => Promise<void>;
  newId: () => string;
  now: () => string;
  /** Lecture d'un fichier déjà déposé, et pages d'une liasse PDF : les deux servent uniquement à
   *  compléter le dossier avec les pages utiles qui n'y sont pas encore. Optionnelles — absentes,
   *  la liste des documents est renvoyée telle quelle. */
  getFile?: (params: { userId: string; projectId: string; documentId: string }) => Promise<Buffer | null>;
  listPdfPages?: (bytes: ArrayBuffer) => Promise<ReconcilablePage[]>;
}

function unauthenticated(error: unknown) {
  if (error instanceof AuthError) return Response.json({ error: "Authentification requise.", code: "UNAUTHENTICATED" }, { status: 401 });
  return null;
}

const notFound = () => Response.json({ error: "Projet introuvable.", code: "PROJECT_NOT_FOUND" }, { status: 404 });

/** Rattache au dossier les pages utiles d'une liasse qui n'y sont pas encore, et les ENREGISTRE :
 *  sans persistance, chaque chargement les recréerait avec de nouveaux identifiants. Les dépendances
 *  de lecture sont optionnelles — absentes, le dossier est renvoyé tel quel, exactement comme avant. */
async function completePages(
  deps: Partial<Pick<ProjectDocumentDeps, "saveDocuments" | "getFile" | "listPdfPages" | "newId" | "now">>,
  project: { id: string; userId: string; documents: ProjectDocument[] },
): Promise<ProjectDocument[]> {
  const { listPdfPages, getFile, saveDocuments, newId, now } = deps;
  if (!listPdfPages || !getFile || !saveDocuments || !newId || !now) return project.documents;
  const reconciled = await reconcilePdfPages({
    documents: project.documents,
    listPages: async (documentId) => {
      const source = project.documents.find((entry) => entry.id === documentId);
      if (!source || source.mimeType !== "application/pdf") return null;
      const bytes = await getFile({ userId: project.userId, projectId: project.id, documentId });
      return bytes ? listPdfPages(new Uint8Array(bytes).buffer as ArrayBuffer) : null;
    },
    newId,
    now,
  }).catch(() => null);
  if (!reconciled || reconciled.attached.length === 0) return project.documents;
  const saved = await saveDocuments(project.id, project.userId, reconciled.documents).catch(() => null);
  return saved?.documents ?? reconciled.documents;
}

/** GET : le dossier tel qu'il est, plus son état de préparation — c'est cet état qui décide si le
 *  bouton « Reconstruire » est actif (point 7 : jamais de génération sur un dossier incertain). */
export function createListDocumentsHandler(deps: Pick<ProjectDocumentDeps, "requireUser" | "getProject"> & Partial<Pick<ProjectDocumentDeps, "saveDocuments" | "getFile" | "listPdfPages" | "newId" | "now">>) {
  return async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
    try {
      const user = await deps.requireUser();
      const { id } = await context.params;
      const project = await deps.getProject(id, user.userId);
      if (!project) return notFound();
      // LE DOSSIER EST COMPLÉTÉ AVANT D'ÊTRE AFFICHÉ. Une page utile d'une liasse déjà importée mais
      // absente du projet — parce que la classification l'a reconnue après coup — est rattachée ici,
      // une fois, et n'a plus jamais à être réimportée à la main (voir pdf-page-reconciliation.ts).
      const documents = await completePages(deps, { id, userId: user.userId, documents: project.documents });
      return Response.json({ documents, readiness: documentSetReadiness(documents) });
    } catch (error) {
      return unauthenticated(error) ?? Response.json({ error: "Chargement impossible.", code: "DOCUMENTS_LIST_FAILED" }, { status: 500 });
    }
  };
}

/** POST : dépose UN OU PLUSIEURS documents d'un coup. Chacun reçoit une devinette de rôle
 *  immédiate (nom de fichier) : l'utilisateur voit tout de suite ce que Real3DRender a compris, et
 *  peut corriger — plutôt que de découvrir une erreur après l'analyse. */
export function createUploadDocumentsHandler(deps: ProjectDocumentDeps) {
  return async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
    try {
      const user = await deps.requireUser();
      const { id } = await context.params;
      const project = await deps.getProject(id, user.userId);
      if (!project) return notFound();

      const form = await request.formData();
      const files = form.getAll("documents").filter((entry): entry is File => entry instanceof File);
      if (files.length === 0) return Response.json({ error: "Aucun document reçu.", code: "DOCUMENTS_EMPTY" }, { status: 400 });
      if (project.documents.length + files.length > MAX_DOCUMENTS_PER_PROJECT) {
        return Response.json({ error: `Un projet accepte ${MAX_DOCUMENTS_PER_PROJECT} documents au maximum.`, code: "DOCUMENTS_TOO_MANY" }, { status: 400 });
      }

      const added: ProjectDocument[] = [];
      for (const file of files) {
        if (file.size > MAX_DOCUMENT_BYTES) {
          // 413 et non 400 : c'est le statut qui SIGNIFIE « trop volumineux », le même que celui
          // renvoyé par le proxy. Le client n'a ainsi qu'une seule règle à appliquer, quelle que
          // soit la couche qui a refusé (voir upload-errors.ts).
          return Response.json({ error: `« ${file.name} » dépasse ${Math.round(MAX_DOCUMENT_BYTES / 1024 / 1024)} Mo.`, code: "DOCUMENT_TOO_LARGE" }, { status: 413 });
        }
        const documentId = deps.newId();
        await deps.putFile({ userId: user.userId, projectId: id, documentId, bytes: Buffer.from(await file.arrayBuffer()) });
        const guess = guessDocumentRole(file.name, file.type);
        added.push({
          id: documentId, projectId: id, filename: file.name, mimeType: file.type || "application/octet-stream",
          byteSize: file.size, type: guess.type, level: guess.level, confidence: guess.confidence,
          confirmedByUser: false, source: "filename", order: project.documents.length + added.length,
          analysisStatus: "pending", createdAt: deps.now(),
        });
      }
      const saved = await deps.saveDocuments(id, user.userId, [...project.documents, ...added]);
      return Response.json({ documents: saved.documents, added: added.length, readiness: documentSetReadiness(saved.documents) }, { status: 201 });
    } catch (error) {
      return unauthenticated(error) ?? Response.json({ error: "Dépôt impossible.", code: "DOCUMENTS_UPLOAD_FAILED" }, { status: 500 });
    }
  };
}

interface DocumentPatch { id?: unknown; type?: unknown; level?: unknown; order?: unknown; filename?: unknown; scaleDenominator?: unknown }

/** PATCH : corrections de l'utilisateur — type, niveau, ordre, nom. Toute correction marque le
 *  document `confirmedByUser` : la devinette ne doit plus jamais réécrire un choix humain. */
export function createUpdateDocumentsHandler(deps: Pick<ProjectDocumentDeps, "requireUser" | "getProject" | "saveDocuments">) {
  return async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
    try {
      const user = await deps.requireUser();
      const { id } = await context.params;
      const project = await deps.getProject(id, user.userId);
      if (!project) return notFound();

      const body = await request.json().catch(() => null) as { documents?: DocumentPatch[] } | null;
      const patches = Array.isArray(body?.documents) ? body.documents : null;
      if (!patches) return Response.json({ error: "Corps invalide.", code: "DOCUMENTS_PATCH_INVALID" }, { status: 400 });

      const byId = new Map(project.documents.map((document) => [document.id, document]));
      for (const patch of patches) {
        if (typeof patch.id !== "string") continue;
        const current = byId.get(patch.id);
        if (!current) continue;
        const next: ProjectDocument = { ...current, confirmedByUser: true, source: "user", confidence: 1 };
        if (typeof patch.type === "string" && PROJECT_DOCUMENT_TYPES.includes(patch.type as ProjectDocumentType)) next.type = patch.type as ProjectDocumentType;
        if (patch.level === null || typeof patch.level === "number" || patch.level === "roof" || patch.level === "roof_terrace") next.level = patch.level as ProjectDocument["level"];
        if (typeof patch.order === "number") next.order = patch.order;
        if (typeof patch.filename === "string" && patch.filename.trim().length > 0) next.filename = patch.filename.trim().slice(0, 200);
        // L'ÉCHELLE TRANCHÉE PAR L'UTILISATEUR, quand la planche contredit son propre cartouche.
        // Bornée à ce qu'un dessin d'architecture peut être — un 1/1 ou un 1/100000 n'est pas une
        // décision, c'est une faute de frappe —, et `null` la retire pour revenir au cartouche.
        if (patch.scaleDenominator === null) delete next.scaleDenominator;
        else if (typeof patch.scaleDenominator === "number" && Number.isFinite(patch.scaleDenominator)
          && patch.scaleDenominator >= MIN_SCALE_DENOMINATOR && patch.scaleDenominator <= MAX_SCALE_DENOMINATOR) next.scaleDenominator = Math.round(patch.scaleDenominator);
        byId.set(patch.id, next);
      }
      const ordered = [...byId.values()].sort((a, b) => a.order - b.order);
      const saved = await deps.saveDocuments(id, user.userId, ordered);
      return Response.json({ documents: saved.documents, readiness: documentSetReadiness(saved.documents) });
    } catch (error) {
      return unauthenticated(error) ?? Response.json({ error: "Mise à jour impossible.", code: "DOCUMENTS_PATCH_FAILED" }, { status: 500 });
    }
  };
}

/** DELETE : retire un document du dossier ET son fichier. Le fichier part APRÈS l'écriture des
 *  métadonnées : si l'écriture échouait, on garderait une entrée pointant vers un fichier existant
 *  plutôt qu'une entrée orpheline affichée comme un document illisible. */
export function createDeleteDocumentHandler(deps: Pick<ProjectDocumentDeps, "requireUser" | "getProject" | "saveDocuments" | "removeFile">) {
  return async function DELETE(_request: Request, context: { params: Promise<{ id: string; documentId: string }> }) {
    try {
      const user = await deps.requireUser();
      const { id, documentId } = await context.params;
      const project = await deps.getProject(id, user.userId);
      if (!project) return notFound();
      if (!project.documents.some((document) => document.id === documentId)) {
        return Response.json({ error: "Document introuvable.", code: "DOCUMENT_NOT_FOUND" }, { status: 404 });
      }
      // Supprimer la page d'une liasse est une DÉCISION : on la note sur la liasse pour que la
      // réconciliation des pages ne la rattache pas au chargement suivant.
      const removed = project.documents.find((document) => document.id === documentId);
      const remaining = project.documents
        .filter((document) => document.id !== documentId)
        .map((document) => (removed?.sourceDocumentId === document.id && removed.viewId
          ? { ...document, excludedViewIds: [...new Set([...(document.excludedViewIds ?? []), removed.viewId])] }
          : document));
      const saved = await deps.saveDocuments(id, user.userId, remaining);
      await deps.removeFile({ userId: user.userId, projectId: id, documentId });
      return Response.json({ documents: saved.documents, readiness: documentSetReadiness(saved.documents) });
    } catch (error) {
      return unauthenticated(error) ?? Response.json({ error: "Suppression impossible.", code: "DOCUMENT_DELETE_FAILED" }, { status: 500 });
    }
  };
}
