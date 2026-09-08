// Store fichier admin-only (même principe que testimonial-store.ts). Un média (image OU vidéo) +
// un poster facultatif (vidéo) vivent dans le même répertoire que la fiche.
import { randomUUID } from "node:crypto";
import { mkdir, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { PortfolioCategory, PortfolioItem, PortfolioMedia } from "./portfolio-types.ts";
import { IMAGE_EXTENSION_BY_MIME, IMAGE_MIME_TYPES, VIDEO_EXTENSION_BY_MIME, VIDEO_MIME_TYPES, isValidImageSignature, isValidVideoSignature, type ImageMimeType, type VideoMimeType } from "../files/file-signatures.ts";

export class PortfolioNotFoundError extends Error { constructor() { super("PORTFOLIO_ITEM_NOT_FOUND"); this.name = "PortfolioNotFoundError"; } }
export class PortfolioValidationError extends Error { readonly code: string; constructor(code: string, message: string) { super(message); this.name = "PortfolioValidationError"; this.code = code; } }

export interface PortfolioInput { title: string; description?: string; category: PortfolioCategory; projectId?: string; isDemo: boolean; }
export type PortfolioPatch = Partial<PortfolioInput> & { published?: boolean; displayOrder?: number };

const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
const MAX_VIDEO_BYTES = 60 * 1024 * 1024;
/** Assez pour raconter un projet (couverture + vues + vidéo), assez peu pour qu'une fiche reste
 *  lisible et légère à charger sur mobile. */
export const MAX_GALLERY_MEDIA = 12;
const MIME_BY_EXTENSION: Record<string, string> = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp", mp4: "video/mp4", webm: "video/webm" };

export interface PortfolioStore {
  create(input: PortfolioInput): Promise<PortfolioItem>;
  getById(id: string): Promise<PortfolioItem | null>;
  listPublished(): Promise<PortfolioItem[]>;
  listAll(): Promise<PortfolioItem[]>;
  update(id: string, patch: PortfolioPatch): Promise<PortfolioItem>;
  delete(id: string): Promise<void>;
  saveMediaFile(id: string, kind: "media" | "poster", file: { mimeType: string; bytes: Uint8Array }): Promise<PortfolioItem>;
  /** Ajoute un média SUPPLÉMENTAIRE à la galerie (point 9 : « plusieurs images ; vidéo »). La
   *  couverture reste `mediaFile` : ajouter une vue ne change jamais la vignette de la vitrine. */
  addGalleryFile(id: string, file: { mimeType: string; bytes: Uint8Array }): Promise<PortfolioItem>;
  /** Retire UN média de la galerie et efface son fichier. La couverture n'est jamais atteinte. */
  removeGalleryFile(id: string, index: number): Promise<PortfolioItem>;
  /** `kind` accepte « media », « poster » et « g<n> » (n-ième média de la galerie). */
  readMediaFile(id: string, kind: string): Promise<{ bytes: Buffer; mimeType: string } | null>;
}

/** Les vues supplémentaires sont adressées par POSITION dans la galerie : « g0 », « g1 »… — jamais
 *  par nom de fichier, qui n'a pas à transiter par une URL publique. */
export function galleryIndexOf(kind: string): number | null {
  const match = /^g(\d{1,2})$/.exec(kind);
  return match ? Number(match[1]) : null;
}

export function createFilePortfolioStore(dataDir: string): PortfolioStore {
  function itemDir(id: string): string { return join(dataDir, id); }
  function itemFile(id: string): string { return join(itemDir(id), "item.json"); }

  async function writeAtomic(path: string, data: Buffer | string): Promise<void> {
    const tmp = `${path}.${randomUUID()}.tmp`;
    await writeFile(tmp, data);
    await rename(tmp, path);
  }
  async function readItem(id: string): Promise<PortfolioItem | null> {
    try { return JSON.parse(await readFile(itemFile(id), "utf8")) as PortfolioItem; } catch { return null; }
  }
  async function writeItem(item: PortfolioItem): Promise<void> {
    await mkdir(itemDir(item.id), { recursive: true });
    await writeAtomic(itemFile(item.id), JSON.stringify(item));
  }
  async function requireExisting(id: string): Promise<PortfolioItem> {
    const item = await readItem(id);
    if (!item) throw new PortfolioNotFoundError();
    return item;
  }

  return {
    async create(input) {
      if (!input.title?.trim()) throw new PortfolioValidationError("MISSING_TITLE", "Le titre est requis.");
      const now = new Date().toISOString();
      const all = await this.listAll();
      const item: PortfolioItem = { id: randomUUID(), title: input.title.trim(), description: input.description?.trim() || undefined, category: input.category, mediaType: "image", mediaFile: "", projectId: input.projectId, isDemo: input.isDemo, published: false, displayOrder: all.length, createdAt: now, updatedAt: now };
      await writeItem(item);
      return item;
    },
    async getById(id) { return readItem(id); },
    async listPublished() {
      const all = await this.listAll();
      // Un élément sans média réellement téléversé (mediaFile vide) ne peut jamais être publié —
      // filet de sécurité en plus de la vérification à l'écriture (update ci-dessous).
      return all.filter((item) => item.published && item.mediaFile).sort((a, b) => a.displayOrder - b.displayOrder);
    },
    async listAll() {
      let entries: string[];
      try { entries = await readdir(dataDir); } catch { return []; }
      const items: PortfolioItem[] = [];
      for (const entry of entries) { const item = await readItem(entry); if (item) items.push(item); }
      return items.sort((a, b) => a.displayOrder - b.displayOrder);
    },
    async update(id, patch) {
      const existing = await requireExisting(id);
      if (patch.published && !existing.mediaFile) throw new PortfolioValidationError("MISSING_MEDIA", "Impossible de publier sans média téléversé.");
      const updated: PortfolioItem = {
        ...existing,
        ...(patch.title !== undefined ? { title: patch.title.trim() } : {}),
        ...(patch.description !== undefined ? { description: patch.description.trim() || undefined } : {}),
        ...(patch.category !== undefined ? { category: patch.category } : {}),
        ...(patch.projectId !== undefined ? { projectId: patch.projectId || undefined } : {}),
        ...(patch.isDemo !== undefined ? { isDemo: patch.isDemo } : {}),
        ...(patch.published !== undefined ? { published: patch.published } : {}),
        ...(patch.displayOrder !== undefined ? { displayOrder: patch.displayOrder } : {}),
        updatedAt: new Date().toISOString(),
      };
      await writeItem(updated);
      return updated;
    },
    async delete(id) {
      await requireExisting(id);
      await rm(itemDir(id), { recursive: true, force: true });
    },
    async saveMediaFile(id, kind, file) {
      const existing = await requireExisting(id);
      const isImage = IMAGE_MIME_TYPES.has(file.mimeType);
      const isVideo = VIDEO_MIME_TYPES.has(file.mimeType);
      if (kind === "poster" && !isImage) throw new PortfolioValidationError("UNSUPPORTED_TYPE", "Le poster doit être une image (PNG, JPG ou WEBP).");
      if (kind === "media" && !isImage && !isVideo) throw new PortfolioValidationError("UNSUPPORTED_TYPE", "Format refusé. Utilisez une image ou une vidéo MP4/WEBM.");
      const maxBytes = isVideo ? MAX_VIDEO_BYTES : MAX_IMAGE_BYTES;
      if (file.bytes.byteLength === 0 || file.bytes.byteLength > maxBytes) throw new PortfolioValidationError("FILE_TOO_LARGE", `Le fichier doit peser moins de ${Math.round(maxBytes / (1024 * 1024))} MB.`);
      const validSignature = isVideo ? isValidVideoSignature(file.mimeType, file.bytes) : isValidImageSignature(file.mimeType, file.bytes);
      if (!validSignature) throw new PortfolioValidationError("INVALID_SIGNATURE", "La signature du fichier ne correspond pas à son format déclaré.");
      const extension = isVideo ? VIDEO_EXTENSION_BY_MIME[file.mimeType as VideoMimeType] : IMAGE_EXTENSION_BY_MIME[file.mimeType as ImageMimeType];
      const existingFile = kind === "poster" ? existing.posterFile : (existing.mediaFile || undefined);
      if (existingFile) await rm(join(itemDir(id), existingFile), { force: true });
      const storedName = `${kind}-${randomUUID().slice(0, 8)}.${extension}`;
      await mkdir(itemDir(id), { recursive: true });
      await writeAtomic(join(itemDir(id), storedName), Buffer.from(file.bytes));
      const updated: PortfolioItem = kind === "poster"
        ? { ...existing, posterFile: storedName, updatedAt: new Date().toISOString() }
        : { ...existing, mediaFile: storedName, mediaType: isVideo ? "video" : "image", updatedAt: new Date().toISOString() };
      await writeItem(updated);
      return updated;
    },
    async addGalleryFile(id, file) {
      const existing = await requireExisting(id);
      const isImage = IMAGE_MIME_TYPES.has(file.mimeType);
      const isVideo = VIDEO_MIME_TYPES.has(file.mimeType);
      if (!isImage && !isVideo) throw new PortfolioValidationError("UNSUPPORTED_TYPE", "Format refusé. Utilisez une image ou une vidéo MP4/WEBM.");
      const maxBytes = isVideo ? MAX_VIDEO_BYTES : MAX_IMAGE_BYTES;
      if (file.bytes.byteLength === 0 || file.bytes.byteLength > maxBytes) throw new PortfolioValidationError("FILE_TOO_LARGE", `Le fichier doit peser moins de ${Math.round(maxBytes / (1024 * 1024))} MB.`);
      const validSignature = isVideo ? isValidVideoSignature(file.mimeType, file.bytes) : isValidImageSignature(file.mimeType, file.bytes);
      if (!validSignature) throw new PortfolioValidationError("INVALID_SIGNATURE", "La signature du fichier ne correspond pas à son format déclaré.");
      const gallery = existing.gallery ?? [];
      if (gallery.length >= MAX_GALLERY_MEDIA) throw new PortfolioValidationError("GALLERY_FULL", `Maximum ${MAX_GALLERY_MEDIA} médias supplémentaires par réalisation.`);
      const extension = isVideo ? VIDEO_EXTENSION_BY_MIME[file.mimeType as VideoMimeType] : IMAGE_EXTENSION_BY_MIME[file.mimeType as ImageMimeType];
      const storedName = `gallery-${randomUUID().slice(0, 8)}.${extension}`;
      await mkdir(itemDir(id), { recursive: true });
      await writeAtomic(join(itemDir(id), storedName), Buffer.from(file.bytes));
      const media: PortfolioMedia = { file: storedName, type: isVideo ? "video" : "image" };
      const updated: PortfolioItem = { ...existing, gallery: [...gallery, media], updatedAt: new Date().toISOString() };
      await writeItem(updated);
      return updated;
    },
    async removeGalleryFile(id, index) {
      const existing = await requireExisting(id);
      const gallery = existing.gallery ?? [];
      const media = gallery[index];
      if (!media) throw new PortfolioValidationError("MEDIA_NOT_FOUND", "Ce média n'existe pas dans la galerie.");
      await rm(join(itemDir(id), media.file), { force: true });
      const updated: PortfolioItem = { ...existing, gallery: gallery.filter((_, position) => position !== index), updatedAt: new Date().toISOString() };
      await writeItem(updated);
      return updated;
    },
    async readMediaFile(id, kind) {
      const item = await readItem(id);
      const galleryIndex = galleryIndexOf(kind);
      const filename = galleryIndex !== null ? item?.gallery?.[galleryIndex]?.file : kind === "poster" ? item?.posterFile : kind === "media" ? item?.mediaFile : undefined;
      if (!item || !filename) return null;
      try {
        const bytes = await readFile(join(itemDir(id), filename));
        const extension = filename.split(".").pop()?.toLowerCase() ?? "";
        return { bytes, mimeType: MIME_BY_EXTENSION[extension] ?? "application/octet-stream" };
      } catch { return null; }
    },
  };
}

function resolveDataDir(): string { return process.env.PORTFOLIO_DATA_DIR || join(process.cwd(), "data", "portfolio"); }
export const portfolioStore: PortfolioStore = createFilePortfolioStore(resolveDataDir());
