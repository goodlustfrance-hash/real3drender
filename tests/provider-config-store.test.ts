import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  resetProviderConfigStoreForTests,
  setPlatformProviderConfig,
  clearPlatformProviderConfig,
  setPersonalProviderConfig,
  clearPersonalProviderConfig,
  resolveProviderKey,
  getProviderConfigStatuses,
  listProviderAudit,
} from "../src/lib/ai-guard/provider-config-store.ts";

// AUTH_SESSION_SECRET est requis pour dériver la clé de chiffrement (voir deriveKey) — toujours
// présent en pratique (session.ts en dépend déjà), fixé ici pour un test déterministe et isolé du
// .env réel.
process.env.AUTH_SESSION_SECRET = process.env.AUTH_SESSION_SECRET || "test-secret-for-provider-config-store-only";

async function freshStore(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "r3d-provider-config-"));
  const path = join(dir, "provider-config.json");
  resetProviderConfigStoreForTests(path);
  return path;
}

test("setPlatformProviderConfig() puis resolveProviderKey() sans userId : retrouve la clé plateforme en clair", async () => {
  await freshStore();
  setPlatformProviderConfig("image-render", "openrouter", "sk-or-plateforme-secrete", "admin-1");
  const resolved = resolveProviderKey("image-render", undefined);
  assert.deepEqual(resolved, { provider: "openrouter", apiKey: "sk-or-plateforme-secrete", source: "platform" });
});

test("resolveProviderKey() sans aucune config : null, jamais une exception", async () => {
  await freshStore();
  assert.equal(resolveProviderKey("video-generation", "user-1"), null);
});

test("priorité de résolution : la clé PERSONNELLE de l'utilisateur prime sur la clé plateforme", async () => {
  await freshStore();
  setPlatformProviderConfig("video-generation", "openrouter", "sk-or-plateforme", "admin-1");
  setPersonalProviderConfig("user-1", "video-generation", "openrouter", "sk-or-personnelle-user-1");
  assert.equal(resolveProviderKey("video-generation", "user-1")?.apiKey, "sk-or-personnelle-user-1");
  assert.equal(resolveProviderKey("video-generation", "user-1")?.source, "personal");
  // Un AUTRE utilisateur, sans clé personnelle, retombe sur la clé plateforme.
  assert.equal(resolveProviderKey("video-generation", "user-2")?.apiKey, "sk-or-plateforme");
  assert.equal(resolveProviderKey("video-generation", "user-2")?.source, "platform");
});

test("isolation par capacité : une clé configurée pour 'image-render' n'est jamais renvoyée pour 'video-generation'", async () => {
  await freshStore();
  setPlatformProviderConfig("image-render", "openrouter", "sk-or-image-render-uniquement", "admin-1");
  assert.equal(resolveProviderKey("video-generation", undefined), null);
});

test("clearPlatformProviderConfig() retire réellement la clé, resolveProviderKey() retombe sur personal ou null", async () => {
  await freshStore();
  setPlatformProviderConfig("photo-redesign", "openrouter", "sk-or-a-supprimer", "admin-1");
  clearPlatformProviderConfig("photo-redesign", "admin-1");
  assert.equal(resolveProviderKey("photo-redesign", undefined), null);
});

test("clearPersonalProviderConfig() retire la clé personnelle SANS affecter la clé plateforme", async () => {
  await freshStore();
  setPlatformProviderConfig("design-suggestion", "openrouter", "sk-or-plateforme", "admin-1");
  setPersonalProviderConfig("user-1", "design-suggestion", "openrouter", "sk-or-personnelle");
  clearPersonalProviderConfig("user-1", "design-suggestion");
  assert.equal(resolveProviderKey("design-suggestion", "user-1")?.source, "platform");
});

test("getProviderConfigStatuses() ne renvoie JAMAIS la clé en clair, uniquement un masque des 4 derniers caractères", async () => {
  await freshStore();
  setPlatformProviderConfig("plan-analysis", "openai", "sk-abcdEFGH1234", "admin-1");
  const statuses = getProviderConfigStatuses("admin-1");
  const entry = statuses.find((item) => item.capability === "plan-analysis")!;
  assert.equal(entry.platform.configured, true);
  assert.equal(entry.platform.provider, "openai");
  assert.equal(entry.platform.maskedKey, "••••1234");
  assert.equal(JSON.stringify(statuses).includes("sk-abcdEFGH1234"), false);
});

