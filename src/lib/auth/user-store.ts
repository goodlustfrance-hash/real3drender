// Base utilisateurs réelle (étape "FINAL LAUNCH BLOCKERS — Auth utilisateurs + quotas") : remplace
// le compte bootstrap UNIQUE (variables d'environnement, voir users.ts) par une vraie inscription
// multi-utilisateur. Même principe de persistance que project-store.ts/render-store.ts/
// video-store.ts (fichiers JSON sous data/, écriture atomique tmp+rename) — aucune base de données
// externe : "pas d'infrastructure énorme" tout en restant réel et non fragile (jamais en mémoire
// seule, jamais perdu à un redémarrage).
//
// Deux répertoires :
//   data/users/by-id/<userId>.json    — { id, email, passwordHash, createdAt }
//   data/users/by-email/<sha256(email)>.json — { userId }  (index + verrou d'unicité)
// L'email n'est jamais utilisé tel quel comme nom de fichier (caractères non sûrs) ; son hash SHA-256
// sert de clé déterministe. L'unicité d'email est garantie par une écriture EXCLUSIVE (flag "wx") de
// l'index : la seconde inscription au même email échoue à la création du fichier lui-même, sans
// fenêtre de course lecture-puis-écriture entre deux inscriptions concurrentes.
import { randomUUID, createHash } from "node:crypto";
import { mkdir, readdir, readFile, writeFile, rename, rm } from "node:fs/promises";
import { join } from "node:path";
import { hashPassword, verifyPassword } from "./password.ts";
import { createActionToken, verifyActionToken, hashActionToken, hashesEqual } from "./action-token.ts";
import type { ProfessionalRole } from "./professional-roles.ts";
import type { AccountMode } from "./account-mode.ts";

// `emailVerified` absent (comptes créés avant l'étape "LAUNCH READY") est traité comme VÉRIFIÉ
// (voir isEmailVerified ci-dessous) : jamais de verrouillage rétroactif d'un compte déjà existant.
// `verifyTokenHash`/`resetTokenHash` : hachage SHA-256 du DERNIER jeton émis pour cette action —
// jamais le jeton en clair (voir action-token.ts), remplacé/effacé à chaque nouvelle demande ou
// consommation (usage unique).
export interface StoredUser {
  id: string;
  email: string;
  passwordHash: string;
  createdAt: string;
  emailVerified?: boolean;
  verifyTokenHash?: string;
  resetTokenHash?: string;
  /** Nom affiché et société sont FACULTATIFS et purement déclaratifs (étape "PASSE FONCTIONNELLE
   *  UX" — paramètres réellement éditables) : jamais utilisés pour l'authentification ni comme clé
   *  de quoi que ce soit, contrairement à `email`. */
  firstName?: string;
  lastName?: string;
  phone?: string;
  googleSubject?: string;
  displayName?: string;
  company?: string;
  /** Rôle PERSISTÉ (étape "PASSE PRODUCT CREDIBILITY / PRO", Super Admin) — jamais déterminé par un
   *  email codé en dur dispersé dans le code : la seule promotion automatique existante est le
   *  compte bootstrap (userId réservé "bootstrap-user", voir requireAdmin dans session.ts), qui
   *  n'a pas besoin de ce champ. Toute AUTRE promotion passe par setRole(), appelée UNIQUEMENT
   *  depuis /admin par un super_admin déjà authentifié (voir admin-users-handler.ts). Absent =
   *  utilisateur normal, jamais halluciné comme "user" par défaut. */
  role?: "admin" | "super_admin";
  /** Compte suspendu par un super_admin (voir setSuspended) : bloque la connexion ET invalide
   *  immédiatement toute session déjà émise (vérifié à chaque getSession(), pas seulement au
   *  login) — voir session.ts. */
  suspended?: boolean;
  /** Type de compte déclaratif (étape "PASSE PRODUCT CREDIBILITY / PRO", point 9) : n'affecte
   *  jamais l'authentification ni les quotas, seulement l'affichage d'un profil entreprise pour
   *  les comptes Pro. */
  accountType?: "particulier" | "architecte" | "vendeur";
  /** Profil professionnel détaillé (étape "MASTER PRODUCT PASS", point 12), demandé dès
   *  l'inscription si "Professionnel" est choisi — voir professional-roles.ts (source unique de la
   *  liste). Purement déclaratif, comme companyProfile ci-dessous. */
  professionalRole?: ProfessionalRole;
  /** Mode d'utilisation choisi à l'inscription puis modifiable dans les paramètres (ticket
   *  « INSCRIPTION + CHOIX DU MODE UTILISATEUR »). PRÉFÉRENCE D'AFFICHAGE UNIQUEMENT : il décide de
   *  l'ordre des raccourcis et des textes du tableau de bord, jamais d'un droit. Il est
   *  volontairement distinct de `role` ci-dessus, le seul champ de sécurité, que updateProfile()
   *  n'écrit jamais — seul setRole(), réservé à /admin, peut le modifier. */
  accountMode?: AccountMode;
  companyProfile?: { name?: string; logoFile?: string; website?: string; description?: string; phone?: string };
}

