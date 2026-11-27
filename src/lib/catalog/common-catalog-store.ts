// Persistance du catalogue commun administrable (étape "CONSOLIDATION PRODUIT", points 16/17/24).
// Même principe que provider-config-store.ts / catalog-product-store.ts : un document JSON unique
// écrit ATOMIQUEMENT (fichier temporaire + rename), plus un dossier de fichiers par asset pour les
// miniatures/modèles téléversés. Lecture tolérante : un document absent ou corrompu retombe sur un
// document vide, jamais une exception qui rendrait la bibliothèque inaccessible.
import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { CommonAssetAddition, CommonAssetOverride, CommonAssetStatus, CommonCatalogDocument, CommonCategory } from "./common-catalog-types";
import { createCommonCatalogDocument } from "./common-catalog-types.ts";

export const MAX_COMMON_THUMBNAIL_BYTES = 4 * 1024 * 1024;
export const MAX_COMMON_MODEL_BYTES = 30 * 1024 * 1024;

const MIME_BY_EXTENSION: Record<string, string> = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp", glb: "model/gltf-binary", gltf: "model/gltf+json" };

export interface CommonCatalogStore {
  read(): Promise<CommonCatalogDocument>;
  setOverride(assetId: string, patch: CommonAssetOverride): Promise<CommonCatalogDocument>;
  setStatus(assetId: string, status: CommonAssetStatus): Promise<CommonCatalogDocument>;
  resetOverride(assetId: string): Promise<CommonCatalogDocument>;
  addAsset(addition: CommonAssetAddition): Promise<CommonCatalogDocument>;
  removeAddition(assetId: string): Promise<CommonCatalogDocument>;
  /** Retire DÉFINITIVEMENT un asset livré avec le code (point 11). Ses fichiers restent dans le
   *  dépôt — ils ne sont pas administrables — mais l'asset ne réapparaît plus jamais, quel que soit
   *  le redémarrage ou le déploiement. */
  tombstoneAsset(assetId: string): Promise<CommonCatalogDocument>;
  upsertCategory(category: CommonCategory): Promise<CommonCatalogDocument>;
  removeCategory(categoryId: string): Promise<CommonCatalogDocument>;
  /** Enregistre un fichier et rend le nom qui lui a été attribué. Ce nom est UNIQUE : deux appels
   *  ne rendent jamais le même, même pour le même asset au même instant. La création d'un produit
   *  s'appuie dessus — elle rattache chaque nom de vue au fichier rendu ici. */
  saveFile(assetId: string, kind: "thumbnail" | "gallery" | "model", file: { name: string; bytes: Uint8Array }): Promise<string>;
  readFile(assetId: string, filename: string): Promise<{ bytes: Buffer; mimeType: string } | null>;
}

/** Nom sous lequel un fichier téléversé est enregistré : jamais le nom reçu, seulement son
 *  extension, derrière un nom fabriqué ici.
 *
 *  L'heure seule NE SUFFIT PAS à rendre ce nom unique. `Date.now()` compte en millisecondes, et
 *  deux petites images d'un même produit s'enregistrent couramment dans la même milliseconde :
 *  elles recevaient alors le même nom, la seconde écrasait la première sur le disque, et son nom de
 *  vue (« Profil ») remplaçait celui de la première (« Face ») — une photo perdue sans aucune
 *  erreur. Le suffixe aléatoire rend chaque nom unique ; l'heure reste en tête pour que le dossier
 *  d'un asset se lise dans l'ordre des téléversements. */
function sanitizeFilename(name: string): string {
  const extension = name.split(".").pop()?.toLowerCase() ?? "";
  return `${Date.now().toString(36)}-${randomUUID().slice(0, 8)}.${/^[a-z0-9]{1,5}$/.test(extension) ? extension : "bin"}`;
}

