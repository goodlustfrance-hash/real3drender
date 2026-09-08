import assert from "node:assert/strict";
import test from "node:test";
import { createProviderConfigListHandler, createProviderConfigSetHandler, createProviderConfigClearHandler, createProviderConfigTestHandler } from "../src/lib/admin/provider-config-handler.ts";
import { AuthError, ForbiddenError } from "../src/lib/auth/errors.ts";
import type { AuthenticatedUser } from "../src/lib/auth/users.ts";
import type { ProviderCapability, ProviderConfigStatus, ProviderAuditEntry } from "../src/lib/ai-guard/provider-config-store.ts";

const ADMIN: AuthenticatedUser = { userId: "admin-1", email: "admin@example.com" };
const asAdmin = async () => ADMIN;
const unauthenticated = async () => { throw new AuthError(); };
const notAdmin = async () => { throw new ForbiddenError(); };

function fakeStore() {
  const platform = new Map<ProviderCapability, { provider: string; apiKey: string; actor: string }>();
  const personal = new Map<string, { provider: string; apiKey: string }>();
  const auditLog: ProviderAuditEntry[] = [];
  return {
    platform, personal, auditLog,
    getStatuses: (userId: string): ProviderConfigStatus[] => (["plan-analysis", "image-render", "photo-redesign", "design-suggestion", "video-generation", "email"] as ProviderCapability[]).map((capability) => ({
      capability,
      platform: platform.has(capability) ? { configured: true, provider: platform.get(capability)!.provider, maskedKey: "••••test" } : { configured: false },
      personal: personal.has(`${userId}:${capability}`) ? { configured: true, provider: personal.get(`${userId}:${capability}`)!.provider, maskedKey: "••••test" } : { configured: false },
    })),
    listAudit: (limit = 50) => auditLog.slice(0, limit),
    setPlatform: (capability: ProviderCapability, provider: string, apiKey: string, actor: string) => { platform.set(capability, { provider, apiKey, actor }); auditLog.unshift({ id: "a", scope: "platform", capability, action: "set", provider, actor, at: new Date().toISOString() }); },
    clearPlatform: (capability: ProviderCapability, actor: string) => { platform.delete(capability); auditLog.unshift({ id: "a", scope: "platform", capability, action: "clear", actor, at: new Date().toISOString() }); },
    setPersonal: (userId: string, capability: ProviderCapability, provider: string, apiKey: string) => { personal.set(`${userId}:${capability}`, { provider, apiKey }); },
    clearPersonal: (userId: string, capability: ProviderCapability) => { personal.delete(`${userId}:${capability}`); },
    testConnection: async (_provider: string, apiKey: string) => (apiKey === "sk-valid" ? { ok: true, message: "Connexion réussie." } : { ok: false, message: "Clé refusée." }),
  };
}

function context(capability?: string) { return { params: Promise.resolve({ capability: capability ?? "image-render" }) }; }
function putRequest(body: unknown) { return new Request("http://localhost", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }); }

test("GET : 401 sans authentification, 403 pour un utilisateur non-admin", async () => {
  const store = fakeStore();
  const handlerUnauth = createProviderConfigListHandler({ requireAdmin: unauthenticated, getStatuses: store.getStatuses, listAudit: store.listAudit });
  assert.equal((await handlerUnauth()).status, 401);
  const handlerForbidden = createProviderConfigListHandler({ requireAdmin: notAdmin, getStatuses: store.getStatuses, listAudit: store.listAudit });
  assert.equal((await handlerForbidden()).status, 403);
});

test("GET : renvoie le statut des 6 capacités connues, jamais de clé en clair dans la réponse HTTP", async () => {
  const store = fakeStore();
  store.setPlatform("image-render", "openrouter", "sk-secrete-jamais-exposee", "admin-1");
  const handler = createProviderConfigListHandler({ requireAdmin: asAdmin, getStatuses: store.getStatuses, listAudit: store.listAudit });
  const response = await handler();
  const payload = await response.json() as { statuses: ProviderConfigStatus[] };
  assert.equal(payload.statuses.length, 6);
  const entry = payload.statuses.find((item) => item.capability === "image-render")!;
  assert.equal(entry.platform.configured, true);
  assert.equal(JSON.stringify(payload).includes("sk-secrete-jamais-exposee"), false);
});

