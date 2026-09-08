// Routes d'administration du catalogue commun (étape "CONSOLIDATION PRODUIT", points 16/17/24) —
// même principe que testimonial-handler.ts : la logique vit ici, testable en Node nu, et les
// fichiers route.ts n'assemblent que les implémentations réelles. Toutes ces routes sont réservées
// au super-administrateur (requireAdmin), sauf la lecture d'un FICHIER d'asset commun, publique par
// nécessité (la scène 3D de n'importe quel utilisateur doit pouvoir charger le modèle).
import { AuthError, ForbiddenError } from "../auth/errors.ts";
import type { AuthenticatedUser } from "../auth/users.ts";
import type { CommonCatalogStore } from "./common-catalog-store.ts";
import { COMMON_ASSET_STATUSES, type CommonAssetOverride, type CommonAssetStatus, type CommonCategory } from "./common-catalog-types.ts";
import { publicCommonCatalog, resolveCommonCatalog, resolveCommonCategories } from "./common-catalog-resolve.ts";
import { assetCatalog } from "../3d/asset-catalog.ts";
import { sanitizeMeasurements } from "./product-measurements.ts";

export interface CommonCatalogRouteDependencies { requireAdmin: () => Promise<AuthenticatedUser>; store: CommonCatalogStore; }

function unauthorized(error: unknown) {
  if (error instanceof ForbiddenError) return Response.json({ error: "Réservé aux administrateurs.", code: "FORBIDDEN" }, { status: 403 });
  if (error instanceof AuthError) return Response.json({ error: "Authentification requise.", code: "UNAUTHENTICATED" }, { status: 401 });
  return null;
}

const MAX_NAME = 120;
const MAX_DESCRIPTION = 600;
const MAX_TAGS = 12;
/** Autant d'images qu'il en faut pour montrer un produit sous toutes ses vues (face, 3/4, profil,
 *  arrière, détails), pas une médiathèque. */
export const MAX_GALLERY_IMAGES = 12;

/** Coercition + validation STRICTE d'une surcharge : seuls les champs réellement reconnus sont
 *  retenus, chacun borné — jamais un champ arbitraire du corps de requête recopié dans le document
 *  persisté. Renvoie `null` si un champ présent est invalide (jamais silencieusement ignoré : une
 *  dimension négative est une erreur de l'appelant, pas une valeur à corriger d'office). */
