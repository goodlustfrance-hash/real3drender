// Store fichier admin-only (même principe que catalog-product-store.ts) : un répertoire par
// témoignage, écriture atomique. Aucune ownership utilisateur ici — seul un super_admin écrit
// (voir testimonial-handler.ts, requireAdmin appelé avant tout accès en écriture).
import { randomUUID } from "node:crypto";
import { mkdir, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { sanitizeRating, type Testimonial } from "./testimonial-types.ts";
import { IMAGE_EXTENSION_BY_MIME, IMAGE_MIME_TYPES, isValidImageSignature, type ImageMimeType } from "../files/file-signatures.ts";

export class TestimonialNotFoundError extends Error { constructor() { super("TESTIMONIAL_NOT_FOUND"); this.name = "TestimonialNotFoundError"; } }
export class TestimonialValidationError extends Error { readonly code: string; constructor(code: string, message: string) { super(message); this.name = "TestimonialValidationError"; this.code = code; } }

export interface TestimonialInput { quote: string; authorName: string; role?: string; company?: string; rating?: number; }
export type TestimonialPatch = Partial<Omit<TestimonialInput, "rating">> & { approved?: boolean; displayOrder?: number; rating?: number | null };

const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
const MIME_BY_EXTENSION: Record<string, string> = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp" };

export interface TestimonialStore {
  create(input: TestimonialInput): Promise<Testimonial>;
  getById(id: string): Promise<Testimonial | null>;
  listApproved(): Promise<Testimonial[]>;
  listAll(): Promise<Testimonial[]>;
  update(id: string, patch: TestimonialPatch): Promise<Testimonial>;
  delete(id: string): Promise<void>;
  saveImageFile(id: string, file: { mimeType: string; bytes: Uint8Array }): Promise<Testimonial>;
  readImageFile(id: string): Promise<{ bytes: Buffer; mimeType: string } | null>;
}

export function createFileTestimonialStore(dataDir: string): TestimonialStore {
  function itemDir(id: string): string { return join(dataDir, id); }
  function itemFile(id: string): string { return join(itemDir(id), "testimonial.json"); }

  async function writeAtomic(path: string, data: Buffer | string): Promise<void> {
    const tmp = `${path}.${randomUUID()}.tmp`;
    await writeFile(tmp, data);
    await rename(tmp, path);
  }
  async function readItem(id: string): Promise<Testimonial | null> {
    try { return JSON.parse(await readFile(itemFile(id), "utf8")) as Testimonial; } catch { return null; }
  }
  async function writeItem(item: Testimonial): Promise<void> {
    await mkdir(itemDir(item.id), { recursive: true });
    await writeAtomic(itemFile(item.id), JSON.stringify(item));
  }
  async function requireExisting(id: string): Promise<Testimonial> {
    const item = await readItem(id);
    if (!item) throw new TestimonialNotFoundError();
    return item;
  }

  return {
    async create(input) {
      if (!input.quote?.trim() || !input.authorName?.trim()) throw new TestimonialValidationError("MISSING_FIELDS", "Citation et nom requis.");
      const now = new Date().toISOString();
      const all = await this.listAll();
      const item: Testimonial = { id: randomUUID(), quote: input.quote.trim(), authorName: input.authorName.trim(), role: input.role?.trim() || undefined, company: input.company?.trim() || undefined, rating: sanitizeRating(input.rating), approved: false, displayOrder: all.length, createdAt: now, updatedAt: now };
      await writeItem(item);
      return item;
    },
    async getById(id) { return readItem(id); },
    async listApproved() {
      const all = await this.listAll();
      return all.filter((item) => item.approved).sort((a, b) => a.displayOrder - b.displayOrder);
    },
    async listAll() {
      let entries: string[];
      try { entries = await readdir(dataDir); } catch { return []; }
      const items: Testimonial[] = [];
      for (const entry of entries) { const item = await readItem(entry); if (item) items.push(item); }
      return items.sort((a, b) => a.displayOrder - b.displayOrder);
    },
    async update(id, patch) {
      const existing = await requireExisting(id);
      const updated: Testimonial = {
        ...existing,
        ...(patch.quote !== undefined ? { quote: patch.quote.trim() } : {}),
        ...(patch.authorName !== undefined ? { authorName: patch.authorName.trim() } : {}),
        ...(patch.role !== undefined ? { role: patch.role.trim() || undefined } : {}),
        ...(patch.company !== undefined ? { company: patch.company.trim() || undefined } : {}),
        // `null` efface la note (l'admin retire une note saisie par erreur) ; une valeur invalide
        // est ignorée plutôt que persistée telle quelle.
        ...(patch.rating !== undefined ? { rating: patch.rating === null ? undefined : sanitizeRating(patch.rating) } : {}),
        ...(patch.approved !== undefined ? { approved: patch.approved } : {}),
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
    async saveImageFile(id, file) {
      const existing = await requireExisting(id);
      if (!IMAGE_MIME_TYPES.has(file.mimeType)) throw new TestimonialValidationError("UNSUPPORTED_TYPE", "Format d'image refusé.");
      if (file.bytes.byteLength === 0 || file.bytes.byteLength > MAX_IMAGE_BYTES) throw new TestimonialValidationError("FILE_TOO_LARGE", "L'image doit peser moins de 8 MB.");
      if (!isValidImageSignature(file.mimeType, file.bytes)) throw new TestimonialValidationError("INVALID_SIGNATURE", "La signature du fichier ne correspond pas à son format déclaré.");
      if (existing.imageFile) await rm(join(itemDir(id), existing.imageFile), { force: true });
      const storedName = `portrait-${randomUUID().slice(0, 8)}.${IMAGE_EXTENSION_BY_MIME[file.mimeType as ImageMimeType]}`;
      await mkdir(itemDir(id), { recursive: true });
      await writeAtomic(join(itemDir(id), storedName), Buffer.from(file.bytes));
      const updated: Testimonial = { ...existing, imageFile: storedName, updatedAt: new Date().toISOString() };
      await writeItem(updated);
      return updated;
    },
    async readImageFile(id) {
      const item = await readItem(id);
      if (!item?.imageFile) return null;
      try {
        const bytes = await readFile(join(itemDir(id), item.imageFile));
        const extension = item.imageFile.split(".").pop()?.toLowerCase() ?? "";
        return { bytes, mimeType: MIME_BY_EXTENSION[extension] ?? "application/octet-stream" };
      } catch { return null; }
    },
  };
}

function resolveDataDir(): string { return process.env.TESTIMONIALS_DATA_DIR || join(process.cwd(), "data", "testimonials"); }
export const testimonialStore: TestimonialStore = createFileTestimonialStore(resolveDataDir());
