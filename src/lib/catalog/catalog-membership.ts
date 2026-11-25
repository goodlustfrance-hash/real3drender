import { AuthError } from "../auth/errors.ts";

/** Membership is enforced before invoking any catalogue data/file handler. The account
 * resolver checks deleted and suspended accounts too. Responses must not enter shared caches. */
export function withCatalogMembership<TArgs extends unknown[]>(
  requireUser: () => Promise<unknown>,
  handler: (...args: TArgs) => Promise<Response>,
): (...args: TArgs) => Promise<Response> {
  return async (...args) => {
    try { await requireUser(); }
    catch (error) {
      if (error instanceof AuthError) return Response.json({ error: "Connectez-vous pour accéder au catalogue privé.", code: "AUTH_REQUIRED" }, { status: 401, headers: { "Cache-Control": "private, no-store" } });
      throw error;
    }
    const response = await handler(...args);
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  };
}
