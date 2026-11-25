import { MAX_VIDEO_BYTES } from "./video-validation.ts";

const ORIGIN = "https://openrouter.ai";

/** Retrieve an existing job only. Never resubmit a paid generation on download failure. */
export async function downloadOpenRouterVideo(jobId: string, mediaUrl: string | undefined, apiKey: string, deadline: number): Promise<Buffer> {
  const contentPath = `/api/v1/videos/${encodeURIComponent(jobId)}/content`;
  const initialUrl = mediaUrl ?? `${ORIGIN}${contentPath}?index=0`;
  for (let attempt = 0; attempt < 3; attempt++) {
    let address = new URL(initialUrl);
    let response: Response | undefined;
    for (let redirects = 0; redirects <= 4; redirects++) {
      if (address.protocol !== "https:" || address.username || address.password) throw new Error("VIDEO_DOWNLOAD_FAILED");
      const remaining = deadline - Date.now();
      if (remaining <= 0) throw new Error("VIDEO_PROVIDER_TIMEOUT");
      // unsigned_urls can point to authenticated content, not just public CDNs.
      // Re-evaluate every redirect; never send credentials to another host or endpoint.
      const authenticated = address.origin === ORIGIN && address.pathname === contentPath;
      response = await fetch(address.href, {
        headers: authenticated ? { Authorization: `Bearer ${apiKey}` } : undefined,
        redirect: "manual",
        signal: AbortSignal.timeout(remaining),
      });
      if (![301, 302, 303, 307, 308].includes(response.status)) break;
      const location = response.headers.get("location");
      await response.body?.cancel();
      if (!location || redirects === 4) throw new Error("VIDEO_DOWNLOAD_FAILED");
      address = new URL(location, address);
    }
    if (!response) throw new Error("VIDEO_DOWNLOAD_FAILED");
    if (!response.ok) {
      await response.body?.cancel();
      if (attempt < 2 && [404, 408, 429, 500, 502, 503, 504].includes(response.status)) {
        await new Promise(resolve => setTimeout(resolve, Math.min(500 * (attempt + 1), Math.max(0, deadline - Date.now()))));
        continue;
      }
      throw new Error("VIDEO_DOWNLOAD_FAILED");
    }
    if (Number(response.headers.get("content-length")) > MAX_VIDEO_BYTES || !response.body) {
      await response.body?.cancel();
      throw new Error("VIDEO_INVALID_RESULT");
    }
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let length = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        length += value.byteLength;
        if (length > MAX_VIDEO_BYTES) { await reader.cancel(); throw new Error("VIDEO_INVALID_RESULT"); }
        chunks.push(value);
      }
    } finally { reader.releaseLock(); }
    if (!length) throw new Error("VIDEO_INVALID_RESULT");
    return Buffer.concat(chunks, length);
  }
  throw new Error("VIDEO_DOWNLOAD_FAILED");
}
