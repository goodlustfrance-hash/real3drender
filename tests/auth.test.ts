import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { signSessionToken, verifySessionToken, type SessionPayload } from "../src/lib/auth/session-token.ts";
import { hashPassword, verifyPassword } from "../src/lib/auth/password.ts";
import {
  verifyCredentials, registerUser, isEmailVerified, sendEmailVerification, confirmEmailVerification,
  requestPasswordReset, resetPassword, changePassword, getProfile, updateProfile, changeEmail,
} from "../src/lib/auth/users.ts";
import { createFileUserStore } from "../src/lib/auth/user-store.ts";
import type { EmailSender, EmailMessage } from "../src/lib/email/email-sender.ts";

const TOKEN_SECRET = "test-secret-does-not-leave-this-process";

function fakeEmailSender(): { sender: EmailSender; sent: EmailMessage[] } {
  const sent: EmailMessage[] = [];
  return { sender: { async send(message) { sent.push(message); return { ok: true }; } }, sent };
}

// EmailMessage est une union discriminée (verify-email/password-reset ont `actionUrl`,
// contact-message/contact-confirmation ont `contact`) : ce test-suite ne s'intéresse ici qu'aux
// liens de vérification/reset, jamais aux messages de contact.
function actionUrlOf(message: EmailMessage): string {
  if (!("actionUrl" in message)) throw new Error("Ce message n'a pas de actionUrl.");
  return message.actionUrl;
}

const SECRET = "test-secret-does-not-leave-this-process";

// Un store vide et jetable par test (même principe que project-store.test.ts, freshStore()) :
// jamais le vrai userStore disque — les assertions "refuse un mauvais email/mot de passe" ne
// doivent dépendre d'aucun état réellement présent sur le disque de développement.
async function freshUserStore() {
  const dir = await mkdtemp(join(tmpdir(), "r3d-user-store-"));
  return createFileUserStore(dir);
}

test("signSessionToken puis verifySessionToken retrouve le payload d'origine", () => {
  const payload = { userId: "u1", email: "user@example.com", issuedAt: 1000, expiresAt: 2000 };
  const token = signSessionToken(payload, SECRET);
  assert.deepEqual(verifySessionToken(token, SECRET, 1500), payload);
});

test("verifySessionToken refuse un jeton expiré", () => {
  const payload = { userId: "u1", email: "user@example.com", issuedAt: 1000, expiresAt: 2000 };
  const token = signSessionToken(payload, SECRET);
  assert.equal(verifySessionToken(token, SECRET, 2001), null);
});

test("verifySessionToken refuse une signature falsifiée", () => {
  const payload = { userId: "u1", email: "user@example.com", issuedAt: 1000, expiresAt: 2000 };
  const token = signSessionToken(payload, SECRET);
  const [body] = token.split(".");
  const tampered = `${body}.${"a".repeat(43)}`;
  assert.equal(verifySessionToken(tampered, SECRET, 1500), null);
});

test("verifySessionToken refuse un secret différent de celui de signature", () => {
  const payload = { userId: "u1", email: "user@example.com", issuedAt: 1000, expiresAt: 2000 };
  const token = signSessionToken(payload, SECRET);
  assert.equal(verifySessionToken(token, "un-autre-secret", 1500), null);
});

test("verifySessionToken refuse un jeton malformé", () => {
  assert.equal(verifySessionToken("pas-un-jeton-valide", SECRET), null);
  assert.equal(verifySessionToken("", SECRET), null);
  assert.equal(verifySessionToken(".signature-seule", SECRET), null);
});

test("verifySessionToken refuse un corps valablement signé mais dont la forme n'est pas un payload de session", () => {
  const token = signSessionToken({ foo: "bar" } as unknown as SessionPayload, SECRET);
  assert.equal(verifySessionToken(token, SECRET), null);
});

test("hashPassword produit un sel distinct à chaque appel", () => {
  const first = hashPassword("correct horse battery staple");
  const second = hashPassword("correct horse battery staple");
  assert.notEqual(first, second);
});

test("verifyPassword accepte le bon mot de passe et refuse un mauvais", () => {
  const stored = hashPassword("correct horse battery staple");
  assert.equal(verifyPassword("correct horse battery staple", stored), true);
  assert.equal(verifyPassword("mauvais mot de passe", stored), false);
});

