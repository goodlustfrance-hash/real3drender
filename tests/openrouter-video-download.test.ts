import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { downloadOpenRouterVideo } from "../src/lib/video/openrouter-video-download.ts";
import { inspectVideo, MAX_VIDEO_BYTES } from "../src/lib/video/video-validation.ts";
import { withMockedFetch } from "./helpers/fetch-mock.ts";

const key = "fake-download-test-key";
const content = "https://openrouter.ai/api/v1/videos/job-1/content?index=0";
const movie = readFileSync(new URL("./fixtures/video/moving-panel-720p.mp4", import.meta.url));
const download = (url?: string) => downloadOpenRouterVideo("job-1", url, key, Date.now() + 5000);

test("authenticated content: HTTP 401 without the header, playable complete MP4 with it", () => withMockedFetch(async (url, init) => {
  assert.equal(String(url), content);
  return new Headers(init?.headers).get("Authorization") === `Bearer ${key}` ? new Response(movie) : new Response(null, { status: 401 });
}, async () => {
  const result = await download();
  assert.deepEqual(result, movie);
  assert.equal(inspectVideo(result, { duration: 5, format: "16:9" }).width, 1280);
}));

test("redirect to CDN strips authentication; retrieval never starts another paid job", () => {
  const requests: string[] = [];
  return withMockedFetch(async (url, init) => {
    requests.push(String(url));
    assert.equal(init?.method, undefined);
    assert.equal(init?.redirect, "manual");
    if (String(url) === content) {
      assert.equal(new Headers(init?.headers).get("Authorization"), `Bearer ${key}`);
      return new Response(null, { status: 302, headers: { location: "https://media.example/video.mp4" } });
    }
    assert.equal(new Headers(init?.headers).has("Authorization"), false);
    return new Response(movie);
  }, async () => {
    assert.deepEqual(await download(content), movie);
    assert.equal(requests.length, 2);
  });
});

test("direct CDN and deceptive host URLs never receive the key", async () => {
  for (const url of ["https://media.example/video.mp4", "https://openrouter.ai.example/api/v1/videos/job-1/content", "https://openrouter.ai/api/v1/videos/other-job/content"]) {
    await withMockedFetch(async (_, init) => {
      assert.equal(new Headers(init?.headers).has("Authorization"), false);
      return new Response(movie);
    }, async () => { assert.deepEqual(await download(url), movie); });
  }
});

test("temporarily unavailable content is retrieved again without resubmission", () => {
  let attempts = 0;
  return withMockedFetch(async (_, init) => {
    assert.equal(init?.method, undefined);
    return ++attempts === 1 ? new Response(null, { status: 503 }) : new Response(movie);
  }, async () => { assert.deepEqual(await download(), movie); assert.equal(attempts, 2); });
});

test("invalid download schemes, oversized files and permanent errors fail safely", async () => {
  await withMockedFetch(async () => { throw new Error("must not fetch"); }, async () => {
    await assert.rejects(download("http://media.example/video.mp4"), /VIDEO_DOWNLOAD_FAILED/);
  });
  await withMockedFetch(async () => new Response("too large", { headers: { "content-length": String(MAX_VIDEO_BYTES + 1) } }), async () => {
    await assert.rejects(download(), /VIDEO_INVALID_RESULT/);
  });
  let requests = 0;
  await withMockedFetch(async () => { requests++; return new Response(null, { status: 401 }); }, async () => {
    await assert.rejects(download(), /VIDEO_DOWNLOAD_FAILED/);
    assert.equal(requests, 1);
  });
});
