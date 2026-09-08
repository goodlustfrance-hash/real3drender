import assert from "node:assert/strict";
import test from "node:test";
import { isSessionValid } from "../src/lib/auth/route-guard.ts";
import { signSessionToken } from "../src/lib/auth/session-token.ts";

// Logique de protection des routes privées (/dashboard, /parametres, /projets — voir
// src/middleware.ts, qui appelle exactement isSessionValid) — testée ici en Node nu, next/server
// n'étant pas résolvable hors du bundler Next.js (même principe que les *-handler.ts séparés de
// leur route.ts).
const SECRET = "test-secret-does-not-leave-this-process";

function validToken(secret = SECRET): string {
  return signSessionToken({ userId: "user-1", email: "user@example.com", issuedAt: Date.now(), expiresAt: Date.now() + 60_000 }, secret);
}

test("isSessionValid : accepte un jeton de session valide avec le bon secret", () => {
  assert.equal(isSessionValid(validToken(), SECRET), true);
});

test("isSessionValid : refuse l'absence de jeton (route privée sans cookie de session)", () => {
  assert.equal(isSessionValid(undefined, SECRET), false);
});

test("isSessionValid : refuse l'absence de AUTH_SESSION_SECRET côté serveur, même avec un jeton présent", () => {
  assert.equal(isSessionValid(validToken(), undefined), false);
});

test("isSessionValid : refuse un jeton expiré", () => {
  const expired = signSessionToken({ userId: "user-1", email: "user@example.com", issuedAt: 0, expiresAt: 1 }, SECRET);
  assert.equal(isSessionValid(expired, SECRET), false);
});

test("isSessionValid : refuse un jeton signé avec un autre secret", () => {
  assert.equal(isSessionValid(validToken("un-autre-secret"), SECRET), false);
});

test("isSessionValid : refuse un jeton falsifié/malformé, sans jamais lever d'exception", () => {
  assert.equal(isSessionValid("pas-un-jeton-valide", SECRET), false);
  assert.equal(isSessionValid("", SECRET), false);
});