test("verifyPassword refuse une valeur stockée malformée sans lever d'exception", () => {
  assert.equal(verifyPassword("quelconque", "pas-un-hachage-valide"), false);
  assert.equal(verifyPassword("quelconque", ""), false);
});

test("verifyCredentials authentifie l'utilisateur d'amorçage configuré via l'environnement", async () => {
  const env = { AUTH_USER_EMAIL: "studio@real3drender.com", AUTH_USER_PASSWORD_HASH: hashPassword("mot-de-passe-correct") };
  const user = await verifyCredentials("studio@real3drender.com", "mot-de-passe-correct", env, await freshUserStore());
  assert.deepEqual(user, { userId: "bootstrap-user", email: "studio@real3drender.com" });
});

test("verifyCredentials est insensible à la casse de l'email mais pas du mot de passe", async () => {
  const env = { AUTH_USER_EMAIL: "Studio@Real3DRender.com", AUTH_USER_PASSWORD_HASH: hashPassword("secret") };
  const users = await freshUserStore();
  assert.notEqual(await verifyCredentials("studio@real3drender.com", "secret", env, users), null);
  assert.equal(await verifyCredentials("studio@real3drender.com", "SECRET", env, users), null);
});

test("verifyCredentials refuse un mauvais mot de passe pour le compte bootstrap", async () => {
  const env = { AUTH_USER_EMAIL: "studio@real3drender.com", AUTH_USER_PASSWORD_HASH: hashPassword("secret") };
  assert.equal(await verifyCredentials("studio@real3drender.com", "mauvais", env, await freshUserStore()), null);
});

test("verifyCredentials refuse toute tentative tant que ni le compte bootstrap ni aucun compte réel ne correspondent", async () => {
  assert.equal(await verifyCredentials("quiconque@example.com", "quoi-que-ce-soit", {}, await freshUserStore()), null);
});

// --- Fallback bootstrap -> vraie base utilisateurs (étape "FINAL LAUNCH BLOCKERS") -----------------

test("verifyCredentials bascule sur la vraie base utilisateurs quand l'email ne correspond pas au compte bootstrap", async () => {
  const env = { AUTH_USER_EMAIL: "studio@real3drender.com", AUTH_USER_PASSWORD_HASH: hashPassword("secret-bootstrap") };
  const users = await freshUserStore();
  await users.register("alice@example.com", "mot-de-passe-alice");
  const user = await verifyCredentials("alice@example.com", "mot-de-passe-alice", env, users);
  assert.equal(user?.email, "alice@example.com");
  assert.notEqual(user?.userId, "bootstrap-user");
});

test("verifyCredentials bascule sur la vraie base utilisateurs même sans compte bootstrap configuré du tout", async () => {
  const users = await freshUserStore();
  await users.register("alice@example.com", "mot-de-passe-alice");
  const user = await verifyCredentials("alice@example.com", "mot-de-passe-alice", {}, users);
  assert.equal(user?.email, "alice@example.com");
});

test("registerUser crée un compte, jamais avec l'userId réservé bootstrap-user", async () => {
  const users = await freshUserStore();
  const outcome = await registerUser("bob@example.com", "mot-de-passe-bob", {}, users);
  assert.equal(outcome.ok, true);
  if (outcome.ok) assert.notEqual(outcome.userId, "bootstrap-user");
});

test("registerUser refuse un email déjà pris par le compte bootstrap configuré, sans jamais créer de compte réel", async () => {
  const env = { AUTH_USER_EMAIL: "studio@real3drender.com", AUTH_USER_PASSWORD_HASH: hashPassword("secret") };
  const users = await freshUserStore();
  const outcome = await registerUser("studio@real3drender.com", "un-autre-mot-de-passe", env, users);
  assert.deepEqual(outcome, { ok: false, reason: "EMAIL_TAKEN" });
  assert.equal(await users.verify("studio@real3drender.com", "un-autre-mot-de-passe"), null);
});

