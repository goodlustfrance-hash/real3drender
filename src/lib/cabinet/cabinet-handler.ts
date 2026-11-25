// Routes de l'identité de cabinet.
//
// Toutes les opérations sont scopées à la SESSION : `userId` ne vient jamais du corps de la requête
// ni de l'URL. Un utilisateur ne peut donc ni lire, ni écrire, ni réutiliser l'identité ou le logo
// d'un autre cabinet — exigence explicite du ticket.
import { Buffer } from "node:buffer";
import { AuthError, ForbiddenError } from "../auth/errors.ts";
import type { AuthenticatedUser } from "../auth/users.ts";
import { CABINET_LOGO_MAX_BYTES, CABINET_LOGO_TYPES, sanitizeCabinetIdentity, type CabinetIdentity } from "./cabinet-identity.ts";

export interface CabinetDeps {
  requireUser: () => Promise<AuthenticatedUser>;
  get: (userId: string) => Promise<CabinetIdentity>;
  save: (userId: string, identity: CabinetIdentity) => Promise<CabinetIdentity>;
  putLogo: (userId: string, params: { bytes: Buffer; mimeType: string; filename: string }) => Promise<CabinetIdentity>;
  getLogo: (userId: string) => Promise<{ bytes: Buffer; mimeType: string } | null>;
  deleteLogo: (userId: string) => Promise<CabinetIdentity>;
}

const failure = (error: unknown): Response | null => (error instanceof ForbiddenError ? Response.json({ error: "Cet espace est réservé aux architectes et cabinets d’architecture.", code: "FORBIDDEN" }, { status: 403 }) : error instanceof AuthError ? Response.json({ error: "Authentification requise.", code: "UNAUTHENTICATED" }, { status: 401 }) : null);

export function createCabinetReadHandler(deps: Pick<CabinetDeps, "requireUser" | "get">) {
  return async function GET() {
    try {
      const user = await deps.requireUser();
      return Response.json({ identity: await deps.get(user.userId) });
    } catch (error) {
      return failure(error) ?? Response.json({ error: "Lecture impossible.", code: "CABINET_READ_FAILED" }, { status: 500 });
    }
  };
}

export function createCabinetSaveHandler(deps: Pick<CabinetDeps, "requireUser" | "get" | "save">) {
  return async function PUT(request: Request) {
    try {
      const user = await deps.requireUser();
      const body = await request.json().catch(() => null);
      const previous = await deps.get(user.userId);
      const identity = await deps.save(user.userId, sanitizeCabinetIdentity(body, previous));
      return Response.json({ identity });
    } catch (error) {
      return failure(error) ?? Response.json({ error: "Enregistrement impossible.", code: "CABINET_SAVE_FAILED" }, { status: 500 });
    }
  };
}

export function createCabinetLogoUploadHandler(deps: Pick<CabinetDeps, "requireUser" | "putLogo">) {
  return async function POST(request: Request) {
    try {
      const user = await deps.requireUser();
      const form = await request.formData().catch(() => null);
      const file = form?.get("logo");
      if (!(file instanceof File)) return Response.json({ error: "Aucun fichier reçu.", code: "CABINET_LOGO_MISSING" }, { status: 400 });
      if (!(CABINET_LOGO_TYPES as readonly string[]).includes(file.type)) return Response.json({ error: "Formats acceptés : PNG, JPG, WEBP.", code: "CABINET_LOGO_TYPE" }, { status: 400 });
      if (file.size === 0 || file.size > CABINET_LOGO_MAX_BYTES) return Response.json({ error: "Le logo doit peser moins de 4 Mo.", code: "CABINET_LOGO_SIZE" }, { status: 400 });
      const bytes = Buffer.from(new Uint8Array(await file.arrayBuffer()));
      const identity = await deps.putLogo(user.userId, { bytes, mimeType: file.type, filename: file.name });
      return Response.json({ identity }, { status: 201 });
    } catch (error) {
      return failure(error) ?? Response.json({ error: "Dépôt impossible.", code: "CABINET_LOGO_FAILED" }, { status: 500 });
    }
  };
}

export function createCabinetLogoReadHandler(deps: Pick<CabinetDeps, "requireUser" | "getLogo">) {
  return async function GET() {
    try {
      const user = await deps.requireUser();
      const logo = await deps.getLogo(user.userId);
      if (!logo) return new Response(null, { status: 404 });
      // `private` : le logo d'un cabinet ne doit jamais être mis en cache par un intermédiaire
      // partagé, où il pourrait être servi à un autre compte.
      return new Response(new Uint8Array(logo.bytes), { headers: { "Content-Type": logo.mimeType, "Cache-Control": "private, max-age=60" } });
    } catch (error) {
      return failure(error) ?? new Response(null, { status: 500 });
    }
  };
}

export function createCabinetLogoDeleteHandler(deps: Pick<CabinetDeps, "requireUser" | "deleteLogo">) {
  return async function DELETE() {
    try {
      const user = await deps.requireUser();
      return Response.json({ identity: await deps.deleteLogo(user.userId) });
    } catch (error) {
      return failure(error) ?? Response.json({ error: "Suppression impossible.", code: "CABINET_LOGO_DELETE_FAILED" }, { status: 500 });
    }
  };
}
