// Médiathèque Super Admin — métier (tickets « FINITION ADMIN & VITRINE » puis « MÉDIAS PERSISTANTS
// / MEDIA-ID UNIQUEMENT »).
//
// CE QUI A CHANGÉ, ET POURQUOI. La première version écrivait les remplacements directement dans
// `public/`, pour que les ~150 références littérales du code (`/media/home/…`) suivent sans
// modification. Ce choix restait le bon pour l'affichage — mais il avait un défaut réel : `public/`
// appartient au dépôt, donc un déploiement pouvait rendre son fichier d'origine et faire disparaître
// silencieusement un média administré.
//
// La règle est désormais celle-ci, et elle tient en une phrase : **le MediaStorage fait autorité,
// `public/` n'est qu'une matérialisation.** Les octets administrés vivent dans data/media/ (hors
// `.next`, jamais touché par un build ni par la bascule atomique) ; le chemin public est réécrit à
// partir d'eux, et RÉTABLI au démarrage du serveur si un déploiement l'a écrasé
// (voir materializeLegacyPaths, appelée depuis instrumentation.ts).
//
// Conséquences directes, toutes voulues par le ticket :
//   — aucune URL publique existante ne change ; les fichiers livrés restent visibles à leur chemin ;
//   — un média TÉLÉVERSÉ n'a plus de chemin physique du tout : son identité est son `mediaId`, ses
//     octets sont dans le stockage, son URL est celle que le stockage annonce ;
//   — remplacer un S3MediaStorage/R2MediaStorage au `createLocalMediaStorage` ci-dessous suffirait :
//     ni la Homepage, ni le Portfolio, ni les Témoignages, ni les Outils ne connaissent le stockage.
//
// Aucun asset technique n'est atteignable : seuls les chemins `media/<groupe>/<fichier>` passent la
// validation — public/models, public/assets/textures et public/brand restent hors de portée.
import { randomUUID } from "node:crypto";
import { mkdir, readFile, readdir, rename, rm, stat, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { IMAGE_EXTENSION_BY_MIME, IMAGE_MIME_TYPES, VIDEO_EXTENSION_BY_MIME, VIDEO_MIME_TYPES, isValidImageSignature, isValidVideoSignature, type ImageMimeType, type VideoMimeType } from "../files/file-signatures.ts";
import { MEDIA_REGISTRY, registryMedia, type RegistryMedia } from "./media-registry.ts";
import { probeImageDimensions, probeMp4DurationSeconds } from "./media-probe.ts";
import { createLocalMediaStorage, mimeForKey, type MediaStorage } from "./media-storage.ts";
import {
  ADMIN_PROVENANCE, createMediaLibraryDocument, isMediaId, isSafeMediaPath, mediaIdForPath,
  migrateMediaDocument, newUploadedMediaId,
  type MediaHistoryEntry, type MediaLibraryDocument, type MediaLibraryItem, type MediaMetadata, type MediaRecord,
} from "./media-library-types.ts";

export class MediaNotFoundError extends Error { constructor() { super("MEDIA_NOT_FOUND"); this.name = "MediaNotFoundError"; } }
export class MediaValidationError extends Error { readonly code: string; constructor(code: string, message: string) { super(message); this.name = "MediaValidationError"; this.code = code; } }

const MAX_IMAGE_BYTES = 12 * 1024 * 1024;
const MAX_VIDEO_BYTES = 80 * 1024 * 1024;
/** En-tête suffisant pour mesurer une image (IHDR/SOF/VP8X) ou lire la boîte `moov` d'un MP4. */
const PROBE_BYTES = 512 * 1024;

export interface MediaUploadFile { filename: string; mimeType: string; bytes: Uint8Array }

export interface MediaLibraryStore {
  list(): Promise<MediaLibraryItem[]>;
  /** `id` est un mediaId. Un chemin public historique est accepté aussi, et traduit — l'ancienne
   *  identité continue de fonctionner pendant la transition. */
  get(id: string): Promise<MediaLibraryItem | null>;
  saveMetadata(id: string, patch: MediaMetadata): Promise<MediaLibraryItem>;
  /** Remplace les octets d'un média. La version précédente part dans le stockage (jamais perdue),
   *  et le chemin public historique, s'il existe, est réécrit pour que tout ce qui le référence
   *  suive immédiatement. */
  replace(id: string, file: MediaUploadFile): Promise<MediaLibraryItem>;
  /** Ajoute un média à la bibliothèque : identité = mediaId, octets = stockage, aucun chemin
   *  physique, aucun emplacement occupé tant qu'il n'est pas affecté. */
  upload(file: MediaUploadFile, metadata?: MediaMetadata): Promise<MediaLibraryItem>;
  assign(sourceId: string, targetId: string): Promise<MediaLibraryItem>;
  restore(id: string): Promise<MediaLibraryItem>;
  remove(id: string): Promise<void>;
  readBytes(id: string): Promise<{ bytes: Buffer; mimeType: string } | null>;
  /** Rétablit les chemins publics historiques à partir du stockage. Idempotente, appelée au
   *  démarrage du serveur : c'est elle qui fait qu'un build/déploiement ne peut plus effacer un
   *  média administré. Renvoie ce qui a réellement été réécrit. */
  materializeLegacyPaths(): Promise<{ restored: string[]; adopted: string[] }>;
  /** Nom du backend de stockage réellement utilisé — affiché honnêtement dans la console. */
  storageName(): string;
}

function extensionOfName(name: string): string { return name.split(".").pop()?.toLowerCase() ?? ""; }

export interface MediaLibraryPaths {
  /** Racine des fichiers publics — `public/` en production. Sert UNIQUEMENT aux chemins
   *  historiques : aucun média téléversé n'y est jamais écrit. */
  publicDir: string;
  /** Répertoire de données : index.json. */
  dataDir: string;
  /** Stockage des octets. Local aujourd'hui ; S3/R2 demain, sans autre changement. */
  storage: MediaStorage;
  /** Répertoire de build Next, pour invalider le cache de l'optimiseur d'images après une
   *  écriture. Facultatif : absent en test. */
  distDir?: string;
}

export function createFileMediaLibraryStore(paths: MediaLibraryPaths): MediaLibraryStore {
  const indexFile = join(paths.dataDir, "index.json");

  async function writeAtomic(path: string, data: Buffer | string): Promise<void> {
    await mkdir(dirname(path), { recursive: true });
    const temporary = `${path}.${randomUUID()}.tmp`;
    await writeFile(temporary, data);
    await rename(temporary, path);
  }
  async function readDocument(): Promise<MediaLibraryDocument> {
    try { return migrateMediaDocument(JSON.parse(await readFile(indexFile, "utf8"))); }
    catch { return createMediaLibraryDocument(); }
  }
  async function writeDocument(document: MediaLibraryDocument): Promise<void> {
    await writeAtomic(indexFile, JSON.stringify(document));
  }
  function publicPath(legacyPath: string): string { return join(paths.publicDir, legacyPath); }

  /** L'optimiseur d'images de Next met en cache la version transformée de chaque `src`. Sans cette
   *  purge, un média remplacé continuerait d'être servi dans son ancienne version pendant des
   *  heures — l'administrateur croirait le remplacement sans effet. Best-effort. */
  async function invalidateImageCache(): Promise<void> {
    if (!paths.distDir) return;
    await rm(join(paths.distDir, "cache", "images"), { recursive: true, force: true }).catch(() => undefined);
  }

  function validateFile(file: MediaUploadFile, expected?: "image" | "video"): { kind: "image" | "video"; extension: string } {
    const isImage = IMAGE_MIME_TYPES.has(file.mimeType);
    const isVideo = VIDEO_MIME_TYPES.has(file.mimeType);
    if (!isImage && !isVideo) throw new MediaValidationError("UNSUPPORTED_TYPE", "Format refusé. Images : JPG, PNG, WEBP. Vidéos : MP4, WEBM.");
    const kind = isVideo ? "video" : "image";
    if (expected && kind !== expected) throw new MediaValidationError("KIND_MISMATCH", expected === "image" ? "Cet emplacement attend une image." : "Cet emplacement attend une vidéo.");
    const maxBytes = isVideo ? MAX_VIDEO_BYTES : MAX_IMAGE_BYTES;
    if (file.bytes.byteLength === 0 || file.bytes.byteLength > maxBytes) throw new MediaValidationError("FILE_TOO_LARGE", `Le fichier doit peser moins de ${Math.round(maxBytes / (1024 * 1024))} MB.`);
    const valid = isVideo ? isValidVideoSignature(file.mimeType, file.bytes) : isValidImageSignature(file.mimeType, file.bytes);
    if (!valid) throw new MediaValidationError("INVALID_SIGNATURE", "La signature du fichier ne correspond pas à son format déclaré.");
    return { kind, extension: isVideo ? VIDEO_EXTENSION_BY_MIME[file.mimeType as VideoMimeType] : IMAGE_EXTENSION_BY_MIME[file.mimeType as ImageMimeType] };
  }

  /** Mesures lues dans les octets eux-mêmes — jamais déclarées, jamais estimées. */
  function measureBytes(bytes: Uint8Array, kind: "image" | "video", extension: string) {
    const head = bytes.subarray(0, PROBE_BYTES);
    const dimensions = kind === "image" ? probeImageDimensions(head) : null;
    const duration = kind === "video" && extension === "mp4" ? probeMp4DurationSeconds(head) : null;
    return {
      bytes: bytes.byteLength,
      ...(dimensions ? { width: dimensions.width, height: dimensions.height } : {}),
      ...(duration !== null ? { durationSeconds: duration } : {}),
    };
  }

  /** Octets COURANTS d'un média : le stockage fait autorité ; à défaut, le fichier public livré
   *  avec l'application. */
  async function currentBytes(record: MediaRecord): Promise<{ bytes: Buffer; mimeType: string } | null> {
    if (record.storageKey) {
      const stored = await paths.storage.read(record.storageKey);
      if (stored) return stored;
    }
    if (!record.legacyPath) return null;
    try { return { bytes: await readFile(publicPath(record.legacyPath)), mimeType: mimeForKey(record.legacyPath) }; }
    catch { return null; }
  }

  /** Enregistrement d'un média LIVRÉ qui n'a encore jamais été touché : construit à la volée depuis
   *  le registre, jamais persisté tant que rien n'a été modifié — le document ne contient que ce
   *  qu'un administrateur a réellement changé. */
  function recordFromRegistry(entry: RegistryMedia): MediaRecord {
    return {
      id: mediaIdForPath(entry.key),
      origin: "code",
      kind: entry.kind,
      name: entry.key.split("/").pop() ?? entry.key,
      storageKey: null,
      mimeType: mimeForKey(entry.key),
      legacyPath: entry.key,
      ...(entry.provenance ? { provenance: entry.provenance } : {}),
      createdAt: "",
      updatedAt: "",
    };
  }

  function usagesOf(record: MediaRecord, document: MediaLibraryDocument): string[] {
    const declared = record.legacyPath ? registryMedia(record.legacyPath)?.usages ?? [] : [];
    const assigned = (record.usedFor ?? []).map((targetId) => {
      const target = document.records[targetId] ?? registryRecordFor(targetId);
      const label = target?.legacyPath ? registryMedia(target.legacyPath)?.usages.join(", ") : "";
      return `Remplace ${target?.legacyPath ?? targetId}${label ? ` (${label})` : ""}`;
    });
    return [...declared, ...assigned];
  }

  const REGISTRY_BY_ID = new Map(MEDIA_REGISTRY.map((entry) => [mediaIdForPath(entry.key), entry]));
  function registryRecordFor(id: string): MediaRecord | null {
    const entry = REGISTRY_BY_ID.get(id);
    return entry ? recordFromRegistry(entry) : null;
  }

  /** Résout un identifiant : mediaId, ou chemin public historique (compatibilité de transition). */
  function resolveId(reference: string): string | null {
    if (isMediaId(reference)) return reference;
    if (isSafeMediaPath(reference)) return mediaIdForPath(reference);
    return null;
  }

  function findRecord(id: string, document: MediaLibraryDocument): MediaRecord | null {
    const stored = document.records[id];
    if (!stored) return registryRecordFor(id);
    // Un média livré garde toujours ce que le REGISTRE déclare (chemin, type, provenance
    // d'origine) : le document ne porte que ce qu'un administrateur a modifié par-dessus.
    const registry = registryRecordFor(id);
    return registry ? { ...registry, ...stored, provenance: stored.provenance ?? registry.provenance } : stored;
  }

  async function resolve(record: MediaRecord, document: MediaLibraryDocument): Promise<MediaLibraryItem> {
    const entry = record.legacyPath ? registryMedia(record.legacyPath) : null;
    const usages = usagesOf(record, document);
    const deletable = record.origin === "admin" && usages.length === 0;
    // Les mesures persistées font foi pour un média téléversé (elles ont été lues à l'import) ;
    // pour un média livré jamais remplacé, on mesure le fichier public réel.
    const measured = record.bytes !== undefined
      ? { bytes: record.bytes, width: record.width ?? null, height: record.height ?? null, durationSeconds: record.durationSeconds ?? null, updatedAt: record.updatedAt || null }
      : await measureLegacy(record);
    const group = entry?.group ?? "bibliotheque";
    return {
      id: record.id,
      url: record.legacyPath ? `/${record.legacyPath}` : record.storageKey ? paths.storage.getUrl(record.storageKey) : "",
      ...(record.legacyPath ? { legacyPath: record.legacyPath } : {}),
      storageKey: record.storageKey,
      storage: paths.storage.name,
      filename: record.name,
      kind: record.kind,
      origin: record.origin,
      group,
      groupLabel: entry?.groupLabel ?? "Bibliothèque Super Admin",
      ...(record.title ? { title: record.title } : {}),
      ...(record.description ? { description: record.description } : {}),
      ...(record.alt ? { alt: record.alt } : {}),
      ...(record.category ? { category: record.category } : {}),
      mimeType: record.mimeType || mimeForKey(record.legacyPath ?? record.name),
      provenance: record.provenance,
      ...(record.history?.length ? { history: record.history } : {}),
      usages,
      ...measured,
      ...(record.replacedAt ? { replacedAt: record.replacedAt } : {}),
      deletable,
      ...(deletable ? {} : { deleteBlockedReason: record.origin === "code" ? "Média livré avec l'application : il peut être remplacé, jamais supprimé — un déploiement le remettrait en place." : `Utilisé à ${usages.length} emplacement${usages.length > 1 ? "s" : ""} : remplacez-le plutôt que de le supprimer.` }),
    };
  }

  async function measureLegacy(record: MediaRecord) {
    if (!record.legacyPath) return { bytes: 0, width: null, height: null, durationSeconds: null, updatedAt: null };
    try {
      const path = publicPath(record.legacyPath);
      const info = await stat(path);
      const head = new Uint8Array((await readFile(path)).subarray(0, PROBE_BYTES));
      const measured = measureBytes(head, record.kind, extensionOfName(record.legacyPath));
      return { bytes: info.size, width: measured.width ?? null, height: measured.height ?? null, durationSeconds: measured.durationSeconds ?? null, updatedAt: info.mtime.toISOString() };
    } catch {
      return { bytes: 0, width: null, height: null, durationSeconds: null, updatedAt: null };
    }
  }

  /** Écrit les octets courants au chemin public historique. C'est LA passerelle de compatibilité :
   *  tout ce qui référence `/media/…` continue de fonctionner sans connaître le stockage. */
  async function materialize(record: MediaRecord, bytes: Uint8Array): Promise<void> {
    if (!record.legacyPath) return;
    const path = publicPath(record.legacyPath);
    await mkdir(dirname(path), { recursive: true });
    const temporary = `${path}.${randomUUID()}.tmp`;
    await writeFile(temporary, bytes);
    await rename(temporary, path);
  }

  function nextStorageKey(record: MediaRecord, extension: string): string {
    const version = (record.history?.length ?? 0) + (record.storageKey ? 2 : 1);
    return `${record.id}/v${version}-${randomUUID().slice(0, 8)}.${extension}`;
  }

  async function persist(document: MediaLibraryDocument, record: MediaRecord): Promise<MediaLibraryItem> {
    document.records[record.id] = record;
    await writeDocument(document);
    return resolve(record, document);
  }

  function requireRecord(reference: string, document: MediaLibraryDocument): MediaRecord {
    const id = resolveId(reference);
    if (!id) throw new MediaValidationError("INVALID_ID", "Média inconnu.");
    const record = findRecord(id, document);
    if (!record) throw new MediaNotFoundError();
    return record;
  }

  return {
    storageName() { return paths.storage.name; },

    async list() {
      const document = await readDocument();
      const ids = new Set<string>([...REGISTRY_BY_ID.keys(), ...Object.keys(document.records)]);
      const items = await Promise.all([...ids].map(async (id) => {
        const record = findRecord(id, document);
        return record ? resolve(record, document) : null;
      }));
      return items.filter((item): item is MediaLibraryItem => item !== null)
        // Les médias téléversés d'abord (ceux qu'un administrateur vient de manipuler), puis les
        // médias livrés, groupe par groupe, nom par nom.
        .sort((a, b) => (a.origin === b.origin ? a.group.localeCompare(b.group) || a.filename.localeCompare(b.filename) : a.origin === "admin" ? -1 : 1));
    },

    async get(reference) {
      const document = await readDocument();
      const id = resolveId(reference);
      if (!id) return null;
      const record = findRecord(id, document);
      return record ? resolve(record, document) : null;
    },

    async saveMetadata(reference, patch) {
      const document = await readDocument();
      const record = requireRecord(reference, document);
      const now = new Date().toISOString();
      return persist(document, {
        ...record,
        ...(patch.title !== undefined ? { title: patch.title.trim() || undefined } : {}),
        ...(patch.description !== undefined ? { description: patch.description.trim() || undefined } : {}),
        ...(patch.alt !== undefined ? { alt: patch.alt.trim() || undefined } : {}),
        ...(patch.category !== undefined ? { category: patch.category.trim() || undefined } : {}),
        ...(patch.provenance !== undefined ? { provenance: patch.provenance } : {}),
        createdAt: record.createdAt || now,
        updatedAt: now,
      });
    },

    async replace(reference, file) {
      const document = await readDocument();
      const record = requireRecord(reference, document);
      const { kind, extension } = validateFile(file, record.kind);
      const now = new Date().toISOString();

      // 1. La version COURANTE part d'abord dans le stockage. Pour un média livré jamais remplacé,
      //    ce sont les octets du dépôt : sans cette copie, « Restaurer » n'aurait rien à relire une
      //    fois le fichier public réécrit.
      const previous = await currentBytes(record);
      const history: MediaHistoryEntry[] = [...(record.history ?? [])];
      if (previous) {
        const backupKey = `${record.id}/backup-${history.length + 1}-${randomUUID().slice(0, 8)}.${extensionOfName(record.legacyPath ?? record.storageKey ?? record.name)}`;
        await paths.storage.put(backupKey, { bytes: new Uint8Array(previous.bytes), mimeType: previous.mimeType });
        history.push({ at: now, provenance: record.provenance, storageKey: backupKey, mimeType: previous.mimeType, bytes: previous.bytes.byteLength });
      }

      // 2. Les nouveaux octets rejoignent le stockage, qui fait autorité.
      const storageKey = nextStorageKey({ ...record, history }, extension);
      await paths.storage.put(storageKey, { bytes: file.bytes, mimeType: file.mimeType });

      // 3. Le chemin public historique est réécrit à partir d'eux : rien de ce qui le référence ne
      //    change, et le stockage reste la source en cas de déploiement.
      await materialize(record, file.bytes);
      await invalidateImageCache();

      return persist(document, {
        ...record,
        storageKey,
        mimeType: file.mimeType,
        kind,
        ...measureBytes(file.bytes, kind, extension),
        provenance: ADMIN_PROVENANCE,
        replacedAt: now,
        history,
        createdAt: record.createdAt || now,
        updatedAt: now,
      });
    },

    async upload(file, metadata) {
      const { kind, extension } = validateFile(file);
      const document = await readDocument();
      const id = newUploadedMediaId(randomUUID);
      const storageKey = `${id}/v1.${extension}`;
      await paths.storage.put(storageKey, { bytes: file.bytes, mimeType: file.mimeType });
      const now = new Date().toISOString();
      return persist(document, {
        id,
        origin: "admin",
        kind,
        // Le nom du fichier d'origine est le seul titre honnête par défaut — jamais un titre inventé.
        name: file.filename || `${id}.${extension}`,
        storageKey,
        mimeType: file.mimeType,
        ...measureBytes(file.bytes, kind, extension),
        ...(metadata?.title?.trim() ? { title: metadata.title.trim() } : { title: file.filename.replace(/\.[^.]+$/, "") || undefined }),
        ...(metadata?.description?.trim() ? { description: metadata.description.trim() } : {}),
        ...(metadata?.alt?.trim() ? { alt: metadata.alt.trim() } : {}),
        ...(metadata?.category?.trim() ? { category: metadata.category.trim() } : {}),
        provenance: metadata?.provenance ?? ADMIN_PROVENANCE,
        usedFor: [],
        createdAt: now,
        updatedAt: now,
      });
    },

    async assign(sourceReference, targetReference) {
      const document = await readDocument();
      const source = requireRecord(sourceReference, document);
      const target = requireRecord(targetReference, document);
      if (source.id === target.id) throw new MediaValidationError("SAME_MEDIA", "Un média ne peut pas se remplacer lui-même.");
      if (source.kind !== target.kind) throw new MediaValidationError("KIND_MISMATCH", target.kind === "image" ? "Cet emplacement attend une image." : "Cet emplacement attend une vidéo.");
      const bytes = await currentBytes(source);
      if (!bytes) throw new MediaValidationError("SOURCE_UNAVAILABLE", "Les octets de ce média sont introuvables.");

      await this.replace(target.id, { filename: source.name, mimeType: bytes.mimeType, bytes: new Uint8Array(bytes.bytes) });

      // Relecture : `replace` a réécrit le document, la copie en mémoire est périmée.
      const updated = await readDocument();
      const sourceRecord = updated.records[source.id];
      if (sourceRecord) {
        sourceRecord.usedFor = [...new Set([...(sourceRecord.usedFor ?? []), target.id])];
        sourceRecord.updatedAt = new Date().toISOString();
      }
      const targetRecord = updated.records[target.id];
      if (targetRecord) targetRecord.replacedBy = source.id;
      await writeDocument(updated);
      const finalRecord = findRecord(target.id, updated);
      return resolve(finalRecord ?? target, updated);
    },

    async restore(reference) {
      const document = await readDocument();
      const record = requireRecord(reference, document);
      const history = [...(record.history ?? [])];
      const previous = history.pop();
      if (!previous?.storageKey) throw new MediaValidationError("NO_BACKUP", "Aucune version précédente enregistrée pour ce média.");
      const stored = await paths.storage.read(previous.storageKey);
      if (!stored) throw new MediaValidationError("NO_BACKUP", "La version précédente n'est plus disponible dans le stockage.");

      await materialize(record, new Uint8Array(stored.bytes));
      // La version que l'on abandonne n'est plus référencée nulle part : on la retire du stockage
      // plutôt que d'y laisser un objet orphelin.
      if (record.storageKey) await paths.storage.delete(record.storageKey);

      // Plus aucun remplacement en attente sur un média livré : les octets publics sont de nouveau
      // exactement ceux du dépôt, le stockage n'a plus rien à dire sur lui.
      const backToOrigin = history.length === 0 && record.origin === "code";
      if (backToOrigin) await paths.storage.delete(previous.storageKey);

      const restored: MediaRecord = {
        ...record,
        storageKey: backToOrigin ? null : previous.storageKey,
        ...(previous.mimeType ? { mimeType: previous.mimeType } : {}),
        provenance: previous.provenance,
        history,
        updatedAt: new Date().toISOString(),
      };
      delete restored.replacedAt;
      delete restored.replacedBy;
      // Mesures : elles seront relues du fichier public pour un média revenu à l'origine.
      if (backToOrigin) { delete restored.bytes; delete restored.width; delete restored.height; delete restored.durationSeconds; }
      else Object.assign(restored, measureBytes(new Uint8Array(stored.bytes), record.kind, extensionOfName(previous.storageKey)));

      // Le média téléversé qui occupait l'emplacement ne l'occupe plus : son usage disparaît aussi.
      for (const other of Object.values(document.records)) {
        if (other.usedFor?.includes(record.id)) other.usedFor = other.usedFor.filter((entry) => entry !== record.id);
      }
      await invalidateImageCache();
      return persist(document, restored);
    },

    async remove(reference) {
      const document = await readDocument();
      const record = requireRecord(reference, document);
      const item = await resolve(record, document);
      // Jamais de page cassée en silence : un média référencé n'est pas supprimable, et la raison
      // est celle affichée à l'administrateur.
      if (!item.deletable) throw new MediaValidationError("MEDIA_IN_USE", item.deleteBlockedReason ?? "Ce média est utilisé.");
      // Toutes ses versions partent du stockage, courante comme historiques : aucun orphelin.
      for (const key of [record.storageKey, ...(record.history ?? []).map((entry) => entry.storageKey)]) {
        if (key) await paths.storage.delete(key);
      }
      delete document.records[record.id];
      await writeDocument(document);
    },

    async readBytes(reference) {
      const document = await readDocument();
      const id = resolveId(reference);
      if (!id) return null;
      const record = findRecord(id, document);
      return record ? currentBytes(record) : null;
    },

    async materializeLegacyPaths() {
      const document = await readDocument();
      const restored: string[] = [];
      const adopted: string[] = [];
      // Le document sur disque peut encore être au format v1 (indexé par chemin) : la lecture le
      // migre en mémoire à chaque fois, mais autant faire converger le fichier une bonne fois — au
      // démarrage, sans requête utilisateur en attente.
      const onDiskVersion = await readFile(indexFile, "utf8").then((raw) => (JSON.parse(raw) as { version?: number }).version, () => 2);
      let changed = onDiskVersion !== 2;

      for (const record of Object.values(document.records)) {
        // (a) Média téléversé de l'ancienne version, encore rangé sous public/media/bibliotheque/ :
        //     ses octets rejoignent le stockage persistant, et il perd son chemin physique — son
        //     identité devient définitivement son mediaId.
        if (record.origin === "admin" && record.legacyPath && !record.storageKey) {
          const bytes = await readFile(publicPath(record.legacyPath)).catch(() => null);
          if (bytes) {
            const key = `${record.id}/v1.${extensionOfName(record.legacyPath)}`;
            if (!(await paths.storage.exists(key))) await paths.storage.put(key, { bytes: new Uint8Array(bytes), mimeType: mimeForKey(record.legacyPath) });
            await rm(publicPath(record.legacyPath), { force: true }).catch(() => undefined);
            record.storageKey = key;
            record.mimeType = mimeForKey(record.legacyPath);
            Object.assign(record, measureBytes(new Uint8Array(bytes), record.kind, extensionOfName(record.legacyPath)));
            delete record.legacyPath;
            record.updatedAt = new Date().toISOString();
            adopted.push(record.id);
            changed = true;
          }
          continue;
        }

        // (b) Média administré dont le chemin public a été écrasé par un déploiement (ou disparu) :
        //     le stockage fait autorité, on le réécrit. C'est CE bloc qui garantit qu'un build ne
        //     peut plus supprimer un média administré.
        if (!record.legacyPath || !record.storageKey) continue;
        const stored = await paths.storage.read(record.storageKey);
        if (!stored) continue;
        const current = await stat(publicPath(record.legacyPath)).catch(() => null);
        if (current && current.size === stored.bytes.byteLength) continue;
        await materialize(record, new Uint8Array(stored.bytes));
        restored.push(record.legacyPath);
      }

      if (changed) await writeDocument(document);
      if (restored.length > 0) await invalidateImageCache();
      return { restored, adopted };
    },
  };
}

function resolveStorageRoot(): string {
  return process.env.MEDIA_STORAGE_DIR || join(process.cwd(), "data", "media");
}
function resolvePaths(): MediaLibraryPaths {
  return {
    publicDir: process.env.MEDIA_PUBLIC_DIR || join(process.cwd(), "public"),
    dataDir: process.env.MEDIA_LIBRARY_DATA_DIR || join(process.cwd(), "data", "media-library"),
    storage: createLocalMediaStorage({ root: resolveStorageRoot() }),
    distDir: join(process.cwd(), process.env.NEXT_DIST_DIR || ".next"),
  };
}
export const mediaLibraryStore: MediaLibraryStore = createFileMediaLibraryStore(resolvePaths());

/** Utilisé par le rapport de la médiathèque : combien de médias existent réellement sur disque. */
export async function countMediaFiles(publicDir: string): Promise<number> {
  try { return (await readdir(join(publicDir, "media"), { recursive: true, withFileTypes: true })).filter((entry) => entry.isFile() && !entry.name.endsWith(".md")).length; }
  catch { return 0; }
}
