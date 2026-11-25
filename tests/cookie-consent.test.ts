import test from "node:test";
import assert from "node:assert/strict";
import { CONSENT_MAX_AGE_MS, makeConsent, readConsent } from "../src/lib/privacy/consent.ts";
import { trackingPolicy, type TrackingScript } from "../src/lib/privacy/tracking-config.ts";

const now = Date.UTC(2026, 9, 27);
const policy = trackingPolicy([]);
const accepted = makeConsent("accepted", policy, now);

test("no saved choice, invalid JSON or unexpected values never authorize tracking", () => {
  for (const raw of [null, "", "{", "null", "true", "[]", '"accepted"', "{}", '{"choice":"accepted"}']) {
    assert.equal(readConsent(raw, policy, now), null);
  }
});

test("acceptance and refusal have identical retention and survive a subsequent visit", () => {
  for (const choice of ["accepted", "rejected"] as const) {
    const record = makeConsent(choice, policy, now);
    assert.equal(record.expiresAt - record.savedAt, 180 * 24 * 60 * 60 * 1000);
    assert.deepEqual(readConsent(JSON.stringify(record), policy, now + 10_000), record);
  }
});

test("both choices expire exactly at the deadline and cannot authorize another visit", () => {
  for (const choice of ["accepted", "rejected"] as const) {
    const record = makeConsent(choice, policy, now);
    const raw = JSON.stringify(record);
    assert.equal(readConsent(raw, policy, record.expiresAt - 1)?.choice, choice);
    assert.equal(readConsent(raw, policy, record.expiresAt), null);
    assert.equal(readConsent(raw, policy, record.expiresAt + 1), null);
  }
});

test("unknown policies, versions and choices fail closed", () => {
  for (const invalid of [{ policy: "old-policy" }, { version: 2 }, { choice: "yes" }, { choice: null }]) {
    assert.equal(readConsent(JSON.stringify({ ...accepted, ...invalid }), policy, now), null);
  }
});

test("invalid timestamps and overlong retention cannot keep consent active", () => {
  for (const invalid of [
    { savedAt: now + 1 }, { savedAt: String(now) }, { savedAt: null },
    { expiresAt: now }, { expiresAt: now - 1 }, { expiresAt: String(now + 100) },
    { expiresAt: null }, { expiresAt: now + CONSENT_MAX_AGE_MS + 1 },
  ]) assert.equal(readConsent(JSON.stringify({ ...accepted, ...invalid }), policy, now), null);
  assert.equal(readConsent('{"version":1,"policy":"test","choice":"accepted","savedAt":0,"expiresAt":1e999}', "test", 1), null);
});

test("adding or changing a tracker requires a fresh informed choice", () => {
  const tracker: TrackingScript = { id: "probe", provider: "Example", purpose: "Audience measurement", src: "/probe.js" };
  const original = [tracker];
  const originalPolicy = trackingPolicy(original);
  const raw = JSON.stringify(makeConsent("accepted", originalPolicy, now));
  assert.equal(readConsent(JSON.stringify(accepted), originalPolicy, now), null);
  for (const changed of [
    [], [...original, { ...tracker, id: "second" }],
    [{ ...tracker, provider: "Another provider" }],
    [{ ...tracker, purpose: "New purpose" }],
    [{ ...tracker, src: "/new-tracker.js" }],
  ]) assert.equal(readConsent(raw, trackingPolicy(changed), now), null);
  assert.equal(readConsent(raw, trackingPolicy([{ ...tracker }]), now)?.choice, "accepted");
});
