import { AuthError, ForbiddenError } from "../auth/errors.ts";
import type { AuthenticatedUser } from "../auth/users.ts";
import { PortfolioNotFoundError, PortfolioValidationError, galleryIndexOf, type PortfolioInput, type PortfolioPatch, type PortfolioStore } from "./portfolio-store.ts";
import { toPublicPortfolioItem } from "./portfolio-types.ts";

export interface PortfolioRouteDependencies { requireAdmin: () => Promise<AuthenticatedUser>; store: PortfolioStore; }

function unauthorized(error: unknown) {
  if (error instanceof ForbiddenError) return Response.json({ error: "Réservé aux administrateurs.", code: "FORBIDDEN" }, { status: 403 });
  if (error instanceof AuthError) return Response.json({ error: "Authentification requise.", code: "UNAUTHENTICATED" }, { status: 401 });
  return null;
}

export function createListPublishedPortfolioHandler(deps: Pick<PortfolioRouteDependencies, "store">) {
  return async function GET() {
    const items = await deps.store.listPublished();
    return Response.json({ items: items.map(toPublicPortfolioItem) });
  };
}

export function createListAllPortfolioHandler(deps: PortfolioRouteDependencies) {
  return async function GET() {
    try {
      await deps.requireAdmin();
      return Response.json({ items: await deps.store.listAll() });
    } catch (error) {
      return unauthorized(error) ?? Response.json({ error: "Chargement impossible.", code: "PORTFOLIO_LIST_FAILED" }, { status: 500 });
    }
  };
}

export function createCreatePortfolioHandler(deps: PortfolioRouteDependencies) {
  return async function POST(request: Request) {
    try {
      await deps.requireAdmin();
      const body = (await request.json().catch(() => null)) as PortfolioInput | null;
      if (!body) return Response.json({ error: "Corps de requête invalide.", code: "INVALID_BODY" }, { status: 400 });
      try {
        const item = await deps.store.create(body);
        return Response.json({ item }, { status: 201 });
      } catch (error) {
        if (error instanceof PortfolioValidationError) return Response.json({ error: error.message, code: error.code }, { status: 400 });
        throw error;
      }
    } catch (error) {
      return unauthorized(error) ?? Response.json({ error: "La création a échoué.", code: "PORTFOLIO_CREATE_FAILED" }, { status: 500 });
    }
  };
}

export function createUpdatePortfolioHandler(deps: PortfolioRouteDependencies) {
  return async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
    try {
      await deps.requireAdmin();
      const { id } = await context.params;
      const patch = (await request.json().catch(() => null)) as (PortfolioPatch & { removeGalleryIndex?: number }) | null;
      if (!patch) return Response.json({ error: "Corps de requête invalide.", code: "INVALID_BODY" }, { status: 400 });
      try {
        // Retirer une vue de la galerie est une opération de contenu, pas une mise à jour de
        // champ : elle efface un fichier. Elle passe donc par le store dédié, jamais par un
        // `gallery` reçu du client — qui pourrait désigner n'importe quel nom de fichier.
        if (typeof patch.removeGalleryIndex === "number") {
          const item = await deps.store.removeGalleryFile(id, patch.removeGalleryIndex);
          return Response.json({ item });
        }
        const item = await deps.store.update(id, patch);
        return Response.json({ item });
      } catch (error) {
        if (error instanceof PortfolioNotFoundError) return Response.json({ error: "Élément introuvable.", code: "PORTFOLIO_ITEM_NOT_FOUND" }, { status: 404 });
        if (error instanceof PortfolioValidationError) return Response.json({ error: error.message, code: error.code }, { status: 400 });
        throw error;
      }
    } catch (error) {
      return unauthorized(error) ?? Response.json({ error: "La mise à jour a échoué.", code: "PORTFOLIO_UPDATE_FAILED" }, { status: 500 });
    }
  };
}

export function createDeletePortfolioHandler(deps: PortfolioRouteDependencies) {
  return async function DELETE(_request: Request, context: { params: Promise<{ id: string }> }) {
    try {
      await deps.requireAdmin();
      const { id } = await context.params;
      try {
        await deps.store.delete(id);
        return Response.json({ deleted: true });
      } catch (error) {
        if (error instanceof PortfolioNotFoundError) return Response.json({ error: "Élément introuvable.", code: "PORTFOLIO_ITEM_NOT_FOUND" }, { status: 404 });
        throw error;
      }
    } catch (error) {
      return unauthorized(error) ?? Response.json({ error: "La suppression a échoué.", code: "PORTFOLIO_DELETE_FAILED" }, { status: 500 });
    }
  };
}

const MAX_UPLOAD_BYTES = 60 * 1024 * 1024;

export function createUploadPortfolioMediaHandler(deps: PortfolioRouteDependencies) {
  return async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
    try {
      await deps.requireAdmin();
      const { id } = await context.params;
      const form = await request.formData().catch(() => null);
      const kind = form?.get("kind");
      const file = form?.get("file");
      if (!(file instanceof File) || (kind !== "media" && kind !== "poster" && kind !== "gallery")) return Response.json({ error: "Fichier ou type manquant.", code: "MISSING_FILE" }, { status: 400 });
      if (file.size === 0 || file.size > MAX_UPLOAD_BYTES) return Response.json({ error: "Fichier trop volumineux.", code: "FILE_TOO_LARGE" }, { status: 400 });
      const bytes = new Uint8Array(await file.arrayBuffer());
      try {
        const item = kind === "gallery"
          ? await deps.store.addGalleryFile(id, { mimeType: file.type, bytes })
          : await deps.store.saveMediaFile(id, kind, { mimeType: file.type, bytes });
        return Response.json({ item });
      } catch (error) {
        if (error instanceof PortfolioNotFoundError) return Response.json({ error: "Élément introuvable.", code: "PORTFOLIO_ITEM_NOT_FOUND" }, { status: 404 });
        if (error instanceof PortfolioValidationError) return Response.json({ error: error.message, code: error.code }, { status: 400 });
        throw error;
      }
    } catch (error) {
      return unauthorized(error) ?? Response.json({ error: "L'envoi a échoué.", code: "PORTFOLIO_UPLOAD_FAILED" }, { status: 500 });
    }
  };
}

export function createServePortfolioMediaHandler(deps: PortfolioRouteDependencies) {
  return async function GET(_request: Request, context: { params: Promise<{ id: string; kind: string }> }) {
    const { id, kind } = await context.params;
    if (kind !== "media" && kind !== "poster" && galleryIndexOf(kind) === null) return new Response(null, { status: 404 });
    const item = await deps.store.getById(id);
    if (!item) return new Response(null, { status: 404 });
    if (!item.published) {
      try { await deps.requireAdmin(); } catch { return new Response(null, { status: 404 }); }
    }
    const asset = await deps.store.readMediaFile(id, kind);
    if (!asset) return new Response(null, { status: 404 });
    return new Response(new Uint8Array(asset.bytes), { headers: { "Content-Type": asset.mimeType, "Cache-Control": item.published ? "public, max-age=3600" : "private, no-store" } });
  };
}
