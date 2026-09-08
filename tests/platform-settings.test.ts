import assert from "node:assert/strict";
import test from "node:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  capabilityModel, clearCapabilityModel, isCapabilityEnabled, mergePlatformSettings,
  QUOTA_BOUNDS, resolveQuotaLimit, sanitizePlatformSettings,
} from "../src/lib/admin/platform-settings.ts";
import { buildCapabilityViews, buildQuotaViews, createPlatformSettingsSetHandler, PLATFORM_CAPABILITY_ORDER } from "../src/lib/admin/platform-settings-handler.ts";
import { createProviderConfigSetHandler } from "../src/lib/admin/provider-config-handler.ts";
import type { ProviderCapability } from "../src/lib/ai-guard/provider-config-store.ts";
import { getPlatformSettings, resetProviderConfigStoreForTests, savePlatformSettings, setPlatformProviderConfig, getProviderConfigStatuses, listProviderAudit } from "../src/lib/ai-guard/provider-config-store.ts";
import { QUOTA_LIMIT_DEFAULTS } from "../src/lib/quota/quota-types.ts";

const admin = { userId: "admin-1", email: "admin@example.test" } as never;
const put = (body: unknown) => new Request("http://localhost/api/admin/platform-settings", { method: "PUT", body: JSON.stringify(body) });

function freshStore() {
  process.env.AUTH_SESSION_SECRET ??= "test-secret-for-platform-settings";
  resetProviderConfigStoreForTests(join(mkdtempSync(join(tmpdir(), "platform-settings-")), "provider-config.json"));
}

test("une valeur hors bornes ou d'une capacité inconnue est écartée, jamais conservée", () => {
  const settings = sanitizePlatformSettings({
    capabilities: { "image-render": { enabled: false, model: "  google/gemini-3-pro-image  " }, "capacite-inventee": { enabled: false }, "video-generation": { model: "   " } },
    quotas: { "image-render": 12, video: QUOTA_BOUNDS.max + 1, "quota-inconnu": 5, imagine: "60" },
  });
  assert.deepEqual(settings.capabilities, { "image-render": { enabled: false, model: "google/gemini-3-pro-image" } });
  assert.deepEqual(settings.quotas, { "image-render": 12 });
  // Un modèle vide EFFACE la surcharge plutôt que d'enregistrer un identifiant vide qui ferait
  // échouer tous les appels.
  assert.equal(capabilityModel(settings, "video-generation"), undefined);
});

test("un patch partiel ne touche pas les réglages qu'il ne mentionne pas", () => {
  const current = sanitizePlatformSettings({ capabilities: { "image-render": { enabled: false, model: "m1" } }, quotas: { video: 5 } });
  const merged = mergePlatformSettings(current, sanitizePlatformSettings({ capabilities: { "image-render": { model: "m2" } } }));
  assert.equal(isCapabilityEnabled(merged, "image-render"), false, "l'activation n'était pas dans le patch");
  assert.equal(capabilityModel(merged, "image-render"), "m2");
  assert.equal(resolveQuotaLimit(merged, "video"), 5);
  // Défaut inchangé pour tout ce qui n'a jamais été surchargé.
  assert.equal(resolveQuotaLimit(merged, "imagine"), QUOTA_LIMIT_DEFAULTS.imagine);
  assert.equal(capabilityModel(clearCapabilityModel(merged, "image-render"), "image-render"), undefined);
});

test("un réglage enregistré est relu à l'identique depuis le store (survit au reload)", () => {
  freshStore();
  savePlatformSettings(sanitizePlatformSettings({ capabilities: { "photo-redesign": { model: "google/gemini-3-pro-image" } }, quotas: { "image-render": 7 } }), "admin-1");
  assert.equal(capabilityModel(getPlatformSettings(), "photo-redesign"), "google/gemini-3-pro-image");
  assert.equal(resolveQuotaLimit(getPlatformSettings(), "image-render"), 7);
  // Un second enregistrement ne doit pas écraser le premier.
  savePlatformSettings(sanitizePlatformSettings({ capabilities: { "video-generation": { enabled: false } } }), "admin-1");
  assert.equal(capabilityModel(getPlatformSettings(), "photo-redesign"), "google/gemini-3-pro-image");
  assert.equal(isCapabilityEnabled(getPlatformSettings(), "video-generation"), false);
  assert.equal(listProviderAudit(10)[0]?.scope, "settings", "le journal couvre aussi les réglages non secrets");
});

test("PUT refuse un corps sans aucun réglage applicable plutôt que d'annoncer un faux succès", async () => {
  freshStore();
  const handler = createPlatformSettingsSetHandler({ requireAdmin: async () => admin, getSettings: getPlatformSettings, saveSettings: savePlatformSettings });
  const rejected = await handler(put({ capabilities: { "capacite-inventee": { enabled: false } }, quotas: { inconnu: 3 } }));
  assert.equal(rejected.status, 400);
  assert.equal((await rejected.json() as { code: string }).code, "PLATFORM_SETTINGS_EMPTY");
  const accepted = await handler(put({ quotas: { video: 3 } }));
  assert.equal(accepted.status, 200);
  assert.equal(resolveQuotaLimit(getPlatformSettings(), "video"), 3);
});

