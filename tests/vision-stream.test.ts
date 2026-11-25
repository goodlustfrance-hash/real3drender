import test from 'node:test';
import assert from 'node:assert/strict';
import { readVisionStream, type VisionProgress } from '../src/lib/vision-stream.ts';

const event = (value: unknown) => `data: ${JSON.stringify(value)}\r\n\r\n`;
const delta = (text: string, finish: string | null = null) => event({ choices: [{ delta: { content: text }, finish_reason: finish }] });
function response(text: string, step = 7) {
  const bytes = new TextEncoder().encode(text);
  let offset = 0;
  return new Response(new ReadableStream<Uint8Array>({ pull(controller) {
    if (offset === bytes.length) { controller.close(); return; }
    controller.enqueue(bytes.slice(offset, offset + step)); offset = Math.min(bytes.length, offset + step);
  } }), { headers: { 'content-type': 'text/event-stream', 'x-generation-id': 'gen-test' } });
}
test('chat: split UTF-8, CRLF, comments, reasoning and repeated terminal usage frame', async () => {
  const progress: VisionProgress[] = [];
  const result = await readVisionStream(response(': OPENROUTER PROCESSING\r\n\r\n' + event({ choices: [{ delta: { reasoning: 'private reasoning not geometry' } }] })
    + delta('{"name":"Fenêtre') + delta(' étage"}', 'stop')
    + event({ choices: [{ delta: { content: '' }, finish_reason: 'stop' }], usage: { prompt_tokens: 1024, completion_tokens: 32, cost: .123 } })
    + 'data: [DONE]\r\n\r\n', 1), 'chat', async value => { progress.push(value); });
  assert.deepEqual(JSON.parse(result.text), { name: 'Fenêtre étage' });
  assert.equal(result.usage.costUsd, .123);
  assert.equal(progress.at(-1)?.phase, 'complete');
  assert.equal(progress.at(-1)?.generationId, 'gen-test');
  assert.ok(!JSON.stringify(progress).includes('private reasoning'));
});
test('chat: valid JSON without a terminal marker, mid-stream errors and token limits never become models', async () => {
  for (const [text, code] of [
    [delta('{}', 'stop'), 'STREAM_INCOMPLETE'],
    [delta('{}') + 'data: [DONE]\n\n', 'STREAM_INCOMPLETE'],
    [delta('{}', 'length'), 'TRUNCATED'],
    [event({ error: { message: 'private prompt', code: 500 } }), 'STREAM_ERROR'],
    [event({ choices: [{ delta: { refusal: 'No' } }] }), 'REFUSED'],
    [delta('{}', 'stop') + delta(' more') + 'data: [DONE]\n\n', 'STREAM_INVALID'],
  ]) await assert.rejects(() => readVisionStream(response(text), 'chat'), new RegExp(`ANALYSIS_PROVIDER_${code}`));
});
test('responses: accepts completed output only and verifies streamed text matches it', async () => {
  const completed = { type: 'response.completed', response: { id: 'resp-test', status: 'completed', output: [{ type: 'message', status: 'completed', role: 'assistant', content: [{ type: 'output_text', text: '{"ok":true}' }] }], usage: { input_tokens: 10, output_tokens: 20 } } };
  const result = await readVisionStream(response(event({ type: 'response.output_text.delta', delta: '{"ok":true}' }) + event(completed)), 'responses');
  assert.deepEqual(JSON.parse(result.text), { ok: true });
  assert.equal(result.usage.completionTokens, 20);
  await assert.rejects(() => readVisionStream(response(event({ type: 'response.output_text.delta', delta: '{}' }) + event(completed)), 'responses'), /STREAM_INVALID/);
  await assert.rejects(() => readVisionStream(response(event({ type: 'response.incomplete' })), 'responses'), /TRUNCATED/);
});
test('a timeout during body reception cancels the stream and does not accept partial JSON', async () => {
  let sent = false;
  const timed = new Response(new ReadableStream({ pull(controller) {
    if (sent) { controller.error(new DOMException('expired', 'TimeoutError')); return; }
    controller.enqueue(new TextEncoder().encode(delta('{}'))); sent = true;
  } }), { headers: { 'content-type': 'text/event-stream' } });
  await assert.rejects(() => readVisionStream(timed, 'chat'), error => error instanceof Error && error.name === 'TimeoutError');
});
