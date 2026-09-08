// Routes de la médiathèque — même principe que les autres handlers du produit : aucune dépendance
// next/headers, testable en Node nu, et requireAdmin() appelé AVANT toute lecture ou écriture.
import { AuthError, ForbiddenError } from "../auth/errors.ts";
import type { AuthenticatedUser } from "../auth/users.ts";
import { MediaNotFoundError, MediaValidationError, type MediaLibraryStore, type MediaUploadFile } from "./media-library-store.ts";
import { isMediaId, isSafeMediaPath, type MediaMetadata } from "./media-library-types.ts";

export interface MediaRouteDependencies { requireAdmin: () => Promise<AuthenticatedUser>; store: MediaLibraryStore }

function unauthorized(error: unknown) {
  if (error instanceof ForbiddenError) return Response.json({ error: "Réservé aux administrateurs.", code: "FORBIDDEN" }, { status: 403 });
  if (error instanceof AuthError) return Response.json({ error: "Authentification requise.", code: "UNAUTHENTICATED" }, { status: 401 });
  return null;
}

function failure(error: unknown, fallbackCode: string, fallbackMessage: string) {
  if (error instanceof MediaNotFoundError) return Response.json({ error: "Média introuvable.", code: "MEDIA_NOT_FOUND" }, { status: 404 });
  if (error instanceof MediaValidationError) return Response.json({ error: error.message, code: error.code }, { status: 400 });
  return unauthorized(error) ?? Response.json({ error: fallbackMessage, code: fallbackCode }, { status: 500 });
}

const MAX_UPLOAD_BYTES = 80 * 1024 * 1024;

async function toUploadFile(file: File): Promise<MediaUploadFile> {
  return { filename: file.name, mimeType: file.type, bytes: new Uint8Array(await file.arrayBuffer()) };
}

export function createListMediaHandler(deps: MediaRouteDependencies) {
  return async function GET() {
    try {
      await deps.requireAdmin();
      return Response.json({ items: await deps.store.list() });
    } catch (error) {
      return failure(error, "MEDIA_LIST_FAILED", "Chargement impossible.");
    }
  };
}

/** POST /api/admin/media — ajoute UNE ou PLUSIEURS photos/vidéos en une fois (point 5 : « ajouter
 *  une photo ; ajouter plusieurs photos ; ajouter une vidéo »). Chaque fichier est validé
 *  individuellement : un fichier refusé n'annule pas les autres, et la réponse dit lesquels. */
