import assert from "node:assert/strict";
import test from "node:test";
import { createEmailSender, isEmailProviderConfigured } from "../src/lib/email/email-sender.ts";

test("createEmailSender sans EMAIL_PROVIDER renvoie un échec propre, jamais un succès simulé", async () => {
  const sender = createEmailSender({});
  const result = await sender.send({ to: "user@example.com", template: "verify-email", actionUrl: "https://real3drender.com/verifier-email?token=secret-token-value" });
  assert.equal(result.ok, false);
  assert.equal(result.reason, "NO_PROVIDER_CONFIGURED");
});

test("createEmailSender ne journalise jamais le lien/token de l'email, seulement le type de gabarit", async () => {
  const originalWarn = console.warn;
  const logged: string[] = [];
  console.warn = (...args: unknown[]) => { logged.push(args.map(String).join(" ")); };
  try {
    const sender = createEmailSender({});
    await sender.send({ to: "user@example.com", template: "password-reset", actionUrl: "https://real3drender.com/reinitialiser-mot-de-passe?token=ultra-secret-token" });
  } finally {
    console.warn = originalWarn;
  }
  const combined = logged.join(" ");
  assert.equal(combined.includes("ultra-secret-token"), false);
  assert.equal(combined.includes("user@example.com"), false);
  assert.equal(combined.includes("password-reset"), true);
});

test("createEmailSender avec EMAIL_PROVIDER=resend mais sans RESEND_API_KEY/EMAIL_FROM échoue proprement (MISSING_CONFIG), jamais un faux succès, aucun appel réseau", async () => {
  let fetchCalls = 0;
  const fakeFetch = (async () => { fetchCalls += 1; throw new Error("ne doit jamais être appelé"); }) as unknown as typeof fetch;
  const sender = createEmailSender({ EMAIL_PROVIDER: "resend" }, fakeFetch);
  const result = await sender.send({ to: "user@example.com", template: "verify-email", actionUrl: "https://real3drender.com/verifier-email?token=x" });
  assert.deepEqual(result, { ok: false, reason: "MISSING_CONFIG" });
  assert.equal(fetchCalls, 0);
});

test("createEmailSender EMAIL_PROVIDER inconnu (ni resend ni absent) échoue proprement, jamais un faux succès", async () => {
  const sender = createEmailSender({ EMAIL_PROVIDER: "sendgrid" });
  const result = await sender.send({ to: "user@example.com", template: "verify-email", actionUrl: "https://real3drender.com/verifier-email?token=x" });
  assert.equal(result.ok, false);
});

test("isEmailProviderConfigured reflète honnêtement l'état réel (utilisé par /mot-de-passe-oublie pour son disclaimer)", () => {
  assert.equal(isEmailProviderConfigured({}), false);
  assert.equal(isEmailProviderConfigured({ EMAIL_PROVIDER: "resend" }), false);
  assert.equal(isEmailProviderConfigured({ EMAIL_PROVIDER: "resend", RESEND_API_KEY: "re_x" }), false);
  assert.equal(isEmailProviderConfigured({ EMAIL_PROVIDER: "resend", RESEND_API_KEY: "re_x", EMAIL_FROM: "no-reply@real3drender.com" }), true);
});

// --- Resend (implémentation réelle, appel réseau TOUJOURS remplacé par un faux fetch) -----------

const RESEND_ENV = { EMAIL_PROVIDER: "resend", RESEND_API_KEY: "re_test_key", EMAIL_FROM: "no-reply@real3drender.com" };

function fakeFetchReturning(status: number, ok = status >= 200 && status < 300, jsonBody: unknown = { id: "re_123456789" }): { fetchImpl: typeof fetch; calls: Array<{ url: string; init: RequestInit }> } {
  const calls: Array<{ url: string; init: RequestInit }> = [];
  const fetchImpl = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return { ok, status, json: async () => jsonBody } as unknown as Response;
  }) as unknown as typeof fetch;
  return { fetchImpl, calls };
}

