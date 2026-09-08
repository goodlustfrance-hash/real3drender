import { cookies } from "next/headers";
import type { AuthenticatedUser } from "./users.ts";
import { isEmailVerified } from "./users.ts";
import { userStore as defaultUserStore, isAdminRole, type AdminRole } from "./user-store.ts";
import { signSessionToken, verifySessionToken } from "./session-token.ts";
import { AuthError, EmailNotVerifiedError, ForbiddenError } from "./errors.ts";
import { setCurrentUserId } from "./request-context.ts";
import { BOOTSTRAP_USER_ID, configuredBootstrapAccount, isBootstrapUsable } from "./bootstrap-account.ts";

// Exporté pour src/middleware.ts (finalisation "isolation utilisateurs") : le middleware lit et
// vérifie le cookie directement (verifySessionToken est une fonction pure, sans next/headers) sans
// dupliquer ce nom ailleurs.
export const COOKIE_NAME = "r3d_session";
const SESSION_DURATION_MS = 7 * 24 * 60 * 60 * 1000;

function sessionSecret(): string {
  const secret = process.env.AUTH_SESSION_SECRET;
  if (!secret) throw new Error("AUTH_SESSION_SECRET manquant : impossible de créer ou de vérifier une session.");
  return secret;
}

// Ré-exporté depuis errors.ts (module pur, sans next/headers) pour que le code appelant
// n'ait qu'un seul endroit à importer.
export { AuthError };

export async function createSession(user: AuthenticatedUser): Promise<void> {
  const issuedAt = Date.now();
  const token = signSessionToken({ userId: user.userId, email: user.email, issuedAt, expiresAt: issuedAt + SESSION_DURATION_MS }, sessionSecret());
  const store = await cookies();
  store.set(COOKIE_NAME, token, { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", maxAge: SESSION_DURATION_MS / 1000 });
}

/** Le compte RÉEL derrière une session, ou `null` si la session ne vaut plus rien.
 *
 *  Ticket « URGENT SECURITY PATCH — AUTH / ROLE LEAK ». Le cookie n'est qu'un porteur
 *  d'identifiant signé : il ne prouve pas que le compte existe ENCORE, et son `email` peut décrire
 *  un compte supprimé depuis. À chaque requête protégée on recharge donc la fiche :
 *
 *  - compte introuvable  -> session invalide (supprimer un compte déconnecte instantanément toutes
 *    ses sessions, sans liste de révocation : il n'y a plus rien à recharger) ;
 *  - compte suspendu     -> session invalide ;
 *  - adresse et rôle     -> lus sur la fiche, jamais sur le cookie.
 *
 *  Le compte d'amorçage (.env) n'a pas de fiche : sa validité est revérifiée activement (mode
 *  amorçage encore ouvert), jamais supposée. */
async function resolveSessionAccount(userId: string): Promise<{ userId: string; email: string; role: AdminRole | null } | null> {
  if (userId === BOOTSTRAP_USER_ID) {
    const configured = configuredBootstrapAccount(process.env);
    if (!configured || !(await isBootstrapUsable(process.env, defaultUserStore))) return null;
    return { userId, email: configured.email, role: "super_admin" };
  }
  const account = await defaultUserStore.getAccount(userId);
  if (!account || account.suspended) return null;
  return { userId: account.id, email: account.email, role: account.role };
}

export async function getSession(): Promise<AuthenticatedUser | null> {
  const resolved = await resolveSessionRole();
  return resolved ? { userId: resolved.userId, email: resolved.email } : null;
}

/** Même résolution que getSession(), mais en conservant le rôle réel — pour requireAdmin(), qui ne
 *  doit jamais relire le rôle ailleurs ni le déduire de l'identifiant. */
async function resolveSessionRole(): Promise<{ userId: string; email: string; role: AdminRole | null } | null> {
  const store = await cookies();
  const token = store.get(COOKIE_NAME)?.value;
  if (!token) return null;
  const payload = verifySessionToken(token, sessionSecret());
  if (!payload) return null;
  return resolveSessionAccount(payload.userId);
}

export async function destroySession(): Promise<void> {
  const store = await cookies();
  store.delete(COOKIE_NAME);
}

// Mécanisme réutilisable pour toute future route IA : appeler requireUser() en premier et
// mapper AuthError -> 401, exactement comme route.ts mappe déjà PlanAnalysisError -> un statut
// HTTP. Le quota (étape 10b) se branchera après cet appel, sur le userId retourné ici.
export async function requireUser(): Promise<AuthenticatedUser> {
  const user = await getSession();
  if (!user) throw new AuthError();
  // Voir request-context.ts : seed le contexte de requête (userId) pour que
  // provider-config-store.ts puisse résoudre une clé API PERSONNELLE plus loin dans la même requête,
  // sans jamais changer la signature des 5 handlers IA existants.
  setCurrentUserId(user.userId);
  return user;
}

// Même contrat que requireUser(), en plus strict : utilisée par les 5 routes IA à coût réel
// (analyse de plan, Imagine, rendu, Photo Studio, vidéo — voir leurs route.ts) pour "empêcher une
// dépense IA incontrôlée" par un compte dont l'email n'est pas encore confirmé (étape "LAUNCH
// READY"). Volontairement PAS appliquée aux pages ni aux routes de simple lecture/CRUD (dashboard,
// projets, historique) : un compte fraîchement créé reste utilisable pour tout ce qui ne coûte
// rien, seule la dépense réelle est bloquée.
export async function requireVerifiedUser(): Promise<AuthenticatedUser> {
  const user = await requireUser();
  if (!(await isEmailVerified(user))) throw new EmailNotVerifiedError();
  return user;
}

// Garde /admin. Le rôle vient EXCLUSIVEMENT du compte réellement authentifié, rechargé à cette
// requête (voir resolveSessionAccount) : jamais d'un email codé en dur, jamais d'un privilège
// attaché à un identifiant réservé, jamais d'une valeur par défaut. Masquer le lien /admin dans
// l'interface n'est délibérément PAS le mécanisme de protection — cette fonction l'est, appelée en
// tout premier dans chaque route et chaque page /admin.
export async function requireAdmin(): Promise<AuthenticatedUser> {
  const resolved = await resolveSessionRole();
  if (!resolved) throw new AuthError();
  setCurrentUserId(resolved.userId);
  if (!isAdminRole(resolved.role)) throw new ForbiddenError();
  return { userId: resolved.userId, email: resolved.email };
}

/** Garde des actions qui touchent aux COMPTES eux-mêmes : accorder ou retirer un accès
 *  administrateur, suspendre, supprimer. Réservée au super administrateur (ticket « FINITION ADMIN
 *  & VITRINE », point 4).
 *
 *  Sans elle, « admin » ne serait pas un rôle intermédiaire mais un synonyme de super_admin : un
 *  administrateur pourrait promouvoir un complice, se retirer un supérieur, ou supprimer le compte
 *  qui l'a nommé. C'est cette fonction — et non le libellé d'un bouton — qui rend la règle réelle. */
export async function requireSuperAdmin(): Promise<AuthenticatedUser> {
  const resolved = await resolveSessionRole();
  if (!resolved) throw new AuthError();
  setCurrentUserId(resolved.userId);
  if (resolved.role !== "super_admin") throw new ForbiddenError();
  return { userId: resolved.userId, email: resolved.email };
}