export function createFileCommonCatalogStore(dataDir: string): CommonCatalogStore {
  const documentPath = join(dataDir, "catalog.json");

  async function writeAtomic(path: string, data: Buffer | string): Promise<void> {
    await mkdir(join(path, ".."), { recursive: true });
    const temporary = `${path}.${process.pid}.${Date.now()}.tmp`;
    await writeFile(temporary, data);
    await rename(temporary, path);
  }

  async function read(): Promise<CommonCatalogDocument> {
    try {
      const parsed = JSON.parse(await readFile(documentPath, "utf8")) as Partial<CommonCatalogDocument>;
      return {
        version: 1,
        categories: Array.isArray(parsed.categories) ? parsed.categories : [],
        overrides: parsed.overrides && typeof parsed.overrides === "object" ? parsed.overrides : {},
        additions: Array.isArray(parsed.additions) ? parsed.additions : [],
        deleted: Array.isArray(parsed.deleted) ? parsed.deleted.filter((id): id is string => typeof id === "string") : [],
      };
    } catch {
      return createCommonCatalogDocument();
    }
  }

  async function mutate(apply: (document: CommonCatalogDocument) => CommonCatalogDocument): Promise<CommonCatalogDocument> {
    const next = apply(await read());
    await writeAtomic(documentPath, JSON.stringify(next, null, 2));
    return next;
  }

  return {
    read,
    async setOverride(assetId, patch) {
      return mutate((document) => {
        const current = document.overrides[assetId] ?? {};
        const addition = document.additions.find((item) => item.id === assetId);
        const merged = { ...current, ...patch, updatedAt: new Date().toISOString() };
        // Un asset AJOUTÉ depuis l'admin porte ses données dans `additions` (il n'a pas de base
        // dans le code à surcharger) : la même modification doit donc l'atteindre là, jamais
        // seulement dans `overrides` où plus rien ne la lirait.
        if (addition) return { ...document, additions: document.additions.map((item) => (item.id === assetId ? { ...item, ...patch } : item)) };
        return { ...document, overrides: { ...document.overrides, [assetId]: merged } };
      });
    },
    async setStatus(assetId, status) {
      return this.setOverride(assetId, { status });
    },
    async resetOverride(assetId) {
      return mutate((document) => {
        const overrides = { ...document.overrides };
        delete overrides[assetId];
        return { ...document, overrides };
      });
    },
    async addAsset(addition) {
      return mutate((document) => ({ ...document, additions: [...document.additions.filter((item) => item.id !== addition.id), addition] }));
    },
    async removeAddition(assetId) {
      await rm(join(dataDir, assetId), { recursive: true, force: true }).catch(() => undefined);
      return mutate((document) => ({ ...document, additions: document.additions.filter((item) => item.id !== assetId) }));
    },
    async tombstoneAsset(assetId) {
      // Les fichiers éventuellement téléversés POUR cet asset (une miniature de remplacement, par
      // exemple) sont effacés ; ceux livrés dans le dépôt ne le sont évidemment pas. La surcharge
      // est retirée en même temps : garder un statut pour un asset supprimé n'aurait aucun sens.
      await rm(join(dataDir, assetId), { recursive: true, force: true }).catch(() => undefined);
      return mutate((document) => {
        const overrides = { ...document.overrides };
        delete overrides[assetId];
        const deleted = document.deleted ?? [];
        return { ...document, overrides, deleted: deleted.includes(assetId) ? deleted : [...deleted, assetId] };
      });
    },
    async upsertCategory(category) {
      return mutate((document) => ({ ...document, categories: [...document.categories.filter((item) => item.id !== category.id), category] }));
    },
    async removeCategory(categoryId) {
      return mutate((document) => ({ ...document, categories: document.categories.filter((item) => item.id !== categoryId || item.builtin) }));
    },
    async saveFile(assetId, kind, file) {
      // Une image de galerie pèse comme une miniature : même plafond, jamais celui d'un modèle 3D.
      const limit = kind === "model" ? MAX_COMMON_MODEL_BYTES : MAX_COMMON_THUMBNAIL_BYTES;
      if (file.bytes.byteLength === 0 || file.bytes.byteLength > limit) throw new Error("COMMON_ASSET_FILE_TOO_LARGE");
      const filename = sanitizeFilename(file.name);
      await writeAtomic(join(dataDir, assetId, filename), Buffer.from(file.bytes));
      return filename;
    },
    async readFile(assetId, filename) {
      // Aucun chemin arbitraire : le fichier doit être RÉELLEMENT référencé par cet asset dans le
      // document (surcharge ou ajout) avant toute lecture disque — même garde que
      // catalog-product-store.ts#readAssetFile.
      const document = await read();
      const entry: CommonAssetOverride | undefined = document.overrides[assetId] ?? document.additions.find((item) => item.id === assetId);
      if (!entry) return null;
      const referenced = entry.thumbnailFile === filename || entry.modelFile === filename || (entry.galleryFiles ?? []).includes(filename);
      if (!referenced) return null;
      try {
        const bytes = await readFile(join(dataDir, assetId, filename));
        const extension = filename.split(".").pop()?.toLowerCase() ?? "";
        return { bytes, mimeType: MIME_BY_EXTENSION[extension] ?? "application/octet-stream" };
      } catch {
        return null;
      }
    },
  };
}

function resolveDataDir(): string { return process.env.COMMON_CATALOG_DATA_DIR || join(process.cwd(), "data", "common-catalog"); }
export const commonCatalogStore: CommonCatalogStore = createFileCommonCatalogStore(resolveDataDir());
