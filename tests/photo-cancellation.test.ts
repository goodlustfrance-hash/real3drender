import test from "node:test";
import assert from "node:assert/strict";
import { createImageEditClient } from "../src/lib/render/image-edit-core.ts";
import { PhotoRedesignService } from "../src/lib/photo-redesign/photo-redesign-service.ts";

const input = { model: "google/gemini-3.1-flash-image", images: ["data:image/png;base64,dGVzdA=="], prompt: "remove", apiKey: "test-only", timeoutMs: 1000 };
test("cancellation reaches the ongoing provider fetch and never starts a fallback", async () => {
  const controller = new AbortController(); let calls = 0, upstreamAborted = false;
  let started!: () => void; const ready = new Promise<void>(resolve => { started = resolve; });
  const client = createImageEditClient("openrouter", "PHOTO_REDESIGN", (async (_url, init) => {
    calls++; started();
    return new Promise((_resolve, reject) => { init!.signal!.addEventListener("abort", () => { upstreamAborted = true; reject(init!.signal!.reason); }); });
  }) as typeof fetch)!;
  const result = client.edit({ ...input, signal: controller.signal });
  await ready; controller.abort(new DOMException("annulé", "AbortError"));
  await assert.rejects(result, { name: "AbortError" });
  assert.equal(upstreamAborted, true); assert.equal(calls, 1);
  await assert.rejects(client.edit({ ...input, signal: controller.signal }), { name: "AbortError" });
  assert.equal(calls, 1, "a cancelled request never reaches the provider");
});
test("a stalled provider times out and the service distinguishes user cancellation", async () => {
  const client = createImageEditClient("openrouter", "PHOTO_REDESIGN", (() => new Promise(() => {})) as typeof fetch)!;
  await assert.rejects(client.edit({ ...input, timeoutMs: 10 }), { name: "TimeoutError" });
  const controller = new AbortController(); controller.abort();
  const service = new PhotoRedesignService(() => ({ async redesign() { throw controller.signal.reason; } }));
  await assert.rejects(service.redesign({ photo: input.images[0], prompt: "supprimer", signal: controller.signal }), { code: "PHOTO_REDESIGN_CANCELLED" });
});