export function createUploadMediaHandler(deps: MediaRouteDependencies) {
  return async function POST(request: Request) {
    try {
      await deps.requireAdmin();
      const form = await request.formData().catch(() => null);
      const files = (form?.getAll("files") ?? []).filter((entry): entry is File => entry instanceof File);
      if (files.length === 0) return Response.json({ error: "Aucun fichier reçu.", code: "MISSING_FILE" }, { status: 400 });
      const metadata: MediaMetadata = {
        ...(typeof form?.get("title") === "string" && files.length === 1 ? { title: String(form.get("title")) } : {}),
        ...(typeof form?.get("description") === "string" ? { description: String(form.get("description")) } : {}),
        ...(typeof form?.get("alt") === "string" && files.length === 1 ? { alt: String(form.get("alt")) } : {}),
        ...(typeof form?.get("category") === "string" ? { category: String(form.get("category")) } : {}),
      };
      const source = typeof form?.get("source") === "string" ? String(form.get("source")).trim() : "";
      const license = typeof form?.get("license") === "string" ? String(form.get("license")).trim() : "";
      const author = typeof form?.get("author") === "string" ? String(form.get("author")).trim() : "";
      // Provenance EXTERNE saisie à l'import : conservée telle quelle (point 8). Sans saisie, le
      // store applique « Fourni par Real3DRender / Super Admin » — jamais une licence supposée.
      if (source || license || author) {
        metadata.provenance = { note: [author, source].filter(Boolean).join(" · ") || "Source renseignée à l'import", url: /^https?:\/\//.test(source) ? source : null, license: license || null, section: "Import Super Admin" };
      }
      const added: unknown[] = [];
      const rejected: { filename: string; error: string }[] = [];
      for (const file of files) {
        if (file.size === 0 || file.size > MAX_UPLOAD_BYTES) { rejected.push({ filename: file.name, error: "Fichier trop volumineux." }); continue; }
        try { added.push(await deps.store.upload(await toUploadFile(file), metadata)); }
        catch (error) { rejected.push({ filename: file.name, error: error instanceof MediaValidationError ? error.message : "Import refusé." }); }
      }
      if (added.length === 0) return Response.json({ error: rejected[0]?.error ?? "Import refusé.", code: "MEDIA_UPLOAD_REJECTED", rejected }, { status: 400 });
      return Response.json({ items: added, rejected }, { status: 201 });
    } catch (error) {
      return failure(error, "MEDIA_UPLOAD_FAILED", "L'import a échoué.");
    }
  };
}

type KeyContext = { params: Promise<{ key: string[] }> };
/** Une route accepte DEUX formes de référence : le `mediaId` (identité métier depuis le ticket
 *  « MÉDIAS PERSISTANTS ») et le chemin public historique (`media/home/x.webp`), pour qu'aucun
 *  appel déjà écrit ne casse pendant la transition. */
function referenceOf(segments: string[]): string | null {
  const joined = segments.join("/");
  return isMediaId(joined) || isSafeMediaPath(joined) ? joined : null;
}

/** POST /api/admin/media/<clé> — REMPLACE le fichier à cet emplacement. Tout ce qui le référence
 *  suit immédiatement, sans modification de code (voir l'en-tête de media-library-store.ts). */
export function createReplaceMediaHandler(deps: MediaRouteDependencies) {
  return async function POST(request: Request, context: KeyContext) {
    try {
      await deps.requireAdmin();
      const key = referenceOf((await context.params).key);
      if (!key) return Response.json({ error: "Média inconnu.", code: "INVALID_KEY" }, { status: 400 });
      const form = await request.formData().catch(() => null);
      const file = form?.get("file");
      if (!(file instanceof File)) return Response.json({ error: "Aucun fichier reçu.", code: "MISSING_FILE" }, { status: 400 });
      if (file.size === 0 || file.size > MAX_UPLOAD_BYTES) return Response.json({ error: "Fichier trop volumineux.", code: "FILE_TOO_LARGE" }, { status: 400 });
      return Response.json({ item: await deps.store.replace(key, await toUploadFile(file)) });
    } catch (error) {
      return failure(error, "MEDIA_REPLACE_FAILED", "Le remplacement a échoué.");
    }
  };
}

interface MediaPatchBody extends MediaMetadata { action?: "assign" | "restore"; source?: string }

export function createUpdateMediaHandler(deps: MediaRouteDependencies) {
  return async function PATCH(request: Request, context: KeyContext) {
    try {
      await deps.requireAdmin();
      const key = referenceOf((await context.params).key);
      if (!key) return Response.json({ error: "Média inconnu.", code: "INVALID_KEY" }, { status: 400 });
      const body = (await request.json().catch(() => null)) as MediaPatchBody | null;
      if (!body) return Response.json({ error: "Corps de requête invalide.", code: "INVALID_BODY" }, { status: 400 });
      if (body.action === "assign") {
        if (!body.source || !(isMediaId(body.source) || isSafeMediaPath(body.source))) return Response.json({ error: "Média source inconnu.", code: "INVALID_SOURCE" }, { status: 400 });
        return Response.json({ item: await deps.store.assign(body.source, key) });
      }
      if (body.action === "restore") return Response.json({ item: await deps.store.restore(key) });
      const { title, description, alt, category } = body;
      return Response.json({ item: await deps.store.saveMetadata(key, { title, description, alt, category }) });
    } catch (error) {
      return failure(error, "MEDIA_UPDATE_FAILED", "La mise à jour a échoué.");
    }
  };
}

export function createDeleteMediaHandler(deps: MediaRouteDependencies) {
  return async function DELETE(_request: Request, context: KeyContext) {
    try {
      await deps.requireAdmin();
      const key = referenceOf((await context.params).key);
      if (!key) return Response.json({ error: "Média inconnu.", code: "INVALID_KEY" }, { status: 400 });
      await deps.store.remove(key);
      return Response.json({ deleted: true });
    } catch (error) {
      return failure(error, "MEDIA_DELETE_FAILED", "La suppression a échoué.");
    }
  };
}
