// Logique des routes /api/catalog/products (étape "PASSE PRODUCT CREDIBILITY / PRO", point 2) —
// même principe que project-mutations-handler.ts : aucune dépendance next/headers, testable en
// Node nu ; route.ts assemble requireUser/isAdminUser réels et catalogProductStore réel.
import { AuthError } from "../auth/errors.ts";
import type { AuthenticatedUser } from "../auth/users.ts";
import { CatalogProductForbiddenError, CatalogProductNotFoundError, CatalogProductValidationError, type CatalogProductInput, type CatalogProductPatch, type CatalogProductStore } from "./catalog-product-store.ts";
import { toPublicCatalogProduct } from "./catalog-product-types.ts";

export interface CatalogRouteDependencies {
  requireUser: () => Promise<AuthenticatedUser>;
  isAdminUser: (userId: string) => Promise<boolean>;
  store: CatalogProductStore;
}

function unauthenticated() { return Response.json({ error: "Authentification requise.", code: "UNAUTHENTICATED" }, { status: 401 }); }
function forbidden() { return Response.json({ error: "Action non autorisée sur ce produit.", code: "FORBIDDEN" }, { status: 403 }); }
function notFound() { return Response.json({ error: "Produit introuvable.", code: "CATALOG_PRODUCT_NOT_FOUND" }, { status: 404 }); }
/** L'API renvoie les erreurs CHAMP PAR CHAMP (étape "REFONTE VISUELLE", point 1) : `fieldErrors`
 *  est ce que le formulaire affiche sous chaque input concerné. `error`/`code` restent renseignés
 *  à l'identique pour tout appelant existant — aucun contrat cassé. */
function validationError(error: CatalogProductValidationError) {
  return Response.json({
    error: error.message,
    code: error.code,
    ...(error.field ? { field: error.field } : {}),
    ...(error.details.length > 0 ? { fieldErrors: error.details } : {}),
  }, { status: 400 });
}

// La fiche produit est publique dès `published` — jamais un champ ownerId exposé au navigateur (un
// vendeur n'a pas à révéler son userId interne à un visiteur du catalogue public).
const serializeProduct = toPublicCatalogProduct;

export function createListCatalogProductsHandler(deps: Pick<CatalogRouteDependencies, "store">) {
  // `?scope=mine` (authentification requise) renvoie aussi les brouillons/masqués du propriétaire
  // — jamais ceux d'un autre utilisateur. Sans ce paramètre, uniquement les produits `published`
  // (catalogue public /catalogue ET bibliothèque Studio /bibliotheque, qui ne montrent jamais un
  // brouillon en préparation).
  return async function GET(request: Request) {
    const scope = new URL(request.url).searchParams.get("scope");
    const products = scope === "mine" ? [] : await deps.store.listPublished();
    return Response.json({ products: products.map(serializeProduct) });
  };
}

export function createMineCatalogProductsHandler(deps: Pick<CatalogRouteDependencies, "requireUser" | "store">) {
  return async function GET() {
    try {
      const user = await deps.requireUser();
      const products = await deps.store.listByOwner(user.userId);
      return Response.json({ products: products.map(serializeProduct) });
    } catch (error) {
      if (error instanceof AuthError) return unauthenticated();
      return Response.json({ error: "Chargement impossible.", code: "CATALOG_LIST_FAILED" }, { status: 500 });
    }
  };
}

export function createCreateCatalogProductHandler(deps: Pick<CatalogRouteDependencies, "requireUser" | "store">) {
  return async function POST(request: Request) {
    try {
      const user = await deps.requireUser();
      const body = (await request.json().catch(() => null)) as (CatalogProductInput & Record<string, unknown>) | null;
      if (!body) return Response.json({ error: "Corps de requête invalide.", code: "INVALID_BODY" }, { status: 400 });
      // Nom et catégorie manquants ne sont plus refusés par un message unique : le store applique
      // les règles partagées et renvoie une erreur PAR CHAMP (voir validationError ci-dessus).
      try {
        const product = await deps.store.create(user.userId, body as CatalogProductInput);
        return Response.json({ product: serializeProduct(product) }, { status: 201 });
      } catch (error) {
        if (error instanceof CatalogProductValidationError) return validationError(error);
        throw error;
      }
    } catch (error) {
      if (error instanceof AuthError) return unauthenticated();
      return Response.json({ error: "La création a échoué.", code: "CATALOG_CREATE_FAILED" }, { status: 500 });
    }
  };
}

async function resolveRequester(deps: Pick<CatalogRouteDependencies, "requireUser" | "isAdminUser">) {
  const user = await deps.requireUser();
  return { user, requester: { userId: user.userId, isAdmin: await deps.isAdminUser(user.userId) } };
}