test("registerUser refuse un email déjà pris par un compte réel existant", async () => {
  const users = await freshUserStore();
  await users.register("bob@example.com", "premier-mot-de-passe");
  const outcome = await registerUser("bob@example.com", "second-mot-de-passe", {}, users);
  assert.deepEqual(outcome, { ok: false, reason: "EMAIL_TAKEN" });
});

test("registerUser refuse un mot de passe trop court", async () => {
  const outcome = await registerUser("courte@example.com", "1234567", {}, await freshUserStore());
  assert.deepEqual(outcome, { ok: false, reason: "WEAK_PASSWORD" });
});

test("registerUser refuse un email de forme invalide", async () => {
  const outcome = await registerUser("pas-un-email", "mot-de-passe-valide", {}, await freshUserStore());
  assert.deepEqual(outcome, { ok: false, reason: "INVALID_EMAIL" });
});

// --- user-store.ts : persistance et isolation ------------------------------------------------------

test("le mot de passe n'est jamais stocké en clair sur disque après register()", async () => {
  const dir = await mkdtemp(join(tmpdir(), "r3d-user-store-"));
  const users = createFileUserStore(dir);
  const outcome = await users.register("secret-check@example.com", "mon-mot-de-passe-tres-secret");
  assert.equal(outcome.ok, true);
  const { readdir, readFile } = await import("node:fs/promises");
  const byIdFiles = await readdir(join(dir, "by-id"));
  for (const file of byIdFiles) {
    const raw = await readFile(join(dir, "by-id", file), "utf8");
    assert.equal(raw.includes("mon-mot-de-passe-tres-secret"), false);
  }
});

test("deux inscriptions concurrentes au même email : une seule réussit, jamais les deux", async () => {
  const users = await freshUserStore();
  const [first, second] = await Promise.all([
    users.register("course@example.com", "mot-de-passe-un"),
    users.register("course@example.com", "mot-de-passe-deux"),
  ]);
  const outcomes = [first, second];
  assert.equal(outcomes.filter((o) => o.ok).length, 1);
  assert.equal(outcomes.filter((o) => !o.ok && o.reason === "EMAIL_TAKEN").length, 1);
});

test("isolation : deux comptes réels distincts obtiennent des userId différents et ne s'authentifient jamais l'un comme l'autre", async () => {
  const users = await freshUserStore();
  const a = await users.register("userA@example.com", "mot-de-passe-a");
  const b = await users.register("userB@example.com", "mot-de-passe-b");
  assert.equal(a.ok, true);
  assert.equal(b.ok, true);
  if (!a.ok || !b.ok) return;
  assert.notEqual(a.userId, b.userId);
  assert.equal(await users.verify("userA@example.com", "mot-de-passe-b"), null);
  assert.equal(await users.verify("userB@example.com", "mot-de-passe-a"), null);
});

// --- Vérification d'email (étape "LAUNCH READY") ----------------------------------------------

test("un compte fraîchement inscrit n'est PAS vérifié", async () => {
  const users = await freshUserStore();
  const outcome = await registerUser("nouvel-utilisateur@example.com", "mot-de-passe-valide", {}, users);
  assert.equal(outcome.ok, true);
  if (!outcome.ok) return;
  assert.equal(await users.isEmailVerified(outcome.userId), false);
  assert.equal(await isEmailVerified({ userId: outcome.userId, email: outcome.email }, users), false);
});

test("le compte bootstrap est toujours considéré comme vérifié", async () => {
  assert.equal(await isEmailVerified({ userId: "bootstrap-user", email: "studio@real3drender.com" }, await freshUserStore()), true);
});

test("un compte legacy sans champ emailVerified est traité comme vérifié (jamais de verrouillage rétroactif)", async () => {
  const dir = await mkdtemp(join(tmpdir(), "r3d-user-store-"));
  const users = createFileUserStore(dir);
  const outcome = await registerUser("legacy@example.com", "mot-de-passe-valide", {}, users);
  assert.equal(outcome.ok, true);
  if (!outcome.ok) return;
  // Simule un compte créé AVANT l'ajout du champ `emailVerified` : réécrit le fichier sans ce champ.
  const { readFile, writeFile, readdir } = await import("node:fs/promises");
  const byIdDir = join(dir, "by-id");
  const [file] = await readdir(byIdDir);
  const stored = JSON.parse(await readFile(join(byIdDir, file), "utf8")) as Record<string, unknown>;
  delete stored.emailVerified;
  await writeFile(join(byIdDir, file), JSON.stringify(stored));
  assert.equal(await users.isEmailVerified(outcome.userId), true);
});

