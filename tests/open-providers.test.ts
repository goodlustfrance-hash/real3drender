// Fournisseurs IA ouverts (ticket « PROVIDERS IA OUVERTS / NVIDIA / MISTRAL / OMNIROUTE / CUSTOM »).
//
// Six tests ciblés sur ce qui doit tenir : la sécurité de la base URL (SSRF), le filtrage par
// capacité (aucun faux choix), les modèles qui viennent RÉELLEMENT de l'API du fournisseur, la
// persistance sans jamais exposer la clé, et le fait qu'un seul pipeline serve tous ces
// fournisseurs.
import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { isPrivateAddress, OPENAI_COMPATIBLE_PROVIDERS, resolveBaseUrl, sanitizeBaseUrl, selectVisionCapableModels } from "../src/lib/ai-guard/openai-compatible.ts";
import { assertPublicHost, listOpenAICompatibleModels, SsrfBlockedError, testOpenAICompatibleConnection } from "../src/lib/ai-guard/openai-compatible-net.ts";
import { isProviderAllowedFor, PROVIDER_CHOICES, providersForCapability } from "../src/lib/ai-guard/provider-catalog.ts";
import { createUserApiKeySetHandler } from "../src/lib/account/user-api-key-handler.ts";
import { OpenRouterPlanAnalysisProvider } from "../src/lib/plan-analysis-provider.ts";

const PROD = { NODE_ENV: "production" } as unknown as NodeJS.ProcessEnv;
const DEV = { NODE_ENV: "development" } as unknown as NodeJS.ProcessEnv;

test("la base URL est validée contre la SSRF, en production comme au moment de l'appel", async () => {
  assert.equal(sanitizeBaseUrl("https://api.mistral.ai/v1/", PROD).ok, true);
  // Normalisation : jamais de barre finale, l'appelant ajoute toujours "/chat/completions".
  const ok = sanitizeBaseUrl("https://api.mistral.ai/v1/", PROD);
  assert.equal(ok.ok && ok.baseUrl, "https://api.mistral.ai/v1");

  const refusals: Array<[string, string]> = [
    ["http://api.exemple.com/v1", "SCHEME"],
    ["https://user:pass@api.exemple.com/v1", "CREDENTIALS"],
    ["https://127.0.0.1/v1", "PRIVATE_HOST"],
    ["https://169.254.169.254/latest/meta-data", "PRIVATE_HOST"],
    ["https://10.0.0.5/v1", "PRIVATE_HOST"],
    ["pas une url", "INVALID_URL"],
  ];
  for (const [value, problem] of refusals) {
    const result = sanitizeBaseUrl(value, PROD);
    assert.equal(result.ok, false, value);
    assert.equal(!result.ok && result.problem, problem, value);
  }
  // Hors production, un NIM lancé en local reste utilisable — jamais en production.
  assert.equal(sanitizeBaseUrl("http://localhost:8000/v1", DEV).ok, true);
  assert.equal(sanitizeBaseUrl("http://localhost:8000/v1", PROD).ok, false);

  assert.equal(isPrivateAddress("::ffff:127.0.0.1"), true);
  assert.equal(isPrivateAddress("172.20.1.1"), true);
  assert.equal(isPrivateAddress("8.8.8.8"), false);

  // Barrière finale : un nom PUBLIC qui résout vers une IP privée (DNS rebinding) est bloqué au
  // moment de l'appel, pas seulement à l'enregistrement.
  const resolver = (async () => [{ address: "10.1.2.3" }]) as unknown as typeof assertPublicHost extends never ? never : Parameters<typeof assertPublicHost>[2];
  await assert.rejects(assertPublicHost("https://interne.exemple.com/v1", PROD, resolver), (error: unknown) => error instanceof SsrfBlockedError);
  await assertPublicHost("https://public.exemple.com/v1", PROD, (async () => [{ address: "93.184.216.34" }]) as unknown as Parameters<typeof assertPublicHost>[2]);
});

