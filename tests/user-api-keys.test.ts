import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  resetProviderConfigStoreForTests,
  setPersonalProviderConfig,
  clearPersonalProviderConfig,
  setPlatformProviderConfig,
  getPersonalProviderStatuses,
  getProviderConfigStatuses,
  resolvePersonalProviderKey,
  resolvePlatformProviderKey,
} from "../src/lib/ai-guard/provider-config-store.ts";
import {
  createUserApiKeyListHandler,
  createUserApiKeySetHandler,
  createUserApiKeyClearHandler,
  createUserApiKeyTestHandler,
  USER_CONFIGURABLE_CAPABILITIES,
} from "../src/lib/account/user-api-key-handler.ts";
import { AuthError } from "../src/lib/auth/errors.ts";
import type { AuthenticatedUser } from "../src/lib/auth/users.ts";
import { selectImageCapableModels, isProviderAllowedFor, providersForCapability, FALLBACK_IMAGE_MODELS } from "../src/lib/ai-guard/provider-catalog.ts";

// Étape "FINITION RENDU + CLÉS API UTILISATEURS", point 1 : clés API personnelles pour TOUS les
// comptes authentifiés, chiffrées, avec propriété stricte.
process.env.AUTH_SESSION_SECRET = process.env.AUTH_SESSION_SECRET || "test-secret-for-user-api-keys-only";

async function freshStore(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "r3d-user-api-keys-"));
  const path = join(dir, "provider-config.json");
  resetProviderConfigStoreForTests(path);
  return path;
}

// AuthenticatedUser ne porte PAS de rôle (voir users.ts) : ces routes ne peuvent donc pas, même par
// accident, se comporter différemment selon qu'un compte est particulier, professionnel ou
// administrateur. C'est exactement la garantie demandée au point 1 — elle est structurelle, pas
// déclarative. Les tests ci-dessous le vérifient sur trois comptes distincts.
const asUser = (userId: string): (() => Promise<AuthenticatedUser>) =>
  async () => ({ userId, email: `${userId}@example.test` });
const anonymous = async (): Promise<AuthenticatedUser> => { throw new AuthError(); };

const deps = (userId: string) => ({
  requireUser: asUser(userId),
  getPersonalStatuses: getPersonalProviderStatuses,
  setPersonal: setPersonalProviderConfig,
  clearPersonal: clearPersonalProviderConfig,
  testConnection: async () => ({ ok: true, message: "Connexion réussie." }),
  listModels: async () => FALLBACK_IMAGE_MODELS,
});

const putRequest = (body: unknown) => new Request("http://localhost/api/account/api-keys/image-render", { method: "PUT", body: JSON.stringify(body) });
const context = (capability: string) => ({ params: Promise.resolve({ capability }) });

// --- Chaque type de compte peut enregistrer sa propre clé -----------------------------------------

for (const role of ["particulier", "professionnel", "super_admin"] as const) {
  test(`un compte « ${role} » peut ajouter sa propre clé API`, async () => {
    await freshStore();
    const handler = createUserApiKeySetHandler(deps(`u-${role}`));
    const response = await handler(putRequest({ provider: "openrouter", apiKey: "sk-or-personal-1234" }), context("image-render"));
    assert.equal(response.status, 200);
    assert.equal(resolvePersonalProviderKey("image-render", `u-${role}`)?.apiKey, "sk-or-personal-1234");
  });
}

test("un visiteur anonyme ne peut ni lire ni écrire de clé", async () => {
  await freshStore();
  const list = await createUserApiKeyListHandler({ requireUser: anonymous, getPersonalStatuses: getPersonalProviderStatuses })(new Request("https://local/test"));
  assert.equal(list.status, 401);
  const set = await createUserApiKeySetHandler({ requireUser: anonymous, setPersonal: setPersonalProviderConfig })(putRequest({ provider: "openrouter", apiKey: "sk-x" }), context("image-render"));
  assert.equal(set.status, 401);
});

// --- Chiffrement et non-divulgation ---------------------------------------------------------------

test("la clé est chiffrée sur disque : le fichier ne contient jamais le secret en clair", async () => {
  const path = await freshStore();
  setPersonalProviderConfig("u-1", "image-render", "openrouter", "sk-or-tres-secret-abcdef");
  const raw = await readFile(path, "utf8");
  assert.equal(raw.includes("sk-or-tres-secret-abcdef"), false);
  assert.equal(raw.includes("secret"), false);
});