test("token de vérification d'email : valide confirme le compte", async () => {
  const users = await freshUserStore();
  const outcome = await registerUser("valid-token@example.com", "mot-de-passe-valide", {}, users);
  assert.equal(outcome.ok, true);
  if (!outcome.ok) return;
  const token = await users.createEmailVerificationToken(outcome.userId, TOKEN_SECRET);
  assert.notEqual(token, null);
  const result = await users.confirmEmailVerification(token as string, TOKEN_SECRET);
  assert.deepEqual(result, { ok: true, userId: outcome.userId });
  assert.equal(await users.isEmailVerified(outcome.userId), true);
});

test("token de vérification d'email : un jeton déjà consommé (usage unique) est ensuite rejeté", async () => {
  const users = await freshUserStore();
  const outcome = await registerUser("single-use@example.com", "mot-de-passe-valide", {}, users);
  assert.equal(outcome.ok, true);
  if (!outcome.ok) return;
  const token = await users.createEmailVerificationToken(outcome.userId, TOKEN_SECRET);
  await users.confirmEmailVerification(token as string, TOKEN_SECRET);
  const secondAttempt = await users.confirmEmailVerification(token as string, TOKEN_SECRET);
  assert.deepEqual(secondAttempt, { ok: false, reason: "INVALID" });
});

test("token de vérification d'email : expiré est rejeté distinctement d'un jeton invalide", async () => {
  const users = await freshUserStore();
  const outcome = await registerUser("expired-token@example.com", "mot-de-passe-valide", {}, users);
  assert.equal(outcome.ok, true);
  if (!outcome.ok) return;
  // TTL négatif : le jeton est déjà expiré au moment où il est émis. confirmEmailVerification
  // vérifie l'expiration AVANT de comparer au hachage stocké sur le compte (voir user-store.ts) :
  // ce jeton n'a donc pas besoin d'être le jeton réellement stocké pour ce test.
  const { createActionToken } = await import("../src/lib/auth/action-token.ts");
  const expiredToken = createActionToken(outcome.userId, "verify-email", -1000, TOKEN_SECRET);
  const result = await users.confirmEmailVerification(expiredToken, TOKEN_SECRET);
  assert.deepEqual(result, { ok: false, reason: "EXPIRED" });
});

test("token de vérification d'email : invalide/falsifié est rejeté", async () => {
  const users = await freshUserStore();
  assert.deepEqual(await users.confirmEmailVerification("pas-un-jeton", TOKEN_SECRET), { ok: false, reason: "INVALID" });
});

test("confirmEmailVerification (users.ts) : délègue au store avec le secret de l'environnement, refuse sans AUTH_SESSION_SECRET configuré", async () => {
  const users = await freshUserStore();
  const outcome = await registerUser("wrapper@example.com", "mot-de-passe-valide", {}, users);
  assert.equal(outcome.ok, true);
  if (!outcome.ok) return;
  const token = await users.createEmailVerificationToken(outcome.userId, TOKEN_SECRET);
  assert.deepEqual(await confirmEmailVerification(token as string, {}, users), { ok: false, reason: "INVALID" });
  assert.deepEqual(await confirmEmailVerification(token as string, { AUTH_SESSION_SECRET: TOKEN_SECRET }, users), { ok: true, userId: outcome.userId });
});

test("createEmailVerificationToken renvoie null pour un compte déjà vérifié ou introuvable", async () => {
  const users = await freshUserStore();
  assert.equal(await users.createEmailVerificationToken("inconnu", TOKEN_SECRET), null);
  const outcome = await registerUser("deja-verifie@example.com", "mot-de-passe-valide", {}, users);
  assert.equal(outcome.ok, true);
  if (!outcome.ok) return;
  const token = await users.createEmailVerificationToken(outcome.userId, TOKEN_SECRET);
  await users.confirmEmailVerification(token as string, TOKEN_SECRET);
  assert.equal(await users.createEmailVerificationToken(outcome.userId, TOKEN_SECRET), null);
});

