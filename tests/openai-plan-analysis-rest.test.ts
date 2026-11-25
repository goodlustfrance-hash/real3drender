import assert from "node:assert/strict";
import test from "node:test";
import { OpenAIPlanAnalysisProvider } from "../src/lib/plan-analysis-provider.ts";
import { withMockedFetch, jsonResponse } from "./helpers/fetch-mock.ts";

const plan = { unit: "m", rooms: [], walls: [{ id: "wall-1", start: { x: 0, y: 0 }, end: { x: 6, y: 0 }, height: 2.73, confidence: 1 }], doors: [], windows: [], openings: [], stairs: [], detectedElements: [], confidence: .9 };
const input = { bytes: new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 9]).buffer, mimeType: "image/png", filename: "facade.png" };
const message = (text: string) => ({ type: "message", role: "assistant", status: "completed", content: [{ type: "output_text", text, annotations: [] }] });
const provider = () => new OpenAIPlanAnalysisProvider({ apiKey: "fake-offline-test-only", model: "gpt-6-astra" });

test("Premium is opt-in: strict schema, original image detail and bounded reasoning, no silent retry", async () => {
  let calls = 0;
  await withMockedFetch((async (_url, init) => {
    calls++;
    const request = JSON.parse(String(init?.body));
    assert.equal(request.model, "gpt-6-astra");
    assert.equal(request.input[0].content[0].detail, "original");
    assert.deepEqual(request.reasoning, { effort: "high" });
    assert.equal(request.max_output_tokens, 24000);
    assert.equal(request.store, false);
    assert.equal(request.text.format.type, "json_schema");
    assert.equal(request.text.format.strict, true);
    assert.ok(request.text.format.schema.properties.windows.items.required.includes("elevationZ"));
    assert.ok(request.text.format.schema.properties.walls.items.required.includes("thickness"));
    return jsonResponse(200, { status: "completed", output: [message(JSON.stringify({ ...plan, dimensions: null, levels: null, windows: [{ id: "window", position: { x: 2, y: 0 }, hostWallId: "wall-1", positionOnWall: 1/3, width: 1, height: 1.2, elevationZ: .9, levelId: null, confidence: 1 }] }))] });
  }) as typeof fetch, async () => {
    const result = await new OpenAIPlanAnalysisProvider({ apiKey: "fake-offline", model: "gpt-6-astra" }, { premium: true }).analyze(input);
    assert.equal(result.windows[0].elevationZ, .9);
    assert.equal(result.windows[0].height, 1.2);
    assert.equal(calls, 1);
  });
});

test("REST Responses : lit le message après le raisonnement sans champ SDK output_text", async () => {
  await withMockedFetch((async () => jsonResponse(200, {
    status: "completed", output: [{ type: "reasoning", summary: [] }, message(JSON.stringify(plan))],
  })) as typeof fetch, async () => {
    const result = await provider().analyze(input);
    assert.equal(result.walls?.[0].height, 2.73);
    assert.deepEqual(result.walls?.[0].end, { x: 6, y: 0 });
  });
});

for (const status of ["incomplete", "failed", "cancelled", "in_progress", "queued"]) {
  test(`REST Responses : refuse ${status}, même si le texte ressemble à un plan valide`, async () => {
    await withMockedFetch((async () => jsonResponse(200, {
      status, output_text: JSON.stringify(plan), output: [message(JSON.stringify(plan))],
    })) as typeof fetch, async () => {
      await assert.rejects(() => provider().analyze(input), /ANALYSIS_PROVIDER_INVALID_JSON/);
    });
  });
}

test("REST Responses : un refus ne devient pas un résultat avec un champ de repli", async () => {
  await withMockedFetch((async () => jsonResponse(200, {
    status: "completed", output_text: JSON.stringify(plan),
    output: [{ type: "message", role: "assistant", status: "completed", content: [{ type: "refusal", refusal: "private content" }] }],
  })) as typeof fetch, async () => {
    await assert.rejects(() => provider().analyze(input), /ANALYSIS_PROVIDER_INVALID_JSON/);
  });
});

test("REST Responses : ne prend jamais le texte d'un outil pour le plan final", async () => {
  await withMockedFetch((async () => jsonResponse(200, {
    status: "completed", output: [{ type: "function_call", arguments: JSON.stringify(plan) }],
  })) as typeof fetch, async () => {
    await assert.rejects(() => provider().analyze(input), /ANALYSIS_PROVIDER_EMPTY_RESULT/);
  });
});

test("REST Responses : rejette un message incomplet et un corps malformé sans divulgation", async () => {
  for (const body of [null, { status: "completed", output: [{ ...message(JSON.stringify(plan)), status: "incomplete" }] }, { status: "completed", output: [message("private plan text")] }]) {
    await withMockedFetch((async () => jsonResponse(200, body)) as typeof fetch, async () => {
      await assert.rejects(() => provider().analyze(input), (error: unknown) => {
        assert.ok(error instanceof Error);
        assert.ok(/^ANALYSIS_PROVIDER_(INVALID_JSON|EMPTY_RESULT)$/.test(error.message));
        return true;
      });
    });
  }
});
