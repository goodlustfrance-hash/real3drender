import assert from "node:assert/strict";
import test from "node:test";
import { createContactHandler, CONTACT_RATE_LIMIT } from "../src/lib/contact/contact-handler.ts";
import { createRateLimiter } from "../src/lib/ai-guard/rate-limiter.ts";
import type { EmailSender, EmailMessage } from "../src/lib/email/email-sender.ts";

const CONTACT_ADDRESS = "contact@real3drender.com";

function fakeSender(): { sender: EmailSender; sent: EmailMessage[] } {
  const sent: EmailMessage[] = [];
  return { sender: { async send(message) { sent.push(message); return { ok: true }; } }, sent };
}

function request(body: unknown, headers: Record<string, string> = { "x-forwarded-for": "203.0.113.7" }): Request {
  return new Request("http://localhost/api/contact", { method: "POST", headers, body: JSON.stringify(body) });
}

const VALID_BODY = { name: "Alice Dupont", email: "alice@example.com", subject: "general", message: "Bonjour, j'ai une question sur Real3DRender." };

test("message valide : 200 sent:true, envoyé à contact@real3drender.com ET une confirmation à l'expéditeur", async () => {
  const { sender, sent } = fakeSender();
  const handler = createContactHandler({ rateLimit: createRateLimiter().rateLimit, sender, contactAddress: CONTACT_ADDRESS });
  const response = await handler(request(VALID_BODY));
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { sent: true });
  assert.equal(sent.length, 2);
  assert.equal(sent[0].to, CONTACT_ADDRESS);
  assert.equal(sent[0].template, "contact-message");
  assert.equal(sent[1].to, "alice@example.com");
  assert.equal(sent[1].template, "contact-confirmation");
});

test("email invalide : 400 INVALID_EMAIL, aucun email envoyé", async () => {
  const { sender, sent } = fakeSender();
  const handler = createContactHandler({ rateLimit: createRateLimiter().rateLimit, sender, contactAddress: CONTACT_ADDRESS });
  const response = await handler(request({ ...VALID_BODY, email: "pas-un-email" }));
  assert.equal(response.status, 400);
  assert.equal((await response.json()).code, "INVALID_EMAIL");
  assert.equal(sent.length, 0);
});

test("message vide : 400 INVALID_MESSAGE, aucun email envoyé", async () => {
  const { sender, sent } = fakeSender();
  const handler = createContactHandler({ rateLimit: createRateLimiter().rateLimit, sender, contactAddress: CONTACT_ADDRESS });
  const response = await handler(request({ ...VALID_BODY, message: "" }));
  assert.equal(response.status, 400);
  assert.equal((await response.json()).code, "INVALID_MESSAGE");
  assert.equal(sent.length, 0);
});

test("message trop court (< 10 caractères) : 400 INVALID_MESSAGE", async () => {
  const { sender } = fakeSender();
  const handler = createContactHandler({ rateLimit: createRateLimiter().rateLimit, sender, contactAddress: CONTACT_ADDRESS });
  const response = await handler(request({ ...VALID_BODY, message: "court" }));
  assert.equal(response.status, 400);
});

test("nom manquant : 400 INVALID_NAME", async () => {
  const { sender } = fakeSender();
  const handler = createContactHandler({ rateLimit: createRateLimiter().rateLimit, sender, contactAddress: CONTACT_ADDRESS });
  const response = await handler(request({ ...VALID_BODY, name: "" }));
  assert.equal(response.status, 400);
  assert.equal((await response.json()).code, "INVALID_NAME");
});

test("sujet invalide/inconnu : 400 INVALID_SUBJECT", async () => {
  const { sender } = fakeSender();
  const handler = createContactHandler({ rateLimit: createRateLimiter().rateLimit, sender, contactAddress: CONTACT_ADDRESS });
  const response = await handler(request({ ...VALID_BODY, subject: "n-importe-quoi" }));
  assert.equal(response.status, 400);
  assert.equal((await response.json()).code, "INVALID_SUBJECT");
});

test("honeypot rempli (bot) : 200 sent:true en apparence, mais AUCUN email n'est réellement envoyé", async () => {
  const { sender, sent } = fakeSender();
  const handler = createContactHandler({ rateLimit: createRateLimiter().rateLimit, sender, contactAddress: CONTACT_ADDRESS });
  const response = await handler(request({ ...VALID_BODY, website: "http://spam.example.com" }));
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { sent: true });
  assert.equal(sent.length, 0);
});

test(`rate limit : au-delà de ${CONTACT_RATE_LIMIT} messages/heure pour la même IP, 429 RATE_LIMITED`, async () => {
  const { sender } = fakeSender();
  const limiter = createRateLimiter();
  const handler = createContactHandler({ rateLimit: limiter.rateLimit, sender, contactAddress: CONTACT_ADDRESS });
  let lastStatus = 0;
  for (let i = 0; i < CONTACT_RATE_LIMIT + 1; i += 1) {
    const response = await handler(request(VALID_BODY));
    lastStatus = response.status;
  }
  assert.equal(lastStatus, 429);
});

test("rate limit : deux IP différentes ont chacune leur propre quota", async () => {
  const { sender } = fakeSender();
  const limiter = createRateLimiter();
  const handler = createContactHandler({ rateLimit: limiter.rateLimit, sender, contactAddress: CONTACT_ADDRESS });
  for (let i = 0; i < CONTACT_RATE_LIMIT; i += 1) await handler(request(VALID_BODY, { "x-forwarded-for": "203.0.113.7" }));
  const responseOtherIp = await handler(request(VALID_BODY, { "x-forwarded-for": "198.51.100.9" }));
  assert.equal(responseOtherIp.status, 200);
});

test("échec réel d'envoi (provider indisponible) : 502 SEND_FAILED, jamais un faux succès", async () => {
  const sender: EmailSender = { async send() { return { ok: false, reason: "PROVIDER_ERROR" }; } };
  const handler = createContactHandler({ rateLimit: createRateLimiter().rateLimit, sender, contactAddress: CONTACT_ADDRESS });
  const response = await handler(request(VALID_BODY));
  assert.equal(response.status, 502);
  assert.equal((await response.json()).code, "SEND_FAILED");
});

test("l'échec de la confirmation à l'expéditeur ne fait jamais échouer la réponse (le message principal est déjà parti)", async () => {
  let calls = 0;
  const sender: EmailSender = {
    async send(message) {
      calls += 1;
      if (message.template === "contact-confirmation") throw new Error("boom");
      return { ok: true };
    },
  };
  const handler = createContactHandler({ rateLimit: createRateLimiter().rateLimit, sender, contactAddress: CONTACT_ADDRESS });
  const response = await handler(request(VALID_BODY));
  assert.equal(response.status, 200);
  assert.equal(calls, 2);
});

test("aucun contenu sensible (email, message) n'est journalisé, quelle que soit l'issue", async () => {
  const originalWarn = console.warn;
  const logged: string[] = [];
  console.warn = (...args: unknown[]) => logged.push(args.map(String).join(" "));
  try {
    const { sender } = fakeSender();
    const handler = createContactHandler({ rateLimit: createRateLimiter().rateLimit, sender, contactAddress: CONTACT_ADDRESS });
    await handler(request({ ...VALID_BODY, message: "Contenu confidentiel très spécifique 12345" }));
  } finally {
    console.warn = originalWarn;
  }
  const combined = logged.join(" ");
  assert.equal(combined.includes("alice@example.com"), false);
  assert.equal(combined.includes("Contenu confidentiel très spécifique 12345"), false);
});
