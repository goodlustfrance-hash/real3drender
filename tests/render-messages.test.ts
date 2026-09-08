import assert from "node:assert/strict";
import test from "node:test";
import { messageForRenderResponse } from "../src/lib/render/render-messages.ts";

// L'UI ne doit recevoir que des messages métier sûrs : jamais un nom de fournisseur, un code
// technique brut ou un statut HTTP dans le texte affiché au particulier (étape
// "ImageRenderProvider", point 8).

const UNSAFE_SUBSTRINGS = ["openrouter", "openai", "gemini", "nano banana", "flux", "502", "503", "504", "RENDER_PROVIDER_FAILED", "RENDER_PROVIDER_TIMEOUT", "RENDER_INVALID_RESULT", "RENDER_PROVIDER_NOT_CONFIGURED"];

function assertSafe(message: string) {
  const lower = message.toLowerCase();
  for (const unsafe of UNSAFE_SUBSTRINGS) assert.equal(lower.includes(unsafe.toLowerCase()), false, `message contient un détail interne : "${unsafe}" dans "${message}"`);
}

test("401 -> message d'authentification, jamais le code", () => { assertSafe(messageForRenderResponse(401, "UNAUTHENTICATED")); });
test("429 -> message de quota, jamais le code", () => { assertSafe(messageForRenderResponse(429, "RATE_LIMITED")); });
test("PROJECT_NOT_FOUND -> message dédié", () => { const message = messageForRenderResponse(404, "PROJECT_NOT_FOUND"); assert.equal(message, "Projet introuvable."); });
test("PROJECT_HAS_NO_PLAN -> message dédié", () => { assert.equal(messageForRenderResponse(400, "PROJECT_HAS_NO_PLAN"), "Ce projet n'a pas encore de plan analysé à mettre en scène."); });

test("tout code d'échec provider (configuration, invalide, timeout, échec) retombe sur le même message générique, jamais le code ni le fournisseur", () => {
  const codes = ["RENDER_PROVIDER_NOT_CONFIGURED", "RENDER_INVALID_INPUT", "RENDER_INVALID_RESULT", "RENDER_PROVIDER_FAILED", "RENDER_PROVIDER_TIMEOUT", undefined];
  const messages = codes.map((code) => messageForRenderResponse(502, code));
  for (const message of messages) assertSafe(message);
  // Même message pour tous ces cas : le particulier ne doit pas pouvoir distinguer la cause interne.
  assert.equal(new Set(messages).size, 1);
});

test("un statut serveur inattendu (>= 500) sans code connu retombe aussi sur le message générique", () => {
  assertSafe(messageForRenderResponse(500, "UNKNOWN_ERROR"));
  assertSafe(messageForRenderResponse(0, undefined));
});