export interface ProfileUpdate { firstName?: string; lastName?: string; phone?: string; displayName?: string; company?: string; accountType?: StoredUser["accountType"]; professionalRole?: StoredUser["professionalRole"]; accountMode?: StoredUser["accountMode"]; companyProfile?: StoredUser["companyProfile"]; }
export type UpdateProfileOutcome = { ok: true } | { ok: false; reason: "NOT_FOUND" };
export type ChangeEmailOutcome =
  | { ok: true; userId: string; email: string }
  | { ok: false; reason: "INVALID_PASSWORD" | "INVALID_EMAIL" | "EMAIL_TAKEN" | "NOT_FOUND" };

export type RegisterOutcome =
  | { ok: true; userId: string; email: string }
  | { ok: false; reason: "INVALID_EMAIL" | "WEAK_PASSWORD" | "EMAIL_TAKEN" };

export type ConfirmEmailOutcome = { ok: true; userId: string } | { ok: false; reason: "INVALID" | "EXPIRED" };
export type ResetPasswordOutcome = { ok: true } | { ok: false; reason: "INVALID" | "EXPIRED" | "WEAK_PASSWORD" };
export type ChangePasswordOutcome = { ok: true } | { ok: false; reason: "INVALID_OLD_PASSWORD" | "WEAK_PASSWORD" | "NOT_FOUND" };

// TTL volontairement différents : un lien de vérification d'email a le temps de traîner dans une
// boîte mail (24h) ; un lien de réinitialisation de mot de passe reste court (1h), pratique
// standard pour limiter la fenêtre d'exploitation d'une boîte mail compromise.
export const EMAIL_VERIFICATION_TTL_MS = 24 * 60 * 60 * 1000;
export const PASSWORD_RESET_TTL_MS = 60 * 60 * 1000;

