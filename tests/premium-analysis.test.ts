import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, rm, readdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { createPremiumLicenseStore } from "../src/lib/premium/license-store.ts";
import { createPremiumLicenseHandler } from "../src/lib/premium/license-handler.ts";
import { createPremiumAnalysisHandler } from "../src/lib/premium/analysis-handler.ts";
import { createRateLimiter } from "../src/lib/ai-guard/rate-limiter.ts";
import { AuthError, ForbiddenError } from "../src/lib/auth/errors.ts";
import { validateAndNormalizePlan } from "../src/lib/plan-analysis.ts";
import { PlanAnalysisError } from "../src/lib/plan-analysis-service.ts";
import { createPremiumAnalysisSaver } from "../src/lib/premium/save-analysis.ts";
import { createFileProjectStore } from "../src/lib/projects/project-store.ts";
import { createProjectDocumentFileStore } from "../src/lib/projects/project-document-store.ts";

const start = Date.parse("2026-10-09T10:00:00Z");
const terms = { label: "Studio pilote", monthlyAnalyses: 2, expiresAt: "2027-01-01T00:00:00Z" };
const user = { userId: "customer", email: "customer@example.test" };
const plan = validateAndNormalizePlan({ unit: "m", rooms: [], walls: [
  { id: "w1", start: { x: 0, y: 0 }, end: { x: 6, y: 0 }, height: 2.8, confidence: 1 },
  { id: "w2", start: { x: 6, y: 0 }, end: { x: 6, y: 5 }, height: 2.8, confidence: 1 },
  { id: "w3", start: { x: 6, y: 5 }, end: { x: 0, y: 5 }, height: 2.8, confidence: 1 },
  { id: "w4", start: { x: 0, y: 5 }, end: { x: 0, y: 0 }, height: 2.8, confidence: 1 },
], doors: [], windows: [], openings: [], stairs: [], confidence: .9, detectedElements: [] });
async function fixture(t: { after: (fn: () => Promise<void>) => void }) {
  const root = await mkdtemp(join(tmpdir(), "premium-offline-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  let now = start;
  const licenses = createPremiumLicenseStore(root, () => now);
  return { root, licenses, time: (value: number) => { now = value; } };
}
function request(confirmed = true, id = randomUUID()) {
  const form = new FormData();
  form.set("file", new File(["%PDF-fake"], "plan.pdf", { type: "application/pdf" }));
  form.set("page", "3"); form.set("name", "Villa pilote"); form.set("requestId", id);
  if (confirmed) form.set("confirmed", "true");
  // The server must ignore any identity or model supplied by the browser.
  form.set("userId", "victim"); form.set("model", "cheap-or-untrusted");
  return new Request("https://example.test/api/plans/premium", { method: "POST", body: form });
}

test("licence: no access by default; serialized reservations, failure refund and replay prevention", async t => {
  const { licenses, root } = await fixture(t);
  assert.equal((await licenses.get(user.userId)).status, "none");
  assert.deepEqual(await licenses.reserve(user.userId, randomUUID()), { ok: false, reason: "LICENSE_REQUIRED" });
  await licenses.grant(user.userId, terms, "operator");
  const otherProcess = createPremiumLicenseStore(root, () => start);
  const ids = [randomUUID(), randomUUID()];
  const held = await Promise.all([licenses.reserve(user.userId, ids[0]), otherProcess.reserve(user.userId, ids[1])]);
  assert.equal(held.filter(result => result.ok).length, 1);
  const id = ids[held.findIndex(result => result.ok)];
  assert.equal((await licenses.get(user.userId)).remaining, 1);
  await licenses.settle(user.userId, id, false);
  assert.equal((await licenses.get(user.userId)).remaining, 2);
  assert.deepEqual(await licenses.reserve(user.userId, id), { ok: false, reason: "DUPLICATE" });
});

test("licence: usage survives renewal; monthly boundary, expiration and revoke enforced", async t => {
  const { licenses, time } = await fixture(t);
  await licenses.grant(user.userId, { ...terms, monthlyAnalyses: 1 }, "operator");
  const id = randomUUID(); await licenses.reserve(user.userId, id); await licenses.settle(user.userId, id, true);
  await licenses.grant(user.userId, { ...terms, monthlyAnalyses: 1 }, "operator");
  assert.deepEqual(await licenses.reserve(user.userId, randomUUID()), { ok: false, reason: "LIMIT_REACHED" });
  time(Date.parse("2026-11-01T00:00:00Z"));
  assert.equal((await licenses.get(user.userId)).remaining, 1);
  await licenses.revoke(user.userId, "operator");
  assert.equal((await licenses.get(user.userId)).remaining, 0);
  assert.equal((await licenses.get(user.userId)).status, "revoked");
  await licenses.grant(user.userId, terms, "operator");
  time(Date.parse(terms.expiresAt));
  assert.deepEqual(await licenses.reserve(user.userId, randomUUID()), { ok: false, reason: "LICENSE_REQUIRED" });
});

test("licence: corrupted ledger fails closed instead of restoring free quota", async t => {
  const { licenses, root } = await fixture(t);
  await licenses.grant(user.userId, terms, "operator");
  const file = (await readdir(root)).find(file => file.endsWith(".json"))!;
  await writeFile(join(root, file), '{"license":{},"operations":[]}');
  await assert.rejects(() => licenses.reserve(user.userId, randomUUID()), /PREMIUM_STORE_INVALID/);
});

test("admin: only super administrator can grant, unknown user/invalid terms rejected", async t => {
  const { licenses } = await fixture(t);
  const context = { params: Promise.resolve({ id: user.userId }) };
  const put = (value: unknown) => new Request("https://example.test", { method: "PUT", body: JSON.stringify(value) });
  const base = { licenses, now: () => start, userExists: async () => true };
  const denied = createPremiumLicenseHandler({ ...base, requireSuperAdmin: async () => { throw new ForbiddenError(); } });
  assert.equal((await denied(put(terms), context)).status, 403);
  assert.equal((await licenses.get(user.userId)).status, "none");
  const allowed = createPremiumLicenseHandler({ ...base, requireSuperAdmin: async () => ({ ...user, userId: "operator" }) });
  assert.equal((await allowed(put({ ...terms, monthlyAnalyses: -1 }), context)).status, 400);
  assert.equal((await allowed(put({ ...terms, expiresAt: "2020-01-01T00:00:00Z" }), context)).status, 400);
  assert.equal((await allowed(put(terms), context)).status, 200);
  assert.equal((await licenses.get(user.userId)).license?.updatedBy, "operator");
  const missing = createPremiumLicenseHandler({ ...base, userExists: async () => false, requireSuperAdmin: async () => user });
  assert.equal((await missing(put(terms), context)).status, 404);
});

test("analysis: explicit consent, licence and configuration before any provider call", async t => {
  const { licenses } = await fixture(t);
  let calls = 0; let configured = true;
  const handler = createPremiumAnalysisHandler({ requireUser: async () => user, licenses, configured: () => configured,
    analyze: async () => { calls++; return plan; }, save: async () => "new-project", limiter: createRateLimiter() });
  assert.equal((await handler(request())).status, 403);
  await licenses.grant(user.userId, terms, "operator");
  assert.equal((await handler(request(false))).status, 400);
  configured = false; assert.equal((await handler(request())).status, 503);
  assert.equal(calls, 0);
  assert.equal((await licenses.get(user.userId)).remaining, 2);
});

test("analysis: one call and new project, document page and owner preserved, duplicate never billed twice", async t => {
  const { licenses } = await fixture(t);
  await licenses.grant(user.userId, terms, "operator");
  let calls = 0; const id = randomUUID();
  const handler = createPremiumAnalysisHandler({ requireUser: async () => user, licenses, configured: () => true, limiter: createRateLimiter(),
    analyze: async input => { calls++; assert.equal(input.page, 3); assert.equal(input.userId, user.userId); return plan; },
    save: async input => { assert.equal(input.file.name, "plan.pdf"); assert.equal(input.userId, user.userId); return "new-project"; } });
  const response = await handler(request(true, id));
  assert.equal(response.status, 201);
  assert.deepEqual(await response.json(), { projectId: "new-project", remaining: 1 });
  assert.equal((await handler(request(true, id))).status, 409);
  assert.equal(calls, 1);
  const access = await handler(new Request("https://example.test"));
  assert.equal("updatedBy" in (await access.json()).license, false);
});

test("analysis: failed provider, invalid geometry and failed save release allowance without leaking details", async t => {
  const { licenses } = await fixture(t);
  await licenses.grant(user.userId, terms, "operator");
  for (const failure of ["provider", "empty", "save"]) {
    const handler = createPremiumAnalysisHandler({ requireUser: async () => user, licenses, configured: () => true, limiter: createRateLimiter(),
      analyze: async () => { if (failure === "provider") throw new PlanAnalysisError("PROVIDER_FAILED", "secret-provider-content"); return failure === "empty" ? { ...plan, walls: [] } : plan; },
      save: async () => { throw new Error("private-path"); } });
    const response = await handler(request());
    assert.ok(response.status >= 500);
    assert.doesNotMatch(await response.text(), /secret-provider-content|private-path/);
    assert.equal((await licenses.get(user.userId)).remaining, 2);
  }
});

test("analysis: unauthenticated requests never reach licence or provider", async t => {
  const { licenses } = await fixture(t);
  const handler = createPremiumAnalysisHandler({ requireUser: async () => { throw new AuthError(); }, licenses,
    configured: () => { throw new Error("must not be called"); }, limiter: createRateLimiter(), analyze: async () => plan, save: async () => "bad" });
  assert.equal((await handler(request())).status, 401);
});

test("saved proposal reloads as editable geometry, keeps PDF source and isolates owners", async t => {
  const { root } = await fixture(t);
  const projects = createFileProjectStore(join(root, "projects"));
  const files = createProjectDocumentFileStore(join(root, "files"));
  const previous = await projects.create({ userId: user.userId, name: "Existing", sourceType: "plan-analysis", plan });
  const save = createPremiumAnalysisSaver(projects, files);
  const file = new File(["%PDF-local-test"], "source.pdf", { type: "application/pdf" });
  const projectId = await save({ userId: user.userId, name: "New", file, page: 3, plan });
  assert.notEqual(projectId, previous.id);
  assert.deepEqual(await projects.getForUser(previous.id, user.userId), previous);
  assert.equal(await projects.getForUser(projectId, "other-user"), null);
  const result = await projects.getForUser(projectId, user.userId);
  assert.ok(result?.plan);
  assert.equal(result.plan.walls.length, 4);
  assert.equal(result.plan.source?.filename, "source.pdf");
  assert.equal(result.documents[0].viewId, "p3");
  assert.equal(result.documents[0].confirmedByUser, false);
  assert.equal((await files.get({ userId: user.userId, projectId, documentId: result.documents[0].id }))?.toString(), "%PDF-local-test");
});

test("source-save failure removes only the newly created proposal", async t => {
  const { root } = await fixture(t);
  const projects = createFileProjectStore(join(root, "projects"));
  const files = createProjectDocumentFileStore(join(root, "files"));
  const previous = await projects.create({ userId: user.userId, name: "Existing", sourceType: "plan-analysis", plan });
  const save = createPremiumAnalysisSaver(projects, { ...files, put: async () => { throw new Error("disk failure"); } });
  await assert.rejects(() => save({ userId: user.userId, name: "Failed", file: new File(["test"], "test.png"), page: 1, plan }));
  assert.deepEqual((await projects.list(user.userId)).map(p => p.id), [previous.id]);
});

test('client monthly quota blocks Premium before provider and releases the licence allowance', async t => {
  const { licenses } = await fixture(t);
  await licenses.grant(user.userId, terms, 'operator');
  let generated = 0;
  const handler = createPremiumAnalysisHandler({ requireUser: async () => user, licenses, configured: () => true, limiter: createRateLimiter(), quota: async id => { assert.equal(id, user.userId); return false; }, analyze: async () => { generated++; return plan; }, save: async () => 'never' });
  const response = await handler(request());
  assert.equal(response.status, 429); assert.equal((await response.json()).code, 'QUOTA_EXCEEDED');
  assert.equal(generated, 0); assert.equal((await licenses.get(user.userId)).remaining, terms.monthlyAnalyses);
});