test("la vue capacité expose Capacité → Source → Provider → Modèle → Statut, sans jamais la clé", () => {
  freshStore();
  setPlatformProviderConfig("image-render", "openrouter", "sk-secret-value-1234", "admin-1", "google/gemini-3-pro-image");
  const views = buildCapabilityViews(
    { getSettings: getPlatformSettings, getStatuses: getProviderConfigStatuses, effectiveModel: () => "google/gemini-3-pro-image" },
    "admin-1",
    (capability) => capability === "plan-analysis",
  );
  assert.deepEqual(views.map((view) => view.capability), PLATFORM_CAPABILITY_ORDER);
  const render = views.find((view) => view.capability === "image-render")!;
  assert.equal(render.source, "admin");
  assert.equal(render.provider, "openrouter");
  assert.equal(render.effectiveModel, "google/gemini-3-pro-image");
  assert.equal(render.configured, true);
  assert.equal(render.maskedKey, "••••1234", "seul un masque, jamais la clé");
  assert.equal(JSON.stringify(views).includes("sk-secret-value-1234"), false);
  // Une capacité servie uniquement par le .env est annoncée comme telle, pas comme configurée ici.
  assert.equal(views.find((view) => view.capability === "plan-analysis")!.source, "env");
  assert.equal(views.find((view) => view.capability === "video-generation")!.source, "none");
  // Les fournisseurs proposés sont ceux du catalogue réel de la capacité.
  assert.deepEqual(render.providers.map((choice) => choice.id), ["openrouter", "google", "replicate", "fal"]);
});

test("les quotas affichés distinguent la valeur appliquée de la valeur par défaut", () => {
  const settings = sanitizePlatformSettings({ quotas: { video: 3 } });
  const views = buildQuotaViews(settings);
  const video = views.find((view) => view.capability === "video")!;
  assert.deepEqual([video.limit, video.defaultLimit, video.overridden], [3, QUOTA_LIMIT_DEFAULTS.video, true]);
  const imagine = views.find((view) => view.capability === "imagine")!;
  assert.deepEqual([imagine.limit, imagine.overridden], [QUOTA_LIMIT_DEFAULTS.imagine, false]);
});

test("l'admin peut enfin enregistrer une clé Google/Replicate/fal pour le rendu, et jamais sur une capacité qui ne les supporte pas", async () => {
  const saved: Array<[ProviderCapability, string, string, string | undefined]> = [];
  const handler = createProviderConfigSetHandler({
    requireAdmin: async () => admin,
    setPlatform: (capability, provider, apiKey, _actor, extras) => { saved.push([capability, provider, apiKey, extras?.model]); },
    setPersonal: () => { throw new Error("scope plateforme attendu"); },
  });
  const request = (body: unknown) => new Request("http://localhost/api/admin/providers/x", { method: "PUT", body: JSON.stringify(body) });
  const ok = await handler(request({ scope: "platform", provider: "fal", apiKey: "key-1", model: "fal-ai/nano-banana/edit" }), { params: Promise.resolve({ capability: "image-render" }) });
  assert.equal(ok.status, 200);
  assert.deepEqual(saved[0], ["image-render", "fal", "key-1", "fal-ai/nano-banana/edit"]);
  const refused = await handler(request({ scope: "platform", provider: "fal", apiKey: "key-1" }), { params: Promise.resolve({ capability: "plan-analysis" }) });
  assert.equal(refused.status, 400);
  assert.equal((await refused.json() as { code: string }).code, "PROVIDER_NOT_ALLOWED");
  assert.equal(saved.length, 1);
});

test("désactiver une capacité coupe réellement son resolveur, la réactiver le rétablit", async () => {
  freshStore();
  const env = { IMAGE_RENDER_PROVIDER: "openrouter", OPENROUTER_API_KEY: "sk-env" } as unknown as NodeJS.ProcessEnv;
  const { describeConfiguredImageRenderProvider } = await import("../src/lib/render/image-render-provider.ts");
  assert.notEqual(describeConfiguredImageRenderProvider(env), null);
  savePlatformSettings(sanitizePlatformSettings({ capabilities: { "image-render": { enabled: false } } }), "admin-1");
  assert.equal(describeConfiguredImageRenderProvider(env), null, "capacité fermée : aucun appel payant possible");
  savePlatformSettings(sanitizePlatformSettings({ capabilities: { "image-render": { enabled: true, model: "google/gemini-3-pro-image" } } }), "admin-1");
  assert.equal(describeConfiguredImageRenderProvider(env)?.model, "google/gemini-3-pro-image", "le modèle enregistré prime sur le défaut du code");
});