test("sendEmailVerification (users.ts) envoie un lien contenant le token, jamais journalisé en clair", async () => {
  const users = await freshUserStore();
  const outcome = await registerUser("envoi@example.com", "mot-de-passe-valide", {}, users);
  assert.equal(outcome.ok, true);
  if (!outcome.ok) return;
  const { sender, sent } = fakeEmailSender();
  const originalWarn = console.warn;
  const originalLog = console.log;
  const logged: string[] = [];
  console.warn = (...args: unknown[]) => logged.push(args.map(String).join(" "));
  console.log = (...args: unknown[]) => logged.push(args.map(String).join(" "));
  try {
    await sendEmailVerification(outcome.userId, outcome.email, { AUTH_SESSION_SECRET: TOKEN_SECRET }, users, sender);
  } finally {
    console.warn = originalWarn;
    console.log = originalLog;
  }
  assert.equal(sent.length, 1);
  assert.equal(sent[0].template, "verify-email");
  assert.match(actionUrlOf(sent[0]), /\/verifier-email\?token=/);
  const token = decodeURIComponent(actionUrlOf(sent[0]).split("token=")[1]);
  assert.equal(logged.join(" ").includes(token), false);
});

test("sendEmailVerification : le lien pointe par défaut vers https://real3drender.com, ou vers APP_URL si défini", async () => {
  const users = await freshUserStore();
  const outcome = await registerUser("domaine-defaut@example.com", "mot-de-passe-valide", {}, users);
  assert.equal(outcome.ok, true);
  if (!outcome.ok) return;
  const { sender: senderDefault, sent: sentDefault } = fakeEmailSender();
  await sendEmailVerification(outcome.userId, outcome.email, { AUTH_SESSION_SECRET: TOKEN_SECRET }, users, senderDefault);
  assert.match(actionUrlOf(sentDefault[0]), /^https:\/\/real3drender\.com\/verifier-email\?token=/);

  const outcome2 = await registerUser("domaine-custom@example.com", "mot-de-passe-valide", {}, users);
  assert.equal(outcome2.ok, true);
  if (!outcome2.ok) return;
  const { sender: senderCustom, sent: sentCustom } = fakeEmailSender();
  await sendEmailVerification(outcome2.userId, outcome2.email, { AUTH_SESSION_SECRET: TOKEN_SECRET, APP_URL: "https://staging.real3drender.com" }, users, senderCustom);
  assert.match(actionUrlOf(sentCustom[0]), /^https:\/\/staging\.real3drender\.com\/verifier-email\?token=/);
});

// --- Mot de passe oublié (étape "LAUNCH READY") ------------------------------------------------

test("requestPasswordReset : email inexistant ne crée aucun jeton et n'envoie rien (réponse générique côté appelant)", async () => {
  const users = await freshUserStore();
  const { sender, sent } = fakeEmailSender();
  await requestPasswordReset("personne@example.com", { AUTH_SESSION_SECRET: TOKEN_SECRET }, users, sender);
  assert.equal(sent.length, 0);
});

test("requestPasswordReset : compte bootstrap ne crée aucun jeton (pas de mécanisme fichier pour ce compte)", async () => {
  const users = await freshUserStore();
  const { sender, sent } = fakeEmailSender();
  const env = { AUTH_USER_EMAIL: "studio@real3drender.com", AUTH_SESSION_SECRET: TOKEN_SECRET };
  await requestPasswordReset("studio@real3drender.com", env, users, sender);
  assert.equal(sent.length, 0);
});

test("requestPasswordReset : compte réel existant reçoit un lien de réinitialisation", async () => {
  const users = await freshUserStore();
  await registerUser("reset-moi@example.com", "ancien-mot-de-passe", {}, users);
  const { sender, sent } = fakeEmailSender();
  await requestPasswordReset("reset-moi@example.com", { AUTH_SESSION_SECRET: TOKEN_SECRET }, users, sender);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].template, "password-reset");
  assert.match(actionUrlOf(sent[0]), /^https:\/\/real3drender\.com\/reinitialiser-mot-de-passe\?token=/);
});

