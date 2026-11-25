import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from "jose";
import { registrationProfile } from "../src/lib/auth/registration-profile.ts";
import { createFileUserStore } from "../src/lib/auth/user-store.ts";
import { notifyClientSignup } from "../src/lib/auth/signup-notification.ts";
import { platformEmailEnvironment, createEmailSender, type EmailMessage } from "../src/lib/email/email-sender.ts";
import { createAuthSecurityStore, type AuthSecurityConfig } from "../src/lib/auth/security-config.ts";
import { checkAuthForm, consumeAuthAttempt, issueAuthForm, authClientKey, verifyTurnstile } from "../src/lib/auth/auth-abuse.ts";
import { createRateLimiter } from "../src/lib/ai-guard/rate-limiter.ts";
import { createGoogleTransaction, googleAuthorizationUrl, validGoogleTransaction, verifyGoogleIdToken, resolveGoogleAccount } from "../src/lib/auth/google-oauth.ts";
import { seal, unseal } from "../src/lib/auth/sealed-value.ts";

const secret = "isolated-test-secret-32-characters-long";
const config: AuthSecurityConfig = { googleEnabled: true, googleClientId: "test.apps.googleusercontent.com", googleClientSecret: "oauth-test-secret", turnstileEnabled: true, turnstileSiteKey: "test-site-key", turnstileSecretKey: "test-server-secret" };
function form(values: Record<string, string> = {}) {
  const result = new FormData();
  for (const [key, value] of Object.entries({ firstName: "Élodie", lastName: "D’Arcy", email: "client@example.test", accountMode: "architecture", ...values })) result.set(key, value);
  return result;
}
async function fixture(t: test.TestContext) {
  const dir = await mkdtemp(join(tmpdir(), "r3d-registration-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return { dir, users: createFileUserStore(join(dir, "users")) };
}

test("inscription : nom/prénom requis, entreprise/téléphone facultatifs, mode jamais un privilège", () => {
  assert.equal(registrationProfile(form({ firstName: " " })), null);
  assert.equal(registrationProfile(form({ lastName: "" })), null);
  assert.equal(registrationProfile(form({ firstName: "x".repeat(121) })), null);
  assert.equal(registrationProfile(form({ phone: "<script>" })), null);
  const profile = registrationProfile(form({ accountMode: "super_admin", phone: "+33 (0)6 12 34 56 78" }));
  assert.ok(profile);
  assert.equal(profile.accountMode, "individual");
  assert.equal(profile.company, "");
  assert.equal(profile.displayName, "Élodie D’Arcy");
});

test("identité atomique : persistée à l’inscription, modifiable au profil, aucun rôle injectable", async t => {
  const { users } = await fixture(t);
  const profile = registrationProfile(form({ company: "Atelier Horizon" }))!;
  const created = await users.register("CLIENT@example.test", "mot-de-passe-test", { ...profile, ...{ role: "super_admin", googleSubject: "forged" } });
  assert.ok(created.ok);
  assert.equal((await users.getAccount(created.userId))?.role, null);
  assert.equal(await users.findByGoogleSubject("forged"), null);
  assert.equal(await users.isEmailVerified(created.userId), false);
  assert.equal((await users.getProfile(created.userId))?.firstName, "Élodie");
  await users.updateProfile(created.userId, { phone: "+33612345678", company: "Nouvelle entreprise" });
  assert.equal((await users.getProfile(created.userId))?.phone, "+33612345678");
  assert.equal((await users.getProfile(created.userId))?.company, "Nouvelle entreprise");
  assert.deepEqual(await users.register("client@example.test", "autre-password", profile), { ok: false, reason: "EMAIL_TAKEN" });
});

test("notifications : contact et chaque super admin actif, aucune autre adresse, destinataires dédupliqués", async t => {
  const { users } = await fixture(t);
  for (const [email, role, suspended] of [
    ["owner@example.test", "super_admin", false], ["contact@real3drender.com", "super_admin", false],
    ["suspended@example.test", "super_admin", true], ["admin@example.test", "admin", false],
  ] as const) {
    const result = await users.register(email, "password-test"); assert.ok(result.ok);
    await users.setRole(result.userId, role); await users.setSuspended(result.userId, suspended);
  }
  const messages: EmailMessage[] = [];
  const result = await notifyClientSignup("client@example.test", registrationProfile(form({ company: "L’Atelier", phone: "0102030405" }))!, false, users,
    { send: async message => { messages.push(message); return { ok: true }; } }, {});
  assert.equal(result.sent, 2);
  assert.deepEqual(messages.map(m => m.to).sort(), ["contact@real3drender.com", "owner@example.test"]);
  assert.ok("signup" in messages[0]);
  assert.deepEqual(messages[0].signup, { firstName: "Élodie", lastName: "D’Arcy", company: "L’Atelier", phone: "0102030405", email: "client@example.test", accountType: "Architecte / Cabinet", verified: false });
  assert.ok(!JSON.stringify(messages).includes("password"));
});

test("notification : l’échec d’un destinataire n’empêche pas l’autre envoi et n’annonce pas un succès", async t => {
  const { users } = await fixture(t);
  const created = await users.register("owner@example.test", "password-test"); assert.ok(created.ok);
  await users.setRole(created.userId, "super_admin");
  const seen: string[] = [];
  const result = await notifyClientSignup("client@example.test", registrationProfile(form())!, false, users, { send: async m => { seen.push(m.to); if (m.to === "contact@real3drender.com") throw new Error("fake outage"); return { ok: true }; } }, {});
  assert.equal(seen.length, 2); assert.equal(result.failed, 1); assert.equal(result.sent, 1);
});

test("email nouvel inscrit : champs échappés dans le HTML, texte brut lisible, aucune donnée d’authentification", async () => {
  let sent: Record<string, string> = {};
  const sender = createEmailSender({ EMAIL_PROVIDER: "resend", RESEND_API_KEY: "fake", EMAIL_FROM: "test@example.test" }, (async (_url, init) => {
    sent = JSON.parse(String(init?.body)); return Response.json({ id: "test-only" });
  }) as typeof fetch);
  await sender.send({ to: "owner@example.test", template: "client-signup", signup: { firstName: "<img onerror=alert(1)>", lastName: "Client", company: "A&B", email: "client@example.test", phone: "", accountType: "Particulier", verified: true } });
  assert.match(sent.html, /&lt;img onerror=alert\(1\)&gt;/);
  assert.match(sent.html, /A&amp;B/);
  assert.match(sent.text, /Entreprise : A&B/);
  assert.ok(!sent.html.includes("<img onerror"));
});

test("formulaire signé : expiration, falsification, mauvaise action ou autre adresse réseau rejetées", () => {
  const now = 1800000000000, token = issueAuthForm("signup", "client-a", secret, now);
  assert.equal(checkAuthForm(token, "signup", "client-a", secret, now + 1000), true);
  for (const [purpose, client, time] of [["login", "client-a", now], ["signup", "client-b", now], ["signup", "client-a", now + 7200001]] as const) assert.equal(checkAuthForm(token, purpose, client, secret, time), false);
  assert.equal(checkAuthForm(`${token.slice(0, -1)}z`, "signup", "client-a", secret, now), false);
  assert.equal(authClientKey(new Headers({ "x-forwarded-for": "forged-ip" })), authClientKey(new Headers()));
});

test("anti-abus : limite email malgré la rotation d’IP, limite IP malgré la rotation d’email, récupération après délai", () => {
  let clock = 0; const limiter = createRateLimiter(() => clock);
  for (let i = 0; i < 3; i++) assert.equal(consumeAuthAttempt("signup", `ip-${i}`, "same@example.test", limiter), true);
  assert.equal(consumeAuthAttempt("signup", "another-ip", "SAME@example.test", limiter), false);
  for (let i = 0; i < 8; i++) assert.equal(consumeAuthAttempt("signup", "shared-ip", `${i}@example.test`, limiter), true);
  assert.equal(consumeAuthAttempt("signup", "shared-ip", "new@example.test", limiter), false);
  clock += 900001;
  assert.equal(consumeAuthAttempt("signup", "shared-ip", "new@example.test", limiter), true);
});

test("Turnstile : validation serveur obligatoire, contrôle domaine/action, échec fermé sur panne", async () => {
  const response = (body: unknown) => (async () => Response.json(body)) as typeof fetch;
  const valid = { success: true, hostname: "real3drender.com", action: "signup" };
  assert.equal(await verifyTurnstile("proof", "signup", config, "real3drender.com", response(valid)), true);
  for (const body of [{ ...valid, success: false }, { ...valid, hostname: "attacker.test" }, { ...valid, action: "login" }]) assert.equal(await verifyTurnstile("proof", "signup", config, "real3drender.com", response(body)), false);
  assert.equal(await verifyTurnstile("", "signup", config, "real3drender.com", response(valid)), false);
  assert.equal(await verifyTurnstile("proof", "signup", config, "real3drender.com", (async () => { throw new Error("offline"); }) as typeof fetch), false);
});

test("secrets Google/Turnstile : stockage chiffré, fichier privé, altération et mauvais secret refusés", async t => {
  const { dir } = await fixture(t), path = join(dir, "settings.enc");
  const store = createAuthSecurityStore(path, () => secret);
  store.save(config);
  assert.deepEqual(store.read(), config);
  const raw = await readFile(path, "utf8");
  assert.ok(!raw.includes(config.googleClientSecret)); assert.ok(!raw.includes(config.turnstileSecretKey));
  assert.equal((await stat(path)).mode & 0o777, 0o600);
  assert.throws(() => createAuthSecurityStore(path, () => `${secret}-wrong`).read());
  assert.throws(() => store.save({ ...config, googleClientSecret: "" }));
  const sealed = seal({ sub: "test-sub" }, secret, "google-identity");
  assert.equal(unseal(sealed, secret, "oauth-state"), null);
  assert.equal(unseal(`${sealed}x`, secret, "google-identity"), null);
});

test("Google : state et PKCE indépendants, aucun secret dans l’URL d’autorisation", () => {
  const tx = createGoogleTransaction(); const url = new URL(googleAuthorizationUrl(config, tx));
  assert.equal(url.origin, "https://accounts.google.com"); assert.equal(url.searchParams.get("code_challenge_method"), "S256");
  assert.equal(url.searchParams.get("scope"), "openid email profile");
  assert.ok(!url.toString().includes(config.googleClientSecret)); assert.ok(!url.toString().includes(tx.verifier));
  assert.equal(validGoogleTransaction(tx, tx.state), true);
  assert.equal(validGoogleTransaction(tx, "wrong"), false); assert.equal(validGoogleTransaction(tx, tx.state, tx.expires + 1), false);
});

test("Google : signature, issuer, audience, nonce et email vérifié contrôlés avant toute authentification", async () => {
  const pair = await generateKeyPair("RS256"), jwk = await exportJWK(pair.publicKey);
  const keys = createLocalJWKSet({ keys: [{ ...jwk, alg: "RS256", kid: "test-key" }] });
  const token = (claims: Record<string, unknown> = {}) => new SignJWT({ sub: "google-sub", nonce: "nonce", email: "client@example.test", email_verified: true, given_name: "Élodie", family_name: "Client", ...claims }).setProtectedHeader({ alg: "RS256", kid: "test-key" }).setIssuedAt().setExpirationTime("5m").setIssuer("https://accounts.google.com").setAudience(config.googleClientId).sign(pair.privateKey);
  assert.equal((await verifyGoogleIdToken(await token(), config.googleClientId, "nonce", keys)).sub, "google-sub");
  await assert.rejects(() => verifyGoogleIdToken("forged.jwt.token", config.googleClientId, "nonce", keys));
  await assert.rejects(async () => verifyGoogleIdToken(await token(), "other-client", "nonce", keys));
  await assert.rejects(async () => verifyGoogleIdToken(await token(), config.googleClientId, "wrong-nonce", keys));
  await assert.rejects(async () => verifyGoogleIdToken(await token({ email_verified: false }), config.googleClientId, "nonce", keys));
});

test("Google : aucun rattachement automatique par email, comptes suspendus refusés, identité stable, aucun rôle accordé", async t => {
  const { users } = await fixture(t), profile = registrationProfile(form())!;
  const identity = { sub: "google-sub-123", email: "client@example.test", firstName: "Client", lastName: "Test", expires: Date.now() + 10000 };
  const passwordAccount = await users.register(identity.email, "password-test", profile); assert.ok(passwordAccount.ok);
  assert.equal((await resolveGoogleAccount(identity, users)).kind, "link-required");
  assert.equal(await users.linkGoogle(passwordAccount.userId, identity.email, identity.sub), false);
  const token = await users.createEmailVerificationToken(passwordAccount.userId, secret); assert.ok(token);
  await users.confirmEmailVerification(token, secret);
  assert.equal(await users.linkGoogle(passwordAccount.userId, "other@example.test", identity.sub), false);
  assert.equal(await users.linkGoogle(passwordAccount.userId, identity.email, identity.sub), true);
  assert.equal((await resolveGoogleAccount({ ...identity, email: "changed-google-email@example.test" }, users)).kind, "login");
  assert.equal((await users.getAccount(passwordAccount.userId))?.role, null);
  await users.setSuspended(passwordAccount.userId, true);
  assert.equal((await resolveGoogleAccount(identity, users)).kind, "denied");
});

test("Google : inscription concurrente unique, email vérifié, aucun mot de passe exploitable, suppression nettoie l’identité", async t => {
  const { users } = await fixture(t), profile = registrationProfile(form())!;
  const outcomes = await Promise.all([users.register("a@example.test", "random-password", profile, "sub-one"), users.register("b@example.test", "random-password", profile, "sub-one")]);
  assert.equal(outcomes.filter(o => o.ok).length, 1);
  const winner = outcomes.find(o => o.ok)!; assert.ok(winner.ok);
  assert.equal(await users.isEmailVerified(winner.userId), true);
  assert.equal(await users.verify(winner.email, "random-password"), null);
  await users.deleteUser(winner.userId);
  assert.equal(await users.findByGoogleSubject("sub-one"), null);
  assert.equal((await users.register(winner.email, "random-password", profile, "sub-one")).ok, true);
});


test("email plateforme : clé admin prioritaire, expéditeur conservé, désactivation respectée", async () => {
  const env = { EMAIL_PROVIDER: "resend", RESEND_API_KEY: "environment-key", EMAIL_FROM: "mail@example.test" };
  const resolved = platformEmailEnvironment(env, true, { provider: "resend", apiKey: "platform-key" });
  assert.equal(resolved.RESEND_API_KEY, "platform-key");
  assert.equal(resolved.EMAIL_FROM, "mail@example.test");
  assert.equal(platformEmailEnvironment(env, true, null).RESEND_API_KEY, "environment-key");
  const disabled = platformEmailEnvironment(env, false, { provider: "resend", apiKey: "platform-key" });
  let calls = 0;
  const sender = createEmailSender(disabled, (async () => { calls++; return Response.json({ id: "fake" }); }) as typeof fetch);
  assert.equal((await sender.send({ to: "client@example.test", template: "verify-email", actionUrl: "https://example.test" })).ok, false);
  assert.equal(calls, 0);
});