test("Resend : succès (2xx) renvoie ok:true, appelle bien l'API Resend avec le bon en-tête d'autorisation", async () => {
  const { fetchImpl, calls } = fakeFetchReturning(200);
  const sender = createEmailSender(RESEND_ENV, fetchImpl);
  const result = await sender.send({ to: "user@example.com", template: "verify-email", actionUrl: "https://real3drender.com/verifier-email?token=abc" });
  assert.deepEqual(result, { ok: true });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "https://api.resend.com/emails");
  assert.equal((calls[0].init.headers as Record<string, string>).Authorization, "Bearer re_test_key");
  const body = JSON.parse(calls[0].init.body as string);
  assert.equal(body.from, "no-reply@real3drender.com");
  assert.equal(body.to, "user@example.com");
  assert.equal(typeof body.html, "string");
  assert.equal(typeof body.text, "string");
  assert.match(body.html, /token=abc/);
});

test("Resend : le lien envoyé dans le HTML et le texte brut pointe toujours vers real3drender.com", async () => {
  const { fetchImpl, calls } = fakeFetchReturning(200);
  const sender = createEmailSender(RESEND_ENV, fetchImpl);
  await sender.send({ to: "user@example.com", template: "password-reset", actionUrl: "https://real3drender.com/reinitialiser-mot-de-passe?token=abc" });
  const body = JSON.parse(calls[0].init.body as string);
  assert.match(body.html, /href="https:\/\/real3drender\.com\/reinitialiser-mot-de-passe\?token=abc"/);
  assert.match(body.text, /https:\/\/real3drender\.com\/reinitialiser-mot-de-passe\?token=abc/);
});

test("Resend : réponse 2xx dont le corps n'a pas la forme attendue (pas d'id) renvoie INVALID_RESPONSE, jamais un succès présumé", async () => {
  const { fetchImpl } = fakeFetchReturning(200, true, { unexpected: "shape" });
  const sender = createEmailSender(RESEND_ENV, fetchImpl);
  const result = await sender.send({ to: "user@example.com", template: "verify-email", actionUrl: "https://real3drender.com/verifier-email?token=abc" });
  assert.deepEqual(result, { ok: false, reason: "INVALID_RESPONSE" });
});

test("Resend : réponse 2xx dont le corps n'est pas du JSON valide renvoie INVALID_RESPONSE sans lever d'exception", async () => {
  const fetchImpl = (async () => ({ ok: true, status: 200, json: async () => { throw new SyntaxError("Unexpected token < in JSON"); } })) as unknown as typeof fetch;
  const sender = createEmailSender(RESEND_ENV, fetchImpl);
  const result = await sender.send({ to: "user@example.com", template: "verify-email", actionUrl: "https://real3drender.com/verifier-email?token=abc" });
  assert.deepEqual(result, { ok: false, reason: "INVALID_RESPONSE" });
});

test("Resend : réponse 429 renvoie RATE_LIMITED, sans lever d'exception", async () => {
  const { fetchImpl } = fakeFetchReturning(429, false);
  const sender = createEmailSender(RESEND_ENV, fetchImpl);
  const result = await sender.send({ to: "user@example.com", template: "password-reset", actionUrl: "https://real3drender.com/reinitialiser-mot-de-passe?token=abc" });
  assert.deepEqual(result, { ok: false, reason: "RATE_LIMITED" });
});

test("Resend : réponse 500 renvoie PROVIDER_ERROR", async () => {
  const { fetchImpl } = fakeFetchReturning(500, false);
  const sender = createEmailSender(RESEND_ENV, fetchImpl);
  const result = await sender.send({ to: "user@example.com", template: "verify-email", actionUrl: "https://real3drender.com/verifier-email?token=abc" });
  assert.deepEqual(result, { ok: false, reason: "PROVIDER_ERROR" });
});

test("Resend : réponse 400 (refus, ex. adresse invalide) renvoie PROVIDER_ERROR sans lever d'exception", async () => {
  const { fetchImpl } = fakeFetchReturning(400, false);
  const sender = createEmailSender(RESEND_ENV, fetchImpl);
  const result = await sender.send({ to: "pas-un-email", template: "verify-email", actionUrl: "https://real3drender.com/verifier-email?token=abc" });
  assert.deepEqual(result, { ok: false, reason: "PROVIDER_ERROR" });
});

test("Resend : timeout (AbortError) renvoie TIMEOUT", async () => {
  const fetchImpl = (async () => {
    const error = new Error("aborted");
    error.name = "AbortError";
    throw error;
  }) as unknown as typeof fetch;
  const sender = createEmailSender(RESEND_ENV, fetchImpl);
  const result = await sender.send({ to: "user@example.com", template: "verify-email", actionUrl: "https://real3drender.com/verifier-email?token=abc" });
  assert.deepEqual(result, { ok: false, reason: "TIMEOUT" });
});

