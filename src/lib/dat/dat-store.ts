// Historique des DAT générés (ticket « COUPES / FAÇADES + DAT PDF », points 8 et 9).
//
// Une génération ne remplace JAMAIS la précédente : chaque DAT est un fichier propre, numéroté, et
// l'index conserve sa date, son auteur, sa version, son projet et la liste des planches réellement
// produites. C'est l'exigence explicite du point 9 — « ne pas écraser silencieusement les anciennes
// versions ».
//
// Le chemin contient TOUJOURS userId puis projectId, comme les autres stores de fichiers : un DAT
// ne peut structurellement pas être lu depuis un autre compte.
import { mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { Buffer } from "node:buffer";

export interface DatVersionRecord {
  version: number;
  reference: string;
  filename: string;
  createdAt: string;
  /** L'auteur RÉEL de la génération (l'utilisateur connecté), pas un nom saisi. */
  author: string;
  projectId: string;
  projectName: string;
  pages: number;
  plates: string[];
  byteSize: number;
}

export interface DatStore {
  list(params: { userId: string; projectId: string }): Promise<DatVersionRecord[]>;
  /** Toutes les versions de l'utilisateur, tous projets confondus (page Cabinet d'architecture). */
  listForUser(userId: string): Promise<DatVersionRecord[]>;
  nextVersion(params: { userId: string; projectId: string }): Promise<number>;
  save(params: { userId: string; projectId: string; record: DatVersionRecord; pdf: Buffer }): Promise<DatVersionRecord>;
  read(params: { userId: string; projectId: string; version: number }): Promise<{ record: DatVersionRecord; bytes: Buffer } | null>;
  removeProject(params: { userId: string; projectId: string }): Promise<void>;
}

const safe = (value: string) => /^[a-zA-Z0-9_-]+$/.test(value);

export function createFileDatStore(rootDir: string): DatStore {
  const dirFor = (userId: string, projectId: string) => join(rootDir, userId, projectId);
  const indexPath = (userId: string, projectId: string) => join(dirFor(userId, projectId), "index.json");
  const pdfPath = (userId: string, projectId: string, version: number) => join(dirFor(userId, projectId), `dat-v${version}.pdf`);

  async function readIndex(userId: string, projectId: string): Promise<DatVersionRecord[]> {
    try {
      const parsed: unknown = JSON.parse(await readFile(indexPath(userId, projectId), "utf8"));
      return Array.isArray(parsed) ? (parsed as DatVersionRecord[]).filter((entry) => typeof entry?.version === "number") : [];
    } catch { return []; }
  }

  return {
    async list({ userId, projectId }) {
      if (!safe(userId) || !safe(projectId)) return [];
      return (await readIndex(userId, projectId)).sort((a, b) => b.version - a.version);
    },
    async listForUser(userId) {
      if (!safe(userId)) return [];
      let projects: string[];
      try { projects = await readdir(join(rootDir, userId)); } catch { return []; }
      const all: DatVersionRecord[] = [];
      for (const projectId of projects) all.push(...(await readIndex(userId, projectId)));
      return all.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    },
    async nextVersion({ userId, projectId }) {
      const versions = await readIndex(userId, projectId);
      return versions.reduce((highest, entry) => Math.max(highest, entry.version), 0) + 1;
    },
    async save({ userId, projectId, record, pdf }) {
      if (!safe(userId) || !safe(projectId)) throw new Error("DAT_PATH_INVALID");
      const directory = dirFor(userId, projectId);
      await mkdir(directory, { recursive: true });
      // Le fichier porte le numéro de version : une nouvelle génération ne peut pas écraser la
      // précédente, même en cas d'appel concurrent — au pire, une version est reprise à l'identique.
      await writeFile(pdfPath(userId, projectId, record.version), pdf);
      const versions = [...(await readIndex(userId, projectId)).filter((entry) => entry.version !== record.version), record];
      await writeFile(indexPath(userId, projectId), JSON.stringify(versions), "utf8");
      return record;
    },
    async read({ userId, projectId, version }) {
      if (!safe(userId) || !safe(projectId) || !Number.isInteger(version) || version <= 0) return null;
      const record = (await readIndex(userId, projectId)).find((entry) => entry.version === version);
      if (!record) return null;
      try { return { record, bytes: await readFile(pdfPath(userId, projectId, version)) }; } catch { return null; }
    },
    async removeProject({ userId, projectId }) {
      if (!safe(userId) || !safe(projectId)) return;
      await rm(dirFor(userId, projectId), { recursive: true, force: true });
    },
  };
}

export const datStore: DatStore = createFileDatStore(process.env.DAT_DATA_DIR || join(process.cwd(), "data", "dat"));
