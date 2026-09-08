import assert from "node:assert/strict";
import test from "node:test";
import { createAiCallLogger, type AiCallLogEntry } from "../src/lib/ai-guard/ai-call-log.ts";

const ENTRY: AiCallLogEntry = { capability: "plan-analysis", provider: "openai", model: "gpt-4.1-mini", durationMs: 42, success: true };

test("silencieux par défaut : sans AI_CALL_LOG, le sink n'est jamais appelé", () => {
  let calls = 0;
  const log = createAiCallLogger({}, () => { calls += 1; });
  log(ENTRY);
  assert.equal(calls, 0);
});

test("silencieux si AI_CALL_LOG a une valeur autre que 1/true", () => {
  let calls = 0;
  const log = createAiCallLogger({ AI_CALL_LOG: "0" }, () => { calls += 1; });
  log(ENTRY);
  assert.equal(calls, 0);
});

test("actif avec AI_CALL_LOG=1 : le sink reçoit exactement l'entrée fournie", () => {
  const received: AiCallLogEntry[] = [];
  const log = createAiCallLogger({ AI_CALL_LOG: "1" }, (entry) => received.push(entry));
  log(ENTRY);
  assert.deepEqual(received, [ENTRY]);
});

test("actif avec AI_CALL_LOG=true également", () => {
  let calls = 0;
  const log = createAiCallLogger({ AI_CALL_LOG: "true" }, () => { calls += 1; });
  log(ENTRY);
  assert.equal(calls, 1);
});