export function createGetCatalogProductHandler(deps: Pick<CatalogRouteDependencies, "requireUser" | "isAdminUser" | "store">) {
  return async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
    const { id } = await context.params;
    const product = await deps.store.getById(id);
    if (!product) return notFound();
    if (product.status === "published") return Response.json({ product: serializeProduct(product) });
    // Brouillon/masqué : jamais renvoyé à un visiteur anonyme ni à un autre utilisateur — même
    // réponse 404 qu'un produit inexistant pour ne pas révéler qu'il existe.
    try {
      const { requester } = await resolveRequester(deps);
      if (requester.isAdmin || product.ownerId === requester.userId) return Response.json({ product: serializeProduct(product) });
      return notFound();
    } catch {
      return notFound();
    }
  };
}

export function createUpdateCatalogProductHandler(deps: Pick<CatalogRouteDependencies, "requireUser" | "isAdminUser" | "store">) {
  return async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
    try {
      const { requester } = await resolveRequester(deps);
      const { id } = await context.params;
      const patch = (await request.json().catch(() => null)) as CatalogProductPatch | null;
      if (!patch) return Response.json({ error: "Corps de requête invalide.", code: "INVALID_BODY" }, { status: 400 });
      try {
        const product = await deps.store.update(id, requester, patch);
        return Response.json({ product: serializeProduct(product) });
      } catch (error) {
        if (error instanceof CatalogProductNotFoundError) return notFound();
        if (error instanceof CatalogProductForbiddenError) return forbidden();
        if (error instanceof CatalogProductValidationError) return validationError(error);
        throw error;
      }
    } catch (error) {
      if (error instanceof AuthError) return unauthenticated();
      return Response.json({ error: "La mise à jour a échoué.", code: "CATALOG_UPDATE_FAILED" }, { status: 500 });
    }
  };
}

export function createDeleteCatalogProductHandler(deps: Pick<CatalogRouteDependencies, "requireUser" | "isAdminUser" | "store">) {
  return async function DELETE(_request: Request, context: { params: Promise<{ id: string }> }) {
    try {
      const { requester } = await resolveRequester(deps);
      const { id } = await context.params;
      try {
        await deps.store.delete(id, requester);
        return Response.json({ deleted: true });
      } catch (error) {
        if (error instanceof CatalogProductNotFoundError) return notFound();
        if (error instanceof CatalogProductForbiddenError) return forbidden();
        throw error;
      }
    } catch (error) {
      if (error instanceof AuthError) return unauthenticated();
      return Response.json({ error: "La suppression a échoué.", code: "CATALOG_DELETE_FAILED" }, { status: 500 });
    }
  };
}

const MAX_UPLOAD_BYTES = 30 * 1024 * 1024;

export function createUploadCatalogProductAssetHandler(deps: Pick<CatalogRouteDependencies, "requireUser" | "isAdminUser" | "store">) {
  return async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
    try {
      const { requester } = await resolveRequester(deps);
      const { id } = await context.params;
      const form = await request.formData().catch(() => null);
      const kind = form?.get("kind");
      const file = form?.get("file");
      if (!(file instanceof File) || (kind !== "thumbnail" && kind !== "gallery" && kind !== "model")) {
        return Response.json({ error: "Fichier ou type d'envoi manquant.", code: "MISSING_FILE" }, { status: 400 });
      }
      if (file.size === 0 || file.size > MAX_UPLOAD_BYTES) return Response.json({ error: "Fichier trop volumineux.", code: "FILE_TOO_LARGE" }, { status: 400 });
      const bytes = new Uint8Array(await file.arrayBuffer());
      try {
        const product = kind === "model"
          ? await deps.store.saveModelFile(id, requester, { name: file.name, bytes })
          : await deps.store.saveImageFile(id, requester, kind, { name: file.name, mimeType: file.type, bytes });
        return Response.json({ product: serializeProduct(product) });
      } catch (error) {
        if (error instanceof CatalogProductNotFoundError) return notFound();
        if (error instanceof CatalogProductForbiddenError) return forbidden();
        if (error instanceof CatalogProductValidationError) return validationError(error);
        throw error;
      }
    } catch (error) {
      if (error instanceof AuthError) return unauthenticated();
      return Response.json({ error: "L'envoi a échoué.", code: "CATALOG_UPLOAD_FAILED" }, { status: 500 });
    }
  };
}

export function createServeCatalogProductAssetHandler(deps: Pick<CatalogRouteDependencies, "requireUser" | "isAdminUser" | "store">) {
  return async function GET(_request: Request, context: { params: Promise<{ id: string; filename: string }> }) {
    const { id, filename } = await context.params;
    const product = await deps.store.getById(id);
    if (!product) return new Response(null, { status: 404 });
    if (product.status !== "published") {
      try {
        const { requester } = await resolveRequester(deps);
        if (!requester.isAdmin && product.ownerId !== requester.userId) return new Response(null, { status: 404 });
      } catch {
        return new Response(null, { status: 404 });
      }
    }
    const asset = await deps.store.readAssetFile(id, filename);
    if (!asset) return new Response(null, { status: 404 });
    return new Response(new Uint8Array(asset.bytes), { headers: { "Content-Type": asset.mimeType, "Cache-Control": product.status === "published" ? "public, max-age=3600" : "private, no-store" } });
  };
}