export function parseCommonAssetOverride(raw: unknown): CommonAssetOverride | null {
  if (!raw || typeof raw !== "object") return null;
  const body = raw as Record<string, unknown>;
  const patch: CommonAssetOverride = {};
  if (body.name !== undefined) {
    if (typeof body.name !== "string" || body.name.trim().length === 0 || body.name.length > MAX_NAME) return null;
    patch.name = body.name.trim();
  }
  if (body.categoryId !== undefined) {
    if (typeof body.categoryId !== "string" || body.categoryId.trim().length === 0) return null;
    patch.categoryId = body.categoryId.trim();
  }
  if (body.description !== undefined) {
    if (typeof body.description !== "string" || body.description.length > MAX_DESCRIPTION) return null;
    patch.description = body.description.trim();
  }
  if (body.style !== undefined) {
    if (typeof body.style !== "string" || body.style.length > 60) return null;
    patch.style = body.style.trim();
  }
  if (body.tags !== undefined) {
    if (!Array.isArray(body.tags) || body.tags.length > MAX_TAGS || !body.tags.every((tag) => typeof tag === "string" && tag.length > 0 && tag.length <= 40)) return null;
    patch.tags = body.tags as string[];
  }
  if (body.premium !== undefined) {
    if (typeof body.premium !== "boolean") return null;
    patch.premium = body.premium;
  }
  if (body.order !== undefined) {
    if (typeof body.order !== "number" || !Number.isFinite(body.order)) return null;
    patch.order = body.order;
  }
  if (body.status !== undefined) {
    if (!COMMON_ASSET_STATUSES.includes(body.status as CommonAssetStatus)) return null;
    patch.status = body.status as CommonAssetStatus;
  }
  // --- Fiche produit commerciale (ticket « CATALOGUE COMMUN PRODUITS ») --------------------------
  // Même exigence que ci-dessus : un champ présent mais invalide est un REFUS, jamais une valeur
  // corrigée en douce. Une chaîne vide est acceptée et vide le champ — c'est ainsi qu'on retire une
  // marque ou un SKU sans avoir à supprimer le produit.
  for (const [key, max] of [["brand", 80], ["sku", 60], ["materials", 200], ["productUrl", 300]] as const) {
    if (body[key] === undefined) continue;
    if (typeof body[key] !== "string" || (body[key] as string).length > max) return null;
    patch[key] = (body[key] as string).trim();
  }
  if (patch.productUrl !== undefined && patch.productUrl.length > 0 && !/^https?:\/\//i.test(patch.productUrl)) return null;
  if (body.price !== undefined) {
    // `null` retire le prix. Un prix ne peut être ni négatif, ni absurde : mieux vaut refuser une
    // saisie que d'afficher un montant faux sur une fiche commerciale.
    if (body.price === null || body.price === "") patch.price = undefined;
    else {
      const price = typeof body.price === "number" ? body.price : Number(body.price);
      if (!Number.isFinite(price) || price < 0 || price > 1_000_000) return null;
      patch.price = Math.round(price * 100) / 100;
    }
  }
  if (body.currency !== undefined) {
    if (typeof body.currency !== "string" || !/^[A-Z]{3}$/.test(body.currency)) return null;
    patch.currency = body.currency;
  }
  if (body.measurements !== undefined) {
    if (body.measurements !== null && typeof body.measurements !== "object") return null;
    patch.measurements = sanitizeMeasurements(body.measurements);
  }
  if (body.galleryFiles !== undefined) {
    // Réordonner ou retirer une image : la liste reçue fait foi, bornée et sans nom fabriqué.
    if (!Array.isArray(body.galleryFiles) || body.galleryFiles.length > MAX_GALLERY_IMAGES) return null;
    if (!body.galleryFiles.every((file) => typeof file === "string" && /^[A-Za-z0-9._-]{1,80}$/.test(file))) return null;
    patch.galleryFiles = body.galleryFiles as string[];
  }
  if (body.viewLabels !== undefined) {
    if (!body.viewLabels || typeof body.viewLabels !== "object") return null;
    const labels: Record<string, string> = {};
    for (const [file, label] of Object.entries(body.viewLabels as Record<string, unknown>).slice(0, MAX_GALLERY_IMAGES)) {
      if (!/^[A-Za-z0-9._-]{1,80}$/.test(file) || typeof label !== "string" || label.length > 40) return null;
      if (label.trim().length > 0) labels[file] = label.trim();
    }
    patch.viewLabels = labels;
  }
  if (body.thumbnailFile !== undefined) {
    // Choisir la miniature PRINCIPALE parmi les images déjà téléversées.
    if (typeof body.thumbnailFile !== "string" || !/^[A-Za-z0-9._-]{1,80}$/.test(body.thumbnailFile)) return null;
    patch.thumbnailFile = body.thumbnailFile;
  }
  if (body.dimensions !== undefined) {
    const dimensions = body.dimensions as Record<string, unknown> | null;
    if (!dimensions || typeof dimensions !== "object") return null;
    const values = [dimensions.width, dimensions.depth, dimensions.height];
    if (!values.every((value) => typeof value === "number" && Number.isFinite(value) && value > 0 && value <= 50)) return null;
    patch.dimensions = { width: dimensions.width as number, depth: dimensions.depth as number, height: dimensions.height as number };
  }
  return patch;
}

export function parseCommonCategory(raw: unknown): CommonCategory | null {
  if (!raw || typeof raw !== "object") return null;
  const body = raw as Record<string, unknown>;
  if (typeof body.label !== "string" || body.label.trim().length === 0 || body.label.length > 60) return null;
  const id = typeof body.id === "string" && body.id.trim().length > 0 ? body.id.trim() : `cat-${body.label.trim().toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")}`;
  if (id.length === 0 || id.length > 60) return null;
  const order = typeof body.order === "number" && Number.isFinite(body.order) ? body.order : 100;
  return { id, label: body.label.trim(), order, hidden: body.hidden === true, builtin: body.builtin === true };
}

/** Liste d'administration. Chaque asset est annoté de ce qui décide de sa suppression (étape
 *  "REFONTE VISUELLE", point 12B) : `deletable` (asset ajouté depuis l'admin — un asset livré dans
 *  le code n'est jamais supprimable) et `usages` (nombre de projets qui l'utilisent). La
 *  confirmation affichée peut ainsi énoncer les vraies conséquences AVANT le clic, au lieu de les
 *  découvrir dans une erreur 409. `countUsages` reste optionnel : sans lui la liste fonctionne
 *  exactement comme avant. */
export function createListCommonCatalogHandler(deps: CommonCatalogRouteDependencies & { countUsagesByAsset?: () => Promise<Record<string, number>> }) {
  return async function GET() {
    try {
      await deps.requireAdmin();
      const document = await deps.store.read();
      const usages = deps.countUsagesByAsset ? await deps.countUsagesByAsset() : {};
      const additions = new Set(document.additions.map((item) => item.id));
      const assets = resolveCommonCatalog(document).map((asset) => ({ ...asset, deletable: (usages[asset.id] ?? 0) === 0, filesOnDisk: additions.has(asset.id), usages: usages[asset.id] ?? 0 }));
      return Response.json({ assets, categories: resolveCommonCategories(document) });
    } catch (error) {
      return unauthorized(error) ?? Response.json({ error: "Chargement impossible.", code: "COMMON_CATALOG_LIST_FAILED" }, { status: 500 });
    }
  };
}

/** Vue PUBLIQUE de la collection commune (bibliothèque, catalogue, sélecteur produit du Photo
 *  Studio) : aucune authentification, exactement comme /api/catalog/furniture-assets — un asset
 *  publié n'est pas une donnée sensible. Les assets masqués/archivés n'en font jamais partie. */
export function createPublicCommonCatalogHandler(deps: Pick<CommonCatalogRouteDependencies, "store">) {
  return async function GET() {
    const document = await deps.store.read();
    return Response.json({ assets: publicCommonCatalog(document), categories: resolveCommonCategories(document).filter((category) => !category.hidden) });
  };
}

export function createUpdateCommonAssetHandler(deps: CommonCatalogRouteDependencies) {
  return async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
    try {
      await deps.requireAdmin();
      const { id } = await context.params;
      const patch = parseCommonAssetOverride(await request.json().catch(() => null));
      if (!patch) return Response.json({ error: "Modification invalide.", code: "INVALID_BODY" }, { status: 400 });
      const document = await deps.store.setOverride(id, patch);
      const asset = resolveCommonCatalog(document).find((item) => item.id === id);
      if (!asset) return Response.json({ error: "Asset introuvable.", code: "COMMON_ASSET_NOT_FOUND" }, { status: 404 });
      return Response.json({ asset });
    } catch (error) {
      return unauthorized(error) ?? Response.json({ error: "La mise à jour a échoué.", code: "COMMON_ASSET_UPDATE_FAILED" }, { status: 500 });
    }
  };
}

