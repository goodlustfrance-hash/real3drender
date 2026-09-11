// Store fichier (même principe que project-store.ts/user-store.ts : un répertoire par produit,
// écriture atomique tmp+rename, aucune base de données). Un produit vit sous
// <dataDir>/<id>/product.json + ses fichiers binaires (miniature/galerie/modèle 3D) à côté, dans
// le MÊME répertoire — jamais mélangés avec ceux d'un autre produit.
import { randomUUID } from "node:crypto";
import { mkdir, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import sharp from "sharp";
import type { CatalogProduct, CatalogProductCategory, CatalogProductDimensions, CatalogProductMaterialDefinition, CatalogProductStatus, CatalogProductVariant } from "./catalog-product-types.ts";
import { IMAGE_EXTENSION_BY_MIME, IMAGE_MIME_TYPES, isValidImageSignature, type ImageMimeType } from "../files/file-signatures.ts";
import { validateCatalogModel } from "./catalog-model-validation.ts";
import type { CatalogProductDraft, CatalogProductField, CatalogProductFieldError } from "./catalog-product-validation.ts";
import { validateCatalogProductDraft } from "./catalog-product-validation.ts";

export class CatalogProductNotFoundError extends Error { constructor() { super("CATALOG_PRODUCT_NOT_FOUND"); this.name = "CatalogProductNotFoundError"; } }
export class CatalogProductForbiddenError extends Error { constructor() { super("CATALOG_PRODUCT_FORBIDDEN"); this.name = "CatalogProductForbiddenError"; } }
/** Erreur de validation d'une fiche produit. `field` est renseigné dès que l'erreur concerne un
 *  champ précis (étape "REFONTE VISUELLE", point 1) : l'API le renvoie, et le formulaire l'affiche
 *  SOUS l'input concerné au lieu d'un bandeau générique. `details` porte l'ensemble des erreurs
 *  quand plusieurs champs sont fautifs — l'utilisateur corrige tout en une passe. */
export class CatalogProductValidationError extends Error {
  readonly code: string;
  readonly field?: CatalogProductField;
  readonly details: CatalogProductFieldError[];
  constructor(code: string, message: string, details: CatalogProductFieldError[] = []) {
    super(message);
    this.name = "CatalogProductValidationError";
    this.code = code;
    this.field = details[0]?.field;
    this.details = details;
  }
}

/** Applique les règles PARTAGÉES avec le formulaire (catalog-product-validation.ts). Le store reste
 *  la dernière ligne : un appel direct à l'API qui contournerait le formulaire est refusé ici avec
 *  exactement les mêmes règles, jamais des règles plus laxistes. */
function assertValidDraft(draft: CatalogProductDraft, partial: boolean): void {
  const errors = validateCatalogProductDraft(draft, { partial });
  if (errors.length > 0) throw new CatalogProductValidationError(errors[0].code, errors[0].message, errors);
}

export interface CatalogProductInput {
  name: string; category: CatalogProductCategory; description?: string; sku?: string; manufacturer?: string;
  brandId?: string; dimensions?: CatalogProductDimensions; price?: number; currency?: string; productUrl?: string;
  materialDefinition?: CatalogProductMaterialDefinition; variants?: CatalogProductVariant[]; tags?: string[];
}
export type CatalogProductPatch = Partial<CatalogProductInput> & { status?: CatalogProductStatus };
export interface Requester { userId: string; isAdmin: boolean; }

export const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
export const MAX_MODEL_BYTES = 30 * 1024 * 1024;
export const MAX_GALLERY_ITEMS = 8;

function slugify(name: string): string {
  return name.trim().toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "").slice(0, 60) || "produit";
}

function canWrite(product: CatalogProduct, requester: Requester): boolean { return requester.isAdmin || product.ownerId === requester.userId; }

export interface CatalogProductStore {
  create(ownerId: string, input: CatalogProductInput): Promise<CatalogProduct>;
  getById(id: string): Promise<CatalogProduct | null>;
  listPublished(): Promise<CatalogProduct[]>;
  listByOwner(ownerId: string): Promise<CatalogProduct[]>;
  listAll(): Promise<CatalogProduct[]>;
  update(id: string, requester: Requester, patch: CatalogProductPatch): Promise<CatalogProduct>;
  delete(id: string, requester: Requester): Promise<void>;
  saveImageFile(id: string, requester: Requester, kind: "thumbnail" | "gallery", file: { name: string; mimeType: string; bytes: Uint8Array }): Promise<CatalogProduct>;
  saveModelFile(id: string, requester: Requester, file: { name: string; bytes: Uint8Array }): Promise<CatalogProduct>;
  readAssetFile(id: string, filename: string): Promise<{ bytes: Buffer; mimeType: string } | null>;
}

