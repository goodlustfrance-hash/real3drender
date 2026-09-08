import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createFileUserStore } from "../src/lib/auth/user-store.ts";
import { verifyCredentials, isAdminUser } from "../src/lib/auth/users.ts";
import { hashPassword } from "../src/lib/auth/password.ts";
import { configuredBootstrapAccount, isBootstrapUsable } from "../src/lib/auth/bootstrap-account.ts";

// Ticket « URGENT SECURITY PATCH — AUTH / ROLE LEAK ». Reproduit exactement l'incident de
// production : l'adresse configurée dans AUTH_USER_EMAIL restait connectable et pleinement
// super_admin alors qu'elle n'existait dans AUCUNE base utilisateurs — donc impossible à supprimer
// depuis l'administration.

const PASSWORD = "mot-de-passe-de-test-solide";

async function freshUsers() { return createFileUserStore(await mkdtemp(join(tmpdir(), "r3d-role-leak-"))); }

async function bootstrapEnv(email: string) { return { AUTH_USER_EMAIL: email, AUTH_USER_PASSWORD_HASH: await hashPassword(PASSWORD) }; }

test("INCIDENT : l'adresse d'amorçage n'est plus authentifiable dès qu'un super_admin réel existe", async () => {
  const users = await freshUsers();
  const env = await bootstrapEnv("adelfraicheur@gmail.com");

  // Déploiement neuf : l'amorçage sert à créer le premier administrateur. C'est son seul rôle.
  assert.notEqual(await verifyCredentials("adelfraicheur@gmail.com", PASSWORD, env, users), null);

  const owner = await users.register("proprietaire@real3drender.test", PASSWORD);
  assert.equal(owner.ok, true);
  if (!owner.ok) return;
  await users.setRole(owner.userId, "super_admin");

  // Un super_admin réel existe : l'amorçage est clos. C'est LE correctif de la faille.
  assert.equal(await verifyCredentials("adelfraicheur@gmail.com", PASSWORD, env, users), null);
  assert.equal(await isAdminUser("bootstrap-user", users, env), false);
  assert.equal(await isBootstrapUsable(env, users), false);
});

test("l'amorçage ne peut jamais doubler ni ressusciter un compte réel qui porte la même adresse", async () => {
  const users = await freshUsers();
  const env = await bootstrapEnv("occupe@real3drender.test");
  const created = await users.register("occupe@real3drender.test", "un-autre-mot-de-passe-solide");
  assert.equal(created.ok, true);

  // Le mot de passe d'amorçage ne donne AUCUN accès au compte réel qui porte cette adresse.
  assert.equal(await verifyCredentials("occupe@real3drender.test", PASSWORD, env, users), null);
  // Le vrai mot de passe donne le vrai compte, avec son identifiant réel — jamais "bootstrap-user".
  const real = await verifyCredentials("occupe@real3drender.test", "un-autre-mot-de-passe-solide", env, users);
  assert.notEqual(real, null);
  assert.notEqual(real?.userId, "bootstrap-user");
  assert.equal(await isBootstrapUsable(env, users), false);
});

test("un compte supprimé ne peut plus se connecter, et sa session ne se résout plus", async () => {
  const users = await freshUsers();
  const created = await users.register("security-test-user@real3drender.test", PASSWORD);
  assert.equal(created.ok, true);
  if (!created.ok) return;

  assert.notEqual(await verifyCredentials("security-test-user@real3drender.test", PASSWORD, {}, users), null);
  const account = await users.getAccount(created.userId);
  assert.equal(account?.role, null, "un compte inscrit n'est JAMAIS administrateur par défaut");
  assert.equal(await isAdminUser(created.userId, users), false);

  assert.deepEqual(await users.deleteUser(created.userId), { ok: true });

  // 1. reconnexion impossible ; 2. la session existante ne se résout plus (getAccount -> null),
  // ce qui l'invalide immédiatement à la requête suivante, sans liste de révocation.
  assert.equal(await verifyCredentials("security-test-user@real3drender.test", PASSWORD, {}, users), null);
  assert.equal(await users.getAccount(created.userId), null);
  assert.equal(await isAdminUser(created.userId, users), false);
});

test("aucune valeur par défaut ne confère de rôle : compte inconnu, non configuré, adresse inconnue", async () => {
  const users = await freshUsers();
  // Identifiant inexistant : aucun compte n'est recréé, aucun rôle n'est deviné.
  assert.equal(await users.getAccount("id-qui-n-a-jamais-existe"), null);
  assert.equal(await isAdminUser("id-qui-n-a-jamais-existe", users), false);
  // Adresse inconnue : refusée, jamais créée à la volée.
  assert.equal(await verifyCredentials("inconnu@real3drender.test", PASSWORD, {}, users), null);
  assert.equal(await users.findByEmail("inconnu@real3drender.test"), null);
  // Environnement incomplet : pas de compte d'amorçage du tout.
  assert.equal(configuredBootstrapAccount({}), null);
  assert.equal(configuredBootstrapAccount({ AUTH_USER_EMAIL: "a@b.c" }), null);
  assert.equal(await isBootstrapUsable({}, users), false);
});

test("un compte suspendu ne se connecte plus et sa session ne se résout plus", async () => {
  const users = await freshUsers();
  const created = await users.register("suspendu@real3drender.test", PASSWORD);
  assert.equal(created.ok, true);
  if (!created.ok) return;
  await users.setSuspended(created.userId, true);
  assert.equal(await verifyCredentials("suspendu@real3drender.test", PASSWORD, {}, users), null);
  assert.equal((await users.getAccount(created.userId))?.suspended, true);
});

test("le rôle lu est celui du compte, et il suit ses changements en base", async () => {
  const users = await freshUsers();
  const created = await users.register("promu@real3drender.test", PASSWORD);
  assert.equal(created.ok, true);
  if (!created.ok) return;
  assert.equal((await users.getAccount(created.userId))?.role, null);
  await users.setRole(created.userId, "super_admin");
  assert.equal((await users.getAccount(created.userId))?.role, "super_admin");
  assert.equal(await isAdminUser(created.userId, users), true);
  await users.setRole(created.userId, null);
  assert.equal((await users.getAccount(created.userId))?.role, null);
  assert.equal(await isAdminUser(created.userId, users), false);
});
