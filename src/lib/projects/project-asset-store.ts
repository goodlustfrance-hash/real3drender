import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { MAX_ASSETS_PER_PROJECT } from "./project-asset-limits.ts";

// STOCKAGE DES FICHIERS IMPORTÉS DEPUIS L'APPAREIL (ticket « IMPORT LOCAL », point 5G).
//
// Pourquoi un magasin serveur plutôt que de garder le fichier dans l'onglet : « ne jamais dépendre
// d'un fichier temporaire local du téléphone/ordinateur ». Un objet posé dans une scène est
// référencé par une URL ; si cette URL est un blob: du navigateur, le projet est cassé au
// rechargement suivant — et l'utilisateur ne comprend pas pourquoi son meuble a disparu.
//
// Même forme et mêmes garde-fous que projectDocumentFileStore : un fichier par identifiant, aucun
// séparateur de chemin accepté dans un identifiant, suppression en cascade avec le projet.
export interface StoredProjectAsset { bytes: Buffer; mimeType: string }

export interface ProjectAssetStore {
  put(params: { userId: string; projectId: string; assetId: string; extension: string; mimeType: string; bytes: Buffer }): Promise<void>;
  get(params: { userId: string; projectId: string; assetId: string }): Promise<StoredProjectAsset | null>;
  remove(params: { userId: string; projectId: string; assetId: string }): Promise<void>;
  removeProject(params: { userId: string; projectId: string }): Promise<void>;
  count(params: { userId: string; projectId: string }): Promise<number>;
  list(params: { userId: string; projectId: string }): Promise<string[]>;
}

const MIME_BY_EXTENSION: Record<string, string> = {
  jpg: "image/jpeg", png: "image/png", webp: "image/webp",
  glb: "model/gltf-binary", gltf: "model/gltf+json",
};

export function createProjectAssetStore(rootDir: string): ProjectAssetStore {
  const dirFor = (userId: string, projectId: string) => join(rootDir, userId, projectId);
  // Aucun identifiant ne doit pouvoir contenir de séparateur : c'est la seule chose qui empêche
  // « ../../autre-compte » de sortir du dossier de l'utilisateur.
  const safe = (value: string) => /^[a-zA-Z0-9_-]+$/.test(value);
  // Le nom sur disque PORTE l'extension : c'est elle qui redonne le type MIME à la relecture, sans
  // second fichier de métadonnées à garder synchronisé.
  const fileFor = async (userId: string, projectId: string, assetId: string): Promise<string | null> => {
    try {
      const entries = await readdir(dirFor(userId, projectId));
      return entries.find((entry) => entry === assetId || entry.startsWith(`${assetId}.`)) ?? null;
    } catch { return null; }
  };
  return {
    async put({ userId, projectId, assetId, extension, bytes }) {
      if (!safe(userId) || !safe(projectId) || !safe(assetId) || !safe(extension)) throw new Error("ASSET_ID_INVALID");
      const dir = dirFor(userId, projectId);
      await mkdir(dir, { recursive: true });
      const existing = await readdir(dir).catch(() => [] as string[]);
      if (existing.length >= MAX_ASSETS_PER_PROJECT) throw new Error("ASSET_LIMIT_REACHED");
      await writeFile(join(dir, `${assetId}.${extension}`), bytes);
    },
    async get({ userId, projectId, assetId }) {
      if (!safe(userId) || !safe(projectId) || !safe(assetId)) return null;
      const file = await fileFor(userId, projectId, assetId);
      if (!file) return null;
      try {
        const bytes = await readFile(join(dirFor(userId, projectId), file));
        return { bytes, mimeType: MIME_BY_EXTENSION[file.split(".").pop() ?? ""] ?? "application/octet-stream" };
      } catch { return null; }
    },
    async remove({ userId, projectId, assetId }) {
      if (!safe(userId) || !safe(projectId) || !safe(assetId)) return;
      const file = await fileFor(userId, projectId, assetId);
      if (file) await rm(join(dirFor(userId, projectId), file), { force: true });
    },
    async removeProject({ userId, projectId }) {
      if (!safe(userId) || !safe(projectId)) return;
      await rm(dirFor(userId, projectId), { recursive: true, force: true });
    },
    async count({ userId, projectId }) {
      if (!safe(userId) || !safe(projectId)) return 0;
      try { return (await readdir(dirFor(userId, projectId))).length; } catch { return 0; }
    },
    async list({ userId, projectId }) {
      if (!safe(userId) || !safe(projectId)) return [];
      try { return (await readdir(dirFor(userId, projectId))).map((entry) => entry.split(".")[0]); } catch { return []; }
    },
  };
}

export const projectAssetStore = createProjectAssetStore(
  process.env.PROJECT_ASSETS_DIR || join(process.cwd(), "data", "project-assets"),
);

/** L'URL stable d'un import, telle qu'elle est stockée dans la scène et dans les références photo.
 *  Une URL d'API, jamais un chemin disque ni un blob: — c'est ce qui la rend valide après
 *  rechargement, sur un autre appareil, et pour le serveur au moment de générer. */
export function projectAssetUrl(projectId: string, assetId: string): string {
  return `/api/projects/${projectId}/assets/${assetId}`;
}