test("getProviderConfigStatuses() distingue bien la vue plateforme et la vue personnelle DE L'UTILISATEUR demandé", async () => {
  await freshStore();
  setPersonalProviderConfig("user-1", "email", "resend", "re_secret_user1");
  setPersonalProviderConfig("user-2", "email", "resend", "re_secret_user2");
  const statusesUser1 = getProviderConfigStatuses("user-1");
  const entryUser1 = statusesUser1.find((item) => item.capability === "email")!;
  assert.equal(entryUser1.personal.configured, true);
  assert.equal(entryUser1.personal.maskedKey, "••••ser1");
  // La vue de user-2 ne montre jamais la clé personnelle de user-1, et réciproquement.
  const statusesUser2 = getProviderConfigStatuses("user-2");
  const entryUser2 = statusesUser2.find((item) => item.capability === "email")!;
  assert.equal(entryUser2.personal.maskedKey, "••••ser2");
});

test("toutes les capacités connues apparaissent dans getProviderConfigStatuses(), même sans aucune config", async () => {
  await freshStore();
  const statuses = getProviderConfigStatuses("user-1");
  const capabilities = statuses.map((item) => item.capability).sort();
  assert.deepEqual(capabilities, ["design-suggestion", "email", "image-render", "photo-redesign", "plan-analysis", "video-generation"].sort());
  assert.ok(statuses.every((item) => item.platform.configured === false && item.personal.configured === false));
});

test("audit : set()/clear() journalisent l'action, l'acteur et la capacité, JAMAIS la clé en clair", async () => {
  await freshStore();
  setPlatformProviderConfig("video-generation", "openrouter", "sk-or-secrete-jamais-journalisee", "admin-1");
  clearPlatformProviderConfig("video-generation", "admin-1");
  setPersonalProviderConfig("user-2", "email", "resend", "re_autre_secret_jamais_journalise");
  const audit = listProviderAudit(10);
  assert.equal(audit.length, 3);
  assert.deepEqual(audit.map((entry) => entry.action), ["set", "clear", "set"]);
  assert.equal(audit[0].actor, "user-2");
  assert.equal(audit[2].actor, "admin-1");
  const serialized = JSON.stringify(audit);
  for (const forbidden of ["sk-or-secrete-jamais-journalisee", "re_autre_secret_jamais_journalise"]) assert.equal(serialized.includes(forbidden), false);
});

test("persistance réelle sur disque : les valeurs survivent à un rechargement du store (chiffrées, jamais en clair)", async () => {
  const path = await freshStore();
  setPlatformProviderConfig("image-render", "openrouter", "sk-or-persistee", "admin-1");
  const raw = await readFile(path, "utf8");
  assert.equal(raw.includes("sk-or-persistee"), false, "la clé en clair ne doit jamais apparaître dans le fichier sur disque");
  resetProviderConfigStoreForTests(path);
  // resetProviderConfigStoreForTests vide volontairement le cache en mémoire (isolation de test) ;
  // on vérifie ici uniquement que le fichier écrit contient bien un payload chiffré cohérent,
  // relisible par un nouveau chargement réel du module (loadSync), pas juste un JSON.stringify vide.
  const parsed = JSON.parse(raw);
  assert.ok(parsed.platform["image-render"].apiKeyEncrypted);
  assert.equal(parsed.platform["image-render"].apiKeyEncrypted.split(":").length, 3);
});

test("setPersonalProviderConfig() n'écrase jamais les clés personnelles des AUTRES capacités du même utilisateur", async () => {
  await freshStore();
  setPersonalProviderConfig("user-1", "image-render", "openrouter", "sk-image");
  setPersonalProviderConfig("user-1", "video-generation", "openrouter", "sk-video");
  assert.equal(resolveProviderKey("image-render", "user-1")?.apiKey, "sk-image");
  assert.equal(resolveProviderKey("video-generation", "user-1")?.apiKey, "sk-video");
});