test("Resend : erreur réseau générique renvoie NETWORK_ERROR", async () => {
  const fetchImpl = (async () => { throw new Error("getaddrinfo ENOTFOUND api.resend.com"); }) as unknown as typeof fetch;
  const sender = createEmailSender(RESEND_ENV, fetchImpl);
  const result = await sender.send({ to: "user@example.com", template: "verify-email", actionUrl: "https://real3drender.com/verifier-email?token=abc" });
  assert.deepEqual(result, { ok: false, reason: "NETWORK_ERROR" });
});

test("Resend : aucun cas (succès, 429, 5xx, réponse invalide, timeout, erreur réseau) ne journalise le token/lien complet, la clé API ou l'adresse du destinataire", async () => {
  const cases: Array<() => typeof fetch> = [
    () => fakeFetchReturning(200).fetchImpl,
    () => fakeFetchReturning(429, false).fetchImpl,
    () => fakeFetchReturning(500, false).fetchImpl,
    () => fakeFetchReturning(200, true, { unexpected: "shape" }).fetchImpl,
    () => (async () => { const e = new Error("aborted"); e.name = "AbortError"; throw e; }) as unknown as typeof fetch,
    () => (async () => { throw new Error("network down"); }) as unknown as typeof fetch,
  ];
  const originalWarn = console.warn;
  const logged: string[] = [];
  console.warn = (...args: unknown[]) => logged.push(args.map(String).join(" "));
  try {
    for (const makeFetch of cases) {
      const sender = createEmailSender(RESEND_ENV, makeFetch());
      await sender.send({ to: "secret-recipient@example.com", template: "password-reset", actionUrl: "https://real3drender.com/reinitialiser-mot-de-passe?token=ultra-secret-token-value" });
    }
  } finally {
    console.warn = originalWarn;
  }
  const combined = logged.join(" ");
  assert.equal(combined.includes("ultra-secret-token-value"), false);
  assert.equal(combined.includes("secret-recipient@example.com"), false);
  assert.equal(combined.includes(RESEND_ENV.RESEND_API_KEY), false);
});

// Logo des emails (étape "REFONTE VISUELLE", point 14) : un client de messagerie n'a aucune notion
// du domaine de l'application, et l'email peut être relu longtemps après son envoi — l'URL doit
// donc être ABSOLUE et pointer vers la production, jamais relative ni dérivée d'APP_URL (qui vaut
// localhost en développement).
test("chaque email HTML porte le logo Real3DRender en URL absolue de production", async () => {
  const captured: Array<Record<string, unknown>> = [];
  const fetchImpl = (async (_url: string, init: { body: string }) => {
    captured.push(JSON.parse(init.body) as Record<string, unknown>);
    return { ok: true, status: 200, json: async () => ({ id: "msg" }) };
  }) as unknown as typeof fetch;
  const sender = createEmailSender(RESEND_ENV, fetchImpl);
  await sender.send({ to: "a@example.com", template: "verify-email", actionUrl: "https://real3drender.com/verifier-email?token=t" });
  await sender.send({ to: "a@example.com", template: "password-reset", actionUrl: "https://real3drender.com/reinitialiser-mot-de-passe?token=t" });
  await sender.send({ to: "a@example.com", template: "contact-confirmation", contact: { name: "Alice", email: "a@example.com", subject: "general", message: "Bonjour" } });

  assert.equal(captured.length, 3);
  for (const payload of captured) {
    const html = String(payload.html);
    assert.ok(html.includes("https://real3drender.com/brand/real3drender-logo-v3-transparent.png"), "logo absent ou URL non absolue");
    assert.equal(html.includes('src="/brand'), false, "une URL relative serait cassée chez le destinataire");
    // Ratio préservé : une largeur seule + height:auto — jamais une hauteur imposée qui écraserait
    // le lockup 2172 × 724.
    assert.ok(html.includes("height:auto"), "hauteur non automatique : le logo pourrait être déformé");
    assert.equal(/<img[^>]*real3drender-logo-v3-transparent[^>]*height="\d/.test(html), false, "hauteur en dur sur le logo");
  }
});