export interface UserStore {
  register(email: string, password: string, profile?: ProfileUpdate, googleSubject?: string): Promise<RegisterOutcome>;
  findByGoogleSubject(subject: string): Promise<SessionAccount | null>;
  linkGoogle(userId: string, email: string, subject: string): Promise<boolean>;
  verify(email: string, password: string): Promise<{ userId: string; email: string } | null>;
  /** Non-nullable à dessein : un utilisateur introuvable est traité comme NON vérifié (échoue
   *  fermé), un compte legacy sans champ `emailVerified` comme vérifié (voir StoredUser). */
  isEmailVerified(userId: string): Promise<boolean>;
  /** `null` si l'utilisateur est introuvable ou déjà vérifié (rien à faire) — sinon le jeton en
   *  clair, à transmettre UNIQUEMENT à l'EmailSender, jamais journalisé. */
  createEmailVerificationToken(userId: string, secret: string): Promise<string | null>;
  confirmEmailVerification(token: string, secret: string): Promise<ConfirmEmailOutcome>;
  /** `null` si l'adresse est inconnue — l'appelant (users.ts) ne doit JAMAIS distinguer ce cas
   *  côté utilisateur final (anti-énumération), seulement en interne pour ne pas envoyer d'email. */
  createPasswordResetToken(email: string, secret: string): Promise<string | null>;
  resetPassword(token: string, secret: string, newPassword: string): Promise<ResetPasswordOutcome>;
  changePassword(userId: string, oldPassword: string, newPassword: string): Promise<ChangePasswordOutcome>;
  /** `null` si l'utilisateur est introuvable (jamais une exception). */
  getProfile(userId: string): Promise<ProfileUpdate | null>;
  updateProfile(userId: string, update: ProfileUpdate): Promise<UpdateProfileOutcome>;
  /** Ré-authentification obligatoire (mot de passe ACTUEL) — voir CHANGEMENT D'EMAIL. Marque le
   *  compte NON vérifié (comme une inscription) : l'appelant (users.ts) doit ensuite déclencher un
   *  nouvel envoi de vérification vers la NOUVELLE adresse. */
  changeEmail(userId: string, newEmail: string, currentPassword: string): Promise<ChangeEmailOutcome>;
  /** `false` si l'utilisateur est introuvable — jamais une exception (même principe que
   *  isEmailVerified). Utilisé par getSession() (défense en profondeur, pas seulement au login). */
  isSuspended(userId: string): Promise<boolean>;
  setSuspended(userId: string, suspended: boolean): Promise<{ ok: boolean }>;
  isAdmin(userId: string): Promise<boolean>;
  /** `role: null` retire le rôle (rétrogradation) — jamais une chaîne vide. */
  setRole(userId: string, role: AdminRole | null): Promise<{ ok: boolean }>;
  /** Liste ADMIN UNIQUEMENT (voir admin-users-handler.ts, requireAdmin appelé avant tout accès) —
   *  ne renvoie jamais passwordHash/verifyTokenHash/resetTokenHash à l'appelant HTTP (filtré côté
   *  handler, pas ici : ce store reste la source de vérité complète). */
  listAll(): Promise<StoredUser[]>;

  /** Supprime DÉFINITIVEMENT le compte : la fiche utilisateur et son index e-mail. Ne touche à
   *  rien d'autre — projets, rendus, clés API et fichiers sont effacés par deleteAccount()
   *  (voir src/lib/account/account-deletion.ts), qui appelle ceci en dernier pour qu'un échec en
   *  cours de route laisse le compte encore identifiable. Passe « PATCH PRODUIT COURT ». */
  deleteUser(userId: string): Promise<{ ok: boolean }>;

  /** Nombre de comptes portant `role: "super_admin"`. Sert à refuser la suppression du dernier
   *  d'entre eux (un produit sans administrateur n'est plus administrable) ET à clore
   *  définitivement le mode amorçage (voir bootstrap-account.ts). */
  countSuperAdmins(): Promise<number>;

  /** Le compte RÉEL derrière un identifiant de session : `null` s'il n'existe plus. C'est la seule
   *  source du rôle et de l'adresse à chaque requête protégée (voir session.ts) — jamais le cookie,
   *  qui n'est qu'un porteur d'identifiant signé et peut décrire un compte supprimé entre-temps.
   *  Ticket « AUTH / ROLE LEAK ». */
  getAccount(userId: string): Promise<SessionAccount | null>;

  /** Existe-t-il un compte pour cette adresse ? Utilisé pour interdire au compte d'amorçage de
   *  doubler une adresse réellement administrée (voir bootstrap-account.ts). Ne révèle rien
   *  au-delà de l'existence : jamais exposé à une route publique. */
  findByEmail(email: string): Promise<SessionAccount | null>;
}

/** Vue MINIMALE d'un compte pour l'autorisation : identité, rôle réel, suspension. Jamais de
 *  condensat de mot de passe ni de jeton — ce type traverse la couche session. */
/** Les DEUX seuls rôles de sécurité du produit, et leur hiérarchie.
 *
 *  `admin` (ticket « FINITION ADMIN & VITRINE », point 4) ouvre la console d'administration :
 *  utilisateurs, contenu, médiathèque, catalogue, portfolio, témoignages, configuration.
 *  `super_admin` ouvre la même console ET les actions qui touchent aux comptes eux-mêmes :
 *  accorder ou retirer un accès, suspendre, supprimer. C'est ce qui rend la règle du ticket
 *  applicable — « Ne jamais promouvoir super_admin depuis ce bouton » : un administrateur ne peut
 *  pas se fabriquer un pair, et encore moins un supérieur.
 *
 *  Aucun rôle n'est jamais déduit d'un `accountMode`, d'une adresse email ou d'un identifiant. */