/** Suppression définitive d'un asset commun.
 *
 *  Étape "FINAL PRODUCT PASS", point 11 : TOUS les assets sont désormais supprimables, y compris
 *  ceux livrés avec l'application — l'ancienne limitation (« archivable, jamais supprimable ») est
 *  levée. Deux chemins selon l'origine, une seule règle de sécurité :
 *
 *   - asset ajouté depuis l'administration : ses fichiers vivent dans data/, ils sont réellement
 *     effacés du disque ;
 *   - asset livré dans le code : ses fichiers appartiennent au dépôt et ne peuvent pas en être
 *     retirés depuis l'interface, mais il est inscrit dans la liste des SUPPRIMÉS du document
 *     persistant — il disparaît alors de la bibliothèque, de la vitrine publique ET de
 *     l'administration, et ne revient ni après un rechargement, ni après un redémarrage PM2, ni
 *     après un rebuild, ni après un déploiement.
 *
 *  La règle de sécurité, elle, ne change pas : un asset UTILISÉ par un projet n'est jamais
 *  supprimable — la réponse oriente vers l'archivage, qui le retire de la bibliothèque sans casser
 *  les projets existants. */
export function createDeleteCommonAssetHandler(deps: CommonCatalogRouteDependencies & { countUsages: (assetId: string) => Promise<number> }) {
  return async function DELETE(_request: Request, context: { params: Promise<{ id: string }> }) {
    try {
      await deps.requireAdmin();
      const { id } = await context.params;
      const document = await deps.store.read();
      const addition = document.additions.find((item) => item.id === id);
      const known = addition !== undefined || assetCatalog.some((asset) => asset.id === id);
      if (!known) return Response.json({ error: "Asset introuvable.", code: "COMMON_ASSET_NOT_FOUND" }, { status: 404 });
      const usages = await deps.countUsages(id);
      if (usages > 0) return Response.json({ error: `Cet asset est utilisé dans ${usages} projet${usages > 1 ? "s" : ""} : archivez-le pour le retirer de la bibliothèque sans casser ces projets.`, code: "COMMON_ASSET_IN_USE", usages }, { status: 409 });
      if (addition) await deps.store.removeAddition(id);
      else await deps.store.tombstoneAsset(id);
      return Response.json({ deleted: true, origin: addition ? "admin" : "code" });
    } catch (error) {
      return unauthorized(error) ?? Response.json({ error: "La suppression a échoué.", code: "COMMON_ASSET_DELETE_FAILED" }, { status: 500 });
    }
  };
}

