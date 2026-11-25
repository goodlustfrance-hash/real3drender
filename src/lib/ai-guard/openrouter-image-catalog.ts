/** Public capabilities from OpenRouter's dedicated Image API, never account secrets. */
export interface ImageApiModel {
  id: string;
  name: string;
  maxReferences: number;
  aspects: string[];
  resolutions: string[];
  qualities: string[];
  formats: string[];
}
const strings = (value: unknown): string[] => Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : [];
export function selectImageApiModels(payload: unknown): ImageApiModel[] {
  const entries = (payload as { data?: unknown })?.data;
  if (!Array.isArray(entries)) return [];
  return entries.flatMap(raw => {
    const p = raw?.supported_parameters, references = p?.input_references;
    const formats = strings(p?.output_format?.values);
    if (typeof raw?.id !== 'string' || raw.id.startsWith('openrouter/auto') || !strings(raw.architecture?.input_modalities).includes('image') || !strings(raw.architecture?.output_modalities).includes('image') || references?.type !== 'range' || !Number.isInteger(references.max) || references.max < 1 || (formats.length && !formats.some(f => ['png', 'jpeg', 'webp'].includes(f)))) return [];
    return [{ id: raw.id, name: typeof raw.name === 'string' ? raw.name : raw.id, maxReferences: Math.min(references.max, 32), aspects: strings(p?.aspect_ratio?.values).filter(r => /^\d+(?:\.\d+)?:\d+(?:\.\d+)?$/.test(r)), resolutions: strings(p?.resolution?.values), qualities: strings(p?.quality?.values), formats }];
  });
}
let cache: { at: number; models: ImageApiModel[] } | undefined;
export async function openRouterImageModels(fetchImpl: typeof fetch = fetch, now: () => number = Date.now): Promise<ImageApiModel[]> {
  if (cache && now() - cache.at < 15 * 60_000) return cache.models;
  try {
    const response = await fetchImpl('https://openrouter.ai/api/v1/images/models', { signal: AbortSignal.timeout(6000) });
    if (!response.ok) return cache?.models ?? [];
    const models = selectImageApiModels(await response.json());
    if (models.length) cache = { at: now(), models };
    return models.length ? models : cache?.models ?? [];
  } catch { return cache?.models ?? []; }
}
export function resetImageApiCatalogForTests() { cache = undefined; }
