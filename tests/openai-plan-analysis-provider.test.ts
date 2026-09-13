import assert from "node:assert/strict";
import test from "node:test";
import { OpenAIPlanAnalysisProvider, instruction } from "../src/lib/plan-analysis-provider.ts";
import { PlanAnalysisError, PlanAnalysisService } from "../src/lib/plan-analysis-service.ts";
import { withEnv, withMockedFetch, jsonResponse } from "./helpers/fetch-mock.ts";

// Ce fichier ne fait AUCUN appel réseau réel : fetch est systématiquement remplacé, et
// OPENAI_API_KEY ne contient jamais qu'une valeur factice locale à chaque test.
const FAKE_API_KEY = "sk-test-fake-key-never-sent-anywhere-real";
const VALID_RAW_PLAN = { unit: "m", rooms: [], walls: [], doors: [], windows: [], openings: [], stairs: [], detectedElements: [], confidence: 0.9 };
const PNG_BYTES = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 9, 9, 9]);
const INPUT = { bytes: PNG_BYTES.buffer, mimeType: "image/png", filename: "plan.png" };

test("réponse OpenAI valide : le ProjectPlan produit passe la validation existante", async () => {
  await withEnv({ OPENAI_API_KEY: FAKE_API_KEY }, () => withMockedFetch(
    (async () => jsonResponse(200, { output_text: JSON.stringify(VALID_RAW_PLAN) })) as typeof fetch,
    async () => {
      const plan = await new OpenAIPlanAnalysisProvider().analyze(INPUT);
      assert.equal(plan.schemaVersion, "1.0");
      assert.equal(plan.unit, "m");
      assert.deepEqual(plan.source, { filename: "plan.png", mimeType: "image/png", page: 1, pdfFirstPageOnly: false });
    },
  ));
});

test("le modèle, le format de requête et l'image envoyée correspondent au contrat actuel", async () => {
  let capturedUrl: string | undefined;
  let capturedInit: RequestInit | undefined;
  await withEnv({ OPENAI_API_KEY: FAKE_API_KEY }, () => withMockedFetch(
    (async (url: string | URL, init?: RequestInit) => { capturedUrl = String(url); capturedInit = init; return jsonResponse(200, { output_text: JSON.stringify(VALID_RAW_PLAN) }); }) as typeof fetch,
    async () => { await new OpenAIPlanAnalysisProvider().analyze(INPUT); },
  ));
  assert.equal(capturedUrl, "https://api.openai.com/v1/responses");
  assert.equal(capturedInit?.method, "POST");
  const headers = capturedInit?.headers as Record<string, string>;
  assert.equal(headers.Authorization, `Bearer ${FAKE_API_KEY}`);
  assert.equal(headers["Content-Type"], "application/json");
  const body = JSON.parse(String(capturedInit?.body));
  assert.equal(body.model, "gpt-4.1-mini");
  assert.equal(body.text.format.type, "json_object");
  assert.equal(body.input.length, 1);
  assert.equal(body.input[0].role, "user");
  const [imageContent, textContent] = body.input[0].content;
  assert.equal(imageContent.type, "input_image");
  assert.equal(imageContent.detail, "high");
  assert.equal(imageContent.image_url, `data:image/png;base64,${Buffer.from(PNG_BYTES).toString("base64")}`);
  assert.deepEqual(textContent, { type: "input_text", text: instruction });
  assert.ok(capturedInit?.signal instanceof AbortSignal, "un AbortSignal doit être transmis à fetch pour porter le délai configuré");
});