test("les nouveaux fournisseurs n'apparaissent QUE là où le code sait les exécuter", () => {
  for (const provider of ["mistral", "nvidia", "omniroute", "custom"]) {
    assert.ok(PROVIDER_CHOICES[provider], provider);
    assert.equal(isProviderAllowedFor("plan-analysis", provider), true, `${provider} doit servir l'analyse de plan`);
    // Ticket « MULTI-PROVIDER PHOTO / IMAGINE / VIDÉO » : Imagine s'ajoute — c'est une tâche de
    // TEXTE structuré, que le pipeline compatible API OpenAI exécute réellement.
    assert.equal(isProviderAllowedFor("design-suggestion", provider), true, `${provider} doit servir Imagine`);
    // Aucun de ces fournisseurs n'a d'adapter de génération d'image ou de vidéo dans ce code :
    // les proposer serait exactement le faux choix que le ticket interdit.
    for (const capability of ["image-render", "photo-redesign", "video-generation", "email"] as const) {
      assert.equal(isProviderAllowedFor(capability, provider), false, `${provider} ne doit pas apparaître pour ${capability}`);
    }
  }
  // Les fournisseurs image existants ne bougent pas.
  assert.deepEqual(providersForCapability("image-render").map((choice) => choice.id), ["openrouter", "google", "replicate", "fal"]);
  assert.deepEqual(providersForCapability("plan-analysis").map((choice) => choice.id), ["openai", "openrouter", "mistral", "nvidia", "omniroute", "custom"]);
  // Une passerelle et un fournisseur personnalisé exigent leur propre base URL ; Mistral et NVIDIA
  // en ont une par défaut, documentée.
  assert.equal(OPENAI_COMPATIBLE_PROVIDERS.omniroute.requiresBaseUrl, true);
  assert.equal(OPENAI_COMPATIBLE_PROVIDERS.custom.requiresLabel, true);
  assert.equal(resolveBaseUrl("mistral", undefined), "https://api.mistral.ai/v1");
  assert.equal(resolveBaseUrl("nvidia", undefined), "https://integrate.api.nvidia.com/v1");
  assert.equal(resolveBaseUrl("omniroute", undefined), null, "aucune base URL n'est devinée pour une passerelle");
});

test("les modèles viennent de l'API du fournisseur, jamais d'une liste écrite en dur", async () => {
  // Mistral déclare la modalité vision : on ne garde QUE les modèles vision.
  const mistral = selectVisionCapableModels({ data: [
    { id: "pixtral-12b-2409", capabilities: { vision: true } },
    { id: "mistral-small-latest", capabilities: { vision: false } },
  ] });
  assert.deepEqual(mistral.map((model) => model.id), ["pixtral-12b-2409"]);
  assert.equal(mistral[0].visionConfirmed, true);

  // NVIDIA/passerelles ne déclarent rien : les modèles sont proposés, mais marqués non confirmés —
  // ni filtre inventé, ni promesse de compatibilité.
  const nvidia = selectVisionCapableModels({ data: [{ id: "meta/llama-3.2-90b-vision-instruct" }, { id: "mistralai/mistral-7b" }] });
  assert.equal(nvidia.length, 2);
  assert.equal(nvidia.every((model) => model.visionConfirmed === false), true);

  assert.deepEqual(selectVisionCapableModels({ erreur: "quota" }), []);
  // Sans clé ou sans base URL : liste vide, jamais de modèles fabriqués.
  assert.deepEqual(await listOpenAICompatibleModels(null, "clé"), []);
  assert.deepEqual(await listOpenAICompatibleModels("https://api.mistral.ai/v1", null), []);

  // Avec clé : un vrai GET /models, et rien d'autre.
  const calls: string[] = [];
  const fetchImpl = (async (url: string, init?: RequestInit) => {
    calls.push(`${url}|${(init?.headers as Record<string, string>)?.Authorization ?? ""}`);
    return new Response(JSON.stringify({ data: [{ id: "pixtral-12b-2409", capabilities: { vision: true } }] }), { status: 200 });
  }) as unknown as typeof fetch;
  const models = await listOpenAICompatibleModels("https://api.mistral.ai/v1", "clé-test", fetchImpl, DEV);
  assert.deepEqual(models.map((model) => model.id), ["pixtral-12b-2409"]);
  assert.deepEqual(calls, ["https://api.mistral.ai/v1/models|Bearer clé-test"]);
});

test("le test de connexion est une LECTURE, et refuse une adresse interne", async () => {
  const fetchOk = (async () => new Response("{}", { status: 200 })) as unknown as typeof fetch;
  const ok = await testOpenAICompatibleConnection("mistral", "https://api.mistral.ai/v1", "clé", fetchOk, DEV);
  assert.equal(ok.ok, true);
  assert.match(ok.message, /Mistral/);

  const fetchRefused = (async () => new Response("{}", { status: 401 })) as unknown as typeof fetch;
  const refused = await testOpenAICompatibleConnection("nvidia", "https://integrate.api.nvidia.com/v1", "clé", fetchRefused, DEV);
  assert.equal(refused.ok, false);
  assert.match(refused.message, /refusée/);

  // Sans base URL utilisable, aucun appel n'est tenté.
  const never = (() => { throw new Error("aucun appel ne doit partir"); }) as unknown as typeof fetch;
  const missing = await testOpenAICompatibleConnection("omniroute", null, "clé", never, DEV);
  assert.equal(missing.ok, false);
});

