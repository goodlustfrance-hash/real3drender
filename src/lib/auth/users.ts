import { verifyPassword } from "./password.ts";
import { userStore as defaultUserStore, type UserStore, type StoredUser, type AdminRole, type RegisterOutcome, type ConfirmEmailOutcome, type ResetPasswordOutcome, type ChangePasswordOutcome, type ProfileUpdate, type UpdateProfileOutcome, type ChangeEmailOutcome } from "./user-store.ts";
import { emailSender as defaultEmailSender, type EmailSender } from "../email/email-sender.ts";
import { resolveAppUrl } from "../app-url.ts";
import { BOOTSTRAP_USER_ID, configuredBootstrapAccount, isBootstrapUsable } from "./bootstrap-account.ts";

export interface AuthenticatedUser { userId: string; email: string; }
export interface BootstrapUserEnv { AUTH_USER_EMAIL?: string; AUTH_USER_PASSWORD_HASH?: string; AUTH_SESSION_SECRET?: string; APP_URL?: string; [key: string]: string | undefined; }

// Authentification (ticket « URGENT SECURITY PATCH — AUTH / ROLE LEAK »). La base utilisateurs est
// interrogée EN PREMIER : si l'adresse correspond à un compte réel, c'est ce compte — et lui seul —
// qui décide, avec son identifiant et son rôle persistés. Le compte d'amorçage (.env) n'est
// consulté qu'ENSUITE, et uniquement tant que le mode amorçage est ouvert (voir
// bootstrap-account.ts : aucun super_admin réel n'existe encore, et l'adresse n'est pas celle d'un
// compte de la base).
//
// AVANT ce correctif, l'ordre était inverse : `AUTH_USER_EMAIL` était vérifiée avant toute lecture
// disque et renvoyait l'identifiant réservé `bootstrap-user`, traité comme super_admin sans aucun
// rôle persisté. L'adresse configurée restait donc connectable et pleinement administratrice même
// absente de la base — et aucune action d'administration ne pouvait la retirer.
export async function verifyCredentials(email: string, password: string, env: BootstrapUserEnv = process.env, users: UserStore = defaultUserStore): Promise<AuthenticatedUser | null> {
  const authenticated = await users.verify(email, password);
  if (authenticated) return authenticated;
  const configured = configuredBootstrapAccount(env);
  if (!configured || email.trim().toLowerCase() !== configured.email) return null;
  if (!(await isBootstrapUsable(env, users))) return null;
  return verifyPassword(password, configured.passwordHash) ? { userId: BOOTSTRAP_USER_ID, email: configured.email } : null;
}

// Point d'entrée unique pour l'inscription (voir src/app/inscription/actions.ts) — même principe
// que verifyCredentials ci-dessus : le reste de l'application ne dépend jamais directement de
// user-store.ts. `email` ne peut jamais coïncider avec le compte bootstrap configuré : un tel essai
// échoue proprement en EMAIL_TAKEN (l'inscription ne doit jamais pouvoir usurper ou redéfinir le
// compte d'amorçage).
export async function registerUser(email: string, password: string, env: BootstrapUserEnv = process.env, users: UserStore = defaultUserStore): Promise<RegisterOutcome> {
  const configuredEmail = env.AUTH_USER_EMAIL;
  if (configuredEmail && email.trim().toLowerCase() === configuredEmail.trim().toLowerCase()) return { ok: false, reason: "EMAIL_TAKEN" };
  return users.register(email, password);
}

// Compte bootstrap : toujours considéré comme vérifié (aucun champ `emailVerified` n'existe pour
// lui, c'est une variable d'environnement, pas un enregistrement user-store.ts) — même principe
// que verifyCredentials/registerUser ci-dessus, vérifié EN PREMIER.
export async function isEmailVerified(user: AuthenticatedUser, users: UserStore = defaultUserStore): Promise<boolean> {
  if (user.userId === BOOTSTRAP_USER_ID) return true;
  return users.isEmailVerified(user.userId);
}

// Appelée juste après une inscription réussie (voir src/app/inscription/actions.ts) : génère le
// jeton et tente l'envoi, sans jamais faire échouer l'inscription elle-même si l'envoi échoue
// (aucun fournisseur d'email réel n'est encore câblé, voir email-sender.ts) — le compte reste créé
// et simplement non vérifié tant que le lien n'est pas confirmé.
export async function sendEmailVerification(userId: string, email: string, env: BootstrapUserEnv = process.env, users: UserStore = defaultUserStore, sender: EmailSender = defaultEmailSender): Promise<void> {
  const secret = env.AUTH_SESSION_SECRET;
  if (!secret) return;
  const token = await users.createEmailVerificationToken(userId, secret);
  if (!token) return;
  const actionUrl = `${resolveAppUrl(env)}/verifier-email?token=${encodeURIComponent(token)}`;
  await sender.send({ to: email, template: "verify-email", actionUrl });
}

