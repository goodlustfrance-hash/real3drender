// Logique de /api/admin/users (étape "PASSE PRODUCT CREDIBILITY / PRO", point 3) — même principe
// que les autres handlers : aucune dépendance next/headers, testable en Node nu.
import { AuthError, ForbiddenError } from "../auth/errors.ts";
import type { AuthenticatedUser } from "../auth/users.ts";
import type { AdminUserView } from "../auth/users.ts";
import type { AdminRole } from "../auth/user-store.ts";

export interface AdminUsersDependencies {
  requireAdmin: () => Promise<AuthenticatedUser>;
  /** Garde des actions qui touchent aux COMPTES (rôle, suspension, suppression) — réservée au
   *  super administrateur (ticket « FINITION ADMIN & VITRINE », point 4). La simple LECTURE de la
   *  liste reste ouverte à tout administrateur : voir la console, ce n'est pas y agir. */
  requireSuperAdmin: () => Promise<AuthenticatedUser>;
  listUsers: () => Promise<AdminUserView[]>;
  setSuspended: (userId: string, suspended: boolean) => Promise<{ ok: true } | { ok: false; reason: "NOT_FOUND" | "NOT_SUPPORTED" }>;
  setRole: (userId: string, role: AdminRole | null) => Promise<{ ok: true } | { ok: false; reason: "NOT_FOUND" | "NOT_SUPPORTED" }>;
  /** Suppression DÉFINITIVE d'un compte par un administrateur (ticket « AUTH / ROLE LEAK »). Passe
   *  par exactement la même logique que la suppression par l'utilisateur lui-même
   *  (account-deletion.ts) : mêmes effacements, même protection du dernier super_admin. */
  deleteAccount: (userId: string) => Promise<{ ok: true } | { ok: false; reason: string }>;
}

function unauthorized(error: unknown) {
  if (error instanceof ForbiddenError) return Response.json({ error: "Réservé aux administrateurs.", code: "FORBIDDEN" }, { status: 403 });
  if (error instanceof AuthError) return Response.json({ error: "Authentification requise.", code: "UNAUTHENTICATED" }, { status: 401 });
  return null;
}

export function createListAdminUsersHandler(deps: Pick<AdminUsersDependencies, "requireAdmin" | "listUsers">) {
  return async function GET() {
    try {
      await deps.requireAdmin();
      return Response.json({ users: await deps.listUsers() });
    } catch (error) {
      return unauthorized(error) ?? Response.json({ error: "Chargement impossible.", code: "ADMIN_USERS_LIST_FAILED" }, { status: 500 });
    }
  };
}

interface AdminUserPatchBody { suspended?: boolean; role?: AdminRole | null }

export function createUpdateAdminUserHandler(deps: Pick<AdminUsersDependencies, "requireAdmin" | "requireSuperAdmin" | "setSuspended" | "setRole">) {
  return async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
    try {
      const admin = await deps.requireSuperAdmin();
      const { id } = await context.params;
      // Un admin ne peut jamais se suspendre ou se rétrograder lui-même : évite un
      // auto-verrouillage accidentel qui laisserait le déploiement sans aucun admin actif.
      if (id === admin.userId) return Response.json({ error: "Vous ne pouvez pas modifier votre propre compte administrateur.", code: "SELF_ACTION_FORBIDDEN" }, { status: 400 });
      const body = (await request.json().catch(() => null)) as AdminUserPatchBody | null;
      if (!body) return Response.json({ error: "Corps de requête invalide.", code: "INVALID_BODY" }, { status: 400 });
      if (body.suspended !== undefined) {
        const outcome = await deps.setSuspended(id, body.suspended);
        if (!outcome.ok) return Response.json({ error: outcome.reason === "NOT_SUPPORTED" ? "Ce compte ne peut pas être suspendu." : "Utilisateur introuvable.", code: outcome.reason }, { status: outcome.reason === "NOT_SUPPORTED" ? 400 : 404 });
      }
      if (body.role !== undefined) {
        // « Ne jamais promouvoir super_admin depuis ce bouton » (point 4) : la règle est appliquée
        // ICI, côté serveur, pas seulement dans le libellé de l'interface. Le seul accès accordable
        // depuis cet écran est « admin » ; un super administrateur supplémentaire se décide
        // ailleurs, délibérément.
        if (body.role === "super_admin") return Response.json({ error: "L'accès super administrateur ne s'accorde pas depuis cet écran.", code: "SUPER_ADMIN_NOT_GRANTABLE" }, { status: 400 });
        if (body.role !== null && body.role !== "admin") return Response.json({ error: "Rôle inconnu.", code: "INVALID_ROLE" }, { status: 400 });
        const outcome = await deps.setRole(id, body.role);
        if (!outcome.ok) return Response.json({ error: outcome.reason === "NOT_SUPPORTED" ? "Le rôle de ce compte ne peut pas être modifié." : "Utilisateur introuvable.", code: outcome.reason }, { status: outcome.reason === "NOT_SUPPORTED" ? 400 : 404 });
      }
      return Response.json({ updated: true });
    } catch (error) {
      return unauthorized(error) ?? Response.json({ error: "La mise à jour a échoué.", code: "ADMIN_USER_UPDATE_FAILED" }, { status: 500 });
    }
  };
}

/** DELETE /api/admin/users/[id] — supprime définitivement un compte.
 *
 *  Cette route n'existait pas : l'administration ne savait que suspendre et rétrograder. Un compte
 *  cru « supprimé » restait donc entièrement authentifiable. Supprimer la fiche utilisateur invalide
 *  du même coup TOUTES ses sessions en cours : la session ne porte qu'un identifiant, et chaque
 *  requête protégée recharge le compte (voir session.ts, resolveSessionAccount) — plus de compte,
 *  plus de session, immédiatement et sans liste de révocation. */
export function createDeleteAdminUserHandler(deps: Pick<AdminUsersDependencies, "requireAdmin" | "requireSuperAdmin" | "deleteAccount">) {
  return async function DELETE(_request: Request, context: { params: Promise<{ id: string }> }) {
    try {
      const admin = await deps.requireSuperAdmin();
      const { id } = await context.params;
      // Un administrateur ne se supprime pas depuis cet écran : la suppression de SON compte passe
      // par /parametres, avec sa confirmation forte et son mot de passe.
      if (id === admin.userId) return Response.json({ error: "Supprimez votre propre compte depuis Paramètres.", code: "SELF_ACTION_FORBIDDEN" }, { status: 400 });
      const outcome = await deps.deleteAccount(id);
      if (!outcome.ok) {
        const message = outcome.reason === "LAST_SUPER_ADMIN" ? "Impossible de supprimer le dernier super administrateur." : "Ce compte ne peut pas être supprimé.";
        return Response.json({ error: message, code: outcome.reason }, { status: 400 });
      }
      return Response.json({ deleted: true });
    } catch (error) {
      return unauthorized(error) ?? Response.json({ error: "La suppression a échoué.", code: "ADMIN_USER_DELETE_FAILED" }, { status: 500 });
    }
  };
}
