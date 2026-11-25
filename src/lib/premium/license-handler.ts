import { AuthError, ForbiddenError } from "../auth/errors.ts";
import type { AuthenticatedUser } from "../auth/users.ts";
import { validateLicenseTerms } from "./license.ts";
import type { PremiumLicenseStore } from "./license-store.ts";

export function createPremiumLicenseHandler(deps: {
  requireSuperAdmin: () => Promise<AuthenticatedUser>;
  userExists: (id: string) => Promise<boolean>;
  licenses: PremiumLicenseStore;
  now?: () => number;
}) {
  return async (request: Request, context: { params: Promise<{ id: string }> }) => {
    try {
      const admin = await deps.requireSuperAdmin();
      const { id } = await context.params;
      if (!await deps.userExists(id)) return Response.json({ error: "Utilisateur introuvable." }, { status: 404 });
      if (request.method === "GET") return Response.json(await deps.licenses.get(id));
      if (request.method === "DELETE") return Response.json(await deps.licenses.revoke(id, admin.userId));
      if (request.method !== "PUT") return new Response(null, { status: 405 });
      const terms = validateLicenseTerms(await request.json().catch(() => null), (deps.now ?? Date.now)());
      if (!terms) return Response.json({ error: "Indiquez un libellé, une expiration future et entre 1 et 1 000 analyses par mois." }, { status: 400 });
      return Response.json(await deps.licenses.grant(id, terms, admin.userId));
    } catch (error) {
      if (error instanceof ForbiddenError) return Response.json({ error: "Réservé au super administrateur." }, { status: 403 });
      if (error instanceof AuthError) return Response.json({ error: "Authentification requise." }, { status: 401 });
      return Response.json({ error: "La licence n’a pas pu être mise à jour." }, { status: 503 });
    }
  };
}
