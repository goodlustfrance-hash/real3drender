// Stockage des octets d'un média (ticket « MÉDIAS PERSISTANTS / MEDIA-ID UNIQUEMENT »).
//
// Le reste de l'application ne connaît QUE cette interface. Elle n'a volontairement aucune notion
// de médiathèque, d'usage, de provenance ni de miniature : elle ne sait que ranger, relire,
// remplacer, supprimer des octets, et dire à quelle URL ils se lisent. Tout le métier vit dans
// media-library-store.ts, au-dessus.
//
// C'est cette séparation — et elle seule — qui rend un futur S3MediaStorage / R2MediaStorage
// substituable sans toucher la Homepage, le Portfolio, les Témoignages, les Outils ni la console :
// ces écrans n'appellent jamais le stockage, ils lisent l'`url` que le MediaRecord porte déjà.
// Aucune migration vers S3 n'est faite ici, et aucune dépendance S3 n'est ajoutée.
import { mkdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { dirname, join, sep } from "node:path";

export interface MediaStorageObject { storageKey: string; bytes: number; mimeType: string }

/** Une clé de stockage est un chemin logique, jamais un chemin de système de fichiers : deux à
 *  quatre segments de caractères sûrs. Elle a exactement la même forme qu'une clé d'objet S3, ce
 *  qui est le but — le jour où le stockage change, les clés déjà écrites restent valides. */
const STORAGE_KEY_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}(\/[A-Za-z0-9][A-Za-z0-9._-]{0,63}){0,3}$/;

export function isStorageKey(value: unknown): value is string {
  return typeof value === "string" && !value.includes("..") && STORAGE_KEY_PATTERN.test(value);
}

export class MediaStorageError extends Error {
  readonly code: string;
  constructor(code: string, message: string) { super(message); this.name = "MediaStorageError"; this.code = code; }
}

export interface MediaStorage {
  /** Nom du backend, affiché dans la console d'administration — honnêteté sur l'endroit où vivent
   *  réellement les fichiers. */
  readonly name: string;
  /** Écrit un objet qui N'EXISTE PAS ENCORE. Refuse d'écraser : les clés sont versionnées, écraser
   *  serait toujours une erreur d'appelant, jamais une intention. */
  put(storageKey: string, file: { bytes: Uint8Array; mimeType: string }): Promise<MediaStorageObject>;
  read(storageKey: string): Promise<{ bytes: Buffer; mimeType: string } | null>;
  /** URL de lecture des octets. Locale aujourd'hui (`/api/media/…`), absolue et servie par un CDN
   *  le jour où un S3MediaStorage prendra la place — sans qu'aucun composant ne change. */
  getUrl(storageKey: string): string;
  /** Écrase un objet existant. Utilisé pour la matérialisation d'un chemin public historique, pas
   *  pour la médiathèque elle-même (qui versionne ses clés). */
  replace(storageKey: string, file: { bytes: Uint8Array; mimeType: string }): Promise<MediaStorageObject>;
  delete(storageKey: string): Promise<void>;
  exists(storageKey: string): Promise<boolean>;
}

export interface LocalMediaStorageOptions {
  /** Répertoire PERSISTANT, hors `.next` : un build isolé et une bascule atomique de `.next` ne
   *  doivent jamais approcher les fichiers administrés. En production : data/media/. */
  root: string;
  /** Préfixe des URL de lecture. */
  urlPrefix?: string;
}

export function createLocalMediaStorage(options: LocalMediaStorageOptions): MediaStorage {
  const urlPrefix = options.urlPrefix ?? "/api/media";
  function pathFor(storageKey: string): string {
    if (!isStorageKey(storageKey)) throw new MediaStorageError("INVALID_STORAGE_KEY", "Clé de stockage invalide.");
    // La clé est logique ; c'est ICI, au seul endroit qui touche le disque, qu'elle devient un
    // chemin — jamais concaténée ailleurs.
    return join(options.root, ...storageKey.split("/"));
  }
  async function writeAtomic(path: string, bytes: Uint8Array): Promise<void> {
    await mkdir(dirname(path), { recursive: true });
    const temporary = `${path}.${randomUUID()}.tmp`;
    await writeFile(temporary, bytes);
    await rename(temporary, path);
  }

  return {
    name: `local:${options.root.split(sep).slice(-2).join("/")}`,
    async put(storageKey, file) {
      const path = pathFor(storageKey);
      if (await this.exists(storageKey)) throw new MediaStorageError("ALREADY_EXISTS", "Cette clé de stockage est déjà occupée.");
      await writeAtomic(path, file.bytes);
      return { storageKey, bytes: file.bytes.byteLength, mimeType: file.mimeType };
    },
    async read(storageKey) {
      if (!isStorageKey(storageKey)) return null;
      try { return { bytes: await readFile(pathFor(storageKey)), mimeType: mimeForKey(storageKey) }; }
      catch { return null; }
    },
    getUrl(storageKey) { return `${urlPrefix}/${storageKey}`; },
    async replace(storageKey, file) {
      await writeAtomic(pathFor(storageKey), file.bytes);
      return { storageKey, bytes: file.bytes.byteLength, mimeType: file.mimeType };
    },
    async delete(storageKey) {
      if (!isStorageKey(storageKey)) return;
      await rm(pathFor(storageKey), { force: true });
    },
    async exists(storageKey) {
      if (!isStorageKey(storageKey)) return false;
      try { return (await stat(pathFor(storageKey))).isFile(); } catch { return false; }
    },
  };
}

const MIME_BY_EXTENSION: Record<string, string> = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp", mp4: "video/mp4", webm: "video/webm" };

/** Le type MIME se déduit de l'extension de la clé, qui est nous-mêmes qui l'avons écrite à partir
 *  du type RÉELLEMENT validé à l'import (signature binaire, voir file-signatures.ts) — jamais d'un
 *  nom de fichier fourni par un client. */
export function mimeForKey(storageKey: string): string {
  return MIME_BY_EXTENSION[storageKey.split(".").pop()?.toLowerCase() ?? ""] ?? "application/octet-stream";
}