test("la lecture ne renvoie JAMAIS la clé en clair, seulement un masque", async () => {
  await freshStore();
  setPersonalProviderConfig("u-1", "image-render", "openrouter", "sk-or-abcdefgh1234");
  const response = await createUserApiKeyListHandler(deps("u-1"))(new Request("https://local/test"));
  const payload = await response.json() as { keys: Array<{ capability: string; personal: { maskedKey?: string; configured: boolean } }> };
  const entry = payload.keys.find((item) => item.capability === "image-render");
  assert.equal(entry?.personal.configured, true);
  assert.equal(entry?.personal.maskedKey, "••••1234");
  assert.equal(JSON.stringify(payload).includes("sk-or-abcdefgh1234"), false);
});

// --- Propriété stricte : le cœur du point 1 -------------------------------------------------------

test("ownership : la route n'expose que les clés du compte connecté, jamais celles d'un autre", async () => {
  await freshStore();
  setPersonalProviderConfig("alice", "image-render", "openrouter", "sk-or-alice-9999");
  const response = await createUserApiKeyListHandler(deps("bob"))(new Request("https://local/test"));
  const payload = await response.json() as { keys: Array<{ capability: string; personal: { configured: boolean } }> };
  assert.equal(payload.keys.find((item) => item.capability === "image-render")?.personal.configured, false);
  assert.equal(JSON.stringify(payload).includes("9999"), false);
});

test("aucun administrateur ne peut lire la clé d'un utilisateur, même en clair, même via la console admin", async () => {
  await freshStore();
  setPersonalProviderConfig("alice", "image-render", "openrouter", "sk-or-alice-secrete-4242");
  // La vue admin est TOUJOURS scopée à l'identifiant de l'admin lui-même (voir
  // createProviderConfigListHandler, qui passe admin.userId) : elle ne peut structurellement pas
  // décrire la clé d'un autre compte.
  const adminView = getProviderConfigStatuses("super-admin-1");
  assert.equal(JSON.stringify(adminView).includes("4242"), false);
  assert.equal(adminView.find((entry) => entry.capability === "image-render")?.personal.configured, false);
  // Et la route utilisateur elle-même n'accepte aucun identifiant d'utilisateur en paramètre :
  // un admin qui l'appelle ne voit que SES propres clés.
  const response = await createUserApiKeyListHandler(deps("super-admin-1"))(new Request("https://local/test"));
  assert.equal(JSON.stringify(await response.json()).includes("4242"), false);
});

test("un utilisateur ne peut pas écraser la clé PLATEFORME depuis sa page de paramètres", async () => {
  await freshStore();
  setPlatformProviderConfig("image-render", "openrouter", "sk-or-plateforme-0000", "super-admin-1");
  const handler = createUserApiKeySetHandler(deps("mallory"));
  await handler(putRequest({ provider: "openrouter", apiKey: "sk-or-mallory-1111", scope: "platform" }), context("image-render"));
  // `scope` est ignoré : ces routes n'ont accès qu'à setPersonal.
  assert.equal(resolvePlatformProviderKey("image-render")?.apiKey, "sk-or-plateforme-0000");
  assert.equal(resolvePersonalProviderKey("image-render", "mallory")?.apiKey, "sk-or-mallory-1111");
});

test("la clé plateforme n'est jamais décrite à un utilisateur, pas même par son masque", async () => {
  await freshStore();
  setPlatformProviderConfig("image-render", "openrouter", "sk-or-plateforme-7777", "super-admin-1");
  const response = await createUserApiKeyListHandler(deps("u-1"))(new Request("https://local/test"));
  const body = await response.text();
  assert.equal(body.includes("7777"), false);
  assert.equal(body.includes("••••7777"), false);
  // Seule l'information « les crédits plateforme sont disponibles » remonte.
  assert.equal(JSON.parse(body).keys.find((item: { capability: string }) => item.capability === "image-render").platformAvailable, true);
});

// --- Ajouter / Remplacer / Supprimer / Tester -----------------------------------------------------

test("remplacer une clé écrase réellement la précédente", async () => {
  await freshStore();
  const handler = createUserApiKeySetHandler(deps("u-1"));
  await handler(putRequest({ provider: "openrouter", apiKey: "sk-or-ancienne" }), context("image-render"));
  await handler(putRequest({ provider: "openrouter", apiKey: "sk-or-nouvelle" }), context("image-render"));
  assert.equal(resolvePersonalProviderKey("image-render", "u-1")?.apiKey, "sk-or-nouvelle");
});