export type AdminRole = "admin" | "super_admin";
export const ADMIN_ROLES: AdminRole[] = ["admin", "super_admin"];
export function isAdminRole(value: unknown): value is AdminRole {
  return value === "admin" || value === "super_admin";
}

export interface SessionAccount { id: string; email: string; role: AdminRole | null; suspended: boolean }

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
// Volontairement simple (longueur seule, pas de règle de complexité) : suffisant contre les mots de
// passe triviaux sans imposer une politique agressive sur un premier lancement.
const MIN_PASSWORD_LENGTH = 8;

function normalizeEmail(email: string): string { return email.trim().toLowerCase(); }
function emailKey(normalizedEmail: string): string { return createHash("sha256").update(normalizedEmail).digest("hex"); }

export function createFileUserStore(dataDir: string): UserStore {
  const byIdDir = join(dataDir, "by-id");
  const byEmailDir = join(dataDir, "by-email");
  const byGoogleDir = join(dataDir, "by-google");
  const googlePath = (subject: string) => join(byGoogleDir, `${emailKey(subject)}.json`);

  async function writeAtomic(path: string, data: string): Promise<void> {
    const tmp = `${path}.${randomUUID()}.tmp`;
    await writeFile(tmp, data);
    await rename(tmp, path);
  }

  async function readById(userId: string): Promise<StoredUser | null> {
    try { return JSON.parse(await readFile(join(byIdDir, `${userId}.json`), "utf8")) as StoredUser; }
    catch { return null; }
  }

  async function writeUser(user: StoredUser): Promise<void> {
    await writeAtomic(join(byIdDir, `${user.id}.json`), JSON.stringify(user));
  }

  async function readIndexUserId(normalizedEmail: string): Promise<string | null> {
    try {
      const index = JSON.parse(await readFile(join(byEmailDir, `${emailKey(normalizedEmail)}.json`), "utf8")) as { userId: string };
      return index.userId;
    } catch {
      return null;
    }
  }

  return {
    async register(rawEmail, password, profile = {}, googleSubject) {
      const email = normalizeEmail(rawEmail);
      if (email.length > 254 || !EMAIL_PATTERN.test(email)) return { ok: false, reason: "INVALID_EMAIL" };
      if (password.length < MIN_PASSWORD_LENGTH || password.length > 128) return { ok: false, reason: "WEAK_PASSWORD" };
      await mkdir(byIdDir, { recursive: true });
      await mkdir(byEmailDir, { recursive: true });
      const userId = randomUUID();
      const indexPath = join(byEmailDir, `${emailKey(email)}.json`);
      try {
        await writeFile(indexPath, JSON.stringify({ userId }), { flag: "wx" });
      } catch {
        return { ok: false, reason: "EMAIL_TAKEN" };
      }
      // `emailVerified: false` : tout NOUVEAU compte démarre non vérifié (voir isEmailVerified,
      // qui traite l'absence de ce champ sur un compte déjà existant comme vérifié).
      const user: StoredUser = {
        id: userId, email, passwordHash: googleSubject ? "" : hashPassword(password), createdAt: new Date().toISOString(), emailVerified: Boolean(googleSubject),
        firstName: profile.firstName, lastName: profile.lastName, phone: profile.phone,
        displayName: profile.displayName, company: profile.company, accountMode: profile.accountMode,
        ...(googleSubject ? { googleSubject } : {}),
      };
      let googleReserved = false;
      try {
        if (googleSubject) {
          await mkdir(byGoogleDir, { recursive: true });
          await writeFile(googlePath(googleSubject), JSON.stringify({ userId }), { flag: "wx", mode: 0o600 });
          googleReserved = true;
        }
        await writeUser(user);
      } catch (error) {
        await rm(indexPath, { force: true });
        if (googleReserved) await rm(googlePath(googleSubject!), { force: true });
        if ((error as NodeJS.ErrnoException).code === "EEXIST") return { ok: false, reason: "EMAIL_TAKEN" };
        throw error;
      }
      return { ok: true, userId, email };
    },
    async findByGoogleSubject(subject) {
      try {
        const index = JSON.parse(await readFile(googlePath(subject), "utf8")) as { userId: string };
        const user = await readById(index.userId);
        return user && user.googleSubject === subject ? { id: user.id, email: user.email, role: isAdminRole(user.role) ? user.role : null, suspended: user.suspended === true } : null;
      } catch { return null; }
    },
    async linkGoogle(userId, email, subject) {
      const user = await readById(userId);
      if (!user || user.suspended || user.emailVerified === false || user.email !== normalizeEmail(email) || (user.googleSubject && user.googleSubject !== subject)) return false;
      await mkdir(byGoogleDir, { recursive: true });
      try { await writeFile(googlePath(subject), JSON.stringify({ userId }), { flag: "wx", mode: 0o600 }); }
      catch {
        try {
          const index = JSON.parse(await readFile(googlePath(subject), "utf8")) as { userId: string };
          if (index.userId !== userId) return false;
        } catch { return false; }
      }
      await writeUser({ ...user, googleSubject: subject });
      return true;
    },
    async verify(rawEmail, password) {
      if (password.length > 128 || rawEmail.length > 254) return null;
      const email = normalizeEmail(rawEmail);
      try {
        const index = JSON.parse(await readFile(join(byEmailDir, `${emailKey(email)}.json`), "utf8")) as { userId: string };
        const user = JSON.parse(await readFile(join(byIdDir, `${index.userId}.json`), "utf8")) as StoredUser;
        // Compte suspendu : refusé exactement comme un mot de passe invalide, jamais une réponse
        // distincte qui révélerait à l'appelant qu'un compte existe et est suspendu.
        if (user.suspended) return null;
        return verifyPassword(password, user.passwordHash) ? { userId: user.id, email: user.email } : null;
      } catch {
        // Index/fichier utilisateur absent ou corrompu : traité exactement comme "email inconnu",
        // jamais une exception qui distinguerait "email inexistant" d'une erreur disque (même
        // principe de non-révélation que project-store.ts, getForUser).
        return null;
      }
    },
    async isEmailVerified(userId) {
      const user = await readById(userId);
      if (!user) return false;
      return user.emailVerified !== false;
    },
    async createEmailVerificationToken(userId, secret) {
      const user = await readById(userId);
      if (!user || user.emailVerified === true) return null;
      const token = createActionToken(user.id, "verify-email", EMAIL_VERIFICATION_TTL_MS, secret);
      await writeUser({ ...user, verifyTokenHash: hashActionToken(token) });
      return token;
    },
    async confirmEmailVerification(token, secret) {
      const payload = verifyActionToken(token, secret, "verify-email");
      if (!payload) return { ok: false, reason: "INVALID" };
      if (payload.expiresAt <= Date.now()) return { ok: false, reason: "EXPIRED" };
      const user = await readById(payload.userId);
      if (!user || !user.verifyTokenHash || !hashesEqual(user.verifyTokenHash, hashActionToken(token))) return { ok: false, reason: "INVALID" };
      const updated: StoredUser = { ...user, emailVerified: true };
      delete updated.verifyTokenHash;
      await writeUser(updated);
      return { ok: true, userId: user.id };
    },
    async createPasswordResetToken(rawEmail, secret) {
      const userId = await readIndexUserId(normalizeEmail(rawEmail));
      if (!userId) return null;
      const user = await readById(userId);
      if (!user) return null;
      const token = createActionToken(user.id, "reset-password", PASSWORD_RESET_TTL_MS, secret);
      await writeUser({ ...user, resetTokenHash: hashActionToken(token) });
      return token;
    },
    async resetPassword(token, secret, newPassword) {
      if (newPassword.length < MIN_PASSWORD_LENGTH || newPassword.length > 128) return { ok: false, reason: "WEAK_PASSWORD" };
      const payload = verifyActionToken(token, secret, "reset-password");
      if (!payload) return { ok: false, reason: "INVALID" };
      if (payload.expiresAt <= Date.now()) return { ok: false, reason: "EXPIRED" };
      const user = await readById(payload.userId);
      if (!user || !user.resetTokenHash || !hashesEqual(user.resetTokenHash, hashActionToken(token))) return { ok: false, reason: "INVALID" };
      const updated: StoredUser = { ...user, passwordHash: hashPassword(newPassword) };
      delete updated.resetTokenHash;
      await writeUser(updated);
      return { ok: true };
    },
    async changePassword(userId, oldPassword, newPassword) {
      const user = await readById(userId);
      if (!user) return { ok: false, reason: "NOT_FOUND" };
      if (!verifyPassword(oldPassword, user.passwordHash)) return { ok: false, reason: "INVALID_OLD_PASSWORD" };
      if (newPassword.length < MIN_PASSWORD_LENGTH || newPassword.length > 128) return { ok: false, reason: "WEAK_PASSWORD" };
      await writeUser({ ...user, passwordHash: hashPassword(newPassword) });
      return { ok: true };
    },
    async getProfile(userId) {
      const user = await readById(userId);
      if (!user) return null;
      return { ...(user.firstName !== undefined ? { firstName: user.firstName } : {}), ...(user.lastName !== undefined ? { lastName: user.lastName } : {}), ...(user.phone !== undefined ? { phone: user.phone } : {}), displayName: user.displayName, company: user.company, accountType: user.accountType, professionalRole: user.professionalRole, accountMode: user.accountMode, companyProfile: user.companyProfile };
    },
    async updateProfile(userId, update) {
      const user = await readById(userId);
      if (!user) return { ok: false, reason: "NOT_FOUND" };
      const updated: StoredUser = { ...user };
      // Chaîne vide -> champ retiré (jamais une chaîne vide persistée) : "société" est FACULTATIF,
      // l'utilisateur doit pouvoir revenir à "aucune société" aussi facilement qu'il l'a renseignée.
      for (const field of ["firstName", "lastName", "phone"] as const) {
        if (update[field] !== undefined) { if (update[field]) updated[field] = update[field]; else delete updated[field]; }
      }
      if (update.displayName !== undefined) { if (update.displayName) updated.displayName = update.displayName; else delete updated.displayName; }
      if (update.company !== undefined) { if (update.company) updated.company = update.company; else delete updated.company; }
      if (update.accountType !== undefined) { if (update.accountType) updated.accountType = update.accountType; else delete updated.accountType; }
      if (update.professionalRole !== undefined) { if (update.professionalRole) updated.professionalRole = update.professionalRole; else delete updated.professionalRole; }
      // `accountMode` est écrit ici, `role` ne l'est JAMAIS : ProfileUpdate ne porte pas ce champ,
      // et `updated` part de l'utilisateur stocké — le rôle existant est donc recopié tel quel,
      // jamais dérivé du mode ni d'une donnée venue d'un formulaire public.
      if (update.accountMode !== undefined) { if (update.accountMode) updated.accountMode = update.accountMode; else delete updated.accountMode; }
      if (update.companyProfile !== undefined) { if (update.companyProfile && Object.keys(update.companyProfile).length > 0) updated.companyProfile = update.companyProfile; else delete updated.companyProfile; }
      await writeUser(updated);
      return { ok: true };
    },
    async isSuspended(userId) {
      const user = await readById(userId);
      return user?.suspended === true;
    },
    async setSuspended(userId, suspended) {
      const user = await readById(userId);
      if (!user) return { ok: false };
      const updated: StoredUser = { ...user };
      if (suspended) updated.suspended = true; else delete updated.suspended;
      await writeUser(updated);
      return { ok: true };
    },
    async isAdmin(userId) {
      const user = await readById(userId);
      // Les DEUX rôles ouvrent la console : c'est exactement ce que « donner accès à
      // l'administration » signifie. La distinction entre les deux se joue plus haut, sur les
      // actions réservées au super administrateur (voir requireSuperAdmin, session.ts).
      return isAdminRole(user?.role);
    },
    async setRole(userId, role) {
      const user = await readById(userId);
      if (!user) return { ok: false };
      const updated: StoredUser = { ...user };
      if (role) updated.role = role; else delete updated.role;
      await writeUser(updated);
      return { ok: true };
    },
    async deleteUser(userId) {
      const user = await readById(userId);
      if (!user) return { ok: false };
      // L'index e-mail part EN PREMIER : tant qu'il existe, l'adresse reste réservée et le compte
      // reste connectable. Si le retrait de la fiche échouait ensuite, on aurait un compte
      // inaccessible plutôt qu'un compte fantôme encore utilisable.
      await rm(join(byEmailDir, `${emailKey(user.email)}.json`), { force: true });
      if (user.googleSubject) await rm(googlePath(user.googleSubject), { force: true });
      await rm(join(byIdDir, `${userId}.json`), { force: true });
      return { ok: true };
    },
    async getAccount(userId) {
      const user = await readById(userId);
      // Le rôle est lu ICI, sur la fiche réelle, et nulle part ailleurs. Un compte introuvable
      // renvoie `null` — jamais un objet par défaut, qui serait exactement le fallback interdit.
      return user ? { id: user.id, email: user.email, role: isAdminRole(user.role) ? user.role : null, suspended: user.suspended === true } : null;
    },
    async findByEmail(rawEmail) {
      try {
        const index = JSON.parse(await readFile(join(byEmailDir, `${emailKey(normalizeEmail(rawEmail))}.json`), "utf8")) as { userId: string };
        const user = await readById(index.userId);
        return user ? { id: user.id, email: user.email, role: isAdminRole(user.role) ? user.role : null, suspended: user.suspended === true } : null;
      } catch {
        return null;
      }
    },
    async countSuperAdmins() {
      let entries: string[];
      try { entries = await readdir(byIdDir); } catch { return 0; }
      let total = 0;
      for (const entry of entries) {
        if (!entry.endsWith(".json")) continue;
        const user = await readById(entry.slice(0, -".json".length));
        if (user?.role === "super_admin") total += 1;
      }
      return total;
    },
    async listAll() {
      let entries: string[];
      try { entries = await readdir(byIdDir); } catch { return []; }
      const users: StoredUser[] = [];
      for (const entry of entries) {
        if (!entry.endsWith(".json")) continue;
        const user = await readById(entry.slice(0, -".json".length));
        if (user) users.push(user);
      }
      return users.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    },
    async changeEmail(userId, rawNewEmail, currentPassword) {
      const user = await readById(userId);
      if (!user) return { ok: false, reason: "NOT_FOUND" };
      if (!verifyPassword(currentPassword, user.passwordHash)) return { ok: false, reason: "INVALID_PASSWORD" };
      const newEmail = normalizeEmail(rawNewEmail);
      if (!EMAIL_PATTERN.test(newEmail)) return { ok: false, reason: "INVALID_EMAIL" };
      if (newEmail === user.email) return { ok: true, userId: user.id, email: user.email };
      await mkdir(byEmailDir, { recursive: true });
      const newIndexPath = join(byEmailDir, `${emailKey(newEmail)}.json`);
      try {
        await writeFile(newIndexPath, JSON.stringify({ userId }), { flag: "wx" });
      } catch {
        return { ok: false, reason: "EMAIL_TAKEN" };
      }
      // L'ancien index est retiré APRÈS que le nouveau a été écrit avec succès : jamais de fenêtre
      // où l'utilisateur ne serait atteignable par NI l'ancien NI le nouvel email si cette étape
      // échouait avant la précédente.
      await rm(join(byEmailDir, `${emailKey(user.email)}.json`), { force: true });
      // Redevient NON vérifié (comme une inscription) : voir changeEmail (users.ts), qui déclenche
      // l'envoi d'un nouveau lien vers la NOUVELLE adresse juste après cet appel. Tout jeton de
      // vérification en attente pour l'ANCIENNE adresse est implicitement invalidé (le compte n'a
      // plus qu'UN seul verifyTokenHash à la fois).
      const updated: StoredUser = { ...user, email: newEmail, emailVerified: false };
      delete updated.verifyTokenHash;
      await writeUser(updated);
      return { ok: true, userId, email: newEmail };
    },
  };
}

function resolveUsersDataDir(): string { return process.env.USERS_DATA_DIR || join(process.cwd(), "data", "users"); }

// Instance réelle utilisée par l'application (voir users.ts). Les tests construisent leur propre
// store via createFileUserStore(tmpDir) pour rester isolés du disque de développement (même
// principe que project-store.ts/render-store.ts/video-store.ts).
export const userStore: UserStore = createFileUserStore(resolveUsersDataDir());
