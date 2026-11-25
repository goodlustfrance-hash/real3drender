import type { ImageApiModel } from '../ai-guard/openrouter-image-catalog.ts';

/** One paid request to the explicitly selected model. Never retry or change provider/model. */
export async function generateOpenRouterImage({ model, apiKey, prompt, images, highQuality, aspect, timeoutMs, errorPrefix, fetchImpl = fetch }: {
  model: ImageApiModel; apiKey: string; prompt: string; images: string[]; highQuality: boolean; aspect?: string; timeoutMs: number; errorPrefix: string; fetchImpl?: typeof fetch;
}) {
  if (images.length > model.maxReferences) throw Error(`${errorPrefix}_MODEL_SINGLE_REFERENCE`);
  const resolution = (highQuality ? ['2K','1.5K','1K','768','512'] : ['1K','768','512','1.5K','2K']).find(v => model.resolutions.includes(v));
  const quality = (highQuality ? ['high','medium','auto'] : ['medium','low','auto']).find(v => model.qualities.includes(v));
  const outputFormat = ['png','webp','jpeg'].find(v => model.formats.includes(v));
  const response = await fetchImpl('https://openrouter.ai/api/v1/images', {
    method: 'POST', headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(timeoutMs),
    body: JSON.stringify({ model: model.id, provider: { allow_fallbacks: false }, prompt,
      input_references: images.map(url => ({ type: 'image_url', image_url: { url } })),
      ...(resolution ? { resolution } : {}), ...(quality ? { quality } : {}), ...(outputFormat ? { output_format: outputFormat } : {}), ...(aspect && model.aspects.includes(aspect) ? { aspect_ratio: aspect } : {}),
    }),
  });
  if (!response.ok) throw Error(`${errorPrefix}_PROVIDER_FAILED_${response.status}`);
  const result = await response.json() as { model?: string; data?: Array<{ b64_json?: string; media_type?: string }>; usage?: { cost?: number } };
  if (result.model && result.model !== model.id) throw Error(`${errorPrefix}_PROVIDER_MODEL_MISMATCH`);
  const output = result.data?.[0];
  if (!output?.b64_json || output.b64_json.length > 44_000_000 || (output.media_type && !['image/png','image/jpeg','image/webp'].includes(output.media_type))) throw Error(`${errorPrefix}_INVALID_RESULT`);
  return { base64: output.b64_json, mimeType: output.media_type ?? 'image/png', ...(typeof result.usage?.cost === 'number' ? { costUsd: result.usage.cost } : {}) };
}