test("resetPassword : jeton valide change le mot de passe, jamais l'ancien qui ne fonctionne plus", async () => {
  const users = await freshUserStore();
  await registerUser("changer@example.com", "ancien-mot-de-passe", {}, users);
  const token = await users.createPasswordResetToken("changer@example.com", TOKEN_SECRET);
  assert.notEqual(token, null);
  const result = await resetPassword(token as string, "nouveau-mot-de-passe", { AUTH_SESSION_SECRET: TOKEN_SECRET }, users);
  assert.deepEqual(result, { ok: true });
  assert.equal(await users.verify("changer@example.com", "ancien-mot-de-passe"), null);
  assert.notEqual(await users.verify("changer@example.com", "nouveau-mot-de-passe"), null);
});

test("resetPassword : jeton déjà consommé (usage unique) est ensuite rejeté", async () => {
  const users = await freshUserStore();
  await registerUser("usage-unique@example.com", "ancien-mot-de-passe", {}, users);
  const token = await users.createPasswordResetToken("usage-unique@example.com", TOKEN_SECRET);
  await resetPassword(token as string, "premier-nouveau-mdp", { AUTH_SESSION_SECRET: TOKEN_SECRET }, users);
  const second = await resetPassword(token as string, "second-nouveau-mdp", { AUTH_SESSION_SECRET: TOKEN_SECRET }, users);
  assert.deepEqual(second, { ok: false, reason: "INVALID" });
});

test("resetPassword : jeton expiré est rejeté distinctement d'un jeton invalide", async () => {
  const { createActionToken } = await import("../src/lib/auth/action-token.ts");
  const users = await freshUserStore();
  const expiredToken = createActionToken("un-userid-quelconque", "reset-password", -1000, TOKEN_SECRET);
  const result = await resetPassword(expiredToken, "nouveau-mot-de-passe", { AUTH_SESSION_SECRET: TOKEN_SECRET }, users);
  assert.deepEqual(result, { ok: false, reason: "EXPIRED" });
});

test("resetPassword : jeton invalide/falsifié est rejeté", async () => {
  const users = await freshUserStore();
  assert.deepEqual(await resetPassword("pas-un-jeton", "nouveau-mot-de-passe", { AUTH_SESSION_SECRET: TOKEN_SECRET }, users), { ok: false, reason: "INVALID" });
});

test("resetPassword : refuse un nouveau mot de passe trop court", async () => {
  const users = await freshUserStore();
  await registerUser("mdp-court@example.com", "ancien-mot-de-passe", {}, users);
  const token = await users.createPasswordResetToken("mdp-court@example.com", TOKEN_SECRET);
  const result = await resetPassword(token as string, "court", { AUTH_SESSION_SECRET: TOKEN_SECRET }, users);
  assert.deepEqual(result, { ok: false, reason: "WEAK_PASSWORD" });
});

// --- Changer le mot de passe (connecté, /parametres) --------------------------------------------

test("changePassword : réussit avec l'ancien mot de passe correct", async () => {
  const users = await freshUserStore();
  const outcome = await registerUser("change-ok@example.com", "ancien-mot-de-passe", {}, users);
  assert.equal(outcome.ok, true);
  if (!outcome.ok) return;
  const result = await changePassword(outcome.userId, "ancien-mot-de-passe", "nouveau-mot-de-passe", users);
  assert.deepEqual(result, { ok: true });
  assert.notEqual(await users.verify("change-ok@example.com", "nouveau-mot-de-passe"), null);
});

test("changePassword : refuse un ancien mot de passe invalide, sans jamais modifier le mot de passe stocké", async () => {
  const users = await freshUserStore();
  const outcome = await registerUser("change-refuse@example.com", "ancien-mot-de-passe", {}, users);
  assert.equal(outcome.ok, true);
  if (!outcome.ok) return;
  const result = await changePassword(outcome.userId, "mauvais-ancien-mdp", "nouveau-mot-de-passe", users);
  assert.deepEqual(result, { ok: false, reason: "INVALID_OLD_PASSWORD" });
  assert.notEqual(await users.verify("change-refuse@example.com", "ancien-mot-de-passe"), null);
});

