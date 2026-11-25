import type { CallUsage } from './plan-analysis-call.ts';

/** Progress contains only accounting and transport metadata, never document or reasoning text. */
export interface VisionProgress {
  phase: 'connected' | 'receiving' | 'complete';
  receivedCharacters: number;
  updatedAt: string;
  generationId?: string;
  usage?: CallUsage;
}
export type VisionProgressSink = (progress: VisionProgress) => Promise<void>;
const fail = (code: string): never => { throw new Error(`ANALYSIS_PROVIDER_${code}`); };
const safeId = (id: unknown) => typeof id === 'string' && /^[\w.-]{1,160}$/.test(id) ? id : undefined;
const finite = (n: unknown) => typeof n === 'number' && Number.isFinite(n) && n >= 0 ? n : undefined;

/** One bounded SSE response. No retries and no acceptance of a truncated JSON document. */
export async function readVisionStream(response: Response, protocol: 'chat' | 'responses', onProgress?: VisionProgressSink): Promise<{ text: string; usage: CallUsage }> {
  if (!response.body || !response.headers.get('content-type')?.includes('text/event-stream')) fail('STREAM_INVALID');
  const reader = response.body!.getReader(), decoder = new TextDecoder('utf-8', { fatal: true });
  let text = '', line = '', data: string[] = [], frameSize = 0, skipLF = false;
  let done = false, stopped = false, totalBytes = 0, lastReport = 0;
  let generationId = safeId(response.headers.get('x-generation-id'));
  let usage: CallUsage = {};
  const report = async (phase: VisionProgress['phase'], force = false) => {
    if (!onProgress || !force && Date.now() - lastReport < 2500) return;
    lastReport = Date.now();
    await onProgress({ phase, receivedCharacters: text.length, updatedAt: new Date().toISOString(), ...(generationId ? { generationId } : {}), ...(phase === 'complete' ? { usage } : {}) });
  };
  const append = (delta: unknown) => {
    if (typeof delta !== 'string') return;
    if (stopped && delta.length) fail('STREAM_INVALID');
    text += delta;
    if (text.length > 8 * 1024 * 1024) fail('STREAM_INVALID');
  };
  const dispatch = async () => {
    if (!data.length) return;
    const payload = data.join('\n'); data = []; frameSize = 0;
    if (payload === '[DONE]') {
      if (protocol !== 'chat' || !stopped) fail('STREAM_INCOMPLETE');
      done = true; return;
    }
    let event;
    try { event = JSON.parse(payload); } catch { fail('INVALID_JSON'); }
    if (!event || typeof event !== 'object') fail('STREAM_INVALID');
    generationId ??= safeId(event.id) ?? safeId(event.response?.id);
    if (event.error || event.type === 'error' || event.type === 'response.failed') fail('STREAM_ERROR');
    if (protocol === 'chat') {
      const choice = event.choices?.[0];
      if (choice?.delta?.refusal) fail('REFUSED');
      append(choice?.delta?.content);
      if (choice?.finish_reason) {
        if (choice.finish_reason === 'length') fail('TRUNCATED');
        if (choice.finish_reason !== 'stop') fail(choice.finish_reason === 'content_filter' ? 'REFUSED' : 'STREAM_ERROR');
        stopped = true; // OpenRouter repeats this on its final accounting frame.
      }
      if (event.usage) usage = { finishReason: 'stop', promptTokens: finite(event.usage.prompt_tokens), completionTokens: finite(event.usage.completion_tokens), costUsd: finite(event.usage.cost) };
    } else {
      if (event.type === 'response.incomplete') fail('TRUNCATED');
      if (event.type === 'response.refusal.delta' || event.type === 'response.refusal.done') fail('REFUSED');
      if (event.type === 'response.output_text.delta') append(event.delta);
      if (event.type === 'response.completed') {
        if (event.response?.status !== 'completed' || event.response?.error) fail('STREAM_ERROR');
        const items = event.response.output;
        if (!Array.isArray(items)) fail('STREAM_INVALID');
        const parts: string[] = [];
        for (const item of items) if (item.type === 'message') {
          if (item.role !== 'assistant' || item.status !== 'completed' || !Array.isArray(item.content)) fail('STREAM_INVALID');
          for (const part of item.content) {
            if (part.type === 'refusal') fail('REFUSED');
            if (part.type === 'output_text' && typeof part.text === 'string') parts.push(part.text);
          }
        }
        const finalText = parts.join('');
        if (text && finalText !== text) fail('STREAM_INVALID');
        text = finalText;
        usage = { finishReason: 'stop', promptTokens: finite(event.response.usage?.input_tokens), completionTokens: finite(event.response.usage?.output_tokens) };
        done = true;
      }
    }
  };
  const flushLine = async () => {
    const current = line; line = '';
    if (!current) { await dispatch(); return; }
    if (current.startsWith('data:')) {
      const part = current.slice(current[5] === ' ' ? 6 : 5);
      frameSize += part.length;
      if (frameSize > 8 * 1024 * 1024) fail('STREAM_INVALID');
      data.push(part);
    }
    // Comments, event names and ids are framing, never model output.
  };
  try {
    await report('connected', true);
    while (!done) {
      const chunk = await reader.read();
      if (chunk.done) break;
      totalBytes += chunk.value.byteLength;
      if (totalBytes > 32 * 1024 * 1024) fail('STREAM_INVALID');
      for (const char of decoder.decode(chunk.value, { stream: true })) {
        if (skipLF) { skipLF = false; if (char === '\n') continue; }
        if (char === '\r' || char === '\n') { skipLF = char === '\r'; await flushLine(); }
        else { line += char; if (line.length > 8 * 1024 * 1024) fail('STREAM_INVALID'); }
        if (done) break;
      }
      await report(text ? 'receiving' : 'connected');
    }
    if (!done) fail('STREAM_INCOMPLETE');
    if (!text.trim()) fail('EMPTY_RESULT');
    if (text.length > 8 * 1024 * 1024) fail('STREAM_INVALID');
    await report('complete', true);
    return { text, usage };
  } finally {
    await reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
}