export function createUpsertCommonCategoryHandler(deps: CommonCatalogRouteDependencies) {
  return async function POST(request: Request) {
    try {
      await deps.requireAdmin();
      const category = parseCommonCategory(await request.json().catch(() => null));
      if (!category) return Response.json({ error: "Catégorie invalide.", code: "INVALID_BODY" }, { status: 400 });
      const document = await deps.store.upsertCategory(category);
      return Response.json({ categories: resolveCommonCategories(document) });
    } catch (error) {
      return unauthorized(error) ?? Response.json({ error: "L'enregistrement a échoué.", code: "COMMON_CATEGORY_SAVE_FAILED" }, { status: 500 });
    }
  };
}

const THUMBNAIL_TYPES = ["image/png", "image/jpeg", "image/webp"];
const MODEL_EXTENSIONS = ["glb", "gltf"];

/** Téléversement d'une miniature ou d'un modèle pour un asset commun. Le fichier est validé sur son
 *  type/extension RÉELS puis enregistré, et la surcharge de l'asset est mise à jour dans la même
 *  opération — jamais un fichier orphelin qu'aucune entrée ne référencerait. */
/** Identifiant d'un asset commun créé depuis l'administration. Préfixé `asset-qa-`… non : préfixé
 *  `asset-` comme les assets du code, mais suivi d'un slug ET d'un suffixe aléatoire — deux assets
 *  du même nom ne peuvent jamais entrer en collision, et l'identifiant reste lisible en base. */
export function commonAssetIdFromName(name: string, suffix: string): string {
  const slug = name.trim().toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 48);
  return `asset-${slug || "produit"}-${suffix}`;
}

/** CRÉATION d'un asset de la collection commune depuis l'administration (étape "REFONTE VISUELLE",
 *  point 12B : le test exige de pouvoir "créer/importer un produit commun QA" avant de le
 *  supprimer). Le store savait déjà le faire (addAsset) mais AUCUNE route ne l'exposait : un
 *  administrateur pouvait éditer et archiver, jamais ajouter.
 *
 *  Multipart, comme l'envoi de fichiers : `name` et `categoryId` obligatoires, `thumbnail`
 *  obligatoire (un asset sans visuel n'est proposable nulle part), `model` facultatif — sans
 *  modèle, l'asset reste une référence de catalogue, exactement comme un produit vendeur sans GLB.
 *  L'asset créé est une ADDITION : ses fichiers vivent dans data/, il est donc — et lui seul —
 *  physiquement supprimable. */