test("supprimer une clé la retire vraiment", async () => {
  await freshStore();
  setPersonalProviderConfig("u-1", "image-render", "openrouter", "sk-or-a-supprimer");
  const response = await createUserApiKeyClearHandler(deps("u-1"))(new Request("http://localhost", { method: "DELETE" }), context("image-render"));
  assert.equal(response.status, 200);
  assert.equal(resolvePersonalProviderKey("image-render", "u-1"), null);
});

test("supprimer la clé d'une capacité n'affecte pas les autres", async () => {
  await freshStore();
  setPersonalProviderConfig("u-1", "image-render", "openrouter", "sk-render");
  setPersonalProviderConfig("u-1", "photo-redesign", "openrouter", "sk-photo");
  await createUserApiKeyClearHandler(deps("u-1"))(new Request("http://localhost", { method: "DELETE" }), context("image-render"));
  assert.equal(resolvePersonalProviderKey("image-render", "u-1"), null);
  assert.equal(resolvePersonalProviderKey("photo-redesign", "u-1")?.apiKey, "sk-photo");
});

test("le modèle choisi est enregistré avec la clé", async () => {
  await freshStore();
  await createUserApiKeySetHandler(deps("u-1"))(putRequest({ provider: "openrouter", apiKey: "sk-or-1", model: "google/gemini-3-pro-image" }), context("image-render"));
  assert.equal(resolvePersonalProviderKey("image-render", "u-1")?.model, "google/gemini-3-pro-image");
});

test("« Tester » n'enregistre jamais la clé testée", async () => {
  await freshStore();
  let tested = "";
  const handler = createUserApiKeyTestHandler({ requireUser: asUser("u-1"), testConnection: async (_provider, apiKey) => { tested = apiKey; return { ok: true, message: "ok" }; } });
  const response = await handler(new Request("http://localhost", { method: "POST", body: JSON.stringify({ provider: "openrouter", apiKey: "sk-or-jamais-persistee" }) }));
  assert.equal(response.status, 200);
  assert.equal(tested, "sk-or-jamais-persistee");
  assert.equal(resolvePersonalProviderKey("image-render", "u-1"), null);
});

// --- Validation ------------------------------------------------------------------------------------

test("une clé vide est refusée avec un message précis", async () => {
  await freshStore();
  const response = await createUserApiKeySetHandler(deps("u-1"))(putRequest({ provider: "openrouter", apiKey: "   " }), context("image-render"));
  assert.equal(response.status, 400);
  const payload = await response.json();
  assert.equal(payload.code, "API_KEY_REQUIRED");
  assert.equal(payload.field, "apiKey");
});

test("un fournisseur qui n'implémente pas la capacité est refusé", async () => {
  await freshStore();
  // OpenAI sait analyser un plan, mais aucun client OpenAI de rendu d'image n'existe dans ce code.
  const response = await createUserApiKeySetHandler(deps("u-1"))(putRequest({ provider: "openai", apiKey: "sk-openai" }), context("image-render"));
  assert.equal(response.status, 400);
  assert.equal((await response.json()).code, "PROVIDER_NOT_ALLOWED");
  assert.equal(resolvePersonalProviderKey("image-render", "u-1"), null);
});

test("une capacité inconnue ou non configurable par l'utilisateur renvoie 404", async () => {
  await freshStore();
  const handler = createUserApiKeySetHandler(deps("u-1"));
  assert.equal((await handler(putRequest({ provider: "openrouter", apiKey: "sk" }), context("inexistante"))).status, 404);
  // "email" existe côté plateforme mais n'est pas proposé à l'utilisateur : les emails partent
  // toujours du domaine de la plateforme.
  assert.equal((await handler(putRequest({ provider: "resend", apiKey: "sk" }), context("email"))).status, 404);
  assert.equal(USER_CONFIGURABLE_CAPABILITIES.includes("email"), false);
});

// --- Catalogue de fournisseurs et de modèles -------------------------------------------------------