export async function confirmEmailVerification(token: string, env: BootstrapUserEnv = process.env, users: UserStore = defaultUserStore): Promise<ConfirmEmailOutcome> {
  const secret = env.AUTH_SESSION_SECRET;
  if (!secret) return { ok: false, reason: "INVALID" };
  return users.confirmEmailVerification(token, secret);
}

// Anti-énumération : le compte bootstrap n'a PAS de mécanisme de réinitialisation par fichier (son
// mot de passe vit dans AUTH_USER_PASSWORD_HASH, une variable d'environnement) — demander sa
// réinitialisation ne fait rien, exactement comme pour un email inconnu, pour ne jamais révéler à
// l'appelant si l'adresse existe ou est celle du compte bootstrap. L'appelant (Server Action) doit
// TOUJOURS afficher le même message générique, quel que soit le résultat de cette fonction.
export async function requestPasswordReset(email: string, env: BootstrapUserEnv = process.env, users: UserStore = defaultUserStore, sender: EmailSender = defaultEmailSender): Promise<void> {
  const configuredEmail = env.AUTH_USER_EMAIL;
  if (configuredEmail && email.trim().toLowerCase() === configuredEmail.trim().toLowerCase()) return;
  const secret = env.AUTH_SESSION_SECRET;
  if (!secret) return;
  const token = await users.createPasswordResetToken(email, secret);
  if (!token) return;
  const actionUrl = `${resolveAppUrl(env)}/reinitialiser-mot-de-passe?token=${encodeURIComponent(token)}`;
  await sender.send({ to: email, template: "password-reset", actionUrl });
}

export async function resetPassword(token: string, newPassword: string, env: BootstrapUserEnv = process.env, users: UserStore = defaultUserStore): Promise<ResetPasswordOutcome> {
  const secret = env.AUTH_SESSION_SECRET;
  if (!secret) return { ok: false, reason: "INVALID" };
  return users.resetPassword(token, secret, newPassword);
}

// Compte bootstrap : mot de passe non stocké par user-store.ts (variable d'environnement), donc
// non modifiable par ce mécanisme — refusé proprement plutôt que silencieusement ignoré, puisque
// contrairement à la réinitialisation ci-dessus, l'appelant est ICI un utilisateur déjà authentifié
// (aucun risque d'énumération à lui dire que cette action n'est pas disponible pour son compte).
export async function changePassword(userId: string, oldPassword: string, newPassword: string, users: UserStore = defaultUserStore): Promise<ChangePasswordOutcome | { ok: false; reason: "NOT_SUPPORTED" }> {
  if (userId === BOOTSTRAP_USER_ID) return { ok: false, reason: "NOT_SUPPORTED" };
  return users.changePassword(userId, oldPassword, newPassword);
}

// Étape "PASSE FONCTIONNELLE UX" — paramètres réellement éditables. Compte bootstrap : aucun profil
// fichier n'existe pour lui (voir isEmailVerified ci-dessus, même principe) — renvoie un profil vide
// plutôt qu'une exception, jamais un champ inventé.
export async function getProfile(user: AuthenticatedUser, users: UserStore = defaultUserStore): Promise<{ displayName?: string; company?: string; accountType?: StoredUser["accountType"]; professionalRole?: StoredUser["professionalRole"]; accountMode?: StoredUser["accountMode"]; companyProfile?: StoredUser["companyProfile"] }> {
  if (user.userId === BOOTSTRAP_USER_ID) return {};
  return (await users.getProfile(user.userId)) ?? {};
}

export async function updateProfile(userId: string, update: ProfileUpdate, users: UserStore = defaultUserStore): Promise<UpdateProfileOutcome | { ok: false; reason: "NOT_SUPPORTED" }> {
  if (userId === BOOTSTRAP_USER_ID) return { ok: false, reason: "NOT_SUPPORTED" };
  return users.updateProfile(userId, update);
}

// Changement d'email (ré-authentification obligatoire : mot de passe ACTUEL, voir
// user-store.ts#changeEmail) : le compte redevient explicitement NON vérifié et un nouveau lien de
// vérification est envoyé à la NOUVELLE adresse (jamais l'ancienne) — exactement le même traitement
// qu'une inscription, voir sendEmailVerification. `newEmail` ne peut jamais coïncider avec le compte
// bootstrap configuré (même garde que registerUser).
export async function changeEmail(userId: string, newEmail: string, currentPassword: string, env: BootstrapUserEnv = process.env, users: UserStore = defaultUserStore, sender: EmailSender = defaultEmailSender): Promise<ChangeEmailOutcome | { ok: false; reason: "NOT_SUPPORTED" }> {
  if (userId === BOOTSTRAP_USER_ID) return { ok: false, reason: "NOT_SUPPORTED" };
  const configuredEmail = env.AUTH_USER_EMAIL;
  if (configuredEmail && newEmail.trim().toLowerCase() === configuredEmail.trim().toLowerCase()) return { ok: false, reason: "EMAIL_TAKEN" };
  const outcome = await users.changeEmail(userId, newEmail, currentPassword);
  if (outcome.ok) await sendEmailVerification(outcome.userId, outcome.email, env, users, sender);
  return outcome;
}