export function createCreateCommonAssetHandler(deps: CommonCatalogRouteDependencies & { newId?: () => string }) {
  return async function POST(request: Request) {
    try {
      await deps.requireAdmin();
      const form = await request.formData().catch(() => null);
      if (!form) return Response.json({ error: "Corps de requête invalide.", code: "INVALID_BODY" }, { status: 400 });

      const name = form.get("name");
      const categoryId = form.get("categoryId");
      if (typeof name !== "string" || name.trim().length === 0 || name.length > 120) return Response.json({ error: "Le nom est obligatoire (120 caractères maximum).", code: "INVALID_NAME" }, { status: 400 });
      if (typeof categoryId !== "string" || categoryId.trim().length === 0) return Response.json({ error: "La catégorie est obligatoire.", code: "INVALID_CATEGORY" }, { status: 400 });

      const document = await deps.store.read();
      const categories = resolveCommonCategories(document);
      if (!categories.some((category) => category.id === categoryId)) return Response.json({ error: "Cette catégorie n'existe pas.", code: "UNKNOWN_CATEGORY" }, { status: 400 });

      // IMAGES DU PRODUIT (ticket « CATALOGUE COMMUN PRODUITS ») : plusieurs images acceptées
      // — JPG, JPEG, PNG, WEBP — envoyées sous le même nom de champ. `thumbnail` reste accepté pour
      // ne casser aucun appel existant. L'ordre reçu est l'ordre de la galerie ; la miniature
      // PRINCIPALE est celle désignée par `mainImage` (index), la première par défaut.
      const images = [...form.getAll("images"), ...form.getAll("thumbnail")].filter((entry): entry is File => entry instanceof File && entry.size > 0);
      if (images.length === 0) return Response.json({ error: "Au moins une image du produit est obligatoire (JPG, PNG ou WebP).", code: "INVALID_FILE_TYPE" }, { status: 400 });
      if (images.length > MAX_GALLERY_IMAGES) return Response.json({ error: `${MAX_GALLERY_IMAGES} images au maximum.`, code: "TOO_MANY_IMAGES" }, { status: 400 });
      if (!images.every((image) => THUMBNAIL_TYPES.includes(image.type))) return Response.json({ error: "Images : JPG, JPEG, PNG ou WebP uniquement.", code: "INVALID_FILE_TYPE" }, { status: 400 });

      const rawMain = Number(form.get("mainImage"));
      const mainIndex = Number.isInteger(rawMain) && rawMain >= 0 && rawMain < images.length ? rawMain : 0;

      const model = form.get("model");
      const modelExtension = model instanceof File ? (model.name.split(".").pop()?.toLowerCase() ?? "") : null;
      if (model instanceof File && !MODEL_EXTENSIONS.includes(modelExtension ?? "")) return Response.json({ error: "Modèle : fichier .glb ou .gltf uniquement.", code: "INVALID_FILE_TYPE" }, { status: 400 });

      const id = commonAssetIdFromName(name, (deps.newId ?? (() => Math.random().toString(36).slice(2, 8)))());
      try {
        const stored: string[] = [];
        for (const image of images) stored.push(await deps.store.saveFile(id, "gallery", { name: image.name, bytes: new Uint8Array(await image.arrayBuffer()) }));
        const thumbnailFile = stored[mainIndex];
        const galleryFiles = stored.filter((_, index) => index !== mainIndex);
        // Noms de vues : envoyés dans le MÊME ordre que les images (le navigateur ne connaît pas
        // encore les noms de fichiers, qui n'existent qu'après l'enregistrement). Ils sont
        // recollés ici sur les fichiers réellement écrits.
        const rawLabels = form.getAll("viewLabels").map((entry) => (typeof entry === "string" ? entry.trim().slice(0, 40) : ""));
        const viewLabels: Record<string, string> = {};
        stored.forEach((file, index) => { if (rawLabels[index]) viewLabels[file] = rawLabels[index]; });
        const modelFile = model instanceof File ? await deps.store.saveFile(id, "model", { name: model.name, bytes: new Uint8Array(await model.arrayBuffer()) }) : undefined;
        const description = form.get("description");
        // Champs commerciaux : passés par la MÊME validation que l'édition (parseCommonAssetOverride)
        // — jamais une seconde règle, plus permissive, réservée à la création.
        const commercial = parseCommonAssetOverride({
          ...(typeof form.get("brand") === "string" ? { brand: form.get("brand") } : {}),
          ...(typeof form.get("sku") === "string" ? { sku: form.get("sku") } : {}),
          ...(typeof form.get("materials") === "string" ? { materials: form.get("materials") } : {}),
          ...(typeof form.get("productUrl") === "string" && String(form.get("productUrl")).trim().length > 0 ? { productUrl: form.get("productUrl") } : {}),
          ...(typeof form.get("price") === "string" && String(form.get("price")).trim().length > 0 ? { price: Number(form.get("price")) } : {}),
          ...(typeof form.get("measurements") === "string" ? { measurements: JSON.parse(String(form.get("measurements") || "{}")) as unknown } : {}),
        });
        if (!commercial) return Response.json({ error: "Un champ de la fiche produit est invalide (prix, URL ou dimensions).", code: "INVALID_PRODUCT_FIELD" }, { status: 400 });
        const updated = await deps.store.addAsset({
          id,
          name: name.trim(),
          categoryId,
          createdAt: new Date().toISOString(),
          thumbnailFile,
          ...(galleryFiles.length > 0 ? { galleryFiles } : {}),
          ...(Object.keys(viewLabels).length > 0 ? { viewLabels } : {}),
          ...(modelFile ? { modelFile, modelFormat: modelExtension as "glb" | "gltf" } : {}),
          ...(typeof description === "string" && description.trim().length > 0 ? { description: description.trim().slice(0, 600) } : {}),
          ...commercial,
          status: "published",
        });
        const asset = resolveCommonCatalog(updated).find((item) => item.id === id);
        return Response.json({ asset }, { status: 201 });
      } catch (error) {
        if (error instanceof Error && error.message === "COMMON_ASSET_FILE_TOO_LARGE") return Response.json({ error: "Fichier trop volumineux.", code: "FILE_TOO_LARGE" }, { status: 413 });
        throw error;
      }
    } catch (error) {
      return unauthorized(error) ?? Response.json({ error: "La création a échoué.", code: "COMMON_ASSET_CREATE_FAILED" }, { status: 500 });
    }
  };
}