test("changePassword : refuse un nouveau mot de passe trop court", async () => {
  const users = await freshUserStore();
  const outcome = await registerUser("change-court@example.com", "ancien-mot-de-passe", {}, users);
  assert.equal(outcome.ok, true);
  if (!outcome.ok) return;
  assert.deepEqual(await changePassword(outcome.userId, "ancien-mot-de-passe", "court", users), { ok: false, reason: "WEAK_PASSWORD" });
});

test("changePassword : refuse toujours pour le compte bootstrap (mot de passe non stocké en fichier)", async () => {
  const users = await freshUserStore();
  assert.deepEqual(await changePassword("bootstrap-user", "quoi-que-ce-soit", "nouveau-mot-de-passe-valide", users), { ok: false, reason: "NOT_SUPPORTED" });
});

// --- Profil réellement éditable (étape "PASSE FONCTIONNELLE UX") --------------------------------

test("getProfile : renvoie un profil vide pour un compte qui n'a jamais rien renseigné", async () => {
  const users = await freshUserStore();
  const outcome = await registerUser("profil-vide@example.com", "mot-de-passe-valide", {}, users);
  assert.equal(outcome.ok, true);
  if (!outcome.ok) return;
  assert.deepEqual(await getProfile({ userId: outcome.userId, email: outcome.email }, users), { displayName: undefined, company: undefined, accountType: undefined, professionalRole: undefined, accountMode: undefined, companyProfile: undefined });
});

test("getProfile : renvoie toujours un profil vide pour le compte bootstrap (aucun fichier n'existe pour lui)", async () => {
  assert.deepEqual(await getProfile({ userId: "bootstrap-user", email: "studio@real3drender.com" }, await freshUserStore()), {});
});

test("updateProfile : enregistre nom affiché et société, relisibles ensuite via getProfile", async () => {
  const users = await freshUserStore();
  const outcome = await registerUser("profil@example.com", "mot-de-passe-valide", {}, users);
  assert.equal(outcome.ok, true);
  if (!outcome.ok) return;
  const user = { userId: outcome.userId, email: outcome.email };
  await updateProfile(outcome.userId, { displayName: "Alice", company: "Atelier Alice" }, users);
  assert.deepEqual(await getProfile(user, users), { displayName: "Alice", company: "Atelier Alice", accountType: undefined, professionalRole: undefined, accountMode: undefined, companyProfile: undefined });
});

test("updateProfile : une société vide retire le champ (facultatif), sans jamais persister une chaîne vide", async () => {
  const users = await freshUserStore();
  const outcome = await registerUser("sans-societe@example.com", "mot-de-passe-valide", {}, users);
  assert.equal(outcome.ok, true);
  if (!outcome.ok) return;
  await updateProfile(outcome.userId, { displayName: "Bob", company: "Une société" }, users);
  await updateProfile(outcome.userId, { displayName: "Bob", company: "" }, users);
  assert.deepEqual(await getProfile({ userId: outcome.userId, email: outcome.email }, users), { displayName: "Bob", company: undefined, accountType: undefined, professionalRole: undefined, accountMode: undefined, companyProfile: undefined });
});

test("updateProfile : accountType et companyProfile (étape Pro) sont réellement persistés et relisibles", async () => {
  const users = await freshUserStore();
  const outcome = await registerUser("vendeur@example.com", "mot-de-passe-valide", {}, users);
  assert.equal(outcome.ok, true);
  if (!outcome.ok) return;
  await updateProfile(outcome.userId, { accountType: "vendeur", companyProfile: { name: "Atelier Bois", website: "https://atelier-bois.example" } }, users);
  const profile = await getProfile({ userId: outcome.userId, email: outcome.email }, users);
  assert.equal(profile.accountType, "vendeur");
  assert.deepEqual(profile.companyProfile, { name: "Atelier Bois", website: "https://atelier-bois.example" });
});

test("updateProfile : professionalRole (étape MASTER PRODUCT PASS, inscription Pro) est réellement persisté et relisible", async () => {
  const users = await freshUserStore();
  const outcome = await registerUser("architecte@example.com", "mot-de-passe-valide", {}, users);
  assert.equal(outcome.ok, true);
  if (!outcome.ok) return;
  await updateProfile(outcome.userId, { accountType: "architecte", professionalRole: "cabinet-architecture" }, users);
  const profile = await getProfile({ userId: outcome.userId, email: outcome.email }, users);
  assert.equal(profile.professionalRole, "cabinet-architecture");
});