// --- Super Admin (étape "PASSE PRODUCT CREDIBILITY / PRO") -----------------------------------
// Vue ADMIN d'un utilisateur : jamais passwordHash/verifyTokenHash/resetTokenHash — c'est la SEULE
// projection que admin-users-handler.ts est autorisé à renvoyer au navigateur (voir la règle
// "ne jamais permettre à l'admin d'afficher des secrets ou mots de passe").
/** Vue d'un compte pour la console d'administration.
 *
 *  `role` et `accountMode` sont DEUX champs distincts, et le resteront : `role` est le droit de
 *  sécurité (super_admin ou rien), `accountMode` la façon dont la personne se sert du produit
 *  (Particulier, Architecte / Cabinet, Vendeur / Fabricant…). Les confondre dans une seule colonne
 *  « type de compte » était précisément le défaut signalé par le ticket « FINITION ADMIN &
 *  VITRINE », point 3 — un « Promoteur » ne devient jamais administrateur parce qu'il est
 *  promoteur. */
export interface AdminUserView { id: string; email: string; emailVerified: boolean; createdAt: string; role: AdminRole | null; suspended: boolean; accountType: StoredUser["accountType"] | null; professionalRole: StoredUser["professionalRole"] | null; accountMode: StoredUser["accountMode"] | null; displayName?: string; company?: string; companyName?: string; }

function toAdminUserView(user: StoredUser): AdminUserView {
  return { id: user.id, email: user.email, emailVerified: user.emailVerified !== false, createdAt: user.createdAt, role: user.role ?? null, suspended: user.suspended === true, accountType: user.accountType ?? null, professionalRole: user.professionalRole ?? null, accountMode: user.accountMode ?? null, displayName: user.displayName, company: user.company, companyName: user.companyProfile?.name };
}

export async function listUsersForAdmin(users: UserStore = defaultUserStore): Promise<AdminUserView[]> {
  return (await users.listAll()).map(toAdminUserView);
}

// Réutilisé par les handlers de contenu (catalogue produits, portfolio, testimonials) qui doivent
// distinguer "propriétaire" de "admin" sans exiger le rôle admin pour TOUTE l'action (voir
// catalog-product-handler.ts) — même règle que requireAdmin() (session.ts).
// Le compte d'amorçage n'est administrateur que tant que le mode amorçage est ouvert (aucun
// super_admin réel en base) : c'est une vérification ACTIVE à chaque appel, jamais un privilège
// accordé d'office à l'identifiant réservé (ticket « AUTH / ROLE LEAK »).
export async function isAdminUser(userId: string, users: UserStore = defaultUserStore, env: BootstrapUserEnv = process.env): Promise<boolean> {
  if (userId === BOOTSTRAP_USER_ID) return isBootstrapUsable(env, users);
  return users.isAdmin(userId);
}

export type SetSuspendedOutcome = { ok: true } | { ok: false; reason: "NOT_FOUND" | "NOT_SUPPORTED" };
// Le compte bootstrap ne peut jamais être suspendu/promu/rétrogradé depuis /admin : il n'existe
// pas de StoredUser pour lui (variable d'environnement, voir users.ts en tête de fichier) — refusé
// proprement plutôt qu'une écriture silencieusement sans effet.
export async function setUserSuspended(userId: string, suspended: boolean, users: UserStore = defaultUserStore): Promise<SetSuspendedOutcome> {
  if (userId === BOOTSTRAP_USER_ID) return { ok: false, reason: "NOT_SUPPORTED" };
  const outcome = await users.setSuspended(userId, suspended);
  return outcome.ok ? { ok: true } : { ok: false, reason: "NOT_FOUND" };
}

export async function setUserRole(userId: string, role: AdminRole | null, users: UserStore = defaultUserStore): Promise<SetSuspendedOutcome> {
  if (userId === BOOTSTRAP_USER_ID) return { ok: false, reason: "NOT_SUPPORTED" };
  const outcome = await users.setRole(userId, role);
  return outcome.ok ? { ok: true } : { ok: false, reason: "NOT_FOUND" };
}