test("clé, base URL et nom sont enregistrés — la clé n'est jamais renvoyée", async () => {
  const saved: Array<Record<string, unknown>> = [];
  const handler = createUserApiKeySetHandler({
    requireUser: async () => ({ userId: "u1", email: "qa@example.com" }),
    setPersonal: (userId, capability, provider, apiKey, extras) => { saved.push({ userId, capability, provider, apiKey, ...extras }); },
  });
  const put = (body: unknown) => handler(new Request("http://x", { method: "PUT", body: JSON.stringify(body) }), { params: Promise.resolve({ capability: "plan-analysis" }) });

  const okResponse = await put({ provider: "mistral", apiKey: "sk-mistral-1234", model: "pixtral-12b-2409" });
  assert.equal(okResponse.status, 200);
  const payload = await okResponse.json();
  assert.equal(JSON.stringify(payload).includes("sk-mistral"), false, "la réponse ne doit jamais contenir la clé");
  assert.equal(saved[0].provider, "mistral");
  assert.equal(saved[0].model, "pixtral-12b-2409");

  // Une passerelle sans base URL est refusée : on ne devine pas un endpoint.
  const missingBase = await put({ provider: "omniroute", apiKey: "sk-omni" });
  assert.equal(missingBase.status, 400);
  assert.equal((await missingBase.json()).code, "BASE_URL_REQUIRED");
  // Un fournisseur personnalisé sans nom également.
  const missingLabel = await put({ provider: "custom", apiKey: "sk-x", baseUrl: "https://api.exemple.com/v1" });
  assert.equal((await missingLabel.json()).code, "LABEL_REQUIRED");
  // Et une base URL interne est refusée AVANT tout enregistrement.
  const privateHost = await put({ provider: "custom", apiKey: "sk-x", label: "Interne", baseUrl: "http://192.168.1.10/v1" });
  assert.equal(privateHost.status, 400);
  assert.match((await privateHost.json()).code, /^BASE_URL_/);
  // Un fournisseur non autorisé pour cette capacité ne passe pas non plus.
  const wrongCapability = await put({ provider: "fal", apiKey: "sk-fal" });
  assert.equal((await wrongCapability.json()).code, "PROVIDER_NOT_ALLOWED");
  assert.equal(saved.length, 1, "seul l'enregistrement valide a été écrit");

  const complete = await put({ provider: "custom", apiKey: "sk-x", label: "Mon endpoint", baseUrl: "https://api.exemple.com/v1/" });
  assert.equal(complete.status, 200);
  assert.equal(saved[1].baseUrl, "https://api.exemple.com/v1");
  assert.equal(saved[1].label, "Mon endpoint");
});

test("un SEUL pipeline sert tous les fournisseurs compatibles, avec repli de format JSON", async () => {
  const directory = await mkdtemp(join(tmpdir(), "open-providers-"));
  try {
    const requests: Array<{ url: string; body: Record<string, unknown>; auth: string }> = [];
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async (url: string, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
      requests.push({ url: String(url), body, auth: (init?.headers as Record<string, string>)?.Authorization ?? "" });
      // Premier appel : l'endpoint REFUSE json_schema (cas réel de plusieurs passerelles).
      if (body.response_format && (body.response_format as { type: string }).type === "json_schema") return new Response("{}", { status: 400 });
      return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ unit: "m", dimensions: { width: 10, height: 8 }, levels: [], rooms: [], walls: [], openings: [] }) } }] }), { status: 200 });
    }) as unknown as typeof fetch;
    try {
      const provider = new OpenRouterPlanAnalysisProvider({ providerName: "mistral", baseUrl: "https://api.mistral.ai/v1", apiKey: "sk-test", model: "pixtral-12b-2409" });
      assert.equal(provider.providerName, "mistral");
      assert.equal(provider.model, "pixtral-12b-2409");
      // Le plan renvoyé est vide : la validation le refuse, exactement comme pour OpenRouter — un
      // fournisseur moins strict ne peut pas faire entrer un plan invalide.
      await provider.analyze({ bytes: new TextEncoder().encode("%PDF-1.4 fake").buffer as ArrayBuffer, mimeType: "image/png", filename: "plan.png" }).catch(() => null);
    } finally { globalThis.fetch = originalFetch; }

    assert.ok(requests.length >= 2, "un repli json_object doit suivre le refus de json_schema");
    assert.equal(requests[0].url, "https://api.mistral.ai/v1/chat/completions");
    assert.equal(requests[0].auth, "Bearer sk-test");
    // Le paramètre propre à OpenRouter n'est JAMAIS envoyé à un autre fournisseur.
    assert.equal(requests[0].body.provider, undefined);
    assert.equal((requests[1].body.response_format as { type: string }).type, "json_object");
    assert.equal(requests[1].body.model, "pixtral-12b-2409");
  } finally { await rm(directory, { recursive: true, force: true }); }
});