test("updateProfile : refuse toujours pour le compte bootstrap", async () => {
  const users = await freshUserStore();
  assert.deepEqual(await updateProfile("bootstrap-user", { displayName: "x" }, users), { ok: false, reason: "NOT_SUPPORTED" });
});

// --- Changement d'email (ré-authentification obligatoire) ---------------------------------------

test("changeEmail : réussit avec le mot de passe ACTUEL correct, redevient non vérifié, envoie un nouveau lien à la NOUVELLE adresse", async () => {
  const users = await freshUserStore();
  const outcome = await registerUser("ancien@example.com", "mot-de-passe-actuel", {}, users);
  assert.equal(outcome.ok, true);
  if (!outcome.ok) return;
  await users.confirmEmailVerification(await users.createEmailVerificationToken(outcome.userId, TOKEN_SECRET) as string, TOKEN_SECRET);
  assert.equal(await users.isEmailVerified(outcome.userId), true);

  const { sender, sent } = fakeEmailSender();
  const result = await changeEmail(outcome.userId, "nouveau@example.com", "mot-de-passe-actuel", { AUTH_SESSION_SECRET: TOKEN_SECRET }, users, sender);
  assert.deepEqual(result, { ok: true, userId: outcome.userId, email: "nouveau@example.com" });
  assert.equal(await users.isEmailVerified(outcome.userId), false);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].to, "nouveau@example.com");
  assert.equal(sent[0].template, "verify-email");

  // L'ancienne adresse ne permet plus de se connecter, la nouvelle si.
  assert.equal(await users.verify("ancien@example.com", "mot-de-passe-actuel"), null);
  assert.notEqual(await users.verify("nouveau@example.com", "mot-de-passe-actuel"), null);
});

test("changeEmail : refuse un mot de passe actuel invalide, ne change rien", async () => {
  const users = await freshUserStore();
  const outcome = await registerUser("proteger@example.com", "bon-mot-de-passe", {}, users);
  assert.equal(outcome.ok, true);
  if (!outcome.ok) return;
  const { sender, sent } = fakeEmailSender();
  const result = await changeEmail(outcome.userId, "nouveau@example.com", "mauvais-mot-de-passe", { AUTH_SESSION_SECRET: TOKEN_SECRET }, users, sender);
  assert.deepEqual(result, { ok: false, reason: "INVALID_PASSWORD" });
  assert.equal(sent.length, 0);
  assert.notEqual(await users.verify("proteger@example.com", "bon-mot-de-passe"), null);
});

test("changeEmail : refuse une adresse déjà prise par un autre compte réel", async () => {
  const users = await freshUserStore();
  await registerUser("deja-pris@example.com", "mot-de-passe-a", {}, users);
  const outcome = await registerUser("demandeur@example.com", "mot-de-passe-b", {}, users);
  assert.equal(outcome.ok, true);
  if (!outcome.ok) return;
  const result = await changeEmail(outcome.userId, "deja-pris@example.com", "mot-de-passe-b", { AUTH_SESSION_SECRET: TOKEN_SECRET }, users);
  assert.deepEqual(result, { ok: false, reason: "EMAIL_TAKEN" });
});

test("changeEmail : refuse toujours pour le compte bootstrap", async () => {
  const users = await freshUserStore();
  assert.deepEqual(await changeEmail("bootstrap-user", "nouveau@example.com", "quoi-que-ce-soit", {}, users), { ok: false, reason: "NOT_SUPPORTED" });
});

test("changeEmail : ne peut jamais prendre l'adresse du compte bootstrap configuré", async () => {
  const users = await freshUserStore();
  const outcome = await registerUser("demandeur2@example.com", "mot-de-passe-b", {}, users);
  assert.equal(outcome.ok, true);
  if (!outcome.ok) return;
  const env = { AUTH_USER_EMAIL: "studio@real3drender.com", AUTH_SESSION_SECRET: TOKEN_SECRET };
  const result = await changeEmail(outcome.userId, "studio@real3drender.com", "mot-de-passe-b", env, users);
  assert.deepEqual(result, { ok: false, reason: "EMAIL_TAKEN" });
});
