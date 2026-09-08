import { AuthError, ForbiddenError } from "../auth/errors.ts";
import type { AuthenticatedUser } from "../auth/users.ts";
import { TestimonialNotFoundError, TestimonialValidationError, type TestimonialInput, type TestimonialPatch, type TestimonialStore } from "./testimonial-store.ts";
import { toPublicTestimonial } from "./testimonial-types.ts";

export interface TestimonialRouteDependencies { requireAdmin: () => Promise<AuthenticatedUser>; store: TestimonialStore; }

function unauthorized(error: unknown) {
  if (error instanceof ForbiddenError) return Response.json({ error: "Réservé aux administrateurs.", code: "FORBIDDEN" }, { status: 403 });
  if (error instanceof AuthError) return Response.json({ error: "Authentification requise.", code: "UNAUTHENTICATED" }, { status: 401 });
  return null;
}

// Publique : SEULS les témoignages `approved === true` (voir listApproved) — jamais un brouillon
// en attente de modération.
export function createListApprovedTestimonialsHandler(deps: Pick<TestimonialRouteDependencies, "store">) {
  return async function GET() {
    const items = await deps.store.listApproved();
    return Response.json({ testimonials: items.map(toPublicTestimonial) });
  };
}

export function createListAllTestimonialsHandler(deps: TestimonialRouteDependencies) {
  return async function GET() {
    try {
      await deps.requireAdmin();
      const items = await deps.store.listAll();
      return Response.json({ testimonials: items });
    } catch (error) {
      return unauthorized(error) ?? Response.json({ error: "Chargement impossible.", code: "TESTIMONIAL_LIST_FAILED" }, { status: 500 });
    }
  };
}

export function createCreateTestimonialHandler(deps: TestimonialRouteDependencies) {
  return async function POST(request: Request) {
    try {
      await deps.requireAdmin();
      const body = (await request.json().catch(() => null)) as TestimonialInput | null;
      if (!body) return Response.json({ error: "Corps de requête invalide.", code: "INVALID_BODY" }, { status: 400 });
      try {
        const item = await deps.store.create(body);
        return Response.json({ testimonial: item }, { status: 201 });
      } catch (error) {
        if (error instanceof TestimonialValidationError) return Response.json({ error: error.message, code: error.code }, { status: 400 });
        throw error;
      }
    } catch (error) {
      return unauthorized(error) ?? Response.json({ error: "La création a échoué.", code: "TESTIMONIAL_CREATE_FAILED" }, { status: 500 });
    }
  };
}

export function createUpdateTestimonialHandler(deps: TestimonialRouteDependencies) {
  return async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
    try {
      await deps.requireAdmin();
      const { id } = await context.params;
      const patch = (await request.json().catch(() => null)) as TestimonialPatch | null;
      if (!patch) return Response.json({ error: "Corps de requête invalide.", code: "INVALID_BODY" }, { status: 400 });
      try {
        const item = await deps.store.update(id, patch);
        return Response.json({ testimonial: item });
      } catch (error) {
        if (error instanceof TestimonialNotFoundError) return Response.json({ error: "Témoignage introuvable.", code: "TESTIMONIAL_NOT_FOUND" }, { status: 404 });
        if (error instanceof TestimonialValidationError) return Response.json({ error: error.message, code: error.code }, { status: 400 });
        throw error;
      }
    } catch (error) {
      return unauthorized(error) ?? Response.json({ error: "La mise à jour a échoué.", code: "TESTIMONIAL_UPDATE_FAILED" }, { status: 500 });
    }
  };
}

export function createDeleteTestimonialHandler(deps: TestimonialRouteDependencies) {
  return async function DELETE(_request: Request, context: { params: Promise<{ id: string }> }) {
    try {
      await deps.requireAdmin();
      const { id } = await context.params;
      try {
        await deps.store.delete(id);
        return Response.json({ deleted: true });
      } catch (error) {
        if (error instanceof TestimonialNotFoundError) return Response.json({ error: "Témoignage introuvable.", code: "TESTIMONIAL_NOT_FOUND" }, { status: 404 });
        throw error;
      }
    } catch (error) {
      return unauthorized(error) ?? Response.json({ error: "La suppression a échoué.", code: "TESTIMONIAL_DELETE_FAILED" }, { status: 500 });
    }
  };
}

const MAX_UPLOAD_BYTES = 8 * 1024 * 1024;

export function createUploadTestimonialImageHandler(deps: TestimonialRouteDependencies) {
  return async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
    try {
      await deps.requireAdmin();
      const { id } = await context.params;
      const form = await request.formData().catch(() => null);
      const file = form?.get("file");
      if (!(file instanceof File) || file.size === 0 || file.size > MAX_UPLOAD_BYTES) return Response.json({ error: "Fichier manquant ou trop volumineux.", code: "MISSING_FILE" }, { status: 400 });
      const bytes = new Uint8Array(await file.arrayBuffer());
      try {
        const item = await deps.store.saveImageFile(id, { mimeType: file.type, bytes });
        return Response.json({ testimonial: item });
      } catch (error) {
        if (error instanceof TestimonialNotFoundError) return Response.json({ error: "Témoignage introuvable.", code: "TESTIMONIAL_NOT_FOUND" }, { status: 404 });
        if (error instanceof TestimonialValidationError) return Response.json({ error: error.message, code: error.code }, { status: 400 });
        throw error;
      }
    } catch (error) {
      return unauthorized(error) ?? Response.json({ error: "L'envoi a échoué.", code: "TESTIMONIAL_UPLOAD_FAILED" }, { status: 500 });
    }
  };
}

// "testimonial non approuvé jamais public" (point 12) s'applique aussi à son portrait : un
// témoignage en attente de modération n'est servi qu'à un admin authentifié, jamais à un visiteur
// anonyme même en devinant/énumérant un id.
export function createServeTestimonialImageHandler(deps: TestimonialRouteDependencies) {
  return async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
    const { id } = await context.params;
    const item = await deps.store.getById(id);
    if (!item) return new Response(null, { status: 404 });
    if (!item.approved) {
      try { await deps.requireAdmin(); } catch { return new Response(null, { status: 404 }); }
    }
    const asset = await deps.store.readImageFile(id);
    if (!asset) return new Response(null, { status: 404 });
    return new Response(new Uint8Array(asset.bytes), { headers: { "Content-Type": asset.mimeType, "Cache-Control": item.approved ? "public, max-age=3600" : "private, no-store" } });
  };
}