test("PUT : enregistre une config plateforme (scope par défaut), rejette un provider inconnu ou une clé vide", async () => {
  const store = fakeStore();
  const handler = createProviderConfigSetHandler({ requireAdmin: asAdmin, setPlatform: store.setPlatform, setPersonal: store.setPersonal });
  const ok = await handler(putRequest({ provider: "openrouter", apiKey: "sk-test-123" }), context("image-render"));
  assert.equal(ok.status, 200);
  assert.equal(store.platform.get("image-render")?.apiKey, "sk-test-123");

  const badProvider = await handler(putRequest({ provider: "mistral-inconnu", apiKey: "sk-x" }), context("image-render"));
  assert.equal(badProvider.status, 400);

  const emptyKey = await handler(putRequest({ provider: "openrouter", apiKey: "  " }), context("image-render"));
  assert.equal(emptyKey.status, 400);
});

test("PUT : scope 'personal' enregistre pour l'admin courant, jamais pour un autre utilisateur", async () => {
  const store = fakeStore();
  const handler = createProviderConfigSetHandler({ requireAdmin: asAdmin, setPlatform: store.setPlatform, setPersonal: store.setPersonal });
  await handler(putRequest({ scope: "personal", provider: "openrouter", apiKey: "sk-perso" }), context("video-generation"));
  assert.equal(store.personal.get("admin-1:video-generation")?.apiKey, "sk-perso");
  assert.equal(store.platform.has("video-generation"), false);
});

test("PUT : capacité inconnue dans l'URL -> 404", async () => {
  const store = fakeStore();
  const handler = createProviderConfigSetHandler({ requireAdmin: asAdmin, setPlatform: store.setPlatform, setPersonal: store.setPersonal });
  const response = await handler(putRequest({ provider: "openrouter", apiKey: "sk-x" }), context("capacite-inventee"));
  assert.equal(response.status, 404);
});

test("PUT : 401/403 avant toute écriture", async () => {
  const store = fakeStore();
  const handler = createProviderConfigSetHandler({ requireAdmin: notAdmin, setPlatform: store.setPlatform, setPersonal: store.setPersonal });
  const response = await handler(putRequest({ provider: "openrouter", apiKey: "sk-x" }), context("image-render"));
  assert.equal(response.status, 403);
  assert.equal(store.platform.has("image-render"), false);
});

test("DELETE : supprime la config plateforme par défaut, ou personnelle si ?scope=personal", async () => {
  const store = fakeStore();
  store.setPlatform("email", "resend", "re-test", "admin-1");
  store.setPersonal("admin-1", "email", "resend", "re-perso");
  const handler = createProviderConfigClearHandler({ requireAdmin: asAdmin, clearPlatform: store.clearPlatform, clearPersonal: store.clearPersonal });
  await handler(new Request("http://localhost", { method: "DELETE" }), context("email"));
  assert.equal(store.platform.has("email"), false);
  assert.equal(store.personal.has("admin-1:email"), true);
  await handler(new Request("http://localhost?scope=personal", { method: "DELETE" }), context("email"));
  assert.equal(store.personal.has("admin-1:email"), false);
});

test("POST (test de connexion) : renvoie ok/message SANS jamais persister la clé testée", async () => {
  const store = fakeStore();
  const handler = createProviderConfigTestHandler({ requireAdmin: asAdmin, testConnection: store.testConnection });
  const response = await handler(new Request("http://localhost", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ provider: "openrouter", apiKey: "sk-valid" }) }));
  const payload = await response.json() as { ok: boolean; message: string };
  assert.equal(payload.ok, true);
  assert.equal(store.platform.size, 0);
  assert.equal(store.personal.size, 0);
});

test("POST (test de connexion) : clé invalide -> ok:false, message générique", async () => {
  const store = fakeStore();
  const handler = createProviderConfigTestHandler({ requireAdmin: asAdmin, testConnection: store.testConnection });
  const response = await handler(new Request("http://localhost", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ provider: "openrouter", apiKey: "sk-mauvaise" }) }));
  const payload = await response.json() as { ok: boolean };
  assert.equal(payload.ok, false);
});

test("l'audit journalise set/clear avec acteur et capacité, exposé par GET", async () => {
  const store = fakeStore();
  store.setPlatform("plan-analysis", "openai", "sk-x", "admin-1");
  store.clearPlatform("plan-analysis", "admin-1");
  const handler = createProviderConfigListHandler({ requireAdmin: asAdmin, getStatuses: store.getStatuses, listAudit: store.listAudit });
  const payload = await (await handler()).json() as { audit: ProviderAuditEntry[] };
  assert.equal(payload.audit.length, 2);
  assert.deepEqual(payload.audit.map((entry) => entry.action), ["clear", "set"]);
});