const MIME_BY_EXTENSION: Record<string, string> = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp", glb: "model/gltf-binary", gltf: "model/gltf+json" };

export function createFileCatalogProductStore(dataDir: string): CatalogProductStore {
  function productDir(id: string): string { return join(dataDir, id); }
  function productFile(id: string): string { return join(productDir(id), "product.json"); }

  async function writeAtomic(path: string, data: Buffer | string): Promise<void> {
    const tmp = `${path}.${randomUUID()}.tmp`;
    await writeFile(tmp, data);
    await rename(tmp, path);
  }

  async function readProduct(id: string): Promise<CatalogProduct | null> {
    try { return JSON.parse(await readFile(productFile(id), "utf8")) as CatalogProduct; }
    catch { return null; }
  }

  async function writeProduct(product: CatalogProduct): Promise<void> {
    await mkdir(productDir(product.id), { recursive: true });
    await writeAtomic(productFile(product.id), JSON.stringify(product));
  }

  async function requireOwned(id: string, requester: Requester): Promise<CatalogProduct> {
    const product = await readProduct(id);
    if (!product) throw new CatalogProductNotFoundError();
    if (!canWrite(product, requester)) throw new CatalogProductForbiddenError();
    return product;
  }

  return {
    async create(ownerId, input) {
      assertValidDraft(input, false);
      const now = new Date().toISOString();
      const product: CatalogProduct = {
        id: randomUUID(), ownerId, name: input.name.trim(), slug: `${slugify(input.name)}-${randomUUID().slice(0, 6)}`,
        category: input.category, description: input.description?.trim() || undefined, sku: input.sku?.trim() || undefined,
        manufacturer: input.manufacturer?.trim() || undefined, brandId: input.brandId, dimensions: input.dimensions,
        price: input.price, currency: input.currency, productUrl: input.productUrl?.trim() || undefined,
        materialDefinition: input.materialDefinition, variants: input.variants, tags: input.tags,
        files: { gallery: [] }, status: "draft", createdAt: now, updatedAt: now,
      };
      await writeProduct(product);
      return product;
    },
    async getById(id) { return readProduct(id); },
    async listPublished() {
      const all = await this.listAll();
      return all.filter((product) => product.status === "published").sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    },
    async listByOwner(ownerId) {
      const all = await this.listAll();
      return all.filter((product) => product.ownerId === ownerId).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    },
    async listAll() {
      let entries: string[];
      try { entries = await readdir(dataDir); } catch { return []; }
      const products: CatalogProduct[] = [];
      for (const entry of entries) {
        const product = await readProduct(entry);
        if (product) products.push(product);
      }
      return products.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    },
    async update(id, requester, patch) {
      const existing = await requireOwned(id, requester);
      assertValidDraft(patch, true);
      // status: seul un admin peut publier/masquer (voir la règle "CRUD complet" réservée à
      // /admin) — un vendeur reste propriétaire de son produit mais ne le rend jamais public
      // lui-même à ce stade, cohérent avec "je veux contrôler le catalogue" côté admin.
      if (patch.status !== undefined && !requester.isAdmin) throw new CatalogProductForbiddenError();
      const updated: CatalogProduct = {
        ...existing,
        ...(patch.name !== undefined ? { name: patch.name.trim() } : {}),
        ...(patch.category !== undefined ? { category: patch.category } : {}),
        ...(patch.description !== undefined ? { description: patch.description.trim() || undefined } : {}),
        ...(patch.sku !== undefined ? { sku: patch.sku.trim() || undefined } : {}),
        ...(patch.manufacturer !== undefined ? { manufacturer: patch.manufacturer.trim() || undefined } : {}),
        ...(patch.brandId !== undefined ? { brandId: patch.brandId } : {}),
        ...(patch.dimensions !== undefined ? { dimensions: patch.dimensions } : {}),
        ...(patch.price !== undefined ? { price: patch.price } : {}),
        ...(patch.currency !== undefined ? { currency: patch.currency } : {}),
        ...(patch.productUrl !== undefined ? { productUrl: patch.productUrl.trim() || undefined } : {}),
        ...(patch.materialDefinition !== undefined ? { materialDefinition: patch.materialDefinition } : {}),
        ...(patch.variants !== undefined ? { variants: patch.variants } : {}),
        ...(patch.tags !== undefined ? { tags: patch.tags } : {}),
        ...(patch.status !== undefined ? { status: patch.status } : {}),
        updatedAt: new Date().toISOString(),
      };
      await writeProduct(updated);
      return updated;
    },
    async delete(id, requester) {
      await requireOwned(id, requester);
      await rm(productDir(id), { recursive: true, force: true });
    },
    async saveImageFile(id, requester, kind, file) {
      const existing = await requireOwned(id, requester);
      if (!IMAGE_MIME_TYPES.has(file.mimeType)) throw new CatalogProductValidationError("UNSUPPORTED_TYPE", "Format d'image refusé. Utilisez PNG, JPG ou WEBP.");
      if (file.bytes.byteLength === 0 || file.bytes.byteLength > MAX_IMAGE_BYTES) throw new CatalogProductValidationError("FILE_TOO_LARGE", "L'image doit peser moins de 8 MB.");
      if (!isValidImageSignature(file.mimeType, file.bytes)) throw new CatalogProductValidationError("INVALID_SIGNATURE", "La signature du fichier ne correspond pas à son format déclaré.");
      try { await sharp(Buffer.from(file.bytes), { limitInputPixels: 40_000_000 }).stats(); }
      catch { throw new CatalogProductValidationError("INVALID_IMAGE", "L'image est illisible ou dépasse 40 mégapixels. Exportez une nouvelle image PNG, JPG ou WebP."); }
      if (kind === "gallery" && existing.files.gallery.length >= MAX_GALLERY_ITEMS) throw new CatalogProductValidationError("GALLERY_FULL", `La galerie est limitée à ${MAX_GALLERY_ITEMS} images.`);
      const extension = IMAGE_EXTENSION_BY_MIME[file.mimeType as ImageMimeType];
      const storedName = `${kind}-${randomUUID().slice(0, 8)}.${extension}`;
      await mkdir(productDir(id), { recursive: true });
      await writeAtomic(join(productDir(id), storedName), Buffer.from(file.bytes));
      const files = { ...existing.files };
      if (kind === "thumbnail") {
        files.thumbnail = storedName;
      } else {
        files.gallery = [...files.gallery, storedName];
      }
      const updated: CatalogProduct = { ...existing, files, updatedAt: new Date().toISOString() };
      await writeProduct(updated);
      if (kind === "thumbnail" && existing.files.thumbnail) await rm(join(productDir(id), existing.files.thumbnail), { force: true });
      return updated;
    },
    async saveModelFile(id, requester, file) {
      const existing = await requireOwned(id, requester);
      if (file.bytes.byteLength === 0 || file.bytes.byteLength > MAX_MODEL_BYTES) throw new CatalogProductValidationError("FILE_TOO_LARGE", "Le modèle 3D doit peser moins de 30 MB.");
      const validation = validateCatalogModel(file.name, file.bytes);
      // Jamais un modèle accepté sur la seule extension déclarée : sans signature glTF/GLB
      // reconnue, le fichier est refusé — "ne jamais simuler un modèle 3D si seul un JPG existe".
      if ("error" in validation) throw new CatalogProductValidationError("INVALID_MODEL", validation.error);
      const { format } = validation;
      const storedName = `model-${randomUUID().slice(0, 8)}.${format}`;
      await mkdir(productDir(id), { recursive: true });
      await writeAtomic(join(productDir(id), storedName), Buffer.from(file.bytes));
      const updated: CatalogProduct = { ...existing, files: { ...existing.files, model: { file: storedName, format } }, updatedAt: new Date().toISOString() };
      await writeProduct(updated);
      if (existing.files.model) await rm(join(productDir(id), existing.files.model.file), { force: true });
      return updated;
    },
    async readAssetFile(id, filename) {
      // Aucun chemin arbitraire : on vérifie que ce fichier est bien référencé par CE produit
      // (thumbnail, une entrée de gallery, ou le modèle) avant toute lecture disque — jamais un
      // `filename` transmis directement à `join()` sans validation (traversal impossible en plus,
      // `filename` ne peut jamais contenir de séparateur puisqu'il est lui-même généré ici).
      const product = await readProduct(id);
      if (!product) return null;
      const known = [product.files.thumbnail, ...product.files.gallery, product.files.model?.file].filter((value): value is string => Boolean(value));
      if (!known.includes(filename)) return null;
      try {
        const bytes = await readFile(join(productDir(id), filename));
        const extension = filename.split(".").pop()?.toLowerCase() ?? "";
        return { bytes, mimeType: MIME_BY_EXTENSION[extension] ?? "application/octet-stream" };
      } catch {
        return null;
      }
    },
  };
}

function resolveDataDir(): string { return process.env.CATALOG_PRODUCTS_DATA_DIR || join(process.cwd(), "data", "catalog-products"); }
export const catalogProductStore: CatalogProductStore = createFileCatalogProductStore(resolveDataDir());