test("le provider OpenAI n'est pas affecté par le Structured Outputs OpenRouter (aucune régression) : toujours json_object, jamais response_format json_schema ni provider.require_parameters", async () => {
  let capturedBody: string | undefined;
  await withEnv({ OPENAI_API_KEY: FAKE_API_KEY }, () => withMockedFetch(
    (async (_url: string | URL, init?: RequestInit) => { capturedBody = String(init?.body); return jsonResponse(200, { output_text: JSON.stringify(VALID_RAW_PLAN) }); }) as typeof fetch,
    async () => { await new OpenAIPlanAnalysisProvider().analyze(INPUT); },
  ));
  const body = JSON.parse(capturedBody!);
  assert.equal(body.text.format.type, "json_object");
  assert.equal("response_format" in body, false);
  assert.equal("provider" in body, false);
});

test("OPENAI_VISION_MODEL permet de surcharger le modèle par défaut", async () => {
  let capturedBody: string | undefined;
  await withEnv({ OPENAI_API_KEY: FAKE_API_KEY, OPENAI_VISION_MODEL: "gpt-4.1" }, () => withMockedFetch(
    (async (_url: string | URL, init?: RequestInit) => { capturedBody = String(init?.body); return jsonResponse(200, { output_text: JSON.stringify(VALID_RAW_PLAN) }); }) as typeof fetch,
    async () => { await new OpenAIPlanAnalysisProvider().analyze(INPUT); },
  ));
  assert.equal(JSON.parse(capturedBody!).model, "gpt-4.1");
});

for (const status of [400, 401, 403, 429, 500]) {
  test(`HTTP ${status} du provider est mappé vers PROVIDER_FAILED par le service, sans fuite du statut brut au client`, async () => {
    await withEnv({ OPENAI_API_KEY: FAKE_API_KEY }, () => withMockedFetch(
      (async () => jsonResponse(status, { error: "upstream detail that must not leak" })) as typeof fetch,
      async () => {
        const service = new PlanAnalysisService(() => new OpenAIPlanAnalysisProvider());
        const file = new File([new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 1])], "plan.png", { type: "image/png" });
        await assert.rejects(
          () => service.analyze({ file }),
          (error: unknown) => {
            assert.ok(error instanceof PlanAnalysisError);
            assert.equal(error.code, "PROVIDER_FAILED");
            assert.equal(error.message, "Le fournisseur d'analyse a échoué.");
            assert.equal(error.message.includes("upstream detail"), false);
            assert.equal(error.message.includes(String(status)), false);
            return true;
          },
        );
      },
    ));
  });
}

test("réponse JSON malformée : le provider lève une erreur générique sans extrait du texte reçu", async () => {
  await withEnv({ OPENAI_API_KEY: FAKE_API_KEY }, () => withMockedFetch(
    (async () => jsonResponse(200, { output_text: "SENSITIVE_PLAN_DATA_SNIPPET not valid json" })) as typeof fetch,
    async () => {
      await assert.rejects(
        () => new OpenAIPlanAnalysisProvider().analyze(INPUT),
        (error: unknown) => {
          assert.ok(error instanceof Error);
          assert.equal(error.message, "ANALYSIS_PROVIDER_INVALID_JSON");
          assert.equal(error.message.includes("SENSITIVE_PLAN_DATA_SNIPPET"), false);
          return true;
        },
      );
    },
  ));
});

// Ticket « IMPORT IMAGE RASTER FIABLE » : une réponse reçue mais inexploitable est un RÉSULTAT
// INVALIDE, pas une panne du fournisseur — la cause interne doit permettre de les distinguer.
test("réponse JSON malformée : le service la mappe vers INVALID_RESULT, sans fuite", async () => {
  await withEnv({ OPENAI_API_KEY: FAKE_API_KEY }, () => withMockedFetch(
    (async () => jsonResponse(200, { output_text: "SENSITIVE_PLAN_DATA_SNIPPET not valid json" })) as typeof fetch,
    async () => {
      const service = new PlanAnalysisService(() => new OpenAIPlanAnalysisProvider());
      const file = new File([new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 1])], "plan.png", { type: "image/png" });
      await assert.rejects(
        () => service.analyze({ file }),
        (error: unknown) => { assert.ok(error instanceof PlanAnalysisError); assert.equal(error.code, "INVALID_RESULT"); assert.equal(error.message.includes("SENSITIVE_PLAN_DATA_SNIPPET"), false); return true; },
      );
    },
  ));
});

