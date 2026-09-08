import assert from "node:assert/strict";
import test from "node:test";
import { createActionToken, signActionToken, verifyActionToken, hashActionToken, hashesEqual, type ActionTokenPayload } from "../src/lib/auth/action-token.ts";

const SECRET = "test-secret-does-not-leave-this-process";

test("createActionToken puis verifyActionToken retrouve le payload d'origine pour le bon purpose", () => {
  const token = createActionToken("user-1", "verify-email", 60_000, SECRET, 1000);
  const payload = verifyActionToken(token, SECRET, "verify-email");
  assert.deepEqual(payload, { userId: "user-1", purpose: "verify-email", nonce: payload?.nonce, issuedAt: 1000, expiresAt: 61_000 });
});

test("verifyActionToken n'effectue aucune vérification d'expiration : un jeton expiré reste vérifiable par signature", () => {
  const token = createActionToken("user-1", "reset-password", 1000, SECRET, 0);
  const payload = verifyActionToken(token, SECRET, "reset-password");
  assert.notEqual(payload, null);
  assert.equal(payload?.expiresAt, 1000);
});

test("verifyActionToken refuse un purpose différent de celui signé (non rejouable entre les deux flux)", () => {
  const token = createActionToken("user-1", "verify-email", 60_000, SECRET, 0);
  assert.equal(verifyActionToken(token, SECRET, "reset-password"), null);
});

test("verifyActionToken refuse une signature falsifiée", () => {
  const token = createActionToken("user-1", "verify-email", 60_000, SECRET, 0);
  const [body] = token.split(".");
  assert.equal(verifyActionToken(`${body}.${"a".repeat(43)}`, SECRET, "verify-email"), null);
});

test("verifyActionToken refuse un secret différent de celui de signature", () => {
  const token = createActionToken("user-1", "verify-email", 60_000, SECRET, 0);
  assert.equal(verifyActionToken(token, "un-autre-secret", "verify-email"), null);
});

test("verifyActionToken refuse un jeton malformé sans lever d'exception", () => {
  assert.equal(verifyActionToken("pas-un-jeton", SECRET, "verify-email"), null);
  assert.equal(verifyActionToken("", SECRET, "verify-email"), null);
});

test("verifyActionToken refuse un corps valablement signé mais dont la forme n'est pas un payload de jeton d'action", () => {
  const token = signActionToken({ foo: "bar" } as unknown as ActionTokenPayload, SECRET);
  assert.equal(verifyActionToken(token, SECRET, "verify-email"), null);
});

test("hashActionToken est déterministe et ne retrouve jamais le jeton en clair", () => {
  const token = createActionToken("user-1", "verify-email", 60_000, SECRET, 0);
  const hash = hashActionToken(token);
  assert.equal(hash, hashActionToken(token));
  assert.equal(hash.includes(token), false);
});

test("hashesEqual accepte deux hachages identiques et refuse deux hachages différents, sans lever d'exception sur une entrée malformée", () => {
  const hashA = hashActionToken("token-a");
  const hashB = hashActionToken("token-b");
  assert.equal(hashesEqual(hashA, hashA), true);
  assert.equal(hashesEqual(hashA, hashB), false);
  assert.equal(hashesEqual("", ""), false);
  assert.equal(hashesEqual("pas-hex-valide", hashA), false);
});
