// Stockage BINAIRE des documents d'un projet (ticket « PATCH PRODUIT COMPLET », point 4).
//
// Les métadonnées d'un document (type, niveau, ordre) vivent dans le JSON du projet, où elles sont
// lues à chaque affichage. Le CONTENU, lui, vit ici, un fichier par document : un dossier
// d'architecte pèse couramment plusieurs dizaines de mégaoctets, et le recopier en base64 dans le
// JSON du projet rendrait chaque lecture de projet — y compris l'affichage d'une simple liste —
// proportionnelle au poids du dossier.
//
// Le chemin contient TOUJOURS le userId et le projectId. C'est ce qui rend structurellement
// impossible la lecture du document d'un autre compte : il n'existe aucun chemin de code où
// l'identifiant vienne d'ailleurs que de la session (même principe que render-store.ts).
import { mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";

// Les limites sont déclarées à part (document-limits.ts) : l'interface doit pouvoir les lire sans
// entraîner `node:fs` dans le bundle du navigateur. Réexportées ici pour ne rien casser.
import { MAX_DOCUMENT_BYTES, MAX_DOCUMENTS_PER_PROJECT } from "./document-limits.ts";

export { MAX_DOCUMENT_BYTES, MAX_DOCUMENTS_PER_PROJECT };

export interface ProjectDocumentFileStore {
  put(params: { userId: string; projectId: string; documentId: string; bytes: Buffer }): Promise<void>;
  get(params: { userId: string; projectId: string; documentId: string }): Promise<Buffer | null>;
  remove(params: { userId: string; projectId: string; documentId: string }): Promise<void>;
  removeProject(params: { userId: string; projectId: string }): Promise<void>;
  count(params: { userId: string; projectId: string }): Promise<number>;
}

export function createProjectDocumentFileStore(rootDir: string): ProjectDocumentFileStore {
  const dirFor = (userId: string, projectId: string) => join(rootDir, userId, projectId);
  // Un identifiant ne doit jamais pouvoir contenir de séparateur de chemin : c'est la seule chose
  // qui empêche « ../../autre-compte » de sortir du dossier.
  const safe = (value: string) => /^[a-zA-Z0-9_-]+$/.test(value);
  return {
    async put({ userId, projectId, documentId, bytes }) {
      if (!safe(userId) || !safe(projectId) || !safe(documentId)) throw new Error("DOCUMENT_ID_INVALID");
      if (bytes.byteLength > MAX_DOCUMENT_BYTES) throw new Error("DOCUMENT_TOO_LARGE");
      const dir = dirFor(userId, projectId);
      await mkdir(dir, { recursive: true });
      await writeFile(join(dir, documentId), bytes);
    },
    async get({ userId, projectId, documentId }) {
      if (!safe(userId) || !safe(projectId) || !safe(documentId)) return null;
      try { return await readFile(join(dirFor(userId, projectId), documentId)); } catch { return null; }
    },
    async remove({ userId, projectId, documentId }) {
      if (!safe(userId) || !safe(projectId) || !safe(documentId)) return;
      await rm(join(dirFor(userId, projectId), documentId), { force: true });
    },
    async removeProject({ userId, projectId }) {
      if (!safe(userId) || !safe(projectId)) return;
      await rm(dirFor(userId, projectId), { recursive: true, force: true });
    },
    async count({ userId, projectId }) {
      if (!safe(userId) || !safe(projectId)) return 0;
      try { return (await readdir(dirFor(userId, projectId))).length; } catch { return 0; }
    },
  };
}

export const projectDocumentFileStore = createProjectDocumentFileStore(
  process.env.PROJECT_DOCUMENTS_DIR || join(process.cwd(), "data", "project-documents"),
);