test("réponse sans contenu exploitable (output_text absent) : ANALYSIS_PROVIDER_EMPTY_RESULT", async () => {
  await withEnv({ OPENAI_API_KEY: FAKE_API_KEY }, () => withMockedFetch(
    (async () => jsonResponse(200, {})) as typeof fetch,
    async () => {
      await assert.rejects(() => new OpenAIPlanAnalysisProvider().analyze(INPUT), (error: unknown) => error instanceof Error && error.message === "ANALYSIS_PROVIDER_EMPTY_RESULT");
    },
  ));
});

test("réponse sans contenu exploitable (chaîne vide) : ANALYSIS_PROVIDER_EMPTY_RESULT", async () => {
  await withEnv({ OPENAI_API_KEY: FAKE_API_KEY }, () => withMockedFetch(
    (async () => jsonResponse(200, { output_text: "" })) as typeof fetch,
    async () => {
      await assert.rejects(() => new OpenAIPlanAnalysisProvider().analyze(INPUT), (error: unknown) => error instanceof Error && error.message === "ANALYSIS_PROVIDER_EMPTY_RESULT");
    },
  ));
});

// AbortSignal.timeout() programme un minuteur volontairement "unref" (Node ne doit pas rester en
// vie juste pour lui) : sous next start, la boucle d'événements tourne déjà pour le serveur HTTP,
// donc ce minuteur se déclenche normalement. Dans un process de test isolé qui n'a plus rien
// d'autre en attente, ce même minuteur peut ne jamais se déclencher (constaté empiriquement : le
// test reste bloqué indéfiniment). Le mock simule donc directement l'abandon avec un minuteur
// classique (ref), ce qui reste fidèle au contrat réellement vérifié : que le service mappe bien
// une erreur nommée TimeoutError/AbortError — provenant de fetch via AbortController — vers
// PROVIDER_TIMEOUT (voir aussi le test de contrat ci-dessus, qui vérifie qu'un AbortSignal est
// bien transmis à fetch).
test("un timeout (fetch rejeté avec une erreur AbortController) est mappé par le service vers PROVIDER_TIMEOUT", async () => {
  await withEnv({ OPENAI_API_KEY: FAKE_API_KEY, PLAN_ANALYSIS_TIMEOUT_MS: "10" }, () => withMockedFetch(
    (async () => new Promise((_resolve, reject) => {
      setTimeout(() => reject(new DOMException("The operation was aborted.", "TimeoutError")), 5);
    })) as typeof fetch,
    async () => {
      const service = new PlanAnalysisService(() => new OpenAIPlanAnalysisProvider());
      const file = new File([new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 1])], "plan.png", { type: "image/png" });
      await assert.rejects(
        () => service.analyze({ file }),
        (error: unknown) => { assert.ok(error instanceof PlanAnalysisError); assert.equal(error.code, "PROVIDER_TIMEOUT"); assert.equal(error.message, "Le fournisseur a dépassé le délai autorisé."); return true; },
      );
    },
  ));
});

test("aucune clé API ni donnée base64 ne se retrouve dans le message d'erreur brut du provider", async () => {
  await withEnv({ OPENAI_API_KEY: FAKE_API_KEY }, () => withMockedFetch(
    (async () => jsonResponse(500, { error: "server error" })) as typeof fetch,
    async () => {
      await assert.rejects(() => new OpenAIPlanAnalysisProvider().analyze(INPUT), (error: unknown) => {
        assert.ok(error instanceof Error);
        assert.equal(error.message.includes(FAKE_API_KEY), false);
        assert.equal(error.message.includes(Buffer.from(PNG_BYTES).toString("base64")), false);
        return true;
      });
    },
  ));
});