export function createUploadCommonAssetFileHandler(deps: CommonCatalogRouteDependencies) {
  return async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
    try {
      await deps.requireAdmin();
      const { id } = await context.params;
      const form = await request.formData().catch(() => null);
      const file = form?.get("file");
      const kind = form?.get("kind");
      // "gallery" ajouté au ticket « CATALOGUE COMMUN PRODUITS » : ajouter une vue à un produit
      // existant, sans toucher à sa miniature principale.
      if (!(file instanceof File) || (kind !== "thumbnail" && kind !== "model" && kind !== "gallery")) return Response.json({ error: "Fichier ou type manquant.", code: "INVALID_BODY" }, { status: 400 });
      const extension = file.name.split(".").pop()?.toLowerCase() ?? "";
      if (kind !== "model" && !THUMBNAIL_TYPES.includes(file.type)) return Response.json({ error: "Image : JPG, JPEG, PNG ou WebP uniquement.", code: "INVALID_FILE_TYPE" }, { status: 400 });
      if (kind === "model" && !MODEL_EXTENSIONS.includes(extension)) return Response.json({ error: "Modèle : fichier .glb ou .gltf uniquement.", code: "INVALID_FILE_TYPE" }, { status: 400 });
      const bytes = new Uint8Array(await file.arrayBuffer());
      try {
        const current = kind === "gallery" ? (await deps.store.read()) : null;
        if (current) {
          const entry = current.overrides[id] ?? current.additions.find((item) => item.id === id);
          if ((entry?.galleryFiles ?? []).length + 1 >= MAX_GALLERY_IMAGES) return Response.json({ error: `${MAX_GALLERY_IMAGES} images au maximum par produit.`, code: "TOO_MANY_IMAGES" }, { status: 400 });
        }
        const filename = await deps.store.saveFile(id, kind, { name: file.name, bytes });
        const existingGallery = current ? ((current.overrides[id] ?? current.additions.find((item) => item.id === id))?.galleryFiles ?? []) : [];
        const document = await deps.store.setOverride(id,
          kind === "thumbnail" ? { thumbnailFile: filename }
            : kind === "gallery" ? { galleryFiles: [...existingGallery, filename] }
              : { modelFile: filename, modelFormat: extension as "glb" | "gltf" });
        const asset = resolveCommonCatalog(document).find((item) => item.id === id);
        return Response.json({ asset, filename });
      } catch (error) {
        if (error instanceof Error && error.message === "COMMON_ASSET_FILE_TOO_LARGE") return Response.json({ error: "Fichier trop volumineux.", code: "FILE_TOO_LARGE" }, { status: 413 });
        throw error;
      }
    } catch (error) {
      return unauthorized(error) ?? Response.json({ error: "Le téléversement a échoué.", code: "COMMON_ASSET_UPLOAD_FAILED" }, { status: 500 });
    }
  };
}

/** Lecture d'un fichier d'asset commun — PUBLIQUE à dessein : le modèle 3D et la miniature d'un
 *  asset du catalogue commun doivent être chargeables par la scène de n'importe quel utilisateur,
 *  exactement comme /models/... et /assets/thumbnails/... le sont pour les assets du code. */
export function createReadCommonAssetFileHandler(deps: Pick<CommonCatalogRouteDependencies, "store">) {
  return async function GET(_request: Request, context: { params: Promise<{ id: string; filename: string }> }) {
    const { id, filename } = await context.params;
    const file = await deps.store.readFile(id, filename);
    if (!file) return new Response("Not found", { status: 404 });
    return new Response(new Uint8Array(file.bytes), { headers: { "Content-Type": file.mimeType, "Cache-Control": "public, max-age=31536000, immutable" } });
  };
}
