import assert from "node:assert/strict";
import test from "node:test";
import { describeConfiguredProvider, getPlanAnalysisProvider, OpenAIPlanAnalysisProvider, OpenRouterPlanAnalysisProvider, DEFAULT_VISION_MODEL, DEFAULT_OPENROUTER_MODEL } from "../src/lib/plan-analysis-provider.ts";
import { withEnv } from "./helpers/fetch-mock.ts";

test("PLAN_ANALYSIS_PROVIDER absent + OPENAI_API_KEY présente : openai est sélectionné (rétrocompatibilité)", async () => {
  await withEnv({ PLAN_ANALYSIS_PROVIDER: undefined, OPENAI_API_KEY: "sk-fake", OPENROUTER_API_KEY: undefined }, async () => {
    assert.deepEqual(describeConfiguredProvider(), { provider: "openai", model: DEFAULT_VISION_MODEL });
    assert.ok(getPlanAnalysisProvider() instanceof OpenAIPlanAnalysisProvider);
  });
});

test("PLAN_ANALYSIS_PROVIDER=openai explicite : openai reste sélectionnable", async () => {
  await withEnv({ PLAN_ANALYSIS_PROVIDER: "openai", OPENAI_API_KEY: "sk-fake", OPENROUTER_API_KEY: undefined }, async () => {
    assert.deepEqual(describeConfiguredProvider(), { provider: "openai", model: DEFAULT_VISION_MODEL });
    assert.ok(getPlanAnalysisProvider() instanceof OpenAIPlanAnalysisProvider);
  });
});

test("PLAN_ANALYSIS_PROVIDER=openrouter : openrouter est sélectionné même si OPENAI_API_KEY est aussi présente", async () => {
  await withEnv({ PLAN_ANALYSIS_PROVIDER: "openrouter", OPENROUTER_API_KEY: "sk-or-fake", OPENAI_API_KEY: "sk-fake" }, async () => {
    assert.deepEqual(describeConfiguredProvider(), { provider: "openrouter", model: DEFAULT_OPENROUTER_MODEL });
    const provider = getPlanAnalysisProvider();
    assert.ok(provider instanceof OpenRouterPlanAnalysisProvider);
    assert.equal(provider instanceof OpenAIPlanAnalysisProvider, false);
  });
});

test("PLAN_ANALYSIS_PROVIDER=openrouter sans OPENROUTER_API_KEY : non configuré, aucun repli implicite vers openai", async () => {
  await withEnv({ PLAN_ANALYSIS_PROVIDER: "openrouter", OPENROUTER_API_KEY: undefined, OPENAI_API_KEY: "sk-fake" }, async () => {
    assert.equal(describeConfiguredProvider(), null);
    assert.equal(getPlanAnalysisProvider(), null);
  });
});

test("PLAN_ANALYSIS_PROVIDER inconnue : non configuré, même si des clés existent", async () => {
  await withEnv({ PLAN_ANALYSIS_PROVIDER: "gemini", OPENAI_API_KEY: "sk-fake", OPENROUTER_API_KEY: "sk-or-fake" }, async () => {
    assert.equal(describeConfiguredProvider(), null);
    assert.equal(getPlanAnalysisProvider(), null);
  });
});

test("aucune clé configurée : non configuré", async () => {
  await withEnv({ PLAN_ANALYSIS_PROVIDER: undefined, OPENAI_API_KEY: undefined, OPENROUTER_API_KEY: undefined }, async () => {
    assert.equal(describeConfiguredProvider(), null);
    assert.equal(getPlanAnalysisProvider(), null);
  });
});

test("OPENROUTER_MODEL surcharge le modèle par défaut dans le sélecteur", async () => {
  await withEnv({ PLAN_ANALYSIS_PROVIDER: "openrouter", OPENROUTER_API_KEY: "sk-or-fake", OPENROUTER_MODEL: "vendor/custom-model" }, async () => {
    assert.deepEqual(describeConfiguredProvider(), { provider: "openrouter", model: "vendor/custom-model" });
  });
});

test("providerName/model de l'instance retournée correspondent exactement au descripteur (cohérence pour le logging 10e)", async () => {
  await withEnv({ PLAN_ANALYSIS_PROVIDER: "openrouter", OPENROUTER_API_KEY: "sk-or-fake", OPENROUTER_MODEL: "vendor/custom-model" }, async () => {
    const provider = getPlanAnalysisProvider();
    assert.equal(provider?.providerName, "openrouter");
    assert.equal(provider?.model, "vendor/custom-model");
  });
  await withEnv({ PLAN_ANALYSIS_PROVIDER: "openai", OPENAI_API_KEY: "sk-fake", OPENAI_VISION_MODEL: "gpt-4.1", OPENROUTER_API_KEY: undefined }, async () => {
    const provider = getPlanAnalysisProvider();
    assert.equal(provider?.providerName, "openai");
    assert.equal(provider?.model, "gpt-4.1");
  });
});