test("le catalogue ne propose que des fournisseurs réellement implémentés", () => {
  // Ticket « PROVIDERS IA » : trois fournisseurs directs s'ajoutent, chacun avec son adapter réel
  // (image-render-adapters.ts). La règle ne change pas — un fournisseur n'apparaît que si le code
  // sait l'appeler pour CETTE capacité.
  assert.deepEqual(providersForCapability("image-render").map((choice) => choice.id), ["openrouter", "google", "replicate", "fal"]);
  assert.equal(isProviderAllowedFor("image-render", "openai"), false);
  // Ticket « MULTI-PROVIDER PHOTO / IMAGINE / VIDÉO » : chaque ajout correspond à un adapter réel.
  // Photo Studio = image-à-image, donc les mêmes fournisseurs que le rendu ; Imagine = texte
  // structuré, donc les fournisseurs compatibles API OpenAI ; Vidéo = OpenRouter et fal.ai
  // uniquement — Google, Replicate, NVIDIA et Mistral n'ont pas d'adapter vidéo ici.
  assert.deepEqual(providersForCapability("photo-redesign").map((choice) => choice.id), ["openrouter", "google", "replicate", "fal"]);
  assert.deepEqual(providersForCapability("design-suggestion").map((choice) => choice.id), ["openrouter", "mistral", "nvidia", "omniroute", "custom"]);
  assert.deepEqual(providersForCapability("video-generation").map((choice) => choice.id), ["openrouter", "fal"]);
  for (const provider of ["google", "replicate", "mistral", "nvidia"]) {
    assert.equal(isProviderAllowedFor("email", provider), false, provider);
  }
  assert.equal(isProviderAllowedFor("video-generation", "google"), false);
  assert.equal(isProviderAllowedFor("design-suggestion", "fal"), false);
  assert.equal(isProviderAllowedFor("plan-analysis", "openai"), true);
  assert.equal(isProviderAllowedFor("email", "resend"), true);
});

test("le filtre de modèles ne retient que ceux qui LISENT et PRODUISENT une image", () => {
  const models = selectImageCapableModels({ data: [
    { id: "google/gemini-3.1-flash-image", architecture: { input_modalities: ["image", "text"], output_modalities: ["image", "text"] } },
    // Texte-vers-image : incapable de partir de la capture WebGL, il réinventerait l'architecture.
    { id: "some/text-to-image", architecture: { input_modalities: ["text"], output_modalities: ["image"] } },
    // Vision pure : lit une image mais n'en produit pas.
    { id: "some/vision-only", architecture: { input_modalities: ["image", "text"], output_modalities: ["text"] } },
    // Alias de routage : délègue à un modèle inconnu à l'avance.
    { id: "openrouter/auto", architecture: { input_modalities: ["image", "text"], output_modalities: ["image"] } },
    { id: "malforme" },
  ] });
  assert.deepEqual(models.map((model) => model.id), ["google/gemini-3.1-flash-image"]);
});

test("une réponse de catalogue inexploitable ne fabrique jamais de faux modèles", () => {
  assert.deepEqual(selectImageCapableModels(null), []);
  assert.deepEqual(selectImageCapableModels({ data: "pas un tableau" }), []);
});

test("la liste expose uniquement la disponibilité par fournisseur, capacité et utilisateur connecté", async () => {
  await freshStore();
  const calls: Array<[string, string, string]> = [];
  const handler = createUserApiKeyListHandler({ ...deps("owner"), providerAvailability: (capability, provider, userId) => {
    calls.push([capability, provider, userId]);
    return { credits: capability === "photo-redesign" && provider === "openrouter", personal: capability === "image-render" && provider === "google" };
  } });
  const response = await handler(new Request("http://localhost/api/account/api-keys?capability=photo-redesign&provider=openrouter&userId=someone-else"));
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(body.imageModelProvider, "openrouter");
  assert.equal(body.imageModelCapability, "photo-redesign");
  assert.ok(calls.length > 0);
  assert.ok(calls.every(([, , userId]) => userId === "owner"));
  const photo = body.keys.find((entry: { capability: string }) => entry.capability === "photo-redesign");
  assert.deepEqual(photo.providers.find((entry: { id: string }) => entry.id === "openrouter").availability, { credits: true, personal: false });
  assert.ok(photo.providers.every((entry: { availability: object }) => Object.keys(entry.availability).sort().join() === "credits,personal"));
});

test('status-only preflight uses authenticated resolver and never calls provider model catalogue',async()=>{
 await freshStore();let catalogCalls=0;const users:string[]=[];
 const handler=createUserApiKeyListHandler({...deps('preview-owner'),listModels:async()=>{catalogCalls++;throw new Error('Provider must not be called');},providerAvailability:(_cap,_provider,userId)=>{users.push(userId);return {credits:false,personal:false};}});
 const response=await handler(new Request('http://localhost/api/account/api-keys?capability=image-render&statusOnly=1'));
 assert.equal(response.status,200);assert.equal(catalogCalls,0);assert.ok(users.length>0&&users.every(id=>id==='preview-owner'));assert.deepEqual((await response.json()).imageModels,[]);
});
